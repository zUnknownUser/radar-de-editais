'use strict';
const { selectSource } = require('../discovery/sources');
const { documentEvidence } = require('../discovery/official/evidence');
const { pageResult } = require('../http/schemas');
const { excerpts } = require('./excerpts');

// This is intentionally narrower than the internal discovery registry.
// No URL provided by a user or a municipal JSON record is eligible here.
const providers = new Map([
  ['receita-federal-2026', { organization: 'Receita Federal do Brasil', terms: 'RFB Auditor-Fiscal Analista-Tributário' }],
  ['ufopa-pa', { organization: 'Universidade Federal do Oeste do Pará', terms: 'UFOPA' }],
  ['ufsm-rs', { organization: 'Universidade Federal de Santa Maria', terms: 'UFSM RS' }],
  ['ufc-ce', { organization: 'Universidade Federal do Ceará', terms: 'UFC CE seleção' }],
  ['jaguariaiva-pr', { organization: 'Prefeitura Municipal de Jaguariaíva', terms: 'PR Paraná PSS' }]
]);

const expiration = "LEAST(created_at + interval '24 hours', valid_until)";
const current = `c.review_state <> 'dismissed' AND a.state='succeeded'
  AND s.latest_attempt_id=a.id AND s.last_success_at=a.finished_at
  AND a.finished_at BETWEEN now() - interval '24 hours' AND now()`;
const observed = `JOIN discovery_attempts a ON (a.source,a.id)=(c.source,c.last_observed_attempt_id)
  JOIN discovery_source_status s ON s.source=c.source`;
const prepared = `JOIN discovery_preparations p ON
    (p.source,p.fingerprint,p.attempt_id)=(c.source,c.fingerprint,a.id) AND p.state='complete'
  JOIN ingestion_runs r ON r.id=p.run_id AND r.status='complete'
  JOIN source_documents d ON d.id=r.source_id AND d.url=r.url AND d.sha256=r.sha256
    AND d.url=c.payload->>'pdf_url' AND d.sha256=c.payload->>'pdf_sha256'`;

async function candidates(db, source, term) {
  const provider = providers.get(source);
  const result = await db.query(`SELECT c.fingerprint, a.id::text AS attempt_id, p.state,
      p.updated_at > now() - interval '6 hours' AS recently_prepared
    FROM discovery_candidates c ${observed}
    LEFT JOIN discovery_preparations p ON
      (p.source,p.fingerprint,p.attempt_id)=(c.source,c.fingerprint,a.id)
    WHERE c.source=$1 AND ${current}
      AND catalog_terms(c.payload->>'titulo', $2, concat_ws(' ', $3::text, 'edital',
        c.payload->>'notice_id', c.payload->>'role_excerpt', c.payload->>'area_excerpt'))
        @@ catalog_query($4)
    ORDER BY c.payload->>'source_published_on' DESC NULLS LAST, c.payload->>'selection_type', c.fingerprint`,
  [source, provider.organization, provider.terms, term.replace(/[“”]/g, '"')]);
  return result.rows;
}

// Fetch one document at a time. Only short, whitelisted citations leave the worker.
async function matchDocument(db, source, candidate) {
  const row = (await db.query(`SELECT c.payload, a.responses, r.id AS run_id, d.page_count,
      (SELECT json_agg(json_build_object('page_number',page_number,'text_content',text_content)
        ORDER BY page_number) FROM ingested_pages WHERE run_id=r.id) AS pages
    FROM discovery_candidates c ${observed} ${prepared}
    WHERE c.source=$1 AND c.fingerprint=$2 AND a.id=$3 AND ${current}`,
  [source, candidate.fingerprint, candidate.attempt_id])).rows[0];
  if (!row || row.pages?.length !== row.page_count ||
      !documentEvidence(selectSource(source), row.payload, candidate.fingerprint, row.responses)) return null;
  const evidence = excerpts(source, row.payload, row.pages);
  if (!evidence.length) return null;
  return { source, fingerprint: candidate.fingerprint, attempt_id: candidate.attempt_id, run_id: row.run_id, evidence };
}

async function readDocuments(db, uid, id, limit, offset) {
  // Recheck the owner, latest successful observation, dismissal, editorial
  // history, run and PDF together. A withdrawn publication must not reappear.
  const result = await db.query(`WITH owned AS (
      SELECT id,state FROM interest_searches WHERE uid=$1 AND id=$2 AND ${expiration} > now()
    ), eligible AS (
      SELECT DISTINCT ON (d.sha256) c.source,c.fingerprint,c.payload,a.responses,a.finished_at AS observed_at,h.evidence
      FROM owned q JOIN interest_documents h ON h.search_id=q.id
      JOIN discovery_candidates c ON (c.source,c.fingerprint,c.last_observed_attempt_id)=
        (h.source,h.fingerprint,h.attempt_id)
      ${observed} ${prepared}
      WHERE q.state IN ('complete','partial') AND h.run_id=r.id AND ${current}
        AND NOT EXISTS (SELECT 1 FROM opportunities o WHERE o.source_id=d.id AND
          (o.status='published' OR EXISTS (SELECT 1 FROM editorial_events e
            WHERE e.opportunity_id=o.id AND e.to_status='published')))
      ORDER BY d.sha256, c.first_seen_at DESC, c.fingerprint
    )
    SELECT e.* FROM owned LEFT JOIN LATERAL (
      SELECT * FROM eligible ORDER BY payload->>'source_published_on' DESC NULLS LAST, payload->>'selection_type', fingerprint
      LIMIT $3 OFFSET $4
    ) e ON true
    ORDER BY e.payload->>'source_published_on' DESC NULLS LAST, e.payload->>'selection_type', e.fingerprint`,
  [uid, id, limit + 1, offset]);
  if (!result.rowCount) return null;
  const items = [];
  for (const row of result.rows) {
    if (!row.fingerprint) continue;
    const provider = providers.get(row.source);
    const match = provider && documentEvidence(selectSource(row.source), row.payload, row.fingerprint, row.responses);
    if (!match) throw new Error('SEARCH_EVIDENCE');
    const { url, sha256, evidence_page, notice_id, later_publication_at } = match.document;
    items.push({
      id: sha256, reviewStatus: 'unreviewed', title: row.payload.titulo, organization: provider.organization,
      notice: notice_id, source: { url, sha256, page: evidence_page }, evidence: row.evidence,
      observedAt: row.observed_at, publishedOn: match.document.source_published_on,
      originUrl: match.responses.at(-2).url,
      laterPublication: Boolean(later_publication_at)
    });
  }
  return pageResult(items, limit, offset);
}

module.exports = { expiration, providers, candidates, matchDocument, readDocuments };
