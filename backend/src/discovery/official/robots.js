'use strict';

const AGENT = 'radardeeditais';
const MAX_BYTES = 512 * 1024;

function denied() {
  throw new Error('DISCOVERY_ROBOTS');
}

// Canonicalize percent-encoded unreserved octets. These portals also serve
// Plone links with either literal or encoded @ characters in the download path.
function normalize(path) {
  if (/%(?![a-f\d]{2})/i.test(path)) denied();
  const encoded = path.replace(/[^\x00-\x7f]+/gu, chunk => encodeURIComponent(chunk));
  return encoded.replace(/%([a-f\d]{2})/gi, (match, hex) => {
    const char = String.fromCharCode(parseInt(hex, 16));
    return /[a-z\d._~@-]/i.test(char) ? char : match.toUpperCase();
  });
}

// Use literal chunks so untrusted patterns never become regular expressions.
function matches(path, pattern) {
  const exact = pattern.endsWith('$');
  const pieces = (exact ? pattern.slice(0, -1) : pattern).split('*');
  const prefix = pieces[0];
  if (!path.startsWith(prefix)) return false;
  if (pieces.length === 1) return !exact || path === prefix;
  let cursor = prefix.length;
  for (let i = 1; i < pieces.length; i++) {
    const part = pieces[i];
    if (exact && i === pieces.length - 1) {
      return path.endsWith(part) && cursor <= path.length - part.length;
    }
    const index = path.indexOf(part, cursor);
    if (index === -1) return false;
    cursor = index + part.length;
  }
  return true;
}

function parseGroups(text) {
  if (typeof text !== 'string' || !text.isWellFormed() || Buffer.byteLength(text) > MAX_BYTES ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(text)) denied();
  const groups = [];
  let current;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.split('#', 1)[0].trim();
    if (!line) continue;
    const separator = line.indexOf(':');
    if (separator < 1) denied();
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === 'sitemap') continue;
    if (key === 'user-agent') {
      if (!/^(?:\*|[a-z\d_-]+(?:\/[\d.]+)?)$/i.test(value)) denied();
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase().split('/', 1)[0]);
      continue;
    }
    if (!current) denied();
    if (key === 'crawl-delay') {
      if (!/^\d+(?:\.\d+)?$/.test(value)) denied();
      const delay = Math.ceil(Number(value) * 1000);
      // setTimeout wraps above a signed 32-bit delay.
      if (!Number.isSafeInteger(delay) || delay > 2147483647) denied();
      current.rules.push({ delay });
    } else if (key === 'allow' || key === 'disallow') {
      if (value && (!/^[/*]/.test(value) || /[\s<>\\]|\$(?!$)/.test(value))) denied();
      current.rules.push({ allow: key === 'allow', pattern: normalize(value) });
    } else {
      // An unknown restriction, HTML response or unsupported syntax needs review.
      denied();
    }
  }
  if (!groups.length || !current.rules.length) denied();
  return groups;
}

function assertAllowed(robotsText, absoluteUrl) {
  if (typeof absoluteUrl !== 'string' || absoluteUrl.length > 4096 || !URL.canParse(absoluteUrl)) denied();
  const url = new URL(absoluteUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.href !== absoluteUrl ||
      /[?#]/.test(absoluteUrl)) denied();
  const path = normalize(url.pathname);
  const groups = parseGroups(robotsText);
  const specific = groups.filter(group => group.agents.includes(AGENT));
  const applicable = specific.length ? specific : groups.filter(group => group.agents.includes('*'));
  let best = -1, allowed = true, delay = 0;
  for (const group of applicable) {
    for (const rule of group.rules) {
      if (rule.delay !== undefined) {
        delay = Math.max(delay, rule.delay);
      } else if (rule.pattern && matches(path, rule.pattern)) {
        const length = Buffer.byteLength(rule.pattern);
        if (length > best || (length === best && rule.allow)) {
          best = length;
          allowed = rule.allow;
        }
      }
    }
  }
  if (!allowed) denied();
  return delay;
}

module.exports = { assertAllowed };
