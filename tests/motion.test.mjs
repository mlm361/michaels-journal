// JOURNAL-MOTION-01 (WCAG 2.2.2 Pause, Stop, Hide): the top-bar motion switch, what it stops,
// the home-card and in-post clips, the colophon section and badges, the RSS author fix and the
// removed IE meta.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function classList(initial = []) {
  const set = new Set(initial);
  return {
    set,
    contains: (n) => set.has(n),
    toggle(name, force) {
      const on = force === undefined ? !set.has(name) : Boolean(force);
      if (on) set.add(name); else set.delete(name);
      return on;
    },
  };
}
function storage(entries = []) {
  const map = new Map(entries);
  const writes = [];
  return { writes, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { writes.push([k, v]); map.set(k, String(v)); } };
}

function runInit({ saved, reduce = false } = {}) {
  const html = { classList: classList(), dataset: {} };
  const localStorage = storage(saved === undefined ? [] : [['journal-motion', saved]]);
  const document = { documentElement: html, getElementById: () => ({ href: '' }) };
  const context = { document, localStorage };
  if (reduce !== null) context.matchMedia = (q) => ({ matches: reduce && q === '(prefers-reduced-motion: reduce)' });
  vm.runInNewContext(read('static/js/site-theme-init.js'), context);
  return html.classList.set.has('motion-off');
}

test('init: a saved choice wins; with none, follow the reduced-motion setting', () => {
  assert.equal(runInit({}), false);
  assert.equal(runInit({ reduce: true }), true);
  assert.equal(runInit({ saved: 'off' }), true);
  assert.equal(runInit({ saved: 'on', reduce: true }), false);
  assert.equal(runInit({ saved: 'junk', reduce: true }), true);
  assert.equal(runInit({ reduce: null }), false, 'no matchMedia: motion stays on');
});

function runSwitch({ off = false } = {}) {
  const html = { classList: classList(off ? ['motion-off'] : []) };
  const listeners = {};
  const btn = {
    attrs: {}, title: '',
    icon: { textContent: '' }, text: { textContent: '' },
    querySelector(sel) { return sel === '.motion-icon' ? this.icon : sel === '.motion-label' ? this.text : null; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { listeners[type] = fn; },
  };
  const video = { paused: false, pause() { this.paused = true; } };
  const events = [];
  const localStorage = storage();
  const document = {
    documentElement: html,
    readyState: 'complete',
    getElementById: (id) => (id === 'motion-toggle' ? btn : null),
    querySelectorAll: (sel) => (sel === 'video' ? [video] : []),
    dispatchEvent: (e) => events.push(e),
    addEventListener() {},
  };
  function CustomEvent(type, init) { this.type = type; this.detail = init.detail; }
  vm.runInNewContext(read('static/js/site-motion.js'), { document, localStorage, CustomEvent, window: {}, setTimeout });
  return { html, btn, click: () => listeners.click(), video, events, localStorage };
}

test('switch: labels the button, toggles the class, saves the choice, pauses video, announces it', () => {
  const r = runSwitch();
  assert.equal(r.btn.text.textContent, 'Pause motion');
  assert.equal(r.btn.attrs['aria-label'], 'Pause motion');
  r.click();
  assert.ok(r.html.classList.set.has('motion-off'));
  assert.equal(r.btn.text.textContent, 'Play motion');
  assert.deepEqual(r.localStorage.writes, [['journal-motion', 'off']]);
  assert.equal(r.video.paused, true);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].type, 'journal:motion');
  assert.deepEqual({ ...r.events[0].detail }, { off: true });
  r.click();
  assert.ok(!r.html.classList.set.has('motion-off'));
  assert.deepEqual(r.localStorage.writes.at(-1), ['journal-motion', 'on']);
  assert.deepEqual({ ...r.events[1].detail }, { off: false });
  assert.equal(runSwitch({ off: true }).btn.text.textContent, 'Play motion');
});

