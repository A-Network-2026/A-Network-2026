/* Light/dark theme for every A Network page, the same switch as the wallet site (wallet/assets/js/wallet-ui.js).
 * Loaded with a plain <script src> early in <head> (pages keep script-src 'self'): applies the saved or system
 * theme to <html data-theme> before the page paints, then adds the switch to the app bar. One choice for the
 * whole site, kept on this device ('anet-theme'; the wallet site's older 'anet-wallet-theme' is still read). */
(function () {
  'use strict';
  var KEY = 'anet-theme';
  var COLOR = { light: '#ffffff', dark: '#0b1220' };
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function saved() {
    try {
      var value = localStorage.getItem(KEY) || localStorage.getItem('anet-wallet-theme');
      return value === 'light' || value === 'dark' ? value : null;
    } catch (_) { return null; }
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', COLOR[theme]);
    var button = document.querySelector('.theme-toggle');
    if (button) {
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.title = theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme';
    }
  }

  apply(saved() || (media && media.matches ? 'dark' : 'light'));
  if (media && media.addEventListener) {
    media.addEventListener('change', function (event) { if (!saved()) apply(event.matches ? 'dark' : 'light'); });
  }

  function addSwitch() {
    var bar = document.querySelector('.appbar-in');
    if (!bar || bar.querySelector('.theme-toggle')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'round theme-toggle';
    button.setAttribute('aria-label', 'Dark theme');
    button.innerHTML =
      '<svg class="icon-moon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>' +
      '<svg class="icon-sun" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>';
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch (_) {}
      apply(next);
    });
    // Beside the account and menu buttons; at the end of the bar on pages that have neither.
    bar.insertBefore(button, bar.querySelector(':scope > .appbar-account, :scope > .appbar-menu'));
    apply(root.getAttribute('data-theme'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addSwitch);
  else addSwitch();
})();
