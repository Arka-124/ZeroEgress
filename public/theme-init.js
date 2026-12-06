// Day (paper) is the default, as on the Portal. Night shift only when the user picked it.
// The key is new in 5.0: older versions saved "dark" on every start, not only when chosen.
(function () {
  try {
    var isDark = localStorage.getItem('zeroegress-theme-choice') === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0d0b14' : '#efe9dc');
  } catch (e) {}
})();
