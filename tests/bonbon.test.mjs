// JOURNAL-BONBON-01 tests: BonBon Markdown edition, visibility/expiry parity, draft canary,
// rebuild stale-page cleanup, URL collisions, Content-Type + HTML/CSP compatibility.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildFrontMatter,
  generateBonbon,
  htmlRouteToMdRelPath,
  htmlToBonbonMarkdown,
  readSiteMeta,
  relativeMdHref,
} from '../tools/bonbon.mjs';
import { checkHeaders } from '../tools/csp-headers-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZOLA_BIN = process.env.ZOLA_BIN || (fs.existsSync('C:\\zola\\zola.exe') ? 'C:\\zola\\zola.exe' : 'zola');

function parseFrontMatter(mdText) {
  const m = mdText.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(m, 'Markdown page must start with YAML front matter');
  const fields = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_]+):\s+"((?:[^"\\]|\\.)*)"$/);
    if (kv) fields[kv[1]] = JSON.parse(`"${kv[2]}"`);
  }
  return { rawFront: m[1], fields, body: m[2] };
}

function makeMiniJournalFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-bonbon-test-'));
  // Copy minimal Zola config, themes, templates, static (fast ~0.3s real zola build!).
  const copyDir = (rel) => {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, rel), { recursive: true });
  };
  fs.copyFileSync(path.join(ROOT, 'config.toml'), path.join(dir, 'config.toml'));
  copyDir('themes');
  copyDir('templates');
  copyDir('static');
  fs.mkdirSync(path.join(dir, 'content', 'blog'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'content', 'notes'), { recursive: true });

  // Copy section _index.md files and archive.md so Zola builds the real Journal templates.
  for (const rel of ['content/_index.md', 'content/blog/_index.md', 'content/notes/_index.md', 'content/archive.md', 'content/about.md']) {
    fs.copyFileSync(path.join(ROOT, rel), path.join(dir, rel));
  }

  // 1. Newer post with internal link, photo grid, YouTube shortcode, PeerTube iframe, video, table
  fs.writeFileSync(
    path.join(dir, 'content', 'blog', '2026-12-20-bonbon-newest.md'),
    `+++
title = "BonBon Newest Story"
date = "2026-12-20T15:00:00-05:00"
slug = "bonbon-newest"
description = "Newest story with media and links."
[extra]
stats_word_count = 42
internal_secret_flag = "DO_NOT_LEAK_INTERNAL_META"
+++

<data class="p-summary" value="Hidden summary tag"></data>

Read the [earlier story](/blog/bonbon-older/) or visit [Archive](/archive/) and [example](https://example.org/).

{{ <youtube id="dQw4w9WgXcQ" /> }}

<iframe title="Local Clip" src="https://mitchelltribe.tube/videos/embed/abc123XYZ"></iframe>

<video poster="https://media.mitchelltribe.xyz/poster.png" src="https://media.mitchelltribe.xyz/clip.mp4" controls></video>

<div data-pg-grid>
  <div>
    <a href="https://media.mitchelltribe.xyz/photo1.jpg" data-pg-open data-alt="Sunrise over water" data-caption="Morning walk">
      <img src="https://media.mitchelltribe.xyz/photo1.jpg" alt="Sunrise over water">
    </a>
  </div>
  <div data-pg-lightbox><img data-pg-img><p data-pg-cap></p><button data-pg-close>x</button></div>
</div>

| Col A | Col B |
| --- | --- |
| One | Two |
`,
  );

  // 2. Older untitled post
  fs.writeFileSync(
    path.join(dir, 'content', 'blog', '2026-12-10-bonbon-older.md'),
    `+++
title = ""
date = "2026-12-10T10:30:00-05:00"
slug = "bonbon-older"
description = "An untitled reflection about quiet mornings."
[extra]
titleless_label = "Quiet morning reflection"
+++

Just a short **untitled** entry with *emphasis*.
`,
  );

  // 3. Active untitled note (no expiry)
  fs.writeFileSync(
    path.join(dir, 'content', 'notes', '2026-12-18-active-note.md'),
    `+++
date = "2026-12-18T12:00:00-05:00"
slug = "active-note"
description = "Active untitled note body."
[extra]
post_type = "note"
is_note = true
titleless_label = "Active note label"
[extra.sticky_note]
enabled = true
active = true
expires_at = "2099-12-31T23:59:59"
+++

Active note linking to [Newest](/blog/bonbon-newest/).
`,
  );

  // 4. Expired note (expired in 2020 -> absent from /notes/index.md, kept in /archive.md and /notes/expired-note.md)
  fs.writeFileSync(
    path.join(dir, 'content', 'notes', '2020-05-01-expired-note.md'),
    `+++
title = "Expired Note Retained"
date = "2020-05-01T12:00:00-04:00"
slug = "expired-note"
[extra]
post_type = "note"
is_note = true
[extra.sticky_note]
enabled = true
active = false
expires_at = "2020-06-01T23:59:59"
+++

This note expired from the Notes index but stays in Archive and at its permalink.
`,
  );

  // 5. Draft canary (must NEVER appear anywhere in BonBon output)
  fs.writeFileSync(
    path.join(dir, 'content', 'blog', '2026-12-25-draft-canary.md'),
    `+++
title = "Secret Draft Canary"
date = "2026-12-25T12:00:00-05:00"
slug = "draft-canary"
draft = true
+++

SECRET_BONBON_DRAFT_CANARY_DO_NOT_PUBLISH
`,
  );

  return dir;
}

