'use strict';
const { collectRecords } = require('../municipal-records');
const { UFSM_INDEX, linked } = require('./ufsm-urls');
const { UFC_INDEX, matchesDetail, matchesFile } = require('./ufc-urls');
const jaguariaiva = require('./jaguariaiva-urls');
const { FEDERAL_INDEX, UFOPA_INDEX, ANNOUNCEMENT, VIEW, DOWNLOAD, allowedResource } = require('./urls');

const detailChecks = new Map([
  [UFSM_INDEX, linked],
  [UFC_INDEX, p => p.announcement_url === undefined && matchesDetail(p.detail_url, p.notice_id) &&
    matchesFile(p.pdf_url, p.notice_id, p.source_published_on)],
  [jaguariaiva.INDEX, p => p.announcement_url === undefined && jaguariaiva.linked(p)]
]);

function matches(receipt, kind, url) {
  return receipt?.kind === kind && receipt.url === url && receipt.http_status === 200 &&
    Number.isSafeInteger(receipt.bytes) && receipt.bytes > 0 && /^[0-9a-f]{64}$/.test(receipt.sha256);
}

// Only dedicated adapters may attach a document. Never promote fields from an
// arbitrary JSON row, or combine receipts from different attempts or cards.
function documentEvidence(selected, payload, fingerprint, responses) {
  if (!selected.documentSource || !Array.isArray(responses) || payload?.match_version !== 1 ||
      payload.evidence_page !== 1 || !allowedResource(payload.pdf_url, 'pdf') ||
      new URL(payload.pdf_url).origin !== new URL(selected.endpoint).origin) return null;
  try {
    if (collectRecords([payload])[0].fingerprint !== fingerprint) return null;
  } catch { return null; }

  const [robots, index, ...rest] = responses;
  const robotsUrl = new URL('/robots.txt', selected.endpoint).href;
  const absent = selected.endpoint === UFOPA_INDEX && robots?.url === robotsUrl &&
    robots.kind === 'robots' && robots.http_status === 404;
  if (!(absent || matches(robots, 'robots', robotsUrl)) || !matches(index, 'html', selected.endpoint)) return null;
  const chain = [robots, index];
  if (selected.endpoint === FEDERAL_INDEX) {
    const { announcement_url: url, viewer_url: viewer } = payload;
    if (!ANNOUNCEMENT.test(url) || viewer !== url + VIEW || payload.pdf_url !== url + DOWNLOAD ||
        !matches(rest[0], 'html', url) || !matches(rest[1], 'html', viewer) || rest.length !== 3) return null;
    chain.push(rest.shift(), rest.shift());
  }
  const copies = rest.filter(receipt => receipt?.url === payload.pdf_url);
  if (copies.length !== 1 || !matches(copies[0], 'pdf', payload.pdf_url) ||
      copies[0].sha256 !== payload.pdf_sha256 || copies[0].bytes !== payload.pdf_bytes) return null;
  const checkDetail = detailChecks.get(selected.endpoint);
  if (checkDetail) {
    const { detail_url, announcement_url } = payload;
    if (!checkDetail(payload)) return null;
    if (copies[0].detail_url !== detail_url || copies[0].announcement_url !== announcement_url) return null;
    let last = -1;
    for (const url of announcement_url ? [announcement_url, detail_url] : [detail_url]) {
      const found = rest.filter(r => r?.url === url);
      if (found.length !== 1 || !allowedResource(url, 'html') || !matches(found[0], 'html', url)) return null;
      const position = rest.indexOf(found[0]);
      if (position <= last || position >= rest.indexOf(copies[0])) return null;
      last = position;
      chain.push(found[0]);
    }
  }
  return {
    responses: [...chain, copies[0]],
    document: {
      url: payload.pdf_url, sha256: payload.pdf_sha256, bytes: payload.pdf_bytes, evidence_page: 1,
      notice_id: payload.notice_id, selection_type: payload.selection_type,
      issued_on: payload.issued_on, source_published_on: payload.source_published_on, later_publication_at: payload.later_publication_at ?? null
    }
  };
}

function describeDocument(evidence) {
  const document = evidence?.document ?? null;
  const signals = document ? [
    { field: 'selection_type', code: document.selection_type },
    { field: 'evidence_page', code: 'opening_clause' }
  ] : [{ field: 'last_collection', code: 'missing_evidence' }];
  if (document?.later_publication_at) signals.push({ field: 'later_publication_at', code: 'check_later_act' });
  return { document, classification: { version: 2, kind: document ? 'opening_hint' : 'uncertain', signals } };
}

module.exports = { documentEvidence, describeDocument };
