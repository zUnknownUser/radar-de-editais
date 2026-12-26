'use strict';
const https = require('node:https');
const dns = require('node:dns/promises');
const { isUtf8 } = require('node:buffer');
const { sourceUrl, publicV4 } = require('../ingestion/fetch');
const { MAX_BYTES: PDF_BYTES } = require('../ingestion/archive');
const { OLIMPIA_ENDPOINT, IGUAPE_BASE } = require('./endpoints');
const { allowedResource } = require('./official/urls');
const { SourceUnavailable } = require('./retry-after');
const TIMEOUT_MS = 30000;
const JSON_RESPONSE = { accept: 'application/json', maxBytes: 2 * 1024 * 1024 };
const RESOURCES = new Map([
  ['robots', { accept: 'text/plain', maxBytes: 512 * 1024 }],
  ['html', { accept: 'text/html', maxBytes: 2 * 1024 * 1024 }],
  ['pdf', { accept: 'application/pdf', maxBytes: PDF_BYTES }]
]);

function approvedUrl(endpoint) {
  if (typeof endpoint !== 'string') throw new Error('DISCOVERY_CONFIG');
  let fixed = OLIMPIA_ENDPOINT;
  if (endpoint !== fixed) {
    const year = Number(endpoint.slice(IGUAPE_BASE.length));
    if (!Number.isInteger(year) || year < 1900 || year > 2100 || endpoint !== IGUAPE_BASE + year) {
      throw new Error('DISCOVERY_CONFIG');
    }
    fixed = IGUAPE_BASE;
  }
  const url = sourceUrl(endpoint, new URL(fixed).hostname);
  if (url.href !== endpoint) throw new Error('DISCOVERY_CONFIG');
  return url;
}

function requestOptions(hostname, ip, accept) {
  return {
    agent: false, family: 4, autoSelectFamily: false,
    servername: hostname, rejectUnauthorized: true,
    lookup: (_host, _options, callback) => callback(null, ip, 4),
    headers: { Accept: accept, 'Accept-Encoding': 'identity', 'User-Agent': 'RadarDeEditais/1.0' }
  };
}

function acceptedType(type, spec) {
  // Preserve the municipal JSON adapters' existing policy.
  if (spec === JSON_RESPONSE) return true;
  if (typeof type !== 'string') return false;
  const [mime, ...params] = type.toLowerCase().split(';').map(part => part.trim());
  if (mime !== spec.accept) return false;
  if (!params.length) return true;
  return mime !== 'application/pdf' && params.length === 1 && /^charset\s*=\s*(?:utf-8|"utf-8")$/.test(params[0]);
}

function pdfEnvelope(bytes) {
  // Binary-safe framing checks only. The parser and editorial review must still check the contents.
  return /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.toString('latin1', 0, 10)) &&
    /[\r\n]%%EOF[ \t\r\n]*$/.test(bytes.subarray(-1024).toString('latin1'));
}

function readResponse(res, spec, finish) {
  const invalid = () => finish(new Error('DISCOVERY_RESPONSE'));
  const interrupted = () => finish(new Error('DISCOVERY_NETWORK'));
  const encoding = res.headers['content-encoding'];
  const transfer = res.headers['transfer-encoding'];
  const length = res.headers['content-length'];
  if (spec.missingRobots && res.statusCode === 404) {
    finish(null, null);
    res.destroy();
    return;
  }
  if (res.statusCode !== 200) return finish(new SourceUnavailable(res.statusCode, res.headers['retry-after']));
  if ((spec !== JSON_RESPONSE && (res.headersDistinct?.['content-type']?.length > 1 ||
      res.headers['content-range'] !== undefined)) ||
      !acceptedType(res.headers['content-type'], spec) ||
      (encoding !== undefined && !/^identity$/i.test(encoding)) ||
      (transfer !== undefined && (!/^chunked$/i.test(transfer) || length !== undefined)) ||
      (length !== undefined && (!/^\d+$/.test(length) || Number(length) > spec.maxBytes))) return invalid();

  const bytes = Buffer.alloc(length === undefined ? spec.maxBytes : Number(length));
  let size = 0;
  function onData(chunk) {
    if (!Buffer.isBuffer(chunk)) return invalid();
    if (size + chunk.length > spec.maxBytes) return finish(new Error('DISCOVERY_SIZE'));
    if (size + chunk.length > bytes.length) return invalid();
    size += chunk.copy(bytes, size);
  }
  function onEnd() {
    if (res.complete !== true) return interrupted();
    if (!size || (length !== undefined && size !== bytes.length)) return invalid();
    const body = bytes.subarray(0, size);
    if (spec.accept === 'application/pdf' ? !pdfEnvelope(body) : !isUtf8(body)) return invalid();
    // A chunked PDF may be far smaller than its allocation. Keep only the
    // received bytes while an optional archive waits for the rest of the batch.
    finish(null, size === bytes.length ? body : Buffer.from(body));
  }
  res.on('aborted', interrupted);
  res.on('close', interrupted);
  res.on('data', onData);
  res.on('end', onEnd);
  return () => {
    res.off('aborted', interrupted);
    res.off('close', interrupted);
    res.off('data', onData);
    res.off('end', onEnd);
  };
}

