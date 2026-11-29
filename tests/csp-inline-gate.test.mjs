// JOURNAL-CSP-01 Phase 3 step 6 (plan section 2.4): the zero-inline gate in the Pages build.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { commentEnd, decodeEntities, gate, inlineCodeProblems, isExecutableUrl } from '../tools/csp-inline-inventory.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

// Blog Poster's tests/fixtures/csp_inline_vectors.json at 0bf169d, copied byte for byte. Blog Poster's
// publish/update guard is held to the same file, so both checks agree on every case.
const VECTORS_SHA256 = '136802c16f4d5cadf09356884313f2084c0bba832e36840451a823186f8386ae';
const vectorBytes = fs.readFileSync(path.join(root, 'tests/fixtures/csp_inline_vectors.json'));
const VECTORS = JSON.parse(vectorBytes.toString('utf8')).vectors;

test('the shared vector file is the exact Blog Poster copy', () => {
  assert.equal(crypto.createHash('sha256').update(vectorBytes).digest('hex'), VECTORS_SHA256);
  assert.ok(VECTORS.filter((v) => v.scope === 'html').length >= 30);
});

for (const v of VECTORS.filter((x) => x.scope === 'html')) {
  test(`shared html vector: ${v.name} -> ${v.expect}`, () => {
    const problems = inlineCodeProblems(v.input);
    if (v.expect === 'refuse') assert.ok(problems.length > 0, `not refused: ${v.input}`);
    else assert.deepEqual(problems, [], `refused: ${v.input}`);
  });
}

test('problems name what was found and on which line', () => {
  const html = '<p>x</p>\n<a href="/" onclick="y()">a</a>\n<iframe src="java&#x09;script:z()"></iframe>\n<script>z()</script>\n<script type="module">m()</script>';
  assert.deepEqual(inlineCodeProblems(html), [
    { line: 2, what: 'an onclick handler on <a>' },
    { line: 3, what: 'a javascript: URL in src on <iframe>' },
    { line: 4, what: 'an inline <script>' },
    { line: 5, what: 'an inline <script type="module">' },
  ]);
});

test('text, comments and data blocks are not code', () => {
  for (const html of [
    '<p>Turn it on = done; javascript: is a word here</p>',
    '<!-- <script>old()</script> <img onerror=x()> -->',
    '<script type="application/json">{"html":"<img src=x onerror=steal()>"}</script>',
    '<script type="application/ld+json">{"@type":"BlogPosting"}</script>',
    '<script src="/js/page-stats.js" defer></script>',
    '<script type="module" src="/js/m.js"></script>',
    '<textarea><a onclick="x()">shown as text</a></textarea>',
    '<title>a < b onload=x</title>',
    '<style>a[onclick] { color: red }</style>',
    '<a href="/on-this-day/" data-onclick="no" title="onion">x</a>',
    '<a href="https://example.com/javascript:not-a-scheme">x</a>',
  ]) assert.deepEqual(inlineCodeProblems(html), [], html);
});

test('raw-text elements end at their own closing tag, so code after them is still found', () => {
  assert.equal(inlineCodeProblems('<style>p{}</style><img src=x onerror=y()>').length, 1);
  assert.equal(inlineCodeProblems('<script src="/a.js"></script ><a onclick=x>a</a>').length, 1);
  assert.equal(inlineCodeProblems('<title>t</title><svg/onload=x>').length, 1);
  // An unclosed script swallows the rest of the page, as in a browser, and is itself reported.
  assert.deepEqual(inlineCodeProblems('<script>a()\n<img onerror=b()>'), [{ line: 1, what: 'an inline <script>' }]);
});

test('comments end where the HTML tokenizer ends them, so markup the browser resumes on is scanned', () => {
  // [html, index where the browser leaves the comment]
  const ends = [
    ['<!-->X', 5],                 // abrupt closing of an empty comment
    ['<!--->X', 6],                // the same after one dash
    ['<!-- a -->X', 10],
    ['<!-- a --!>X', 11],          // comment end bang state
    ['<!-- a --->X', 11],          // extra dash stays in the comment end state
    ['<!-- a --!-->X', 13],        // "--!" followed by "-->"
    ['<!-- a -- > b -->X', 17],    // "-- >" is not an end
    ['<!-- a <!-- b -->X', 17],    // no nesting
    ['<!-- unclosed', 13],         // runs to the end of the file
  ];
  for (const [html, at] of ends) assert.equal(commentEnd(html, 0), at, html);
  for (const html of [
    '<!--><img src=x onerror=a()>',
    '<!---><img src=x onerror=a()>',
    '<!-- hidden? --!><img src=x onerror=a()>',
    '<!-- x --!--><img src=x onerror=a()>',
  ]) assert.deepEqual(inlineCodeProblems(html), [{ line: 1, what: 'an onerror handler on <img>' }], html);
  for (const html of [
    '<!-- <a onclick=x()> -- > <b onclick=y()> -->',
    '<!-- <img onerror=x()> never closed',
  ]) assert.deepEqual(inlineCodeProblems(html), [], html);
});

