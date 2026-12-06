// MICHAELREFLECTS-POST-ENGAGEMENT-01: "Linked from" on posts and notes.
//
//   node tools/backlinks.mjs <path to zola>
//
// Runs in the Pages build, right after the baseline build. It reads the built posts and notes in
// public/ (so drafts and utility pages are never sources or targets), finds the links between
// them, writes data/backlinks.json (generated, never committed) and builds the site once more so
// themes/ergo/templates/partials/linked-from.html can show them.
//
// "Linked from" is an extra. If anything here goes wrong, the site is built without it, so a
// Blog Poster push is never blocked by this step.
//
// data/backlinks.json: { "/blog/target/": [{ path, label, sentence, date }] }, newest source first.
//   label     the source's title; for an untitled source, the sentence that holds the link
//   sentence  the sentence that holds the link ("" when it already is the label)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { commentEnd, decodeEntities, readTag } from './csp-inline-inventory.mjs';

export const DATA_FILE = 'data/backlinks.json';
export const SITE_HOSTS = new Set(['michaelreflects.com', 'www.michaelreflects.com']);
const MAX_SENTENCE = 280;

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption',
  'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'iframe', 'li', 'ol', 'p', 'pre', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul', 'video']);
// Named references decodeEntities() leaves alone (it only knows the ones that matter to the CSP gate).
const TYPOGRAPHY = { hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', copy: '©', reg: '®',
  trade: '™', deg: '°', eacute: 'é', egrave: 'è', ntilde: 'ñ', ouml: 'ö', uuml: 'ü', auml: 'ä', ccedil: 'ç', bull: '•',
  middot: '·', laquo: '«', raquo: '»', frac12: '½', times: '×', euro: '€', pound: '£', cent: '¢', sect: '§' };

const decodeText = (text) => decodeEntities(text.replace(/&([a-z]+[0-9]*);/g, (whole, name) => (Object.hasOwn(TYPOGRAPHY, name) ? TYPOGRAPHY[name] : whole)));
const attr = (tag, name) => tag.attrs.find((a) => a.name === name)?.value;
const hasClass = (tag, name) => (attr(tag, 'class') ?? '').split(/\s+/).includes(name);

// The tags and text of an HTML document, in order. Comments and the contents of <script>,
// <style>, <textarea> and <title> are skipped.
export function* tokens(html) {
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { yield { type: 'text', text: decodeText(html.slice(i)) }; return; }
    if (lt > i) yield { type: 'text', text: decodeText(html.slice(i, lt)) };
    if (html.startsWith('<!--', lt)) { i = commentEnd(html, lt); continue; }
    if (/^<\/[a-z]/i.test(html.slice(lt, lt + 3))) {
      const tag = readTag(html, lt + 1);
      yield { type: 'end', name: tag.name };
      i = tag.end;
    } else if (/^<[a-z]/i.test(html.slice(lt, lt + 2))) {
      const tag = readTag(html, lt);
      yield { type: 'start', name: tag.name, tag };
      i = tag.end;
      if (RAW_TEXT.has(tag.name)) {
        const close = html.slice(i).search(new RegExp(`</${tag.name}[\\s/>]`, 'i'));
        i = close === -1 ? html.length : i + close;
      }
    } else if (/^<[!?]/.test(html.slice(lt, lt + 2))) {
      const gt = html.indexOf('>', lt);
      i = gt === -1 ? html.length : gt + 1;
    } else {
      yield { type: 'text', text: '<' };
      i = lt + 1;
    }
  }
}

