// JOURNAL-CSP-01 Phase 3 step 3: Notes page: sticky-note Expand/Collapse buttons (was inline notes.1).
(function () {
  // A cached static page may span midnight without a new Journal build.
  const pins = document.querySelector('.sticky-notes');
  if (pins && pins.querySelector('[data-pin-through]')) {
    const eastern = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
    let timer;
    function expirePins() {
      clearTimeout(timer);
      const parts = Object.fromEntries(eastern.formatToParts(new Date()).map(p => [p.type, p.value]));
      const today = parts.year + parts.month + parts.day;
      for (const note of pins.querySelectorAll('[data-pin-through]')) {
        if (note.dataset.pinThrough < today) note.remove();
      }
      if (!pins.querySelector('.sticky-note')) {
        pins.hidden = true;
        document.querySelector('[data-empty-pins]').hidden = false;
      } else if (pins.querySelector('[data-pin-through]')) {
        // Recalculate hourly for daylight saving changes, and at local midnight.
        const left = 86400 - parts.hour * 3600 - parts.minute * 60 - Number(parts.second);
        timer = setTimeout(expirePins, Math.min(3600, left) * 1000);
      }
    }
    expirePins();
    window.addEventListener('pageshow', expirePins);
    document.addEventListener('visibilitychange', expirePins);
  }

  document.querySelectorAll('[data-sticky-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var note = btn.closest('.sticky-note');
      if (!note) return;
      var expanded = note.classList.toggle('is-expanded');
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      btn.textContent = expanded ? 'Collapse' : 'Expand';
    });
  });
})();
