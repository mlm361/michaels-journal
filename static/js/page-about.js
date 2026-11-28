// JOURNAL-CSP-01 Phase 3 step 6: About page: show the current age (was the inline script in content/about.md).
(function() {
  var birthYear  = 1969;
  var birthMonth = 4; // April = 4

  var now   = new Date();
  var age   = now.getFullYear() - birthYear;
  if (now.getMonth() + 1 < birthMonth) age--;

  var el = document.getElementById('age-display');
  if (el) el.textContent = age;
})();
