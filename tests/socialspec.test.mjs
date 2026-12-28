// tools/socialspec.mjs: /.well-known/about.md, contact.vcf and following.opml.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

import { PARTIAL, readBlogroll } from '../tools/blogroll-opml.mjs';
import { aboutMarkdown, contactCard, followingOpml, looksPrivate, siteProfile, writeAll } from '../tools/socialspec.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const SITE = 'https://site.example/';
const CANARY = 'canary-7f3c9a';

// A small copy of the three sources in a temporary folder, removed after the test.
function site(t, changes = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'socialspec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = { 'config.toml': read('config.toml'), 'content/about.md': read('content/about.md'), [PARTIAL]: read(PARTIAL), ...changes };
  for (const [name, text] of Object.entries(files)) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const out = path.join(dir, 'public');
  const warnings = [];
  const run = () => { warnings.length = 0; return writeAll(out, dir, (line) => warnings.push(line)); };
  const get = (name) => { try { return fs.readFileSync(path.join(out, '.well-known', name), 'utf8'); } catch { return null; } };
  const put = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  return { dir, out, run, get, put, warnings };
}

const page = (body, front = 'title = "About"') => `+++\n${front}\n+++\n${body}\n`;
const item = (name, home, feed) => `<div class="blogroll-item"><a href="${home}" class="blogroll-name">${name}</a><a href="${feed}" class="blogroll-rss">x</a></div>`;
const roll = (heading, ...items) => `<div class="blogroll-category"><h4 class="blogroll-cat-heading">${heading}</h4>${items.join('')}</div>`;
const profile = { name: 'Jo Doe', url: SITE };
const unfold = (card) => card.replace(/\r\n[ \t]/g, '');

test('the real sources make all three files, with no warning and nothing left out', (t) => {
  const s = site(t);
  assert.deepEqual(s.run(), ['about.md', 'contact.vcf', 'following.opml']);
  assert.deepEqual(s.warnings, []);

  const about = s.get('about.md');
  assert.ok(about.startsWith('# About\n\n![Michael Mitchell](https://michaelreflects.com/img/avatar.png)\n\nHello, I\'m Michael Mitchell'));
  assert.doesNotMatch(about, /\+\+\+|template\s*=|extra_css|no_kudos|<[a-z/]|\.\.\.|year-old|\r|\n{3}/i);
  // Every paragraph and heading of the page is there, word for word (the age line aside).
  for (const line of read('content/about.md').split(/\r?\n\+\+\+\r?\n/)[1].split(/\r?\n/)) {
    if (line.trim() && !/<\/?[a-z]/i.test(line)) assert.ok(about.includes(line.trimEnd()), line);
  }

  assert.equal(s.get('contact.vcf'), 'BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Michael Mitchell\r\nURL:https://michaelreflects.com/\r\nEND:VCARD\r\n');

  const listed = readBlogroll(read(PARTIAL)).filter((c) => c.category !== 'My other blogs').flatMap((c) => c.items);
  const feeds = [...s.get('following.opml').matchAll(/<outline type="rss" text="[^"]+" title="[^"]+" xmlUrl="(https?:\/\/[^"]+)" htmlUrl="https?:\/\/[^"]+" category="\/[^"]+"\/>/g)].map((m) => m[1]);
  assert.deepEqual(feeds, listed.map((i) => i.xmlUrl.replace(/&/g, '&amp;')));
  assert.ok(feeds.length >= 35);
  for (const own of ['michaelreflects.com', 'mitchelltribe.com', 'michaelmusings.com', 'michaelmitchell.blog']) assert.ok(!s.get('following.opml').split('<body>')[1].includes(own));
});

test('the contact card never holds an email address, a phone number, a street or a social link', (t) => {
  const s = site(t);
  assert.match(read('config.toml'), /mailto:/, 'the settings file does hold an address that must stay out');
  s.run();
  assert.doesNotMatch(s.get('contact.vcf'), /@|mailto|EMAIL|TEL|ADR|BDAY|GEO|NOTE|IMPP/i);
  const canary = site(t, { 'config.toml': `base_url = "${SITE}"\nauthor = "Jo Doe"\nemail = "${CANARY}@x.example"\nphone = "${CANARY}"\n[extra]\nauthor = "${CANARY}"\naddress = "${CANARY}"\n` });
  assert.equal(canary.run().length, 3);
  for (const f of ['about.md', 'contact.vcf', 'following.opml']) assert.ok(!canary.get(f).includes(CANARY), f);
});