const ABBREVIATION = /(?:^|[\s(“"])(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No|Gen|Sen|Rep|Gov|Prof|[A-Z]|U\.S)\.\s*$/;
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

// The sentence (or sentences, when the link text itself holds a full stop) around text[start, end).
export function sentenceAround(text, start, end) {
  const spans = [];
  for (const { segment, index } of segmenter.segment(text)) {
    const last = spans.at(-1);
    if (last && ABBREVIATION.test(text.slice(last.from, last.to))) last.to = index + segment.length;
    else spans.push({ from: index, to: index + segment.length });
  }
  const hit = spans.filter((s) => s.from < Math.max(end, start + 1) && s.to > start);
  if (!hit.length) return '';
  let from = hit[0].from;
  let to = hit.at(-1).to;
  let before = '';
  let after = '';
  if (to - from > MAX_SENTENCE) {
    // Keep the part around the link, cut at spaces.
    const room = Math.max(0, MAX_SENTENCE - (end - start));
    const left = Math.max(from, start - Math.floor(room / 2));
    const right = Math.min(to, left + MAX_SENTENCE);
    if (left > from) { const sp = text.indexOf(' ', left); from = sp !== -1 && sp < start ? sp : start; before = '…'; }
    if (right < to) { const sp = text.lastIndexOf(' ', right); to = sp > from ? sp : right; after = '…'; }
  }
  return before + text.slice(from, to).replace(/\s+/g, ' ').trim() + after;
}

// One built page, or null when it is not a post or note. `title` is '' for an untitled one.
export function readPost(html) {
  if (!html.includes('data-post-url=')) return null;
  let inArticle = false;
  let inContent = false;
  let date = '';
  let text = '';
  let open = null;
  let found = [];
  let skip = null;
  const links = [];
  const flush = () => {
    if (open) { open.end = text.length; found.push(open); open = null; }
    for (const l of found) links.push({ href: l.href, sentence: sentenceAround(text, l.start, l.end) });
    found = [];
    text = '';
  };
  for (const t of tokens(html)) {
    if (!inArticle) {
      inArticle = t.type === 'start' && t.name === 'article' && hasClass(t.tag, 'h-entry');
      continue;
    }
    if (!inContent) {
      if (t.type !== 'start') continue;
      if (t.name === 'time' && hasClass(t.tag, 'dt-published')) date = attr(t.tag, 'datetime') ?? '';
      if (hasClass(t.tag, 'e-content')) inContent = true;
      const url = attr(t.tag, 'data-post-url');
      // The share controls follow the content; they carry the page's own title and address.
      if (url) return { url, title: (attr(t.tag, 'data-post-title') ?? '').trim(), date, links };
      continue;
    }
    // Old imported posts have unbalanced markup, so the content ends where the share cards start.
    if (t.type === 'start' && hasClass(t.tag, 'iw-post-cards')) { flush(); inContent = false; continue; }
    if (skip) { if (t.type === 'end' && t.name === skip) skip = null; continue; }
    if (t.type === 'text') { const s = t.text.replace(/\s+/g, ' '); text += /\s$/.test(text) || !text ? s.trimStart() : s; continue; }
    if (t.type === 'start' && t.name === 'sup' && (hasClass(t.tag, 'footnote-reference') || hasClass(t.tag, 'footnote-definition-label'))) { skip = 'sup'; continue; }
    if (t.name === 'br') { text = text.trimEnd() + (text ? '\n' : ''); continue; }
    if (t.name === 'a') {
      if (open) { open.end = text.length; found.push(open); open = null; }
      if (t.type === 'start' && attr(t.tag, 'href')) open = { href: attr(t.tag, 'href'), start: text.length, end: 0 };
      continue;
    }
    if (BLOCK.has(t.name)) {
      // A block inside a link (an old linked figure) keeps the link open across the break.
      const href = open && t.name !== 'p' ? open.href : null;
      const had = open && text.length > open.start;
      flush();
      if (href && !had) { links.pop(); open = { href, start: 0, end: 0 }; }
    }
  }
  return null;
}

const normalize = (pathname) => {
  let p = pathname;
  try { p = decodeURIComponent(p); } catch { /* keep as written */ }
  p = p.replace(/\/index\.html$/, '/').replace(/\/{2,}/g, '/');
  return p.endsWith('/') ? p : `${p}/`;
};

// The site path a link points at, or null when it leaves the site.
export function sitePath(href, base) {
  let url;
  try { url = new URL(href.trim(), base); } catch { return null; }
  return /^https?:$/.test(url.protocol) && SITE_HOSTS.has(url.hostname) ? normalize(url.pathname) : null;
}

// Exact local rules of a Cloudflare _redirects file: path -> path.
export function readRedirects(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const [from, to, status = '302'] = line.trim().split(/\s+/);
    if (!to || !from.startsWith('/') || /[*:]/.test(from) || !/^30[1278]$/.test(status)) continue;
    const target = sitePath(to, 'https://michaelreflects.com/');
    if (target && !map.has(normalize(from))) map.set(normalize(from), target);
  }
  return map;
}

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return htmlFiles(full);
    return e.name.endsWith('.html') ? [full] : [];
  });
}

