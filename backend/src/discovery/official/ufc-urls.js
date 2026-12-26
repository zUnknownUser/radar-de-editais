'use strict';

const ORIGIN = 'https://progep.ufc.br';
const UFC_INDEX = ORIGIN + '/pt/category/editais/editais-de-selecao-para-professor-substituto-e-visitante/';
const DETAIL = /^\/pt\/edital-no-([1-9]\d{0,4})-(20\d\d)\/$/;
const FILE = /^\/wp-content\/uploads\/(20\d\d)\/(0[1-9]|1[0-2])\/sei-[1-9]\d{0,11}-edital-([1-9]\d{0,4})-\1(?:-[1-9]\d{0,2})?\.pdf$/;

function ufcResource(url, kind) {
  if (typeof url !== 'string' || !url.startsWith(ORIGIN) || url.length > 256 || /[\s\\?#%]/.test(url)) return false;
  const path = url.slice(ORIGIN.length);
  if (kind === 'robots') return path === '/robots.txt';
  if (kind === 'html') return url === UFC_INDEX || DETAIL.test(path);
  return kind === 'pdf' && FILE.test(path);
}

function matchesDetail(url, id) {
  if (!ufcResource(url, 'html') || url === UFC_INDEX) return false;
  const [, number, year] = DETAIL.exec(url.slice(ORIGIN.length));
  return id === number + '/' + year;
}

function matchesFile(url, id, published) {
  if (!ufcResource(url, 'pdf') || typeof published !== 'string') return false;
  const [, year, month, number] = FILE.exec(url.slice(ORIGIN.length));
  return id === number + '/' + year && published.startsWith(year + '-' + month + '-');
}

module.exports = { UFC_INDEX, ufcResource, matchesDetail, matchesFile };
