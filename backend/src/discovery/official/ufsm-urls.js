'use strict';

const UFSM_INDEX = 'https://www.ufsm.br/pro-reitorias/progep/category/noticias';
const NEWS = /^https:\/\/www\.ufsm\.br\/pro-reitorias\/progep\/(20\d\d)\/(\d\d)\/(\d\d)\/abertura-de-edital-de-concurso-publico-para-docentes-do-magisterio-superior-na-ufsm-(\d{1,3})-vagas?(?:-\d{1,5})?$/;
const DETAIL = /^https:\/\/www\.ufsm\.br\/pro-reitorias\/progep\/editais\/(\d{1,5})-(20\d\d)$/;
const PDF = /^https:\/\/www\.ufsm\.br\/app\/uploads\/sites\/341\/(20\d\d)\/(?:0[1-9]|1[0-2])\/Edital-(?:de-Abertura-)?N\.-(\d{1,5})\.(20\d\d)-DOU-(?:de-)?(\d\d)\.(\d\d)\.(20\d\d)-s\.-?3-p\.-?\d{1,4}-a-\d{1,4}\.pdf$/;

function ufsmResource(url, kind) {
  if (kind === 'robots') return url === 'https://www.ufsm.br/robots.txt';
  if (kind === 'html') return url === UFSM_INDEX || NEWS.test(url) || DETAIL.test(url);
  return kind === 'pdf' && PDF.test(url);
}

function linked({ announcement_url, detail_url, pdf_url, notice_id, source_published_on, gazette_day, vacancies }) {
  const news = NEWS.exec(announcement_url);
  const detail = DETAIL.exec(detail_url);
  const file = PDF.exec(pdf_url);
  return Boolean(news && detail && file && news.slice(1, 4).join('-') === source_published_on &&
    +news[4] === vacancies && detail[1] + '/' + detail[2] === notice_id &&
    file[1] === detail[2] && file[2] === detail[1] && file[3] === detail[2] &&
    file.slice(4).reverse().join('-') === gazette_day && gazette_day <= source_published_on);
}

module.exports = { UFSM_INDEX, ufsmResource, linked, NEWS, DETAIL, PDF };