export function collect(publicDir) {
  const posts = new Map();
  const moved = new Map();
  const redirects = path.join(publicDir, '_redirects');
  if (fs.existsSync(redirects)) for (const [k, v] of readRedirects(fs.readFileSync(redirects, 'utf8'))) moved.set(k, v);
  for (const file of htmlFiles(publicDir)) {
    const html = fs.readFileSync(file, 'utf8');
    const at = normalize('/' + path.relative(publicDir, file).split(path.sep).join('/'));
    const alias = html.match(/<script src="\/js\/alias-redirect\.js" data-target="([^"]+)"/);
    if (alias) { const to = sitePath(decodeEntities(alias[1]), 'https://michaelreflects.com/'); if (to) moved.set(at, to); continue; }
    const post = readPost(html);
    if (post) posts.set(at, post);
  }
  const resolve = (p) => {
    for (let hops = 0; hops < 5 && !posts.has(p) && moved.has(p); hops++) p = moved.get(p);
    return posts.has(p) ? p : null;
  };
  const result = new Map();
  for (const [from, post] of posts) {
    const best = new Map();
    for (const link of post.links) {
      const raw = sitePath(link.href, post.url);
      const to = raw && resolve(raw);
      if (!to || to === from) continue;
      // One entry per source; the first mention that has words around it wins.
      if (!best.get(to)) best.set(to, link.sentence);
    }
    for (const [to, sentence] of best) {
      const day = post.date.slice(0, 10);
      const label = post.title || sentence || `Untitled post from ${day}`;
      const entry = { path: from, label, sentence: sentence === label ? '' : sentence, date: post.date };
      result.set(to, [...(result.get(to) ?? []), entry]);
    }
  }
  const time = (e) => Date.parse(e.date) || 0;
  return Object.fromEntries([...result].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([to, entries]) => [to, entries.sort((a, b) => time(b) - time(a) || (a.path < b.path ? -1 : 1))]));
}

export function run(zola, { root = process.cwd(), out = 'public', build = (args) => spawnSync(zola, args, { cwd: root, stdio: 'inherit' }).status === 0, log = console } = {}) {
  const file = path.join(root, DATA_FILE);
  fs.rmSync(file, { force: true });
  let count = 0;
  try {
    const data = collect(path.join(root, out));
    count = Object.keys(data).length;
    if (!count) return { pages: 0 };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  } catch (error) {
    fs.rmSync(file, { force: true });
    log.error(`backlinks: skipped, the site is built without "Linked from": ${error.stack ?? error}`);
    return { pages: 0, skipped: true };
  }
  if (build(['build'])) return { pages: count };
  log.error('backlinks: the second build failed; building again without "Linked from"');
  fs.rmSync(file, { force: true });
  if (!build(['build'])) throw new Error('zola build failed without backlinks too');
  return { pages: 0, skipped: true };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const zola = process.argv[2];
  if (!zola) {
    console.error('usage: node tools/backlinks.mjs <path to zola>');
    process.exit(2);
  }
  try {
    const result = run(zola);
    console.log(`backlinks: ${result.pages} page(s) have a "Linked from" list${result.skipped ? ' (skipped, see above)' : ''}`);
  } catch (error) {
    console.error(`backlinks: ${error.message}`);
    process.exit(1);
  }
}