test('site metadata allowlists only public fields and excludes email/secrets', () => {
  const toml = fs.readFileSync(path.join(ROOT, 'config.toml'), 'utf8');
  const meta = readSiteMeta(toml);
  assert.equal(meta.baseUrl, 'https://michaelreflects.com');
  assert.equal(meta.author, 'Michael Mitchell');
  assert.equal(meta.rssUrl, 'https://michaelreflects.com/rss.xml');
  assert.ok(!JSON.stringify(meta).includes('michael@michaelmitchell.email'));
  assert.ok(!JSON.stringify(meta).includes('site_wm6pfc0ogNcPkDau'));
});

test('HTML-to-BonBon Markdown handles embeds, photo grids, internal links, and strips raw HTML/templates', () => {
  const mdRoutes = new Map([
    ['/', 'index.md'],
    ['/archive/', 'archive.md'],
    ['/blog/target/', 'blog/target.md'],
    ['/notes/a/', 'notes/a.md'],
  ]);
  const redirects = new Map([['/notes/old-note/', '/blog/target/']]);
  const html = `
    <data class="p-summary" value="hidden"></data>
    <p>See <a href="https://michaelreflects.com/blog/target/">target</a>, <a href="/notes/old-note/">redirected</a>, and <a href="javascript:alert(1)">bad</a>.</p>
    <iframe title="YouTube video" src="https://www.youtube.com/embed/abc123def45"></iframe>
    <iframe title="Walk" src="https://mitchelltribe.tube/videos/embed/vid99"></iframe>
    <video poster="https://media.mitchelltribe.xyz/p.jpg" src="https://media.mitchelltribe.xyz/v.mp4"></video>
    <div data-pg-grid>
      <a href="https://media.mitchelltribe.xyz/g.jpg" data-pg-open data-alt="Sky" data-caption="Evening sky"><img src="https://media.mitchelltribe.xyz/g.jpg" alt="Sky"></a>
      <div data-pg-lightbox><button data-pg-close>x</button></div>
    </div>
    <p>Stray {% if x %}code{% endif %} and {{ bad_var }} stay out.</p>
  `;
  const md = htmlToBonbonMarkdown(html, {
    pageUrl: 'https://michaelreflects.com/blog/source/',
    baseUrl: 'https://michaelreflects.com',
    fromRelMd: 'blog/source.md',
    mdRoutes,
    redirects,
  });
  assert.match(md, /\[target\]\(target\.md\)/);
  assert.match(md, /\[redirected\]\(target\.md\)/);
  assert.ok(!md.includes('javascript:'));
  assert.match(md, /\[Watch video on YouTube\]\(https:\/\/www\.youtube\.com\/watch\?v=abc123def45\)/);
  assert.match(md, /\[Watch video: Walk\]\(https:\/\/mitchelltribe\.tube\/videos\/watch\/vid99\)/);
  assert.match(md, /!\[Video preview\]\(https:\/\/media\.mitchelltribe\.xyz\/p\.jpg\)/);
  assert.match(md, /\[Watch video\]\(https:\/\/media\.mitchelltribe\.xyz\/v\.mp4\)/);
  assert.match(md, /!\[Sky\]\(https:\/\/media\.mitchelltribe\.xyz\/g\.jpg\)/);
  assert.match(md, /\*Evening sky\*/);
  assert.ok(!md.includes('data-pg-lightbox') && !md.includes('<button') && !md.includes('p-summary'));
  assert.ok(!md.includes('{%') && !md.includes('bad_var'));
});

