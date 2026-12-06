// JOURNAL-CSP-01 Phase 2b (plan v2 D3, v3 D5b): the build-time inventory of inline code.
//
//   node tools/csp-inline-inventory.mjs emit <public dir> <CSP_PHASE>
//       Pages build step; the phase is the one the header gate gets (tools/pages-build.sh). Writes the collector's data under <public>/__csp/:
//         routes.json  every canonical page path (the only values page_id may take);
//         pos/<key>.json  per page, where each inline script and handler sits (attribution);
//         meta.json    the shipped policies (and, in preview, the fixture policies) and the
//                      fixed host list for the "blocked" bucket.
//       Never fails the build because of new inline code (Blog Poster pushes posts).
//   node tools/csp-inline-inventory.mjs check <public dir> [inventory file]
//       Pages build step and npm test (Phase 3 step 6, plan section 2.4): fails if any built
//       page carries executable inline code (see gate() below), if the Phase 3 inventory
//       csp/phase3-inline-inventory.json is not empty, or if a production build contains the
//       preview fixtures. A failure fails the build, so Cloudflare keeps the current deployment.
//   node tools/csp-inline-inventory.mjs write <public dir> [inventory file]
//       Regenerates the committed inventory (review the diff).
//
// Identity (stable across posts):
//   template scripts   their data-csp-id attribute (templates tag every inline <script>);
//   content scripts    "content:" + the first 16 hex of the SHA-256 of the script text with LF line endings;
//   inline handlers    "handler:<element>.<attribute>:" + 12 hex of the value's SHA-256.
// JSON data blocks (application/json, application/ld+json, importmap) are not code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const HANDLER = /<([a-z][a-z0-9-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*?\s(on[a-z]+)\s*=\s*("([^"]*)"|'([^']*)')/gi;
const DATA_TYPE = /\btype\s*=\s*["']?(application\/(ld\+)?json|importmap)\b/i;

export const routeKey = (route) => sha(route).slice(0, 16);

export function pagePath(publicDir, file) {
  const rel = path.relative(publicDir, file).split(path.sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function lineCol(text, offset) {
  let line = 1;
  let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) {
    line++;
    last = i;
  }
  return { line, col: offset - last };
}

// Inline code on one page, in document order.
export function scanPage(html) {
  const items = [];
  for (const m of html.matchAll(SCRIPT)) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs) || DATA_TYPE.test(attrs)) continue;
    const tagged = attrs.match(/\bdata-csp-id\s*=\s*"([a-z0-9.-]+)"/i);
    // Zola's built-in redirect scripts use the platform's line endings.
    const id = tagged ? tagged[1] : `content:${sha(m[2].replace(/\r\n/g, '\n')).slice(0, 16)}`;
    const start = lineCol(html, m.index);
    const body = lineCol(html, m.index + m[0].indexOf('>') + 1);
    items.push({ id, kind: 'script', line: start.line, col: start.col, endLine: body.line });
  }
  for (const m of html.matchAll(HANDLER)) {
    const value = m[4] ?? m[5] ?? '';
    const at = lineCol(html, m.index);
    items.push({ id: `handler:${m[1].toLowerCase()}.${m[2].toLowerCase()}:${sha(value).slice(0, 12)}`, kind: 'handler', line: at.line, col: at.col, endLine: lineCol(html, m.index + m[0].length).line });
  }
  return items.sort((a, b) => a.line - b.line || a.col - b.col);
}

// ---------------------------------------------------------------------------------------------
// Phase 3 step 6 (plan section 2.4): the zero-inline gate. The rules match Blog Poster's
// services/publishers/zola_csp_guard.py and are held to the shared "html" cases in
// tests/fixtures/csp_inline_vectors.json (a byte-for-byte copy; the tests check its hash):
//   - any event-handler attribute (on[a-z]+), double-, single- or unquoted, any case;
//   - a javascript: URL in href, src, action, formaction, xlink:href or data, after entity
//     decoding and the whitespace a browser ignores; a srcdoc holding any of this code or a
//     javascript: URL; an SVG <animate>/<set> that rewrites href;
//   - an inline <script> (no src) of any type except application/json, application/ld+json, importmap.
// A small HTML tokenizer (no dependencies: the Pages build installs none) reads tags the way a
// browser does: attribute names end at whitespace, "/", ">" or "="; values may be unquoted; the
// contents of <script>, <style>, <textarea> and <title> are text; comments are skipped.
export const INERT_SCRIPT_TYPES = new Set(['application/json', 'application/ld+json', 'importmap']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'data']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
// Named references that can spell part of a javascript: URL, plus the common ones. Unknown names
// stay as written (they cannot produce letters, ":" or whitespace).
const NAMED = { amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'", colon: ':', Tab: '\t', NewLine: '\n', nbsp: ' ' };
const SPACE = /[\t\n\f\r ]/;

export function decodeEntities(text) {
  return text.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);?/g, (whole, ref) => {
    if (ref[0] !== '#') return Object.hasOwn(NAMED, ref) ? NAMED[ref] : whole;
    const code = /^#[xX]/.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '�';
  });
}

