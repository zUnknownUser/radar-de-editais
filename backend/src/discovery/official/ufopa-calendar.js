'use strict';
const { fold } = require('./html');
const { issueDay, validDay } = require('./dates');
const { roleExcerpt } = require('./ufopa');
const TITLE = 'processo seletivo simplificado para contratacao temporaria de professor substituto e profissional tecnico especializado em lingua de sinais';
const DOCUMENT_TITLE = 'processo seletivo simplificado para contratacao temporaria de professor substituto e profissional tecnico especializado em lingua de sinais';
function registration(payload, pages) {
  if (!payload || payload.selection_type !== 'temporary_selection' || payload.later_publication_at || typeof payload.titulo !== 'string' || ![TITLE, TITLE.replace("para contratacao temporaria de", "para")].includes(fold(payload.titulo))) return null;
  const id = /^([1-9]\d?)\/(20\d{2})$/.exec(payload.notice_id || '');
  if (!id || !Array.isArray(pages) || typeof pages[0]?.text_content !== 'string') return null;
  const cover = pages[0].text_content.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!roleExcerpt(payload, cover)) return null;
  const rows = [];
  for (const page of pages.slice(1)) {
    if (typeof page.text_content !== 'string') continue;
    const lines = page.text_content.normalize('NFC').split(/\r?\n/).map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
    if (fold(lines[0] || '') !== 'universidade federal do oeste do para') continue;
    const head = /^edital n\u00ba (\d{1,2})\/(20\d{2}), de (\d{1,2} de [a-z]+ de 20\d{2})$/.exec(fold(lines[1] || ''));
    if (!head || Number(head[1]) !== Number(id[1]) || head[2] !== id[2]) continue;
    try { if (issueDay(head[3]) !== payload.issued_on) continue; } catch { continue; }
    const marker = lines.findIndex(x => /^anexo i [-\u2013] cronograma do pss$/.test(fold(x)));
    if (marker < 3 || marker > 5 || fold(lines.slice(2, marker).join(' ')) !== DOCUMENT_TITLE) continue;
    for (const value of lines.slice(marker + 1)) if (/^periodo de inscricoes\b/.test(fold(value))) rows.push({ value, page: page.page_number });
  }
  if (rows.length !== 1) return null;
  const match = /^periodo de inscricoes (\d{2}\/\d{2}\/20\d{2}) a (\d{2}\/\d{2}\/20\d{2})$/.exec(fold(rows[0].value));
  if (!match) return null;
  try {
    const start = validDay(match[1].split('/').reverse().join('-'));
    const end = validDay(match[2].split('/').reverse().join('-'));
    if (start < payload.issued_on || end < start) return null;
  } catch { return null; }
  return { label: 'Inscri\u00e7\u00f5es no edital de abertura', ...rows[0] };
}
module.exports = { registration };
