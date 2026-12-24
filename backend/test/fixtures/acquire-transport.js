'use strict';
// Test-only preloader. No real network; production entrypoint never imports this.
const dns = require('node:dns/promises');
const https = require('node:https');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
dns.resolve4 = async () => ['8.8.8.8'];
https.get = (url, options, callback) => {
  if (url.hostname !== 'example.org') throw new Error('UNEXPECTED_HOST');
  options.lookup(url.hostname, {}, (error, ip, family) => {
    if (error || ip !== '8.8.8.8' || family !== 4) throw new Error('NOT_PINNED');
  });
  const request = new EventEmitter();
  request.destroy = () => {};
  setImmediate(() => {
    const response = new PassThrough();
    response.statusCode = process.env.RADAR_TEST_STATUS === 'redirect' ? 302 : 200;
    response.headers = {};
    callback(response);
    if (!response.destroyed) response.end(fs.readFileSync(process.env.RADAR_TEST_PDF));
  });
  return request;
};
