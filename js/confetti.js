(function (global) {
  'use strict';

  // Minimalist glass UI uses subtle CSS pulse/transitions instead of particle confetti
  global.KramaConfetti = {
    burst: function () {},
    clear: function () {}
  };
})(typeof window !== 'undefined' ? window : globalThis);