// True when a browser would run this (already entity-decoded) URL as script.
export function isExecutableUrl(value) {
  const cleaned = value.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');
  return cleaned.toLowerCase().startsWith('javascript:');
}

// One start tag from "<" at `start`: lower-cased name, attributes (entity-decoded values) and
// the offset after ">" (the end of the text when the tag is never closed).
export function readTag(html, start) {
  const n = html.length;
  let i = start + 1;
  const nameStart = i;
  while (i < n && !/[\t\n\f\r />]/.test(html[i])) i++;
  const name = html.slice(nameStart, i).toLowerCase();
  const attrs = [];
  while (i < n) {
    while (i < n && (SPACE.test(html[i]) || html[i] === '/')) i++;
    if (i >= n) break;
    if (html[i] === '>') return { name, attrs, end: i + 1 };
    const at = i;
    i++; // the first character belongs to the name, even "="
    while (i < n && !/[\t\n\f\r />=]/.test(html[i])) i++;
    const attrName = html.slice(at, i).toLowerCase();
    while (i < n && SPACE.test(html[i])) i++;
    let value = '';
    if (html[i] === '=') {
      i++;
      while (i < n && SPACE.test(html[i])) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        value = html.slice(i + 1, close === -1 ? n : close);
        i = close === -1 ? n : close + 1;
      } else {
        const from = i;
        while (i < n && !/[\t\n\f\r >]/.test(html[i])) i++;
        value = html.slice(from, i);
      }
    }
    attrs.push({ name: attrName, value: decodeEntities(value), offset: at });
  }
  return { name, attrs, end: n };
}

function tagProblems(tag) {
  const found = [];
  const first = new Map();
  for (const { name, value, offset } of tag.attrs) {
    if (!first.has(name)) first.set(name, value);
    if (/^on[a-z]+$/.test(name)) found.push([offset, `an ${name} handler on <${tag.name}>`]);
    else if (URL_ATTRIBUTES.has(name) && isExecutableUrl(value)) found.push([offset, `a javascript: URL in ${name} on <${tag.name}>`]);
    else if (name === 'srcdoc' && (value.toLowerCase().includes('javascript:') || inlineCodeProblems(value).length)) {
      found.push([offset, `executable code in srcdoc on <${tag.name}>`]);
    }
  }
  if ((tag.name === 'animate' || tag.name === 'set') && ['href', 'xlink:href'].includes((first.get('attributename') ?? '').trim().toLowerCase())) {
    found.push([null, `an SVG <${tag.name}> that rewrites href`]);
  }
  if (tag.name === 'script' && !first.has('src')) {
    const type = (first.get('type') ?? '').trim().toLowerCase();
    if (!INERT_SCRIPT_TYPES.has(type)) found.push([null, `an inline <script${type ? ` type="${type}"` : ''}>`]);
  }
  return found;
}

// Where a comment that opens at `lt` ends, as the HTML tokenizer ends it: "<!-->" and "<!--->" close
// at once (abrupt closing of an empty comment), otherwise the first "-->" or "--!>" closes it
// (comment end and comment end bang states), and an unclosed comment runs to the end of the file.
// https://html.spec.whatwg.org/multipage/parsing.html#comment-start-state
export function commentEnd(html, lt) {
  if (html.startsWith('<!-->', lt)) return lt + 5;
  if (html.startsWith('<!--->', lt)) return lt + 6;
  const candidates = [html.indexOf('-->', lt + 4), html.indexOf('--!>', lt + 4)].filter((at) => at !== -1);
  if (!candidates.length) return html.length;
  const at = Math.min(...candidates);
  return at + (html.startsWith('-->', at) ? 3 : 4);
}

// Inside <svg> or <math> (foreign content) the browser parses the content of <script>, <style>,
// <title> and <textarea> as markup; in HTML it is text. Where foreign content ends depends on
// tree-building rules (self-closing flags, breakout tags, integration points, unmatched end tags)
// that this scanner does not model. So it fails closed: from the first <svg or <math start tag
// on, every such element is read BOTH ways, as text that ends at its closing tag and as markup,
// and the rest of the page is scanned from both places (a "<![CDATA[" section likewise continues
// both at the first ">" and after "]]>"). Whatever the browser does is one of those readings, so
// nothing it parses is skipped; the cost is only that text might be reported.
// A <script> that has both src and a body is reported (in SVG, src is ignored and the body runs).
const FOREIGN = new Set(['svg', 'math']);