test('markup: both switches sit in the display menu every page uses, after site-menu.js', () => {
  const menu = read('templates/menu.html');
  const panel = menu.slice(menu.indexOf('<div class="nav-settings-panel" id="nav-settings-panel" hidden>'), menu.indexOf('</div>', menu.indexOf('nav-settings-panel" hidden')));
  assert.match(menu, /<button class="nav-settings-button" id="nav-settings-button" type="button" aria-expanded="false" aria-controls="nav-settings-panel" aria-label="Display settings: theme and motion"/);
  assert.match(panel, /<button class="motion-toggle" id="motion-toggle" type="button" aria-label="Pause motion">/);
  assert.match(panel, /<button class="theme-toggle" id="theme-toggle" aria-label="Toggle theme">/);
  assert.ok(menu.indexOf('/js/site-menu.js') < menu.indexOf('<script src="/js/site-motion.js"></script>'));
  // The rules live in their own versioned file, loaded right after #themeCSS, so a cached
  // default.css/dark.css (max-age 14400) cannot hide the new control (Sally R4 P2).
  const css = read('static/css/nav-settings.css');
  assert.match(css, /\.nav-settings \{\s*position: absolute;\s*top: 50%;\s*right: 1rem;/, 'pinned to the right end of the fixed bar');
  assert.match(css, /\.nav-settings-panel\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.nav-settings-panel \.theme-toggle,\s*\.nav-settings-panel \.motion-toggle \{\s*display: flex;/, 'light/dark reachable at every width, over the old mobile hide');
  assert.match(css, /html\.theme-dark \{\s*--ns-background: #282a36;/);
  assert.match(css, /html\.motion-off #townsquare-root \*/);
  const base = read('themes/ergo/templates/base.html');
  const theme = base.indexOf('<link id="themeCSS"');
  const own = base.indexOf('<link rel="stylesheet" href="/css/nav-settings.css?v=20261129">');
  assert.ok(theme !== -1 && own > theme && own < base.indexOf('{% endblock head %}'), 'after the theme CSS, in the head');
  assert.doesNotMatch(read('themes/ergo/sass/_menu.scss'), /nav-settings|motion-toggle|motion-off/, 'theme CSS stays as live');
});

test('display menu: opens and closes, Escape closes and returns focus, outside click closes', () => {
  const listeners = {}; const docListeners = {};
  const panel = { hidden: true, contains: (t) => t === 'inside' };
  const menuBtn = { attrs: {}, focused: false, setAttribute(k, v) { this.attrs[k] = v; }, contains: () => false, focus() { this.focused = true; },
    addEventListener: (t, fn) => { listeners[t] = fn; } };
  const document = {
    documentElement: { classList: classList() }, readyState: 'complete',
    getElementById: (id) => ({ 'nav-settings-button': menuBtn, 'nav-settings-panel': panel })[id] || null,
    querySelectorAll: () => [], dispatchEvent() {},
    addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
  };
  vm.runInNewContext(read('static/js/site-motion.js'), { document, localStorage: storage(), CustomEvent: function () {}, window: {}, setTimeout });
  listeners.click();
  assert.equal(panel.hidden, false); assert.equal(menuBtn.attrs['aria-expanded'], 'true');
  docListeners.click.forEach((fn) => fn({ target: 'inside' }));
  assert.equal(panel.hidden, false, 'a click inside the panel keeps it open');
  docListeners.keydown.forEach((fn) => fn({ key: 'Escape' }));
  assert.equal(panel.hidden, true); assert.equal(menuBtn.focused, true); assert.equal(menuBtn.attrs['aria-expanded'], 'false');
  listeners.click();
  docListeners.click.forEach((fn) => fn({ target: 'elsewhere' }));
  assert.equal(panel.hidden, true);
});

test('photo zoom: skips [data-no-lightbox] areas so the validator buttons keep their links', () => {
  const src = read('static/js/site-page.js');
  let handler = null;
  const appended = [];
  const ovImg = {};
  const open = new Set();
  const ovClasses = { add: (n) => open.add(n), remove: (n) => open.delete(n), contains: (n) => open.has(n) };
  const ov = { classList: ovClasses, setAttribute() {}, addEventListener() {}, querySelector: () => ovImg };
  const content = { addEventListener: (type, fn) => { if (type === 'click') handler = fn; } };
  const document = {
    documentElement: { classList: classList() },
    body: { appendChild: (n) => appended.push(n), style: {} },
    createElement: () => ov,
    addEventListener() {}, getElementById: () => null, querySelectorAll: () => [],
    querySelector: (sel) => (sel === '.e-content' ? content : null),
  };
  vm.runInNewContext(src, { document, window: { addEventListener() {}, scrollY: 0 }, Date, Math, setInterval: () => 1, clearInterval() {} });
  assert.ok(handler, 'the zoom binds to the post body');
  const click = (inMarked, href) => {
    const link = { href, getAttribute: () => href };
    const img = { currentSrc: '/img/badges/w3c-valid-css.avif', closest: (s) => (s === 'a' ? link : null) };
    const target = { closest: (s) => (s === '[data-no-lightbox]' ? (inMarked ? {} : null) : s === 'a' ? link : s === 'img' ? img : null) };
    let prevented = false;
    handler({ target, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(click(true, 'https://jigsaw.w3.org/css-validator/'), false, 'a marked button follows its link');
  assert.equal(ov.classList.contains('is-open'), false);
  assert.equal(click(false, 'https://example.com/page'), true, 'an unmarked post image still opens the zoom');
  assert.equal(ov.classList.contains('is-open'), true);
  assert.match(read('content/colophon.md'), /<div class="official-badges" data-no-lightbox aria-label="Validator buttons">/);
  assert.match(read('static/css/badges.css'), /\.official-badges a img \{\n  cursor: pointer;/);
});

test('uptime counter: ticks only while motion is on', () => {
  const src = read('static/js/site-page.js');
  const timers = new Map();
  let nextId = 1;
  const listeners = {};
  const html = { classList: classList(['motion-off']) };
  const document = {
    documentElement: html,
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  };
  const context = {
    document, window: { addEventListener() {}, scrollY: 0 }, Date, Math,
    setInterval: (fn, ms) => { const id = nextId++; timers.set(id, ms); return id; },
    clearInterval: (id) => timers.delete(id),
  };
  vm.runInNewContext(src, context);
  assert.equal(timers.size, 0, 'paused at load: no ticking');
  listeners['journal:motion'].forEach((fn) => fn({ detail: { off: false } }));
  assert.deepEqual([...timers.values()], [1000]);
  listeners['journal:motion'].forEach((fn) => fn({ detail: { off: true } }));
  assert.equal(timers.size, 0);
});

test('weather: refresh and "ago" ticks skip while paused; CSS stops the animations and says so', () => {
  const js = read('static/js/weather.js');
  assert.match(js, /setInterval\(function \(\) \{ if \(!motionOff\(\)\) load\(doc\); \}, REFRESH_MS\)/);
  assert.match(js, /setInterval\(function \(\) \{ if \(!motionOff\(\)\) tickAgo\(doc\); \}, 60 \* 1000\)/);
  assert.match(js, /if \(reduceMotion \|\| motionOff\(\) \|\| !root\.requestAnimationFrame\)/);
  assert.match(read('static/css/weather.css'), /html\.motion-off \.wx \*, html\.motion-off \.wx \*::before, html\.motion-off \.wx \*::after \{ animation: none !important;/);
  assert.match(read('static/css/weather.css'), /html\.motion-off \.wx-ago::after \{ content: " \\00b7  live updates paused"; \}/, 'two spaces: the first ends the escape');
  assert.match(read('static/css/weather-page.css'), /html\.motion-off \.wx-animate \.wx-tile \{ opacity: 1; transform: none; \}/);
});

test('clips: home cards have no autoplay or loop; the three post clips have controls', () => {
  const index = read('themes/ergo/templates/index.html');
  assert.doesNotMatch(index, /<video[^>]*\bautoplay\b[^>]*\bloop\b/);
  assert.match(index, /<video class="post-card-img" data-card-clip muted playsinline/);
  for (const f of ['2015-12-24-remember.md', '2019-09-01-hurricane-dorian.md', '2023-04-09-easter-celebrating-the-resurrection-of-jesus-christ.md']) {
    assert.match(read(`content/blog/${f}`), /<video autoplay loop muted playsinline controls /);
  }
  const looping = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (rel.endsWith('.md') && /<video(?![^>]*\bcontrols\b)[^>]*\bautoplay\b[^>]*>/.test(read(rel))) looping.push(rel);
    }
  };
  walk('content');
  assert.deepEqual(looping, [], 'every autoplaying clip in content has controls');
});

test('ostrich: stays still while motion is paused; the colophon demo plays once for 4.5 s on request', () => {
  const src = read('static/js/footer-ostrich.js');
  let observed = 0;
  const footer = { attrs: { src: 'still', 'data-anim-src': 'anim' }, getAttribute(n) { return this.attrs[n]; } };
  const demo = { src: 'still-demo', getAttribute: () => 'still-demo' };
  const btnListeners = {};
  const btn = { disabled: false, getAttribute: () => 'ostrich-demo', addEventListener: (t, fn) => { btnListeners[t] = fn; } };
  const timers = [];
  const document = {
    documentElement: { classList: classList(['motion-off']) },
    querySelector: (sel) => (sel === 'img[data-anim-src]' ? footer : null),
    querySelectorAll: (sel) => (sel === '[data-ostrich-replay]' ? [btn] : []),
    getElementById: (id) => (id === 'ostrich-demo' ? demo : null),
  };
  function IntersectionObserver() { this.observe = () => { observed++; }; }
  const window = { IntersectionObserver, matchMedia: () => ({ matches: false }) };
  vm.runInNewContext(src, { document, window, IntersectionObserver, Array, Date, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {} });
  assert.equal(observed, 0, 'paused: the footer icon is never watched');
  btnListeners.click();
  assert.match(demo.src, /^anim#\d+$/);
  assert.equal(btn.disabled, true);
  assert.equal(timers.at(-1).ms, 4500);
  timers.at(-1).fn();
  assert.equal(demo.src, 'still-demo');
  assert.equal(btn.disabled, false);
  assert.doesNotMatch(read('content/colophon.md'), /data-anim-src/, 'the demo must not take over the footer icon');
});

test('slideshow: starts paused and pauses again when motion is off', () => {
  const src = read('static/js/page-gallery-slideshow.js');
  assert.match(src, /if \(document\.documentElement\.classList\.contains\('motion-off'\)\) pause\(\);/);
  assert.match(src, /addEventListener\('journal:motion', function \(e\) \{\s*if \(e\.detail && e\.detail\.off && isPlaying\) pause\(\);/);
});

test('colophon and privacy: the motion section, the feed and motion badges, the privacy badges', () => {
  const col = read('content/colophon.md');
  assert.match(col, /^## Motion$/m);
  assert.match(col, /https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\/pause-stop-hide\.html/);
  for (const href of [
    'https://validator.w3.org/feed/check.cgi?url=https%3A%2F%2Fmichaelreflects.com%2Fatom.xml',
    'https://validator.w3.org/feed/check.cgi?url=https%3A%2F%2Fmichaelreflects.com%2Frss.xml',
    'https://validator.jsonfeed.org/?url=https%3A%2F%2Fmichaelreflects.com%2Ffeed.json',
    '#motion',
  ]) assert.ok(col.includes(`href="${href}"`), href);
  assert.match(col, /\/css\/badges\.css/);
  // Official W3C buttons where a validator publishes one (self-hosted AVIF, 88x31); ours elsewhere.
  // Mine in the same 88x31 style where no official button exists (HTML5, JSON Feed).
  for (const name of ['w3c-valid-atom', 'w3c-valid-rss', 'w3c-valid-css', 'journal-valid-html5', 'journal-valid-jsonfeed']) {
    assert.match(col, new RegExp(`<img src="/img/badges/${name}\\.avif" width="88" height="31" alt="[^"]+">`));
    const buf = fs.readFileSync(path.join(root, `static/img/badges/${name}.avif`));
    assert.equal(buf.toString('latin1', 4, 12), 'ftypavif', `${name} is AVIF`);
  }
  assert.doesNotMatch(col, /<strong>Valid (CSS|Atom|RSS)<\/strong>/, 'no home-made badge where an official one exists');
  assert.doesNotMatch(col, /<span>(JSON Feed|Nu HTML)<\/span>/, 'the 88x31 buttons replace these pills');
  assert.match(col, /https:\/\/www\.w3\.org\/html\/logo\/\) \(CC BY 3\.0\)/, 'HTML5 logo credit');
  const priv = read('content/privacy.md');
  assert.match(priv, /\/css\/badges\.css/);
  assert.match(priv, /<span>Cookies<\/span><strong>None set<\/strong>/);
  assert.match(priv, /### Settings saved in your browser/);
  assert.doesNotMatch(read('static/css/colophon.css'), /\.status-badge \{/, 'badge styles live in badges.css only');
  assert.match(read('static/css/badges.css'), /\.status-badge \{/);
});

test('feeds and head: RSS names the author with dc:creator; the IE meta is gone', () => {
  const rss = read('templates/rss.xml');
  assert.match(rss, /xmlns:dc="http:\/\/purl\.org\/dc\/elements\/1\.1\/"/);
  assert.match(rss, /<dc:creator>/);
  assert.doesNotMatch(rss, /<author>{%/);
  assert.doesNotMatch(read('themes/ergo/templates/base.html'), /X-UA-Compatible/);
});
