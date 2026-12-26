'use strict';

// A literal, category-specific amount only from an unambiguous UFC notice.
function ufcDetails(payload, pages) {
  if (payload.later_publication_at || !/^[1-9]\d{0,3}\/20\d{2}$/.test(payload.notice_id)) return [];
  const cover = pages[0].text_content.normalize('NFC').replace(/\s+/g, ' ');
  if (!require("./ufc").roleExcerpt(payload, cover)) return [];
  const start = cover.indexOf('COORDENA\u00c7\u00c3O SETOR DE ESTUDO VAGAS* CATEGORIA PRAZO M\u00c1XIMO DO CONTRATO');
  const end = cover.indexOf('DA INSCRI\u00c7\u00c3O', start);
  if (start < 0 || end < 0) return [];
  const table = cover.slice(start, end);
  const row = table.match(/\b(01\s+\(AC\)\s+Jovem Doutor\s+\d+\s+meses)\b/);
  if ((table.match(/\b\d+\.\d+\.\d+\./g) || []).length !== 1 ||
      !row) return [];
  const found = [];
  const periods = [];
  for (const { page_number, text_content } of pages.slice(1)) {
    const page = text_content.normalize('NFC').replace(/\s+/g, ' ');
    const footer = new RegExp(`Edital ${payload.notice_id} \\(\\d+\\)\\s+SEI\\s+[\\d./-]+\\s*/\\s*pg\\.\\s*${page_number}\\s*$`);
    if (!footer.test(page)) continue;
    const registrations = [...page.matchAll(/QUADRO ANEXO SISTEMATIZA PER\u00cdODO DAS INSCRI\u00c7\u00d5ES SETOR DE ESTUDO PER\u00cdODO DE INSCRI\u00c7\u00c3O ([\p{L}][\p{L}\s/-]{0,99}?) ((?:0?[1-9]|[12]\d|3[01])(?:,\s*(?:0?[1-9]|[12]\d|3[01]))*(?:\s+e\s+(?:0?[1-9]|[12]\d|3[01]))?\s+de\s+(?:janeiro|fevereiro|mar\u00e7o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+20\d{2}) E-MAIL para Inscri\u00e7\u00e3o e informa\u00e7\u00f5es:/gu)];
    for (const m of registrations) {
      const sector = m[1].trim();
      const beforeRow = table.slice(0, table.indexOf(row[1])).trim();
      const value = `${sector} ${m[2]}`;
      const sectorStart = beforeRow.length - sector.length;
      if (sectorStart > 0 && /\s/.test(beforeRow[sectorStart - 1]) && beforeRow.endsWith(sector) && value.length <= 200) periods.push({ label: 'Inscri\u00e7\u00f5es (per\u00edodo no edital)', value, page: page_number });
    }
    const matches = [...page.matchAll(/15\. A remunera\u00e7\u00e3o do candidato, nos termos do artigo 2\u00ba da Resolu\u00e7\u00e3o n\u00ba 06\/2024\/CEPE e da Lei n\u00ba 13\.325\/2016, ser\u00e1 de:\s*a\)\s+(Jovem Doutor - R\$ [1-9]\d{0,2}(?:\.\d{3})*,\d{2}\s+\([^)]+\))\./g)];
    for (const match of matches) {
      if (match[1].length <= 200) found.push({ label: 'Remunera\u00e7\u00e3o (Jovem Doutor)', value: match[1], page: page_number });
    }
  }
  return [{ label: 'Vagas, categoria e prazo m\u00e1ximo de contrato', value: row[1], page: 1 }, ...(found.length === 1 ? found : []), ...(periods.length === 1 ? periods : [])];
}

module.exports = { ufcDetails };