test('end-to-end Zola build: home->archive->story navigation, expiry, draft canary, SocialSpec isolation, rebuild cleanup, and HTTP Content-Type', async () => {
  const dir = makeMiniJournalFixture();
  try {
    const pub = path.join(dir, 'public');
    execFileSync(ZOLA_BIN, ['--root', dir, 'build'], { stdio: 'pipe' });

    // Pre-seed Haalee's SocialSpec files in public/.well-known to verify BonBon leaves them untouched.
    const wk = path.join(pub, '.well-known');
    fs.mkdirSync(wk, { recursive: true });
    fs.writeFileSync(path.join(wk, 'about.md'), '# SocialSpec About\n');
    fs.writeFileSync(path.join(wk, 'contact.vcf'), 'BEGIN:VCARD\r\nEND:VCARD\r\n');
    fs.writeFileSync(path.join(wk, 'following.opml'), '<opml version="2.0"/>\n');

    const res = generateBonbon(pub, dir);
    assert.equal(res.totalEntries, 4, 'Expected 2 posts + 2 notes (draft excluded)');
    assert.equal(res.activeNoteCount, 1, 'Only non-expired note is active');

    // SocialSpec files remain untouched
    assert.equal(fs.readFileSync(path.join(wk, 'about.md'), 'utf8'), '# SocialSpec About\n');
    assert.equal(fs.readFileSync(path.join(wk, 'contact.vcf'), 'utf8'), 'BEGIN:VCARD\r\nEND:VCARD\r\n');
    assert.equal(fs.readFileSync(path.join(wk, 'following.opml'), 'utf8'), '<opml version="2.0"/>\n');

    // Draft canary is completely absent everywhere
    assert.equal(fs.existsSync(path.join(pub, 'blog', 'draft-canary.md')), false);
    for (const rel of res.writtenFiles) {
      const txt = fs.readFileSync(path.join(pub, rel), 'utf8');
      assert.ok(!txt.includes('SECRET_BONBON_DRAFT_CANARY_DO_NOT_PUBLISH'), `Draft leaked into ${rel}`);
      assert.ok(!txt.includes('DO_NOT_LEAK_INTERNAL_META'), `Internal front matter leaked into ${rel}`);
      assert.ok(!txt.includes('stats_word_count'), `Internal stat leaked into ${rel}`);
    }

    // 1. Navigate Home -> Archive -> Story -> Previous -> Next -> Parent
    const home = parseFrontMatter(fs.readFileSync(path.join(pub, 'index.md'), 'utf8'));
    assert.equal(home.fields.urlFirstChild, 'archive.md');
    assert.match(home.body, /\[Archive \(4 entries\)\]\(archive\.md\)/);
    assert.match(home.body, /\[Notes \(1 active\)\]\(notes\/index\.md\)/);
    assert.match(home.body, /blog\/bonbon-newest\.md/);
    assert.ok(!home.body.includes('notes/active-note.md'), 'Home posts list excludes notes just like HTML home');

    const archivePath = path.join(pub, home.fields.urlFirstChild);
    const archive = parseFrontMatter(fs.readFileSync(archivePath, 'utf8'));
    assert.equal(archive.fields.urlParent, 'index.md');
    assert.equal(archive.fields.urlFirstChild, 'blog/bonbon-newest.md');
    assert.match(archive.body, /notes\/active-note\.md/);
    assert.match(archive.body, /notes\/expired-note\.md/, 'Expired note is retained in Archive');

    const newestPath = path.join(pub, archive.fields.urlFirstChild);
    const newest = parseFrontMatter(fs.readFileSync(newestPath, 'utf8'));
    assert.equal(newest.fields.title, 'BonBon Newest Story');
    assert.equal(newest.fields.urlParent, '../archive.md');
    assert.equal(newest.fields.urlNext, undefined);
    assert.equal(newest.fields.urlPrev, '../notes/active-note.md');
    assert.match(newest.body, /\[earlier story\]\(bonbon-older\.md\)/, 'Internal link rewritten within edition');
    assert.match(newest.body, /\[Archive\]\(\.\.\/archive\.md\)/);
    assert.match(newest.body, /Watch video on YouTube/);
    assert.match(newest.body, /Watch video: Local Clip/);
    assert.match(newest.body, /!\[Sunrise over water\]\(https:\/\/media\.mitchelltribe\.xyz\/photo1\.jpg\)/);
    assert.match(newest.body, /\| Col A \| Col B \|/);

    // Follow urlPrev -> active note -> urlPrev -> older untitled post -> urlNext -> active note -> urlParent -> notes/index.md
    const activeNotePath = path.resolve(path.dirname(newestPath), newest.fields.urlPrev);
    const activeNote = parseFrontMatter(fs.readFileSync(activeNotePath, 'utf8'));
    assert.match(activeNote.fields.title, /Active note label/);
    assert.equal(activeNote.fields.urlParent, 'index.md');
    assert.equal(activeNote.fields.urlNext, '../blog/bonbon-newest.md');
    assert.equal(activeNote.fields.urlPrev, '../blog/bonbon-older.md');

    const olderPath = path.resolve(path.dirname(activeNotePath), activeNote.fields.urlPrev);
    const older = parseFrontMatter(fs.readFileSync(olderPath, 'utf8'));
    assert.match(older.fields.title, /Quiet morning reflection/);
    assert.equal(older.fields.urlNext, '../notes/active-note.md');
    assert.equal(older.fields.urlPrev, '../notes/expired-note.md');

    // Expired note absent from /notes/index.md, retained at permalink with urlParent -> ../archive.md
    const notesIdx = parseFrontMatter(fs.readFileSync(path.join(pub, 'notes', 'index.md'), 'utf8'));
    assert.match(notesIdx.body, /active-note\.md/);
    assert.ok(!notesIdx.body.includes('expired-note.md'), 'Expired note must not appear on /notes/index.md');
    const expired = parseFrontMatter(fs.readFileSync(path.join(pub, 'notes', 'expired-note.md'), 'utf8'));
    assert.equal(expired.fields.urlParent, '../archive.md');

    // bonbon.json and toc.opml
    const bonbonJson = JSON.parse(fs.readFileSync(path.join(wk, 'bonbon.json'), 'utf8'));
    assert.equal(bonbonJson.urlMirrorOf, 'https://michaelreflects.com/');
    const tocOpml = fs.readFileSync(path.join(wk, 'toc.opml'), 'utf8');
    assert.match(tocOpml, /https:\/\/michaelreflects\.com\/blog\/bonbon-newest\.md/);
    assert.ok(!tocOpml.includes('draft-canary'));

    // 2. Verify local HTTP serving with proposed Content-Type headers + HTML compatibility
    const server = http.createServer((req, resHttp) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      let filePath = path.join(pub, cleanUrl.replace(/^\/+/, ''));
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        resHttp.writeHead(404);
        resHttp.end('Not found');
        return;
      }
      const ct = filePath.endsWith('.md')
        ? 'text/markdown; charset=utf-8'
        : filePath.endsWith('.opml')
          ? 'text/x-opml; charset=utf-8'
          : filePath.endsWith('.json')
            ? 'application/json; charset=utf-8'
            : 'text/html; charset=utf-8';
      resHttp.writeHead(200, { 'Content-Type': ct });
      resHttp.end(fs.readFileSync(filePath));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address();
      const base = `http://127.0.0.1:${port}`;
      const mdResp = await fetch(`${base}/index.md`, { headers: { Accept: 'text/markdown, text/x-opml' } });
      assert.equal(mdResp.status, 200);
      assert.equal(mdResp.headers.get('content-type'), 'text/markdown; charset=utf-8');
      assert.match(await mdResp.text(), /# \{\{page\.title\}\}/);

      const htmlResp = await fetch(`${base}/`, { headers: { Accept: 'text/html' } });
      assert.equal(htmlResp.status, 200);
      assert.equal(htmlResp.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.match(await htmlResp.text(), /<!DOCTYPE html>/i);

      const postHtmlResp = await fetch(`${base}/blog/bonbon-newest/`);
      assert.equal(postHtmlResp.status, 200);
      const postMdResp = await fetch(`${base}/blog/bonbon-newest.md`);
      assert.equal(postMdResp.status, 200);
      assert.equal(postMdResp.headers.get('content-type'), 'text/markdown; charset=utf-8');
    } finally {
      server.close();
    }

    // 3. Rebuild after edit and removal leaves ZERO stale pages
    const newestSrc = path.join(dir, 'content', 'blog', '2026-12-20-bonbon-newest.md');
    fs.writeFileSync(
      newestSrc,
      fs.readFileSync(newestSrc, 'utf8').replace('BonBon Newest Story', 'BonBon Edited Story'),
    );
    execFileSync(ZOLA_BIN, ['--root', dir, 'build'], { stdio: 'pipe' });
    generateBonbon(pub, dir);
    assert.match(fs.readFileSync(path.join(pub, 'blog', 'bonbon-newest.md'), 'utf8'), /title: "BonBon Edited Story"/);

    // Delete older post and rebuild -> stale blog/bonbon-older.md must be gone
    fs.rmSync(path.join(dir, 'content', 'blog', '2026-12-10-bonbon-older.md'));
    execFileSync(ZOLA_BIN, ['--root', dir, 'build'], { stdio: 'pipe' });
    // Even plant a fake stale .md file to prove generateBonbon prunes stale pages on incremental runs too
    fs.writeFileSync(path.join(pub, 'blog', 'bonbon-older.md'), 'STALE');
    const afterRemove = generateBonbon(pub, dir);
    assert.equal(afterRemove.totalEntries, 3);
    assert.equal(fs.existsSync(path.join(pub, 'blog', 'bonbon-older.md')), false, 'Removed post .md must not linger');
    assert.ok(!fs.readFileSync(path.join(pub, 'archive.md'), 'utf8').includes('bonbon-older.md'));
    const updatedActive = parseFrontMatter(fs.readFileSync(path.join(pub, 'notes', 'active-note.md'), 'utf8'));
    assert.equal(updatedActive.fields.urlPrev, 'expired-note.md', 'Neighbor link updated after removal');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('proposed _headers BonBon Content-Type rules pass CSP Phase 3 header gate unchanged', () => {
  const baseHeaders = fs.readFileSync(path.join(ROOT, 'static', '_headers'), 'utf8');
  const policy = fs.readFileSync(path.join(ROOT, 'csp', 'phase3.policy'), 'utf8');
  const proposed =
    baseHeaders.trimEnd() +
    '\n\n/*.md\n  Content-Type: text/markdown; charset=utf-8\n\n/.well-known/toc.opml\n  Content-Type: text/x-opml; charset=utf-8\n\n/.well-known/bonbon.json\n  Content-Type: application/json; charset=utf-8\n';
  assert.deepEqual(checkHeaders(proposed, '3-enforce', policy), []);
});

test('route helpers reject traversal and compute clean relative links', () => {
  assert.equal(htmlRouteToMdRelPath('/'), 'index.md');
  assert.equal(htmlRouteToMdRelPath('/archive/'), 'archive.md');
  assert.equal(htmlRouteToMdRelPath('/notes/'), 'notes/index.md');
  assert.equal(htmlRouteToMdRelPath('/blog/hello/'), 'blog/hello.md');
  assert.equal(relativeMdHref('blog/a.md', 'notes/b.md'), '../notes/b.md');
  assert.equal(relativeMdHref('notes/a.md', 'notes/index.md'), 'index.md');
  assert.throws(() => htmlRouteToMdRelPath('/../secret/'), /unsafe BonBon route/i);
  assert.throws(() => htmlRouteToMdRelPath('/.well-known/about/'), /unsafe BonBon route/i);
  assert.match(buildFrontMatter({ title: 'Hello', author: 'Michael' }), /^---\ntitle: "Hello"\nauthor: "Michael"\n---$/);
});
