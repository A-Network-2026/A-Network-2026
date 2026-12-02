/**
 * nft-gallery.js — the public NFT Identity gallery (https://a-network.net/nft.html).
 *
 * Lists the NFT Identities sealed on A Network Layer 1 (GET /nft-identity/gallery), newest first: the artwork,
 * which opens the full-screen zoom viewer (assets/js/anet-viewer.js), the display name, the owner's Blue or
 * Gold badge, the identity id and the sealing block, with a link to verify the record on Layer 1 in the NFT
 * Identity portal. Designs become public once sealed, so identities still waiting for their seal are only
 * counted. Search by name, NFT Identity id or wallet (kept in the URL as ?q=). Network data is rendered with
 * textContent, or as an <img> source on api.a-network.net only, never as HTML. Pure helpers are exported as
 * window.AnetNftGallery (tests/frontend/nft-gallery.test.mjs).
 */
(function (global) {
  'use strict';

  const API = 'https://api.a-network.net';
  const ARTWORK_BASE = API + '/nft-identity/artwork/';
  const PAGE_SIZE = 24;
  const IDENTITY_RE = /^ANID-[0-9A-F]{20}$/;
  const WALLET_RE = /^ANET[0-9A-F]{36}$/;
  // The characters a display name may contain (rmp-site utils/nftArtwork.js).
  const NAME_RE = /^[\p{L}\p{M}\p{Nd} ._-]{1,32}$/u;
  const THEME_LABELS = { sapphire: 'Sapphire', emerald: 'Emerald', ruby: 'Ruby', pearl: 'Pearl' };
  const BADGES = {
    blue: { label: 'Premium (Blue)', icon: 'assets/img/badge-blue.svg' },
    gold: { label: 'Business (Gold)', icon: 'assets/img/badge-gold.svg' },
  };
  const SEARCH_HELP = 'Search by name, NFT Identity ID (ANID-…) or wallet address (ANET…).';
  const ZOOM_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M11 8.5v5M8.5 11h5"/></svg>';

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const str = (value) => (value == null ? '' : String(value));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

  // The search box → the API's q: an identity id or a wallet (upper-cased), or part of a display name.
  function searchQuery(input) {
    const text = str(input).trim();
    if (!text) return { q: '' };
    const upper = text.toUpperCase();
    if (IDENTITY_RE.test(upper) || WALLET_RE.test(upper)) return { q: upper };
    if (NAME_RE.test(text)) return { q: text };
    return { error: SEARCH_HELP };
  }

  // One gallery item → what its card shows. Null (the item is skipped) unless the id, the owner and the
  // artwork URL are exactly what A Network serves.
  function itemView(raw) {
    const o = isObject(raw) ? raw : {};
    const id = str(o.identity_id);
    const owner = str(o.owner);
    const image = str(o.image_url);
    if (!IDENTITY_RE.test(id) || !WALLET_RE.test(owner)) return null;
    if (image !== ARTWORK_BASE + id + '.svg' && image !== ARTWORK_BASE + id + '.webp') return null;
    return {
      id,
      owner,
      image,
      name: str(o.name).trim().slice(0, 64) || 'NFT Identity',
      badge: has(BADGES, str(o.badge)) ? o.badge : 'none',
      design: o.design === 'custom' ? 'Own artwork' : has(THEME_LABELS, str(o.theme)) ? THEME_LABELS[o.theme] + ' design' : 'Official design',
      block: Number.isSafeInteger(o.block_height) && o.block_height >= 0 ? o.block_height : null,
      verifyUrl: 'identity/?id=' + id,
      profileUrl: 'profile.html?wallet=' + owner,
    };
  }

  // Counts and the Layer 1 schedule → the hero chips ("2 sealed", "1 waiting to be sealed · from block 44,650").
  function summaryView(raw) {
    const o = isObject(raw) ? raw : {};
    const sealed = count(o.sealed);
    const waiting = count(o.waiting);
    const i = isObject(o.issuance) ? o.issuance : null;
    const startsAt = i && i.active !== true && Number.isSafeInteger(i.activation_height) ? i.activation_height : null;
    return {
      sealed,
      waiting,
      total: count(o.total),
      startsAt,
      nextBlock: i && Number.isSafeInteger(i.next_block_height) ? i.next_block_height : null,
      sealedText: fmt(sealed) + ' sealed',
      waitingText: waiting ? fmt(waiting) + ' waiting to be sealed' + (startsAt != null ? ' · from block ' + fmt(startsAt) : '') : '',
    };
  }

  // What the page says when there is nothing to show.
  function emptyView(summary, q) {
    if (q) return { title: 'No match', text: 'No sealed NFT Identity matches “' + q + '”.' };
    if (summary.waiting) {
      const when = summary.startsAt != null
        ? ' Layer 1 starts sealing NFT Identities at block ' + fmt(summary.startsAt) + (summary.nextBlock != null ? ' (next block: ' + fmt(summary.nextBlock) + ')' : '') + '.'
        : '';
      return {
        title: 'No NFT Identities sealed yet',
        text: fmt(summary.waiting) + (summary.waiting === 1 ? ' is' : ' are') + ' waiting to be sealed.' + when + ' Each one appears here as soon as it is sealed.',
      };
    }
    return { title: 'No NFT Identities yet', text: 'Be the first: create your NFT Identity.' };
  }

  // ANID-377862F36506B705B7C5 → ANID-3778…B7C5
  function shortId(id) {
    return str(id).length > 14 ? str(id).slice(0, 9) + '…' + str(id).slice(-4) : str(id);
  }

  global.AnetNftGallery = { PAGE_SIZE, SEARCH_HELP, searchQuery, itemView, summaryView, emptyView, shortId };

  // ── Page ──
  const document = global.document;
  if (!document || !document.getElementById('ng-grid')) return;

  const $ = (id) => document.getElementById(id);
  const grid = $('ng-grid');
  const state = { q: '', offset: 0, seq: 0 };

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function card(item) {
    const li = el('li', 'ng-card');
    const zoom = el('button', 'zoom ng-art');
    zoom.type = 'button';
    zoom.dataset.title = item.name + ' · ' + item.id;
    zoom.setAttribute('aria-label', 'View ' + item.name + ' full screen');
    const img = el('img');
    img.src = item.image;
    img.alt = 'NFT Identity of ' + item.name;
    img.width = 480;
    img.height = 480;
    img.loading = 'lazy';
    img.decoding = 'async';
    const badge = el('span', 'zoom-badge');
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = ZOOM_ICON;
    zoom.append(img, badge);

    const name = el('h3', 'ng-name');
    const profile = el('a', '', item.name);
    profile.href = item.profileUrl;
    profile.title = 'Profile of ' + item.name;
    name.appendChild(profile);
    if (item.badge !== 'none') {
      const icon = el('img', 'badge-icon');
      icon.src = BADGES[item.badge].icon;
      icon.alt = BADGES[item.badge].label + ' badge';
      icon.title = BADGES[item.badge].label;
      icon.width = 18;
      icon.height = 18;
      name.appendChild(icon);
    }
    const id = el('p', 'ng-id mono', shortId(item.id));
    id.title = item.id;
    const meta = el('p', 'ng-meta', (item.block != null ? 'Block #' + fmt(item.block) : 'Sealed') + ' · ' + item.design);
    const verify = el('a', 'ng-verify', 'Verify on Layer 1');
    verify.href = item.verifyUrl;
    verify.setAttribute('aria-label', 'Verify ' + item.name + ' on Layer 1');
    const body = el('div', 'ng-body');
    body.append(name, id, meta, verify);
    li.append(zoom, body);
    return li;
  }

  function renderSummary(summary) {
    $('ng-sealed').textContent = summary.sealedText;
    $('ng-waiting').textContent = summary.waitingText;
    $('ng-waiting').hidden = !summary.waitingText;
  }

  function setBusy(busy) {
    grid.setAttribute('aria-busy', String(busy));
    $('ng-more').disabled = busy;
    $('ng-search-btn').disabled = busy;
  }

  async function load(append) {
    const seq = ++state.seq;
    const offset = append ? state.offset : 0;
    setBusy(true);
    $('ng-error').hidden = true;
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (state.q) params.set('q', state.q);
    try {
      const res = await global.fetch(API + '/nft-identity/gallery?' + params.toString(), { headers: { Accept: 'application/json' }, credentials: 'omit' });
      const body = await res.json().catch(() => null);
      if (seq !== state.seq) return;
      if (!res.ok || !isObject(body) || !Array.isArray(body.items)) {
        throw new Error(isObject(body) && body.error === 'invalid_request' ? SEARCH_HELP : 'The gallery could not load. Please try again.');
      }
      const summary = summaryView(body);
      if (!append) clear(grid);
      body.items.map(itemView).filter(Boolean).forEach((item) => grid.appendChild(card(item)));
      state.offset = offset + body.items.length;
      renderSummary(summary);
      $('ng-more').hidden = body.items.length === 0 || state.offset >= summary.total;
      const empty = grid.children.length === 0;
      $('ng-empty').hidden = !empty;
      if (empty) {
        const view = emptyView(summary, state.q);
        $('ng-empty-title').textContent = view.title;
        $('ng-empty-text').textContent = view.text;
      }
      $('ng-result').textContent = state.q ? fmt(summary.total) + (summary.total === 1 ? ' result' : ' results') + ' for “' + state.q + '”' : '';
      $('ng-clear').hidden = !state.q;
    } catch (err) {
      if (seq !== state.seq) return;
      if (!append) clear(grid);
      $('ng-error-text').textContent = err && err.message ? err.message : 'The gallery could not load. Please try again.';
      $('ng-error').hidden = false;
      $('ng-more').hidden = true;
    } finally {
      if (seq === state.seq) setBusy(false);
    }
  }

  function search(text) {
    const query = searchQuery(text);
    const msg = $('ng-search-msg');
    if (query.error) {
      msg.textContent = query.error;
      $('ng-q').setAttribute('aria-invalid', 'true');
      $('ng-q').focus();
      return;
    }
    msg.textContent = '';
    $('ng-q').removeAttribute('aria-invalid');
    state.q = query.q;
    const url = new URL(global.location.href);
    if (state.q) url.searchParams.set('q', state.q);
    else url.searchParams.delete('q');
    global.history.replaceState(null, '', url.pathname + url.search + url.hash);
    load(false);
  }

  $('ng-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    search($('ng-q').value);
  });
  $('ng-q').addEventListener('search', () => {
    if (!$('ng-q').value && state.q) search('');
  });
  $('ng-clear').addEventListener('click', () => {
    $('ng-q').value = '';
    search('');
    $('ng-q').focus();
  });
  $('ng-more').addEventListener('click', () => load(true));
  $('ng-retry').addEventListener('click', () => load(false));
  grid.addEventListener('click', (event) => {
    const zoom = event.target instanceof Element ? event.target.closest('button.zoom') : null;
    if (zoom && global.AnetViewer) global.AnetViewer.open(zoom);
  });

  const initial = str(new URLSearchParams(global.location.search).get('q')).slice(0, 64);
  const query = searchQuery(initial);
  if (initial && !query.error) {
    $('ng-q').value = initial;
    state.q = query.q;
  }
  load(false);
})(typeof window !== 'undefined' ? window : globalThis);
