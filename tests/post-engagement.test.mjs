// MICHAELREFLECTS-POST-ENGAGEMENT-01: "Linked from", Reply shortcut, Copy as Markdown, Copy AI prompt.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { DATA_FILE, collect, readPost, run, sentenceAround, sitePath, tokens } from '../tools/backlinks.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const page = (slug, { title = '', date = '2026-01-01T00:00:00-05:00', body = '' } = {}) => `<!doctype html><title>x</title>
<nav><a href="/blog/b/">menu link</a></nav><article class="h-entry"><h1>${title}</h1><time class="dt-published mf2-hidden" datetime="${date}"></time>
<div class="e-content">${body}</div><div class="iw-post-cards"><a href="/blog/b/">share</a>
<div class="iw-share-row" data-post-url="https://michaelreflects.com${slug}" data-post-title="${title}"></div></div></article>`;

function site(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlinks-'));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, 'public', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}
const cleanup = (t, dir) => t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('backlinks: canonical targets, one entry per source, newest first, no self-links or utility pages', (t) => {
  const dir = site({
    'blog/b/index.html': page('/blog/b/', { title: 'B', body: '<p>See <a href="/blog/b/">myself</a>.</p>' }),
    'blog/old/index.html': page('/blog/old/', { title: 'Old &amp; good', date: '2020-01-01T00:00:00-05:00', body: '<p>First one. I like <a href="http://www.michaelreflects.com/blog/b?x=1#top">that post</a> a lot. Last one.</p><p>Again: <a href="/blog/b/">B</a>.</p>' }),
    'notes/n/index.html': page('/notes/n/', { date: '2026-05-01T00:00:00-04:00', body: '<p>A thought. It follows <a href="/b-alias/">this</a>.</p>' }),
    'blog/moved/index.html': page('/blog/moved/', { title: 'Moved', date: '2025-01-01T00:00:00-05:00', body: '<p>Via <a href="/notes/note-1">redirect</a></p>' }),
    'blog/away/index.html': page('/blog/away/', { title: 'Away', body: '<p><a href="https://example.com/blog/b/">other site</a> <a href="/weather/">weather</a> <a href="mailto:a@b.c">m</a></p><!-- <a href="/blog/b/">no</a> --><script>"<a href=/blog/b/>"</script>' }),
    'about/index.html': '<article><div class="e-content"><a href="/blog/b/">B</a></div></article>',
    'b-alias/index.html': '<script src="/js/alias-redirect.js" data-target="https://michaelreflects.com/blog/b/"></script>',
    _redirects: '# c\n/.well-known/x* https://fed.brid.gy/:splat 302\n/notes/note-1 /blog/b/ 301\n',
  });
  cleanup(t, dir);
  assert.deepEqual(collect(path.join(dir, 'public')), {
    '/blog/b/': [
      { path: '/notes/n/', label: 'It follows this.', sentence: '', date: '2026-05-01T00:00:00-04:00' },
      { path: '/blog/moved/', label: 'Moved', sentence: 'Via redirect', date: '2025-01-01T00:00:00-05:00' },
      { path: '/blog/old/', label: 'Old & good', sentence: 'I like that post a lot.', date: '2020-01-01T00:00:00-05:00' },
    ],
  });
});

test('backlinks: the sentence keeps a link whose text holds a full stop, and stops at blocks, breaks and footnote marks', () => {
  const first = (body) => readPost(page('/blog/a/', { body })).links[0].sentence;
  assert.equal(first('<p>Intro. I wrote <a href="/x/">An AI Bot. Now I Have Questions</a> last week. End.</p>'), 'I wrote An AI Bot. Now I Have Questions last week.');
  assert.equal(first('<ul><li>One</li><li>Dr. Who liked <a href="/x/">it</a> &amp; me<sup class="footnote-reference"><a href="#1">1</a></sup></li></ul>'), 'Dr. Who liked it & me');
  assert.equal(first('Line one<br>see <a href="/x/">this</a><br>line three'), 'see this');
  assert.equal(first('<p><a href="/x/"><img src="a.avif"></a></p>'), '');
  const long = `${'word '.repeat(100)}<a href="/x/">target</a>${' more'.repeat(100)}.`;
  const cut = first(`<p>${long}</p>`);
  assert.ok(cut.length <= 284 && cut.includes('target') && cut.startsWith('…') && cut.endsWith('…'), cut);
  assert.equal(sentenceAround('', 0, 0), '');
  assert.equal(sitePath('https://michaelreflects.com.evil.example/blog/b/', 'https://michaelreflects.com/'), null);
});

test('backlinks: a failure never blocks the site build', (t) => {
  const log = { error() {} };
  const dir = site({ 'blog/b/index.html': page('/blog/b/', { title: 'B' }), 'blog/a/index.html': page('/blog/a/', { title: 'A', body: '<a href="/blog/b/">b</a>' }) });
  cleanup(t, dir);
  const data = path.join(dir, DATA_FILE);
  assert.deepEqual(run('zola', { root: dir, build: () => true, log }), { pages: 1 });
  assert.ok(fs.existsSync(data));
  // The build with the data fails: build again without it.
  const seen = [];
  assert.deepEqual(run('zola', { root: dir, build: () => { seen.push(fs.existsSync(data)); return seen.length > 1; }, log }), { pages: 0, skipped: true });
  assert.deepEqual(seen, [true, false]);
  assert.throws(() => run('zola', { root: dir, build: () => false, log }));
  // Nothing readable: no second build at all, and no stale data.
  fs.writeFileSync(data, '{}');
  assert.deepEqual(run('zola', { root: dir, out: 'missing', build: () => assert.fail('no build'), log }), { pages: 0, skipped: true });
  assert.ok(!fs.existsSync(data));
});

// A tiny DOM for the Markdown converter (well-formed input only).
const VOID = new Set(['img', 'br', 'hr', 'source', 'wbr', 'embed']);
function dom(html) {
  const make = (tagName, attrs = []) => ({
    nodeType: 1, tagName, childNodes: [],
    getAttribute: (n) => attrs.find((a) => a.name === n)?.value ?? null,
    get textContent() { return this.childNodes.map((k) => (k.nodeType === 3 ? k.nodeValue : k.textContent)).join(''); },
  });
  const stack = [make('div')];
  for (const t of tokens(html)) {
    if (t.type === 'text') stack.at(-1).childNodes.push({ nodeType: 3, nodeValue: t.text });
    else if (t.type === 'end') { if (!VOID.has(t.name)) stack.pop(); } else {
      const el = make(t.name, t.tag.attrs);
      stack.at(-1).childNodes.push(el);
      if (!VOID.has(t.name)) stack.push(el);
    }
  }
  assert.equal(stack.length, 1, 'test HTML must be well formed');
  return stack[0];
}
const window = {};
vm.runInNewContext(read('static/js/page-post-copy.js'), { window, URL, document: { querySelector: () => null } });
const POST = { title: 'My *post*', author: 'Michael Mitchell', url: 'https://michaelreflects.com/blog/a/', license: 'LICENSE' };
const md = (html, post = { ...POST, title: '', license: '' }) => window.PostCopy.markdown(dom(html), post).split(`<${POST.url}>\n\n`)[1]?.trimEnd();

test('Copy as Markdown: title, byline, address and license around the body; no title for an untitled post', () => {
  assert.equal(window.PostCopy.markdown(dom('<p>Hi</p>'), POST), '# My \\*post\\*\n\nBy Michael Mitchell  \nOriginal post: <https://michaelreflects.com/blog/a/>\n\nHi\n\n---\n\nLICENSE\n');
  assert.ok(window.PostCopy.markdown(dom('<p>Hi</p>'), { ...POST, title: '' }).startsWith('By Michael Mitchell'));
});

test('Copy as Markdown: headings, links, images, footnotes, lists, quotes, code and tables', () => {
  assert.equal(md('<h2 id="x">A  head</h2><p>Some <strong>bold </strong>and <em>soft</em> <a href="/weather/">weather</a>.</p>'), '## A head\n\nSome **bold** and *soft* [weather](https://michaelreflects.com/weather/).');
  assert.equal(md('<figure><img src="../p (1).avif" alt="A [cat]"><figcaption>Cap</figcaption></figure>'), '![A \\[cat\\]](https://michaelreflects.com/blog/p%20%281%29.avif)\n\n*Cap*');
  assert.equal(md('<p><a href="/i/full.avif"><img src="/i/small.avif" alt="x"></a></p>'), '![x](https://michaelreflects.com/i/small.avif)');
  assert.equal(md('<p>Fact.<sup class="footnote-reference"><a href="#1">1</a></sup></p><div class="footnote-definition" id="1"><sup class="footnote-definition-label">1</sup><p>Source <a href="https://e.org/">E</a></p><p>More</p></div>'),
    'Fact.[^1]\n\n[^1]: Source [E](https://e.org/)\n\n    More');
  assert.equal(md('<ul><li>a</li><li><p>b</p><ol start="3"><li>c</li></ol></li></ul><blockquote><p>q</p><p>r</p></blockquote>'), '- a\n- b\n\n  3. c\n\n> q\n>\n> r');
  assert.equal(md('<pre><code data-lang="js">a < `b`\n  c</code></pre><p><code>x`y</code></p>'), '```js\na < `b`\n  c\n```\n\n``x`y``');
  assert.equal(md('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1|2</td></tr></tbody></table>'), '| A | B |\n| --- | --- |\n| 1\\|2 |  |');
  assert.equal(md('<table><tbody><tr><td><img src="/a.avif" alt=""></td></tr><tr><td>Caption</td></tr></tbody></table>'), '![](https://michaelreflects.com/a.avif)\n\nCaption');
  assert.equal(md('one<br>two<br><br>three'), 'one  \ntwo\n\nthree');
  assert.equal(md('<div class="youtube"><iframe src="https://www.youtube.com/embed/x" title="YouTube video"></iframe></div>'), '[YouTube video](https://www.youtube.com/embed/x)');
});

test('Copy as Markdown: page chrome and unsafe addresses stay out, plain text stays plain', () => {
  assert.equal(md('<p><data class="p-summary" value="s"></data></p><p>Body</p><script>bad()</script><style>x</style><button>Pause</button><div data-pg-lightbox><img src="/l.avif"><p>cap</p></div><p hidden>no</p>'), 'Body');
  assert.equal(md('<p><a href="javascript:alert(1)">x</a> <a href="/cdn-cgi/l/email-protection#ab">mail</a></p>'), 'x mail');
  assert.equal(md('<p># not a heading</p><p>1. not a list</p><p>snake_case and _x_ and <a href="https://e.org/a_b">https://e.org/a_b</a></p>'), '\\# not a heading\n\n1\\. not a list\n\nsnake_case and \\_x\\_ and <https://e.org/a_b>');
});

test('Copy AI prompt: title, author and address, a summary and two questions, credit and a link', () => {
  const text = window.PostCopy.prompt({ ...POST, title: 'T' });
  for (const part of ['by Michael Mitchell: "T"', POST.url, 'short summary and two questions', 'Credit Michael Mitchell', 'link to the original']) assert.ok(text.includes(part), part);
  assert.ok(window.PostCopy.prompt({ ...POST, title: '' }).startsWith('Read this post by Michael Mitchell\n'));
});

test('templates: the Reply link has its target, every way to respond stays, and the copy code makes no request', () => {
  const actions = read('themes/ergo/templates/partials/post-actions.html');
  assert.match(actions, /id="respond-to-this-post" tabindex="-1">Respond to this post</);
  for (const kept of ['reply-by-email', 'posse.mastodon', 'posse.bluesky', 'posse.sharkey', 'posse.nostr', 'tinylytics_kudos', 'partials/bubbles-vote.html']) assert.ok(actions.includes(kept), kept);
  for (const file of ['page.html', 'note.html']) {
    const html = read(`themes/ergo/templates/${file}`);
    assert.equal(html.split('href="#respond-to-this-post"').length, 2, file);
    const at = ['partials/post-share.html', 'partials/post-actions.html', 'partials/linked-from.html', 'partials/webmentions.html'].map((p) => html.indexOf(p));
    assert.ok(at.every((v, i) => v > 0 && (i === 0 || v > at[i - 1])), `${file}: order`);
  }
  assert.doesNotMatch(read('static/js/page-post-copy.js'), /\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|innerHTML/);
});
