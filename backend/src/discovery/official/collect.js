'use strict';
const { createHash } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { isAbsolute } = require('node:path');
const { lstat } = require('node:fs/promises');
const { archivePdf } = require('../../ingestion/archive');
const { fetchResource } = require('../fetch-body');
const { collectRecords } = require('../municipal-records');
const { UFOPA_INDEX, allowedResource } = require('./urls');
const { assertAllowed } = require('./robots');
const { readCover } = require('./pdf-cover');

const MIN_DELAY_MS = 10000;
const MAX_BATCH_MS = 15 * 60 * 1000;
const MAX_BATCH_BYTES = 64 * 1024 * 1024;

function receipt(url, kind, bytes) {
  if (bytes === null) return { url, kind, http_status: 404 };
  return { url, kind, http_status: 200, bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function checkArchive(directory) {
  if (directory === undefined) return;
  if (!isAbsolute(directory) || !(await lstat(directory)).isDirectory()) throw new Error('DISCOVERY_CONFIG');
}

// Each registered source has a dedicated host and lock. No redirects, arbitrary
// URL inputs, concurrent requests or silent partial batches.
function documentCollector(endpoint, discover) {
  const origin = new URL(endpoint).origin;
  return async function fetchSnapshot({ signal, request = fetchResource, delay = sleep, onResource,
    archive, extract = readCover } = {}) {
    const deadline = AbortSignal.timeout(MAX_BATCH_MS);
    const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let total = 0;
    async function fetch(url, kind) {
      active.throwIfAborted();
      if (!allowedResource(url, kind) || new URL(url).origin !== origin) throw new Error('DISCOVERY_LINK');
      const bytes = await request(url, kind, { signal: active, remaining: MAX_BATCH_BYTES - total });
      if (bytes === null && !(endpoint === UFOPA_INDEX && kind === 'robots')) throw new Error('DISCOVERY_ROBOTS');
      total += bytes?.length ?? 0;
      if (total > MAX_BATCH_BYTES) throw new Error('DISCOVERY_SIZE');
      const evidence = receipt(url, kind, bytes);
      onResource?.(evidence);
      return { bytes, evidence };
    }
    try {
      await checkArchive(archive);
      const robots = await fetch(origin + '/robots.txt', 'robots');
      async function next(url, kind) {
        const wait = robots.bytes === null ? 0 : assertAllowed(robots.bytes.toString('utf8'), url);
        if (wait >= MAX_BATCH_MS) throw new Error('DISCOVERY_ROBOTS');
        await delay(Math.max(MIN_DELAY_MS, wait), undefined, { signal: active });
        return fetch(url, kind);
      }

      let index;
      const links = await discover(async url => {
        const { bytes, evidence } = await next(url, 'html');
        if (url === endpoint) index = evidence;
        return bytes.toString('utf8');
      }, counts => Object.assign(index, counts));
      const records = [];
      const copies = [];
      for (const { fields, verify } of links) {
        const { bytes, evidence } = await next(fields.pdf_url, 'pdf');
        if (fields.detail_url) {
          evidence.detail_url = fields.detail_url;
          if (fields.announcement_url) evidence.announcement_url = fields.announcement_url;
        }
        const confirmed = verify(await extract(bytes, active));
        // Only a known semantic mismatch may skip one document. Transport,
        // size, parsing and policy errors still invalidate the whole attempt.
        if (confirmed === null) {
          index.rejected_covers = (index.rejected_covers || 0) + 1;
          continue;
        }
        records.push({ ...fields, ...confirmed, pdf_sha256: evidence.sha256, pdf_bytes: evidence.bytes,
          evidence_page: 1, match_version: 1 });
        if (archive) copies.push(bytes);
      }
      const rows = collectRecords(records);
      for (const bytes of copies) {
        active.throwIfAborted();
        await archivePdf(archive, bytes);
      }
      active.throwIfAborted();
      return rows;
    } catch (error) {
      if (deadline.aborted) throw new Error('DISCOVERY_TIMEOUT');
      throw error;
    }
  };
}

module.exports = { documentCollector };