// Every piece of executable inline code in one HTML document: [{ line, what }], in order.
export function inlineCodeProblems(html) {
  const n = html.length;
  const found = new Map();
  const report = (offset, what) => { const key = `${offset}\u0000${what}`; if (!found.has(key)) found.set(key, { offset, what }); };
  // A scan's future depends only on where it is and whether foreign content may have started,
  // so a position reached twice in the same mode is scanned once. That bounds the number of scan
  // states (at most two per "<"); it is not strictly linear time, because the forward searches
  // for a closing tag or "]]>" from different states can cover the same text again.
  const seen = new Set();
  const work = [[0, false]];
  while (work.length) {
    let [i, foreign] = work.pop();
    while (i < n) {
      const lt = html.indexOf('<', i);
      if (lt === -1) break;
      const state = `${lt}:${foreign ? 1 : 0}`;
      if (seen.has(state)) break;
      seen.add(state);
      const next = html[lt + 1] ?? '';
      if (html.startsWith('<!--', lt)) {
        i = commentEnd(html, lt);
      } else if (next === '!' || next === '?' || next === '/') {
        // In HTML, "<![CDATA[" is a bogus comment that ends at the first ">". In foreign content
        // it is a CDATA section that runs to "]]>" (or the end of the file), so in possible
        // foreign content the scan also continues from there.
        // https://html.spec.whatwg.org/multipage/parsing.html#markup-declaration-open-state
        if (foreign && html.startsWith('<![CDATA[', lt)) {
          const end = html.indexOf(']]>', lt + 9);
          work.push([end === -1 ? n : end + 3, true]);
        }
        const close = html.indexOf('>', lt);
        i = close === -1 ? n : close + 1;
      } else if (!/[A-Za-z]/.test(next)) {
        i = lt + 1;
      } else {
        const tag = readTag(html, lt);
        for (const [offset, what] of tagProblems(tag)) report(offset ?? lt, what);
        i = tag.end;
        if (FOREIGN.has(tag.name)) foreign = true;
        if (RAW_TEXT.has(tag.name)) {
          const close = new RegExp(`</${tag.name}(?=[\\t\\n\\f\\r />]|$)`, 'gi');
          close.lastIndex = i;
          const m = close.exec(html);
          const after = m ? m.index : n;
          if (tag.name === 'script' && tag.attrs.some((a) => a.name === 'src') && html.slice(i, after).trim()) {
            report(lt, 'a <script src> that also has a body');
          }
          // As text: resume at the closing tag. In possible foreign content, also keep going
          // through the body as markup.
          if (foreign) work.push([after, true]);
          else i = after;
        }
      }
    }
  }
  return [...found.values()]
    .sort((a, b) => a.offset - b.offset)
    .map(({ offset, what }) => ({ line: lineCol(html, offset).line, what }));
}

export function htmlFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) out.push(p);
    }
  })(dir);
  return out.sort();
}

export function inventoryOf(publicDir) {
  const items = {};
  const pages = [];
  for (const file of htmlFiles(publicDir)) {
    const route = pagePath(publicDir, file);
    if (route.startsWith('/__csp-fixture/')) continue;
    const found = scanPage(fs.readFileSync(file, 'utf8'));
    pages.push({ route, found });
    for (const it of found) {
      if (!items[it.id] || route < items[it.id].example) items[it.id] = { kind: it.kind, example: route };
    }
  }
  return { items, pages };
}

// Hosts named in the shipped policies: the only external values the "blocked" bucket keeps.
export function policyHosts(...policies) {
  const hosts = new Set();
  for (const p of policies) {
    for (const token of p.split(/[\s;]+/)) {
      const m = token.match(/^(https|wss):\/\/([^/]+)$/);
      if (m) hosts.add(m[2].toLowerCase());
    }
  }
  return [...hosts].sort();
}

// The policies each phase ships, by collector policy id.
export const PHASE_POLICIES = {
  '2b-enforce': { 'enforce-2b': 'csp/phase2.policy', 'ro-phase3': 'csp/phase3-report-only.policy' },
  '3-enforce': { 'enforce-3': 'csp/phase3.policy' },
};