test('inside <svg> and <math>, style, title and textarea content is markup and is scanned', () => {
  for (const html of [
    '<svg><style><img src=x onerror=a()></style></svg>',
    '<svg><title><a onclick=a()>t</a></title></svg>',
    '<math><style><img src=x onerror=a()></style></math>',
    '<svg><g><svg></svg><style><img onerror=a()></style></g></svg>',
  ]) assert.equal(inlineCodeProblems(html).length, 1, html);
  // Text with nothing tag-like in it stays clean either way.
  for (const html of [
    '<svg></svg><style>a[onclick] { color: red }</style>',
    '<svg/><title>a < b onload=x</title>',
  ]) assert.deepEqual(inlineCodeProblems(html), [], html);
});

test('foreign content fails closed: where it ends is never guessed', () => {
  for (const html of [
    // The "/" belongs to the unquoted value, so this <svg> is NOT self-closed and stays open.
    '<svg a=b/><style><img src=x onerror=a()></style></svg>',
    // An end tag with no matching opener is ignored by the browser; the <svg> stays open.
    '<svg></math><style><img src=x onerror=a()></style></svg>',
    // In SVG a <script> body is markup too, even with an inert type.
    '<svg><script type="application/ld+json"><img src=x onerror=a()></script></svg>',
    // In a MathML text integration point <style> is HTML raw text again, so the "<!--" inside it is
    // text and the <img> after </style> is real: the text reading has to be scanned as well.
    '<math><mtext><style><!--</style><img src=x onerror=a()>--></style></mtext></math>',
    // After a properly closed <math>, textarea content is still scanned (fails closed).
    '<math></math><textarea><a onclick="x()">shown as text</a></textarea>',
  ]) assert.equal(inlineCodeProblems(html).length, 1, html);
  // Before any <svg> or <math>, raw text is only text.
  assert.deepEqual(inlineCodeProblems('<textarea><a onclick="x()">t</a></textarea><svg></svg>'), []);
  // Reading every element both ways stays bounded: a position is scanned once per mode.
  const many = '<svg></svg>' + '<style>p{}</style><textarea>t</textarea>'.repeat(5000) + '<img src=x onerror=a()>';
  assert.deepEqual(inlineCodeProblems(many), [{ line: 1, what: 'an onerror handler on <img>' }]);
});

test('CDATA: a bogus comment in HTML, a CDATA section in possible foreign content', () => {
  // [html, problems expected]
  const cases = [
    // Foreign: the section ends at "]]>", so the <img> after it is real. Only the CDATA reading
    // finds it: the HTML reading stops at the first ">" and then sees "<!--" swallow the <img>.
    ['<svg><![CDATA[ a > b <!-- ]]><img src=x onerror=a()>--></svg>', 1],
    // The HTML reading is kept too: here only it finds the <img> (fails closed).
    ['<svg><![CDATA[ x ><img src=x onerror=a()> ]]></svg>', 1],
    // An unclosed section in foreign content runs to the end of the file, so the <img> is text in
    // both readings (in HTML the bogus comment ends at the <img>'s own ">").
    ['<svg><![CDATA[ <img src=x onerror=a()>', 0],
    // "]]]>" still closes the section (CDATA section end state).
    ['<svg><![CDATA[ a > b <!-- ]]]><img src=x onerror=a()>--></svg>', 1],
    // Before any <svg>/<math> it is only a bogus comment, read exactly as a browser does.
    ['<![CDATA[ a > b <!-- ]]><img src=x onerror=a()>-->', 0],
    // "[CDATA[" is case-sensitive: lower case is a bogus comment even in foreign content.
    ['<svg><![cdata[ a > b <!-- ]]><img src=x onerror=a()>--></svg>', 0],
  ];
  for (const [html, count] of cases) assert.equal(inlineCodeProblems(html).length, count, html);
});

test('a <script src> with a body is reported (SVG ignores src and runs the body)', () => {
  assert.deepEqual(inlineCodeProblems('<svg><script src="/a.js">alert(1)</script></svg>'),
    [{ line: 1, what: 'a <script src> that also has a body' }]);
  assert.deepEqual(inlineCodeProblems('<script src="/a.js">alert(1)</script>'),
    [{ line: 1, what: 'a <script src> that also has a body' }]);
  assert.deepEqual(inlineCodeProblems('<script src="/a.js" defer>\n  \n</script>'), []);
});

test('entity decoding and URL cleaning match what a browser runs', () => {
  assert.equal(decodeEntities('&#106;&#x61;&#X76;a&Tab;s&NewLine;cript&colon;&amp;&unknown;'), 'java\ts\ncript:&&unknown;');
  assert.equal(decodeEntities('&#0;&#x110000;'), '\ufffd\ufffd');
  assert.ok(isExecutableUrl(' \u0001JAVA\tSCRIPT:x'));
  assert.ok(!isExecutableUrl('/javascript:x'));
  assert.ok(!isExecutableUrl('https://javascript.info/'));
});

