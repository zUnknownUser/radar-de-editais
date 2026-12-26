'use strict';
const { requireMatch, text } = require('./html');

const MONTHS = 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');

function validDay(day) {
  requireMatch(Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day));
  return day;
}

function issueDay(label) {
  const match = /^(\d{1,2}) de ([a-z]+) de (20\d\d)$/.exec(label);
  requireMatch(match);
  const month = MONTHS.indexOf(match[2]) + 1;
  return validDay(match[3] + '-' + String(month).padStart(2, '0') + '-' + match[1].padStart(2, '0'));
}

function publicationDay(time) {
  const timestamp = time.attrs.datetime;
  requireMatch(typeof timestamp === 'string' &&
    /^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?-03:00$/.test(timestamp));
  const day = validDay(timestamp.slice(0, 10));
  const visible = text(time);
  requireMatch(/^\d\d\/\d\d\/20\d\d(?:,? |$)/.test(visible) && visible.slice(0, 10) === day.split('-').reverse().join('/'));
  return day;
}

module.exports = { issueDay, publicationDay, validDay };
