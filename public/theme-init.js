(function () {
  try {
    var saved = localStorage.getItem('zeroegress-theme');
    var isDark = saved ? saved === 'dark' : true;
    if (!isDark) {
      document.documentElement.classList.remove('dark');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', '#f8fafc');
    } else {
      document.documentElement.classList.add('dark');
    }
  } catch (e) {}
})();
