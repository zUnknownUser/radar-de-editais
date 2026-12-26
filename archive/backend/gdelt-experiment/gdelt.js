'use strict';
const https = require('node:https');
const net = require('node:net');
const QUERY = '"concurso publico"';
const ENDPOINT = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
function searchUrl() {
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({ query: QUERY, mode: 'artlist', format: 'json', maxrecords: '100', timespan: '1week', sort: 'datedesc' });
  return url;
}
function candidateUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || net.isIP(url.hostname) || !url.hostname.includes('.') || /\.local(?:host)?$/i.test(url.hostname)) return null;
    url.hash = '';
    return url.href;
  } catch (_) { return null; }
}
function parseArticles(body) {
  let data;
  try { data = JSON.parse(body); } catch (_) { throw new Error('DISCOVERY_RESPONSE'); }
  if (!data || !Array.isArray(data.articles) || data.articles.length > 100) throw new Error('DISCOVERY_RESPONSE');
  const unique = new Map();
  for (const item of data.articles) {
    if (!item || typeof item.title !== 'string') continue;
    const url = candidateUrl(item.url);
    const title = item.title.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 500);
    if (!url || !title) continue;
    const seen = typeof item.seendate === 'string' && /^\d{8}T\d{6}Z$/.test(item.seendate) ? item.seendate : null;
    if (!unique.has(url)) unique.set(url, { url, title, seen });
  }
  return [...unique.values()];
}
function fetchArticles() {
  return new Promise((resolve, reject) => {
    let response, req, finished = false;
    const finish = (err, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (err) { if (response) response.destroy(); if (req) req.destroy(); reject(err); }
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('DISCOVERY_TIMEOUT')), 30000);
    req = https.get(searchUrl(), { headers: { Accept: 'application/json', 'Accept-Encoding': 'identity', 'User-Agent': 'RadarDeEditais/1.0' } }, res => {
      response = res;
      const encoding = res.headers['content-encoding'];
      const length = res.headers['content-length'];
      if (res.statusCode !== 200 || (encoding && encoding.toLowerCase() !== 'identity') || (length && (!/^\d+$/.test(length) || Number(length) > 1048576))) return finish(new Error('DISCOVERY_RESPONSE'));
      const chunks = [];
      let size = 0;
      res.on('data', chunk => { size += chunk.length; if (size > 1048576) finish(new Error('DISCOVERY_SIZE')); else chunks.push(chunk); });
      res.on('aborted', () => finish(new Error('DISCOVERY_ABORTED')));
      res.on('error', finish);
      res.on('end', () => { try { finish(null, parseArticles(Buffer.concat(chunks).toString('utf8'))); } catch (err) { finish(err); } });
    });
    req.on('error', finish);
  });
}
module.exports = { searchUrl, candidateUrl, parseArticles, fetchArticles };

