'use strict';
const https = require('node:https');
const dns = require('node:dns/promises');
const net = require('node:net');
const { MAX_BYTES } = require('./archive');
function sourceUrl(raw, allowedHost) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.search || u.port || !allowedHost || u.hostname !== allowedHost.toLowerCase() || net.isIP(u.hostname) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(u.hostname)) throw new Error('SOURCE_URL');
  return u;
}
function publicV4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}
async function fetchPdf(raw, allowedHost) {
  const url = sourceUrl(raw, allowedHost);
  let dnsTimer;
  const ips = await Promise.race([
    dns.resolve4(url.hostname),
    new Promise((_, reject) => { dnsTimer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), 10000); })
  ]).finally(() => clearTimeout(dnsTimer));
  if (!ips.length || ips.some(ip => !publicV4(ip))) throw new Error('SOURCE_ADDRESS');
  return await new Promise((resolve, reject) => {
    let finished = false, response;
    const finish = (err, data) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (err) { if (response) response.destroy(); req.destroy(); reject(err); }
      else resolve(data);
    };
    const req = https.get(url, {
      agent: false, family: 4, autoSelectFamily: false,
      lookup: (_host, _options, cb) => cb(null, ips[0], 4),
      headers: { 'Accept': 'application/pdf', 'Accept-Encoding': 'identity', 'User-Agent': 'RadarDeEditais/1.0' }
    }, res => {
      response = res;
      const len = res.headers['content-length'];
      const encoding = res.headers['content-encoding'];
      if (res.statusCode !== 200 || (encoding && encoding.toLowerCase() !== 'identity') || (len && (!/^\d+$/.test(len) || Number(len) > MAX_BYTES))) return finish(new Error('SOURCE_RESPONSE'));
      const chunks = []; let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) return finish(new Error('PDF_SIZE'));
        chunks.push(chunk);
      });
      res.on('aborted', () => finish(new Error('SOURCE_ABORTED')));
      res.on('error', err => finish(err));
      res.on('end', () => {
        const data = Buffer.concat(chunks);
        if (data.length < 5 || data.subarray(0, 5).toString('ascii') !== '%PDF-') return finish(new Error('NOT_PDF'));
        finish(null, data);
      });
    });
    const timer = setTimeout(() => finish(new Error('FETCH_TIMEOUT')), 30000);
    req.on('error', err => finish(err));
  });
}
module.exports = { sourceUrl, publicV4, fetchPdf };