test('contact card: special characters are escaped, long names are folded at 75 bytes and read back whole', () => {
  assert.ok(contactCard({ name: 'Doe, Jo; "J\\D"\nTEL:555', url: SITE }).includes('FN:Doe\\, Jo\\; "J\\\\D"\\nTEL:555\r\n'));
  const long = 'Zoë 👋🏻 日本語 '.repeat(20).trim();
  const card = contactCard({ name: long, url: SITE });
  for (const line of card.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.doesNotMatch(card.replace(/\r\n/g, ''), /[\r\n]/);
  assert.doesNotMatch(card, /\uFFFD/);
  assert.equal(unfold(card).split('\r\n')[2], `FN:${long}`);
});

test('settings: only a real name and a plain https address are accepted', () => {
  assert.deepEqual(siteProfile('base_url = "https://site.example" # main\nauthor = "Jo \\"J\\" Doe"\n'), { name: 'Jo "J" Doe', url: SITE });
  for (const bad of ['', 'author = "Jo"\n', `base_url = "${SITE}"\n`, `base_url = "${SITE}"\nauthor = ""\n`, `base_url = "${SITE}"\n[extra]\nauthor = "Jo"\n`,
    'base_url = "http://site.example"\nauthor = "Jo"\n', 'base_url = "https://a:b@site.example"\nauthor = "Jo"\n', 'base_url = "nonsense"\nauthor = "Jo"\n']) {
    assert.throws(() => siteProfile(bad), undefined, bad);
  }
});

test('about: links and pictures become full addresses, plain Markdown stays as it is', () => {
  const out = aboutMarkdown(page('<div class="x">\n<!-- hidden note -->\n<img src="/img/a.png" alt="Me" />\n\nSee [places](/places/), [web](https://x.example/a) and <https://y.example/>. 5 < 6 & 7 > 2.\n\n- one\n  - two\n</div>'), SITE);
  assert.equal(out, '# About\n\n![Me](https://site.example/img/a.png)\n\nSee [places](https://site.example/places/), [web](https://x.example/a) and <https://y.example/>. 5 < 6 & 7 > 2.\n\n- one\n  - two\n');
  assert.equal(aboutMarkdown(page('Hi', 'x = 1'), SITE), 'Hi\n');
});

test('about: a draft, an empty page, unknown HTML or template code is never published', () => {
  for (const body of ['<script>x()</script>', '<iframe src="https://x.example"></iframe>', 'a <span id="new">...</span> b', '<img alt="no address">', '{{ secret() }}', '{% if x %}y{% endif %}', '{# note #}', '<!-- open', '', '<div></div>']) {
    assert.throws(() => aboutMarkdown(page(body), SITE), undefined, body);
  }
  assert.throws(() => aboutMarkdown(page('Hi', 'title = "About"\ndraft = true'), SITE), /draft/);
  assert.throws(() => aboutMarkdown('Hi, no front matter', SITE), /front matter/);
});

test('following: names are escaped, repeats and own sites go, headings become the category', () => {
  const { opml, leftOut } = followingOpml(roll('Tech &amp; "Fun", a/b', item('A &amp; &lt;b&gt; "C"', 'https://a.example/?x=1&amp;y=2', 'https://a.example/feed?a=1&amp;b=2'),
    item('Again', 'https://a.example/', 'https://a.example/feed?a=1&amp;b=2'), item('Mine', 'https://bio.mitchelltribe.com/', 'https://bio.mitchelltribe.com/feed')) + roll('My other blogs', item('Other', 'https://o.example/', 'https://o.example/feed')), profile);
  assert.equal(opml.match(/<outline /g).length, 1);
  assert.ok(opml.includes('<outline type="rss" text="A &amp; &lt;b&gt; &quot;C&quot;" title="A &amp; &lt;b&gt; &quot;C&quot;" xmlUrl="https://a.example/feed?a=1&amp;b=2" htmlUrl="https://a.example/?x=1&amp;y=2" category="/Tech &amp; &quot;Fun&quot;  a b"/>'));
  assert.deepEqual(leftOut, []);
});

test('following: an address that looks private is left out, with a warning that names the blog and not the address', (t) => {
  const bad = ['http://192.168.1.21:8080/feed', 'http://rss/feed', 'http://nas.local/feed', 'https://marginalia.home.x.example/feed', 'https://u:p@x.example/feed', 'https://x.example/feed?token=1', 'https://x.example/feed?auth=1',
    'https://x.example/rss/a8f3c0d19be24f7781aa', 'https://x.example/rss/a8f3c0d1-9be2-4f77-81aa-00112233aabb', 'https://x.example/feed?x=Zk39dkQ0aPz81mmQpL20', 'file:///c/feed', 'http://[::1]/feed', 'nonsense'];
  for (const u of bad) assert.ok(looksPrivate(u), u);
  for (const u of ['https://x.example/feed.xml', 'https://x.example/2026/12/my-very-long-post-number-12345-title/feed', 'http://scripting.com/rss.xml', 'https://feedpress.me/numericcitizen-space', 'https://www.youtube.com/feeds/videos.xml?channel_id=x']) assert.ok(!looksPrivate(u), u);
  const s = site(t, { [PARTIAL]: roll('Tech', item('Good', 'https://g.example/', 'https://g.example/feed'), item('Private One', 'https://x.example/', `https://x.example/feed?token=${CANARY}`)) });
  assert.equal(s.run().length, 3);
  assert.ok(s.get('following.opml').includes('Good') && !s.get('following.opml').includes(CANARY) && !s.get('following.opml').includes('Private One'));
  assert.equal(s.warnings.length, 1);
  assert.ok(s.warnings[0].includes('Private One') && !s.warnings[0].includes(CANARY));
});

test('a rebuild picks up changes and removes what is gone, even in a folder that is used again', (t) => {
  const s = site(t);
  s.run();
  s.put('content/about.md', page('New words.'));
  s.put(PARTIAL, roll('Tech', item('Only', 'https://only.example/', 'https://only.example/feed')));
  s.run();
  assert.equal(s.get('about.md'), '# About\n\nNew words.\n');
  assert.equal(s.get('following.opml').match(/<outline /g).length, 1);
  s.put('content/about.md', page('Hidden now.', 'title = "About"\ndraft = true'));
  assert.deepEqual(s.run(), ['contact.vcf', 'following.opml']);
  assert.equal(s.get('about.md'), null, 'the old copy is gone');
});

test('a missing or empty source leaves out only its own file and never fails the build', (t) => {
  for (const [name, lost] of [['content/about.md', ['about.md']], [PARTIAL, ['following.opml']], ['config.toml', ['about.md', 'contact.vcf', 'following.opml']]]) {
    for (const text of [null, '']) {
      const s = site(t, { [name]: text });
      assert.deepEqual(s.run(), ['about.md', 'contact.vcf', 'following.opml'].filter((f) => !lost.includes(f)));
      assert.equal(s.warnings.length, lost.length);
      for (const f of lost) assert.equal(s.get(f), null);
    }
  }
});

test('other files in the public folder are not touched, and the command always ends well', (t) => {
  const s = site(t);
  fs.mkdirSync(path.join(s.out, '.well-known'), { recursive: true });
  fs.writeFileSync(path.join(s.out, '.well-known', 'site.standard.publication'), 'keep');
  s.run();
  assert.equal(s.get('site.standard.publication'), 'keep');
  assert.deepEqual(fs.readdirSync(path.join(s.out, '.well-known')).sort(), ['about.md', 'contact.vcf', 'following.opml', 'site.standard.publication']);
  assert.deepEqual(fs.readdirSync(s.out), ['.well-known']);
  const tool = path.join(root, 'tools', 'socialspec.mjs');
  assert.equal(spawnSync(process.execPath, [tool, s.out]).status, 0);
  // Not even when the folder cannot be made.
  const blocked = path.join(s.dir, 'a-file');
  fs.writeFileSync(blocked, '');
  const failed = spawnSync(process.execPath, [tool, blocked], { encoding: 'utf8' });
  assert.equal(failed.status, 0);
  assert.match(failed.stderr, /WARNING: skipped/);
});
