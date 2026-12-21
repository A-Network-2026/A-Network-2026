/* Applies the saved or system colour theme before the page paints (no flash of the wrong theme).
 * Kept as a tiny separate file so the pages need no inline script (Content Security Policy: script-src 'self').
 * assets/js/wallet-ui.js adds the switch and keeps the choice under 'anet-theme', the key of the whole site
 * (../assets/js/theme-init.js); the older 'anet-wallet-theme' is still read. */
(function () {
  'use strict';
  var theme = null;
  try { theme = window.localStorage.getItem('anet-theme') || window.localStorage.getItem('anet-wallet-theme'); } catch (_) {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta && theme === 'dark') meta.setAttribute('content', '#0b1220');
})();
