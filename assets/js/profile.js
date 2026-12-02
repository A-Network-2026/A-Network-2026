/**
 * profile.js — the public A Network profile (https://a-network.net/profile.html?wallet=ANET…).
 *
 * For a wallet: its NFT Identity once sealed on A Network Layer 1 (GET /nft-identity/gallery?q=<wallet>; the
 * artwork opens the shared zoom viewer, assets/js/anet-viewer.js), its current Blue or Gold badge
 * (GET /public/badge/<wallet>) and, when the member's mining profile is public, its sessions, settlements,
 * rank and colony code (GET /wallet/nft/public/<wallet>). Gallery items are checked with
 * AnetNftGallery.itemView (assets/js/nft-gallery.js). "Open in app" uses the anetwork:// link. Network data
 * is rendered with textContent, never as HTML. Pure helpers: window.AnetProfile (tests/frontend/profile.test.mjs).
 */
(function (global) {
  'use strict';

  const API = 'https://api.a-network.net';
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  const BADGES = {
    blue: { label: 'Premium (Blue)', icon: 'assets/img/badge-blue.svg' },
    gold: { label: 'Business (Gold)', icon: 'assets/img/badge-gold.svg' },
  };

  const str = (value) => (value == null ? '' : String(value));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const count = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };

  // Profile links accept any wallet format an account may have (letters, digits, _ and -; at least 20).
  function normalizeWallet(input) {
    return str(input).trim().replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 64);
  }

  function validWallet(wallet) {
    return wallet.length >= 20;
  }

  // GET /wallet/nft/public/<wallet> → the mining rows, or null while the profile is not public ("locked").
  function miningView(data) {
    const d = isObject(data) ? data : {};
    if (d.success !== true || d.status === 'locked') return null;
    const stats = isObject(d.stats) ? d.stats : {};
    const profile = isObject(d.profile) ? d.profile : {};
    const required = count(stats.requiredSessions) || 1000;
    const rank = count(stats.rank);
    return {
      name: str(profile.name).trim().slice(0, 64),
      avatar: /^https:\/\/[^\s"'<>]+$/.test(str(profile.avatarUrl).trim()) ? str(profile.avatarUrl).trim() : '',
      rows: [
        ['Sessions', fmt(count(stats.completedSessions)) + ' / ' + fmt(required)],
        ['Settlements', fmt(count(stats.settlementCount))],
        ['Rank', rank ? '#' + fmt(rank) : '—'],
        ['Colony code', str(d.colonyCode).replace(/[^A-Z0-9_-]/gi, '').slice(0, 40) || '—'],
      ],
    };
  }

  function badgeOf(data) {
    const badge = isObject(data) ? str(data.badge) : '';
    return Object.prototype.hasOwnProperty.call(BADGES, badge) ? badge : 'none';
  }

  global.AnetProfile = { normalizeWallet, validWallet, miningView, badgeOf, BADGES };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('pf-form')) return;

  const $ = (id) => document.getElementById(id);
  const Gallery = global.AnetNftGallery;
  let seq = 0;

  function setMsg(text, tone) {
    $('pf-msg').className = 'msg' + (tone ? ' ' + tone : '');
    $('pf-msg').textContent = text;
  }

  async function getJson(path) {
    const res = await global.fetch(API + path, { headers: { Accept: 'application/json' }, credentials: 'omit' });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  }

  function renderBadge(badge) {
    const icon = $('pf-badge');
    icon.hidden = badge === 'none';
    if (badge !== 'none') {
      icon.src = BADGES[badge].icon;
      icon.alt = BADGES[badge].label + ' badge';
      icon.title = BADGES[badge].label;
    }
  }

  function renderIdentity(item) {
    $('pf-identity').hidden = false;
    $('pf-identity-sealed').hidden = !item;
    $('pf-identity-none').hidden = Boolean(item);
    if (!item) return;
    const zoom = $('pf-art-zoom');
    zoom.dataset.title = item.name + ' · ' + item.id;
    zoom.setAttribute('aria-label', 'View ' + item.name + ' full screen');
    $('pf-art').src = item.image;
    $('pf-art').alt = 'NFT Identity of ' + item.name;
    $('pf-id').textContent = item.id;
    $('pf-design').textContent = item.design;
    $('pf-block').textContent = item.block != null ? '#' + fmt(item.block) : 'Sealed';
    $('pf-verify').href = item.verifyUrl;
  }

  function renderMining(view) {
    $('pf-mining').hidden = !view;
    if (!view) return;
    const list = $('pf-mining-list');
    while (list.firstChild) list.removeChild(list.firstChild);
    view.rows.forEach(([label, value]) => {
      const li = document.createElement('li');
      const l = document.createElement('span');
      l.className = 'row-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'row-value';
      v.textContent = value;
      li.append(l, v);
      list.appendChild(li);
    });
  }

  function reset() {
    $('pf-name').textContent = 'Public profile';
    $('pf-wallet-row').hidden = true;
    $('pf-identity').hidden = true;
    $('pf-mining').hidden = true;
    $('pf-avatar').hidden = true;
    $('pf-blob-a').hidden = false;
    renderBadge('none');
  }

  async function load(wallet) {
    const id = ++seq;
    reset();
    if (!validWallet(wallet)) {
      setMsg('Enter a wallet address (ANET…).', 'bad');
      return;
    }
    setMsg('Loading…');
    $('pf-wallet').textContent = wallet;
    $('pf-wallet-row').hidden = false;
    $('pf-open-app').dataset.wallet = wallet;
    const q = encodeURIComponent(wallet);
    const [gallery, badge, mining] = await Promise.all([
      WALLET_RE.test(wallet) ? getJson('/nft-identity/gallery?limit=1&q=' + q).catch(() => null) : null,
      WALLET_RE.test(wallet) ? getJson('/public/badge/' + q).catch(() => null) : null,
      getJson('/wallet/nft/public/' + q).catch(() => null),
    ]);
    if (id !== seq) return;
    const raw = gallery && gallery.ok && isObject(gallery.body) && Array.isArray(gallery.body.items) ? gallery.body.items[0] : null;
    const item = raw && Gallery ? Gallery.itemView(raw) : null;
    const identity = item && item.owner === wallet ? item : null;
    const view = mining && mining.ok ? miningView(mining.body) : null;
    if (!identity && !(mining && mining.ok)) {
      setMsg(mining && mining.status === 404 ? 'No A Network profile was found for this wallet.' : 'The profile could not load. Please try again.', 'bad');
      return;
    }
    setMsg('');
    $('pf-name').textContent = (identity && identity.name) || (view && view.name) || 'A Network member';
    // The sealed NFT Identity is the profile picture; otherwise the mining profile's avatar, if any.
    const avatar = identity ? identity.image : view && view.avatar;
    if (avatar) {
      $('pf-avatar').src = avatar;
      $('pf-avatar').hidden = false;
      $('pf-blob-a').hidden = true;
    }
    renderBadge(badge && badge.ok ? badgeOf(badge.body) : 'none');
    renderIdentity(identity);
    renderMining(view);
  }

  function openInApp(wallet) {
    const safe = normalizeWallet(wallet);
    if (!validWallet(safe)) {
      setMsg('Enter a wallet address first.', 'bad');
      return;
    }
    const isMobile = /android|iphone|ipad|ipod/i.test(global.navigator.userAgent);
    if (!isMobile) {
      setMsg('Open in app works on a phone with the A Network app installed.', 'warn');
      return;
    }
    const fallback = 'https://a-network.net/profile.html?wallet=' + encodeURIComponent(safe);
    global.location.href = /android/i.test(global.navigator.userAgent)
      ? 'intent://profile/' + safe + '#Intent;scheme=anetwork;package=com.anetwork.app;S.browser_fallback_url=' + encodeURIComponent(fallback) + ';end'
      : 'anetwork://profile/' + safe;
  }

  function show(wallet) {
    const url = new URL(global.location.href);
    url.searchParams.delete('address');
    if (wallet) url.searchParams.set('wallet', wallet);
    else url.searchParams.delete('wallet');
    global.history.replaceState(null, '', url.pathname + url.search + url.hash);
    load(wallet);
  }

  $('pf-form').addEventListener('submit', (event) => {
    event.preventDefault();
    show(normalizeWallet($('pf-input').value));
  });
  $('pf-open-app').addEventListener('click', () => openInApp($('pf-open-app').dataset.wallet || $('pf-input').value));
  $('pf-copy').addEventListener('click', async () => {
    try {
      await global.navigator.clipboard.writeText($('pf-wallet').textContent);
      setMsg('Wallet address copied.', 'good');
    } catch (_) {
      setMsg('Copy failed — select the address instead.', 'warn');
    }
  });
  $('pf-art-zoom').addEventListener('click', () => {
    if (global.AnetViewer) global.AnetViewer.open($('pf-art-zoom'));
  });

  const params = new URLSearchParams(global.location.search);
  const initial = normalizeWallet(params.get('wallet') || params.get('address'));
  if (initial) {
    $('pf-input').value = initial;
    load(initial);
  }
})(typeof window !== 'undefined' ? window : globalThis);
