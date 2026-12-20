/* ANET Core Wallet: applies the saved or system colour theme before the page paints (extension pages run no inline script). */
(function () {
  'use strict';
  var theme = null;
  try { theme = window.localStorage.getItem('acw:theme'); } catch (_) {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
