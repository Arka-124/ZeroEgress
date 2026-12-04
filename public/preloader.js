(function () {
  var startTime = performance.now();
  var minDuration = 650;
  var maxSafetyTimeout = 3200;
  var exitDuration = 880;
  var isDismissed = false;

  function dismissPreloader() {
    if (isDismissed) return;
    isDismissed = true;

    var preloader = document.getElementById('app-preloader');
    if (!preloader) return;

    var elapsed = performance.now() - startTime;
    var remainingMs = Math.max(0, minDuration - elapsed);

    setTimeout(function () {
      preloader.classList.add('is-exiting');
      setTimeout(function () {
        if (preloader.parentNode) {
          preloader.parentNode.removeChild(preloader);
        }
      }, exitDuration);
    }, remainingMs);
  }

  var watchdogTimer = setTimeout(function () {
    dismissPreloader();
  }, maxSafetyTimeout);

  function onReady() {
    clearTimeout(watchdogTimer);
    dismissPreloader();
  }

  if (document.readyState === 'complete') {
    onReady();
  } else {
    window.addEventListener('load', onReady, { once: true });
  }

  window.addEventListener('zeroegress:app-ready', onReady, { once: true });

  document.addEventListener(
    'DOMContentLoaded',
    function () {
      setTimeout(onReady, 1000);
    },
    { once: true }
  );
})();
