/* A Network UI — shared behaviour for the dApp pages (dex, domains, scan, profile, portal):
 * the (i) info popovers and the app bar's phone menu. Same interaction as the NFT Identity
 * portal: a bottom sheet on phones, a popover anchored to its button from 600px.
 * CSP-safe (no inline handlers, no eval). Markup:
 *   <button type="button" class="tip-btn" aria-label="About …" aria-expanded="false" aria-controls="tip-x"></button>
 *   <div id="tip-x" class="tip" role="dialog" aria-labelledby="tip-x-title" tabindex="-1" hidden>
 *     <button type="button" class="tip-close" aria-label="Close">×</button>
 *     <h3 id="tip-x-title">…</h3> …
 *   </div>
 * AnetUI.balances(account) splits a wallet's GET /accounts/:address answer into total, spendable and
 * locked ANTS (AIP-2); tested in tests/frontend/vesting.test.mjs.
 */
(function (global) {
  'use strict';

  // AIP-2 (from block 48,000): the node adds locked_ants, unlocked_ants, spendable_ants (unlocked minus
  // queued transfers; the producer only) and unlocks ([{ unlock_ms, ants }], earliest first). Before
  // activation they are absent: everything is spendable and nothing is locked.
  const isAnts = (v) => typeof v === 'number' && Number.isFinite(v);
  function balances(account) {
    const a = account || {};
    const total = Number(a.ants_balance) || 0;
    const spendable = isAnts(a.spendable_ants) ? a.spendable_ants : isAnts(a.unlocked_ants) ? a.unlocked_ants : total;
    const locked = isAnts(a.locked_ants) ? a.locked_ants : 0;
    const first = Array.isArray(a.unlocks) ? a.unlocks[0] : null;
    const at = new Date(first && isAnts(first.unlock_ms) ? first.unlock_ms : NaN);
    const next = isAnts(first && first.ants) && !isNaN(at)
      ? { ants: first.ants, date: at.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }) + ' at ' + at.toISOString().slice(11, 16) + ' UTC' }
      : null;
    return { total, spendable, locked, next };
  }
  global.AnetUI = { balances };

  const document = global.document;
  if (!document) return;

  // The light/dark switch: every page loads assets/js/theme-init.js in its <head>, except whitepaper*.html, whose
  // bytes are sealed on Layer 1 and cannot change; on those it is loaded from here.
  const script = document.currentScript;
  if (script && !document.documentElement.hasAttribute('data-theme')) {
    const themeInit = document.createElement('script');
    themeInit.src = new URL('theme-init.js?v=20261221', script.src).href;
    document.head.appendChild(themeInit);
  }

  // GitHub Pages cannot send X-Frame-Options, so a page framed by another site
  // (clickjacking) hides itself and tries to break out of the frame.
  if (global.top !== global.self) {
    let sameOrigin = false;
    try { sameOrigin = global.top.location.origin === global.location.origin; } catch (_) {}
    if (!sameOrigin) {
      document.documentElement.style.visibility = 'hidden';
      try { global.top.location.href = global.location.href; } catch (_) {}
    }
  }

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
    if (menuOpen() && global.matchMedia('(min-width: 720px)').matches) setMenu(false);
  });
  global.addEventListener('scroll', placeTip, { passive: true });

  global.AnetUI = { openTip, closeTip, setMenu, balances };
})(window);