export function emit(publicDir, { phase, root = process.cwd(), env = process.env } = {}) {
  if (!Object.hasOwn(PHASE_POLICIES, phase ?? '')) throw new Error(`emit: unknown CSP_PHASE "${phase}"`);
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\n$/, '');
  const policies = Object.fromEntries(Object.entries(PHASE_POLICIES[phase]).map(([id, file]) => [id, read(file)]));
  const preview = Boolean(env.CF_PAGES_BRANCH) && env.CF_PAGES_BRANCH !== 'master';
  if (preview) {
    policies['fixture-legacy'] = read('csp/fixture-legacy.policy');
    policies['fixture-modern'] = read('csp/fixture-modern.policy');
  }
  const out = path.join(publicDir, '__csp');
  fs.mkdirSync(path.join(out, 'pos'), { recursive: true });
  const routes = [];
  for (const file of htmlFiles(publicDir)) {
    const route = pagePath(publicDir, file);
    routes.push(route);
    const found = scanPage(fs.readFileSync(file, 'utf8')).map(({ id, line, col, endLine }) => [id, line, col, endLine]);
    fs.writeFileSync(path.join(out, 'pos', `${routeKey(route)}.json`), JSON.stringify(found));
  }
  fs.writeFileSync(path.join(out, 'routes.json'), JSON.stringify(routes.sort()));
  const meta = {
    version: 1,
    mode: preview ? 'preview' : 'production',
    canonical_host: 'michaelreflects.com',
    preview_host: preview ? new URL(env.CF_PAGES_URL).host : null,
    policies,
    hosts: policyHosts(...Object.values(policies)),
  };
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta));
  return { routes: routes.length, mode: meta.mode };
}

// The Pages-build gate (plan section 2.4): every built page must be free of executable inline
// code, the Phase 3 inventory must stay empty, and preview fixtures may exist only in a preview
// build (production fails if any /__csp-fixture/ page, _headers rule or fixture policy is present).
export function gate(publicDir, { env = process.env, inventory = { items: {} } } = {}) {
  const preview = Boolean(env.CF_PAGES_BRANCH) && env.CF_PAGES_BRANCH !== 'master';
  const errors = [];
  const listed = Object.keys(inventory.items ?? {});
  if (listed.length) errors.push(`csp/phase3-inline-inventory.json must stay empty; it lists ${listed.join(', ')}`);
  if (!preview) {
    if (fs.existsSync(path.join(publicDir, '__csp-fixture'))) errors.push('a production build contains /__csp-fixture/');
    const headers = path.join(publicDir, '_headers');
    if (fs.existsSync(headers) && fs.readFileSync(headers, 'utf8').includes('__csp-fixture')) {
      errors.push('production _headers carries a preview fixture rule');
    }
    const meta = path.join(publicDir, '__csp', 'meta.json');
    if (fs.existsSync(meta)) {
      const fixtures = Object.keys(JSON.parse(fs.readFileSync(meta, 'utf8')).policies ?? {}).filter((k) => k.startsWith('fixture-'));
      if (fixtures.length) errors.push(`production __csp/meta.json carries ${fixtures.join(', ')}`);
    }
  }
  let pages = 0;
  for (const file of htmlFiles(publicDir)) {
    const route = pagePath(publicDir, file);
    if (preview && route.startsWith('/__csp-fixture/')) continue;
    pages++;
    for (const p of inlineCodeProblems(fs.readFileSync(file, 'utf8'))) errors.push(`${route} line ${p.line}: ${p.what}`);
  }
  return { mode: preview ? 'preview' : 'production', pages, errors };
}

export function readInventory(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function unlisted(publicDir, inventory) {
  const { items } = inventoryOf(publicDir);
  return Object.entries(items).filter(([id]) => !(id in inventory.items)).map(([id, it]) => ({ id, ...it }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [mode, publicDir, extra] = process.argv.slice(2);
  const inventoryFile = extra ?? 'csp/phase3-inline-inventory.json';
  if (!['emit', 'check', 'write'].includes(mode) || !publicDir || (mode === 'emit' && !extra)) {
    console.error('usage: node tools/csp-inline-inventory.mjs emit <public dir> <CSP_PHASE> | check|write <public dir> [inventory file]');
    process.exit(2);
  }
  if (mode === 'emit') {
    const r = emit(publicDir, { phase: extra });
    console.log(`csp-inline-inventory: ${r.mode} data for ${r.routes} pages in ${publicDir}/__csp`);
  } else if (mode === 'write') {
    const { items } = inventoryOf(publicDir);
    const sorted = Object.fromEntries(Object.entries(items).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(inventoryFile, JSON.stringify({ version: 1, items: sorted }, null, 2) + '\n');
    console.log(`csp-inline-inventory: wrote ${Object.keys(sorted).length} items to ${inventoryFile}`);
  } else {
    const r = gate(publicDir, { inventory: readInventory(inventoryFile) });
    for (const e of r.errors.slice(0, 200)) console.error(`csp-inline-inventory: ${e}`);
    if (r.errors.length > 200) console.error(`csp-inline-inventory: ... and ${r.errors.length - 200} more`);
    if (r.errors.length) {
      console.error(`csp-inline-inventory: ${r.errors.length} problem(s) in the ${r.mode} build; it stops here, so Cloudflare keeps serving the current deployment`);
      process.exit(1);
    }
    console.log(`csp-inline-inventory: no executable inline code in ${r.pages} ${r.mode} pages`);
  }
}
