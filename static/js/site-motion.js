// WCAG 2.2.2 (Pause, Stop, Hide): the "Pause motion" switch, in the display menu at the right
// end of the top bar (with the light/dark switch, which site-menu.js binds).
// /js/site-theme-init.js sets html.motion-off before the first paint. This file:
//  - opens and closes the display menu (#nav-settings-button, #nav-settings-panel);
//  - wires #motion-toggle, saves the choice in localStorage ('journal-motion') and fires a
//    'journal:motion' event ({ detail: { off } }) that the footer counter, the weather card and
//    the gallery slideshow listen for (CSS in _menu.scss and weather*.css does the rest);
//  - gives looping clips in posts (old GIFs turned into video) the browser's own controls;
//  - plays each home-page card clip once it is in view, for 4 s, then stops it.
(function () {
  var KEY = 'journal-motion';
  var html = document.documentElement;
  var btn = document.getElementById('motion-toggle');

  function isOff() { return html.classList.contains('motion-off'); }

  function label() {
    if (!btn) return;
    var off = isOff();
    var icon = btn.querySelector('.motion-icon');
    var text = btn.querySelector('.motion-label');
    if (icon) icon.textContent = off ? '▶' : '⏸';
    if (text) text.textContent = off ? 'Play motion' : 'Pause motion';
    btn.setAttribute('aria-label', off ? 'Play motion' : 'Pause motion');
    btn.title = off ? 'Motion is paused. Play animations and live updates' : 'Pause animations and live updates';
  }

  function pauseAllVideos() {
    var videos = document.querySelectorAll('video');
    for (var i = 0; i < videos.length; i++) if (!videos[i].paused) videos[i].pause();
  }

  function set(off) {
    html.classList.toggle('motion-off', off);
    try { localStorage.setItem(KEY, off ? 'off' : 'on'); } catch (e) {}
    label();
    if (off) pauseAllVideos();
    var ev;
    try { ev = new CustomEvent('journal:motion', { detail: { off: off } }); } catch (e) { ev = null; }
    if (ev) document.dispatchEvent(ev);
  }

  if (btn) btn.addEventListener('click', function () { set(!isOff()); });
  label();

  // The display menu (round button at the right end of the bar) that holds both switches.
  var menuBtn = document.getElementById('nav-settings-button');
  var panel = document.getElementById('nav-settings-panel');
  if (menuBtn && panel) {
    var openPanel = function (open) {
      panel.hidden = !open;
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    menuBtn.addEventListener('click', function () { openPanel(panel.hidden); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) { openPanel(false); menuBtn.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (!panel.hidden && e.target !== menuBtn && !menuBtn.contains(e.target) && !panel.contains(e.target)) openPanel(false);
    });
  }

  function setupVideos() {
    var i;
    // Clips in posts: keep them, but with a pause button (the browser's own controls).
    var clips = document.querySelectorAll('video[autoplay]:not(.post-card-img)');
    for (i = 0; i < clips.length; i++) {
      clips[i].controls = true;
      if (isOff()) { clips[i].autoplay = false; clips[i].pause(); }
    }
    // Home-page cards: no autoplay in the markup; play once in view for 4 s, then stop.
    var cards = document.querySelectorAll('video.post-card-img[data-card-clip]');
    if (!cards.length || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        io.unobserve(entry.target);
        if (isOff()) return;
        var v = entry.target;
        var p = v.play();
        if (p && p.catch) p.catch(function () {});
        setTimeout(function () { v.pause(); }, 4000);
      });
    });
    for (i = 0; i < cards.length; i++) io.observe(cards[i]);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupVideos);
  else setupVideos();
})();
