import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const script = read('static/js/note-content.js');
const origin = 'https://michaelreflects.com';

// Render a single standalone paragraph without fetching any media.
function render(textContent) {
  const body = { children: [], dataset: {}, closest: () => null };
  const p = {
    textContent, children: [], querySelector: () => null, closest: () => body,
    replaceChildren(anchor) { this.anchor = anchor; },
    before(player) { this.player = player; },
    replaceWith(player) { this.player = player; },
  };
  body.querySelectorAll = selector => selector === ':scope > p' ? [p] : [];
  const document = {
    querySelectorAll: () => [body],
    createElement: tag => ({
      tag, classList: new Set(), setAttribute() {}, replaceChildren() {},
      append(child) { this.child = child; },
    }),
  };
  runInNewContext(script, { document, location: { origin }, URL });
  return p;
}

test('native players follow the Journal media-src policy and retain original links', () => {
  const policy = read('csp/phase3.policy').match(/\bmedia-src\s+([^;\n]+)/)[1];
  assert.deepEqual(policy.trim().split(/\s+/), ["'self'", 'https://media.mitchelltribe.xyz']);
  for (const host of [origin, 'https://media.mitchelltribe.xyz']) {
    for (const [file, tag] of [['song.mp3', 'audio'], ['clip.mp4?x=1', 'video']]) {
      const url = host + '/' + file;
      const { player, anchor } = render(url);
      assert.equal(player.tag, tag);
      assert.equal(player.src, url);
      assert.equal(anchor.href, url);
    }
  }
});

test('external and lookalike origins stay link cards without dead players', () => {
  for (const url of ['https://podcast.example/show.mp3', 'https://cdn.uploads.micro.blog/movie.mp4',
    'https://media.mitchelltribe.xyz.example/audio.ogg', 'http://media.mitchelltribe.xyz/a.mp3',
    origin + ':8443/a.webm']) {
    const { player, anchor } = render(url);
    assert.equal(player, undefined);
    assert.equal(anchor.href, url);
    assert.ok(anchor.classList.has('note-link'));
  }
});

test('the generated YouTube frames match the component permissions for both formats', () => {
  const allow = read('templates/components.html').match(/component youtube\([\s\S]*?allow="([^"]+)"/)[1];
  for (const path of ['shorts/__bvWU_mzEY', 'watch?v=__bvWU_mzEY']) {
    const { player } = render('https://www.youtube.com/' + path);
    assert.equal(player.child.allow, allow);
    assert.equal(player.child.allowFullscreen, true);
    assert.equal(player.className, path.startsWith('shorts/') ? 'youtube note-short' : 'youtube');
  }
});