function requestBytes(url, spec, get, resolve4, signal) {
  const resolver = resolve4 ? null : new dns.Resolver();
  return new Promise((resolve, reject) => {
    let req, response, detachResponse, finished = false;
    const finish = (err, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      req?.off('close', closed);
      detachResponse?.();
      if (!err) return resolve(value);
      response?.destroy();
      req?.destroy();
      reject(err);
    };
    const cancel = code => {
      finish(new Error(code));
      if (!req) resolver?.cancel();
    };
    const abort = () => cancel('DISCOVERY_ABORTED');
    const timer = setTimeout(() => cancel('DISCOVERY_TIMEOUT'), TIMEOUT_MS);
    const failed = () => finish(new Error('DISCOVERY_NETWORK'));
    const closed = () => { if (!response) failed(); };
    signal?.addEventListener('abort', abort, { once: true });
    async function start() {
      const ips = await (resolve4 ? resolve4(url.hostname) : resolver.resolve4(url.hostname));
      if (finished) return;
      if (!Array.isArray(ips) || !ips.length) return failed();
      for (const ip of ips) if (!publicV4(ip)) return failed();
      req = get(url, requestOptions(url.hostname, ips[0], spec.accept), res => {
        res.on('error', failed);
        if (finished) return res.destroy();
        response = res;
        detachResponse = readResponse(res, spec, finish);
      });
      // A destroyed request or response can still emit a late socket error.
      req.on('error', failed);
      if (finished) req.destroy();
      else req.on('close', closed);
    }
    start().catch(failed);
  });
}

async function fetchBody(endpoint, get = https.get, resolve4, signal) {
  if (signal?.aborted) throw new Error('DISCOVERY_ABORTED');
  const bytes = await requestBytes(approvedUrl(endpoint), JSON_RESPONSE, get, resolve4, signal);
  // isUtf8 already rejected malformed input. Preserve any leading BOM for hashing.
  return bytes.toString('utf8');
}

async function fetchResource(endpoint, kind, { signal, get = https.get, resolve4, remaining } = {}) {
  if (signal?.aborted) throw new Error('DISCOVERY_ABORTED');
  const spec = RESOURCES.get(kind);
  if (!spec || typeof endpoint !== 'string' || !URL.canParse(endpoint) || allowedResource(endpoint, kind) !== true)
    throw new Error('DISCOVERY_CONFIG');
  const url = sourceUrl(endpoint, new URL(endpoint).hostname);
  if (url.href !== endpoint || /[?#]/.test(endpoint)) throw new Error('DISCOVERY_CONFIG');
  // RFC 9309 §2.3.1.3. Only this individually reviewed host may use a
  // missing robots file. Never parse its 404 page as a set of directives.
  const missingRobots = kind === 'robots' && endpoint === 'https://concursos.ufopa.edu.br/robots.txt';
  if (remaining !== undefined && (!Number.isSafeInteger(remaining) || remaining <= 0)) throw new Error('DISCOVERY_SIZE');
  const maxBytes = Math.min(spec.maxBytes, remaining ?? spec.maxBytes);
  return requestBytes(url, { ...spec, maxBytes, missingRobots }, get, resolve4, signal);
}

module.exports = { fetchBody, fetchResource };

