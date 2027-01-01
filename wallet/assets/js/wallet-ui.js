/* A Network Wallet site: shared behaviour. The theme switch, the (i) info popovers and the phone menu.
 * The popovers work as on the main site (assets/js/anet-ui.js): a bottom sheet on phones, a popover
 * anchored to its button from 600px. CSP-safe (no inline handlers, no eval). Markup:
 *   <button type="button" class="tip-btn" aria-label="About …" aria-expanded="false" aria-controls="tip-x"></button>
 *   <div id="tip-x" class="tip" role="dialog" aria-labelledby="tip-x-title" tabindex="-1" hidden>
 *     <button type="button" class="tip-close" aria-label="Close">×</button>
 *     <h3 id="tip-x-title">…</h3> …
 *   </div>
 */
(function (global) {
  'use strict';

  const document = global.document;
  if (!document) return;

  // A page framed by another site (clickjacking) hides itself and tries to break out of the frame.
  if (global.top !== global.self) {
    let sameOrigin = false;
    try { sameOrigin = global.top.location.origin === global.location.origin; } catch (_) {}
    if (!sameOrigin) {
      document.documentElement.style.visibility = 'hidden';
      try { global.top.location.href = global.location.href; } catch (_) {}
    }
  }

  /* ── Theme: follows the system until the visitor chooses; the choice is kept on this device, under the key
     of the whole site (assets/js/theme-init.js on the main site), so it applies on every A Network page ── */
  const THEME_KEY = 'anet-theme';
  const THEME_COLOR = { light: '#ffffff', dark: '#0b1220' };
  const media = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;
  const root = document.documentElement;

  function storedTheme() {
    try {
      const value = global.localStorage.getItem(THEME_KEY) || global.localStorage.getItem('anet-wallet-theme');
      return value === 'light' || value === 'dark' ? value : null;
    } catch (_) { return null; }
  }

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLOR[theme]);
    const button = document.querySelector('.theme-toggle');
    if (button) {
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.setAttribute('title', theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme');
    }
  }

  const currentTheme = () => (root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

  function initTheme() {
    const button = document.querySelector('.theme-toggle');
    applyTheme(storedTheme() || (media && media.matches ? 'dark' : 'light'));
    if (button) button.hidden = false;
    if (media && typeof media.addEventListener === 'function') {
      media.addEventListener('change', (event) => { if (!storedTheme()) applyTheme(event.matches ? 'dark' : 'light'); });
    }
  }

  /* ── (i) popovers ── */
  let current = null; // { btn, tip }
  let backdrop = null;

  function getBackdrop() {
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.className = 'tip-backdrop';
      backdrop.hidden = true;
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  function placeTip() {
    if (!current) return;
    const style = current.tip.style;
    style.left = '';
    style.top = '';
    if (!global.matchMedia('(min-width: 600px)').matches) return;
    const r = current.btn.getBoundingClientRect();
    const w = current.tip.offsetWidth;
    const h = current.tip.offsetHeight;
    const below = r.bottom + 8;
    style.left = Math.round(Math.max(12, Math.min(r.left + r.width / 2 - w / 2, document.documentElement.clientWidth - w - 12))) + 'px';
    style.top = Math.round(below + h <= global.innerHeight - 12 ? below : Math.max(12, r.top - h - 8)) + 'px';
  }

  function openTip(btn) {
    const tip = document.getElementById(btn.getAttribute('aria-controls'));
    if (!tip) return;
    current = { btn, tip };
    btn.setAttribute('aria-expanded', 'true');
    tip.hidden = false;
    getBackdrop().hidden = false;
    placeTip();
    tip.focus();
  }

  function closeTip(restoreFocus) {
    const t = current;
    if (!t) return;
    current = null;
    t.tip.hidden = true;
    getBackdrop().hidden = true;
    t.btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) t.btn.focus();
  }

  /* ── Phone menu ── */
  const appbar = () => document.querySelector('.appbar');
  const menuOpen = () => Boolean(appbar() && appbar().classList.contains('open'));

  function setMenu(open, restoreFocus) {
    const bar = appbar();
    const btn = bar && bar.querySelector('.appbar-menu');
    if (!btn) return;
    bar.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (restoreFocus) btn.focus();
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const trigger = target.closest('button[aria-controls^="tip-"]');
    if (trigger) {
      event.preventDefault();
      const same = Boolean(current) && current.btn === trigger;
      closeTip(same);
      if (!same) openTip(trigger);
      return;
    }
    if (target.closest('.tip-close')) return closeTip(true);
    if (current && !current.tip.contains(target)) closeTip(false);
    if (target.closest('.theme-toggle')) {
      const next = currentTheme() === 'dark' ? 'light' : 'dark';
      try { global.localStorage.setItem(THEME_KEY, next); } catch (_) {}
      applyTheme(next);
      return;
    }
    if (target.closest('.appbar-menu')) return setMenu(!menuOpen());
    if (menuOpen() && !target.closest('.appbar-nav')) setMenu(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (current) {
      event.preventDefault();
      closeTip(true);
    } else if (menuOpen()) {
      setMenu(false, true);
    }
  });

  document.addEventListener('focusin', (event) => {
    if (current && !current.tip.contains(event.target) && event.target !== current.btn) closeTip(false);
    if (menuOpen() && !event.target.closest('.appbar')) setMenu(false);
  });

  global.addEventListener('resize', () => {
    placeTip();
    if (menuOpen() && global.matchMedia('(min-width: 900px)').matches) setMenu(false); // the bar shows the links (wallet.css)
  });
  global.addEventListener('scroll', placeTip, { passive: true });

  initTheme();
  global.WalletUI = { openTip, closeTip, setMenu, applyTheme };
})(window);
