'use strict';

const HOST = 'https://jaguariaiva.pr.gov.br';
const INDEX = HOST + '/concursos/';
const DETAIL = /^\/edital-de-abertura-processo-seletivo-simplificado-n-(\d{1,4})-(20\d\d)\/$/;
const FILE = /^\/wp-content\/uploads\/(20\d\d)\/(0[1-9]|1[0-2])\/\1-(\d{1,4})-Edital-de-Abertura-das-Inscricoes\.pdf$/;

function allowed(url, kind) {
  if (typeof url !== 'string' || !url.startsWith(HOST) || /[\s%\\?#]/.test(url)) return false;
  const path = url.slice(HOST.length);
  if (kind === 'robots') return path === '/robots.txt';
  if (kind === 'html') return url === INDEX || DETAIL.test(path);
  return kind === 'pdf' && FILE.test(path);
}

function detailMatches(url, id) {
  if (!allowed(url, 'html') || url === INDEX) return false;
  const [, number, year] = DETAIL.exec(url.slice(HOST.length));
  return +number > 0 && id === number + '/' + year;
}

function linked({ detail_url, pdf_url, notice_id, source_published_on }) {
  if (!detailMatches(detail_url, notice_id) || !allowed(pdf_url, 'pdf')) return false;
  const [, year, month, number] = FILE.exec(pdf_url.slice(HOST.length));
  return notice_id === number + '/' + year && typeof source_published_on === 'string' &&
    source_published_on.startsWith(year + '-' + month + '-');
}

module.exports = { INDEX, allowed, linked, detailMatches };
