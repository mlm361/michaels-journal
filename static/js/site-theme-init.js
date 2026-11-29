// JOURNAL-CSP-01 Phase 3 step 2: theme before first paint (was inline base.1 in
// themes/ergo/templates/base.html). Loaded as a blocking <script src> right after the
// #themeCSS link, so dark readers switch that same element before the first paint.
(function () {
  var storedTheme = localStorage.getItem('ergo-theme');
  var t = storedTheme === 'dark' ? 'dark' : 'default';
  if (storedTheme !== t) localStorage.setItem('ergo-theme', t);
  document.documentElement.dataset.theme = t;
  document.documentElement.classList.toggle('theme-dark', t === 'dark');
  document.documentElement.classList.toggle('theme-default', t !== 'dark');
  if (t === 'dark') document.getElementById('themeCSS').href = '/dark.css';
})();

// WCAG 2.2.2 (Pause, Stop, Hide): the motion switch, set before the first paint so nothing
// starts moving and then stops. A saved choice wins; with none, follow the device's
// reduced-motion setting. /js/site-motion.js wires the button and announces changes.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('journal-motion'); } catch (e) {}
  var reduce = typeof matchMedia === 'function' && !!matchMedia('(prefers-reduced-motion: reduce)').matches;
  var off = saved === 'off' || (saved !== 'on' && reduce);
  document.documentElement.classList.toggle('motion-off', off);
})();