function site(pages, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-gate-'));
  for (const [route, html] of Object.entries(pages)) {
    const file = path.join(dir, ...route.split('/').filter(Boolean), 'index.html');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
  }
  for (const [rel, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const CLEAN = '<!doctype html><html><head><script src="/js/site-page.js"></script></head><body><p>ok</p></body></html>';
const FIXTURE = '<!doctype html><p>fixture</p><script>document.body.dataset.fixtureRan = "x";</script>';
const PREVIEW_ENV = { CF_PAGES_BRANCH: 'feat/x', CF_PAGES_URL: 'https://abc.michaels-journal.pages.dev' };
const EMPTY = { version: 1, items: {} };

test('gate: a clean production build passes and counts its pages', (t) => {
  const dir = site({ '/': CLEAN, '/about/': CLEAN });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(gate(dir, { env: {}, inventory: EMPTY }), { mode: 'production', pages: 2, errors: [] });
  assert.equal(gate(dir, { env: { CF_PAGES_BRANCH: 'master' }, inventory: EMPTY }).mode, 'production');
});

test('gate: inline code fails the build and names the page and line', (t) => {
  const dir = site({ '/': CLEAN, '/blog/x/': '<p>a</p>\n<a href="/i.avif" onclick="pgLbOpen(this);return false;">i</a>' });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(gate(dir, { env: {}, inventory: EMPTY }).errors, ['/blog/x/ line 2: an onclick handler on <a>']);
});

test('gate: the inventory must stay empty', (t) => {
  const dir = site({ '/': CLEAN });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const listed = { version: 1, items: { 'content:abc': { kind: 'script', example: '/' } } };
  assert.deepEqual(gate(dir, { env: {}, inventory: listed }).errors,
    ['csp/phase3-inline-inventory.json must stay empty; it lists content:abc']);
});

test('gate: preview fixtures are skipped in a preview build only', (t) => {
  const pages = { '/': CLEAN, '/__csp-fixture/legacy/': FIXTURE, '/__csp-fixture/modern/': FIXTURE };
  const headers = '/*\n  X-Test: 1\n/__csp-fixture/legacy/*\n  ! Content-Security-Policy\n';
  const meta = JSON.stringify({ policies: { 'enforce-2b': 'a', 'fixture-legacy': 'b' } });
  const dir = site(pages, { _headers: headers, '__csp/meta.json': meta });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(gate(dir, { env: PREVIEW_ENV, inventory: EMPTY }), { mode: 'preview', pages: 1, errors: [] });
  const production = gate(dir, { env: {}, inventory: EMPTY }).errors;
  assert.deepEqual(production.slice(0, 3), [
    'a production build contains /__csp-fixture/',
    'production _headers carries a preview fixture rule',
    'production __csp/meta.json carries fixture-legacy',
  ]);
  assert.ok(production.includes('/__csp-fixture/legacy/ line 1: an inline <script>'));
});

test('gate: production also fails on a fixture rule or policy without the fixture pages', (t) => {
  const dir = site({ '/': CLEAN }, { _headers: '/__csp-fixture/modern/*\n  ! Reporting-Endpoints\n' });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(gate(dir, { env: {}, inventory: EMPTY }).errors, ['production _headers carries a preview fixture rule']);
});

test('the committed inventory is empty and the three pages load their scripts as files', () => {
  assert.deepEqual(JSON.parse(read('csp/phase3-inline-inventory.json')), EMPTY);
  for (const page of ['about', 'on-this-day', 'stats']) {
    const md = read(`content/${page}.md`);
    assert.doesNotMatch(md, /<script/i, `content/${page}.md still has a script`);
    assert.match(md, new RegExp(`^extra_js = \\["/js/page-${page}\\.js"\\]$`, 'm'));
    assert.ok(fs.existsSync(path.join(root, 'static/js', `page-${page}.js`)));
  }
});

test('extra_js accepts only the three repo-owned page scripts; anything else stops the build', () => {
  const ALLOWED = ['/js/page-about.js', '/js/page-on-this-day.js', '/js/page-stats.js'];
  const template = read('themes/ergo/templates/page.html');
  const list = template.match(/{% set page_scripts = (\[[^\]]*\]) %}/);
  assert.ok(list, 'page.html defines the page_scripts allowlist');
  assert.deepEqual(JSON.parse(list[1]), ALLOWED);
  for (const file of ALLOWED) assert.ok(fs.existsSync(path.join(root, 'static', file)), file);
  assert.match(template, /{% for src in page\.extra\.extra_js %}\s*{% if src in page_scripts %}\s*<script src="{{ src }}" defer><\/script>\s*{% else %}\s*{{ throw\(message=/);
  assert.doesNotMatch(template, /<script src="{{ src \| safe }}"/, 'the script src is escaped normally');
  // Every content file that names extra_js names only allowed files.
  const contentDir = path.join(root, 'content');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) files.push(p);
    }
  })(contentDir);
  for (const file of files) {
    const front = fs.readFileSync(file, 'utf8').split(/^\+\+\+$/m)[1] ?? '';
    for (const m of front.matchAll(/^extra_js\s*=\s*(\[.*\])$/gm)) {
      for (const src of JSON.parse(m[1])) assert.ok(ALLOWED.includes(src), `${path.relative(root, file)}: ${src}`);
    }
  }
});
