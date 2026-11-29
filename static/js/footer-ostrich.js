// Footer Nostr ostrich (JOURNAL-FOOTER-NOSTR-01). The markup shows the still icon. When the
// icon first scrolls into view, this swaps in the animated AVIF (which plays 4 times, about
// 3.5 s) and puts the still icon back 4 s after the animation has loaded, so the movement
// always stops within 5 s (WCAG 2.2.2) even where a browser ignores the file's play count.
// Reduced motion, no IntersectionObserver or no JavaScript: the still icon only.
(function () {
  var img = document.querySelector('img[data-anim-src]');
  if (!img || !('IntersectionObserver' in window)) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // The top-bar motion switch (WCAG 2.2.2): paused motion keeps the still icon.
  var de = document.documentElement;
  var motionOff = function () { return !!(de && de.classList && de.classList.contains('motion-off')); };
  if (motionOff()) return;
  var still = img.getAttribute('src');
  var io = new IntersectionObserver(function (entries) {
    if (!entries.some(function (e) { return e.isIntersecting; })) return;
    io.disconnect();
    if (motionOff()) return;
    if (document.addEventListener) {
      document.addEventListener('journal:motion', function (e) { if (e.detail && e.detail.off) img.src = still; });
    }
    img.addEventListener('load', function () {
      setTimeout(function () { img.src = still; }, 4000);
    }, { once: true });
    img.src = img.getAttribute('data-anim-src');
  });
  io.observe(img);
})();

// Colophon demo (/colophon/#motion): a button plays the ostrich once, for 4 s, on request.
// Motion the visitor starts is allowed even with motion paused. The animated file comes from
// the footer icon's data-anim-src, so the demo image carries no data-anim-src of its own.
(function () {
  if (!document.querySelectorAll) return;
  var footer = document.querySelector('img[data-anim-src]');
  var buttons = document.querySelectorAll('[data-ostrich-replay]');
  if (!footer || !buttons.length) return;
  var anim = footer.getAttribute('data-anim-src');
  Array.prototype.forEach.call(buttons, function (btn) {
    var demo = document.getElementById(btn.getAttribute('data-ostrich-replay'));
    if (!demo) return;
    var still = demo.getAttribute('src');
    var timer = null;
    btn.addEventListener('click', function () {
      if (timer) clearTimeout(timer);
      btn.disabled = true;
      demo.src = anim + '#' + Date.now();
      timer = setTimeout(function () { demo.src = still; btn.disabled = false; timer = null; }, 4500);
    });
  });
})();
