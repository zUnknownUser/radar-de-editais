'use strict';

// A bounded reader for reviewed templates. No browser, dynamic DOM,
// resource loading or decoding of URLs. Changes to critical markup fail closed.
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW = new Set('script style textarea title noscript iframe'.split(' '));

function requireMatch(condition) {
  if (!condition) throw new Error('DISCOVERY_LINK');
}

function one(nodes) {
  requireMatch(nodes.length === 1 && nodes[0].closed);
  return nodes[0];
}

function parse(html) {
  requireMatch(!/[\0\ufffd]/.test(html));
  const root = { children: [] };
  const stack = [root];
  const tag = /<(\/?)([a-z][a-z0-9:-]*)/iy;
  const attr = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/y;
  const end = /\s*\/?>/y;
  let i = 0, count = 0;
  while (i < html.length) {
    const parent = stack.at(-1);
    const next = html.indexOf('<', i);
    if (next !== i) parent.children.push(html.slice(i, next < 0 ? html.length : next));
    if (next < 0) break;
    if (html.startsWith('<!--', next)) {
      i = html.indexOf('-->', next + 4) + 3;
      requireMatch(i >= 3);
      continue;
    }
    if (html.startsWith('<!', next)) {
      i = html.indexOf('>', next + 2) + 1;
      requireMatch(i > 0);
      continue;
    }
    tag.lastIndex = next;
    const token = tag.exec(html);
    requireMatch(token && ++count <= 50000);
    const name = token[2].toLowerCase();
    const attrs = Object.create(null);
    i = tag.lastIndex;
    for (;;) {
      end.lastIndex = i;
      if (end.test(html)) break;
      attr.lastIndex = i;
      const pair = attr.exec(html);
      requireMatch(pair && !token[1]);
      const key = pair[1].toLowerCase();
      requireMatch(!Object.hasOwn(attrs, key));
      attrs[key] = pair[2] ?? pair[3] ?? pair[4] ?? '';
      i = attr.lastIndex;
    }
    i = end.lastIndex;
    if (token[1]) {
      const open = stack.findLastIndex(item => item.name === name);
      if (open > 0) {
        stack[open].closed = open === stack.length - 1;
        stack.length = open;
      }
    } else if (RAW.has(name)) {
      const closing = new RegExp('</' + name + '\\s*>', 'ig');
      closing.lastIndex = i;
      requireMatch(closing.test(html));
      i = closing.lastIndex;
    } else {
      const node = { name, attrs, parent, children: [], closed: VOID.has(name) };
      parent.children.push(node);
      if (!node.closed) stack.push(node);
      requireMatch(stack.length <= 96);
    }
  }
  return root;
}

function ignored(item) {
  return item.name === 'template' || Object.hasOwn(item.attrs, 'hidden') || item.attrs['aria-hidden'] === 'true';
}

function find(node, tag, filter = () => true) {
  const results = [];
  function visit(item) {
    if (typeof item === 'string' || ignored(item)) return;
    if (item.name === tag && filter(item)) results.push(item);
    item.children.forEach(visit);
  }
  node.children.forEach(visit);
  return results;
}

function text(node) {
  const parts = [];
  function visit(item) {
    if (typeof item === 'string') parts.push(item);
    else if (!ignored(item)) item.children.forEach(visit);
  }
  visit(node);
  return parts.join(' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

module.exports = { parse, find, one, text, fold, requireMatch };
