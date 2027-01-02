/**
 * A Network DEX — Markets (the DEX's first tab): the assets it trades, each with its verified USD price, 24-hour change,
 * last 24 hours and 24-hour range, read from A Network's market data API (api.a-network.net/market: CoinGecko, Binance
 * and DexScreener, cached server-side; the prices ANET Core Wallet shows). ANET (Layer 1) has no verified market price
 * and never takes wANET's. Trade opens the Trade tab on the asset's market; favorites stay in this browser.
 */
(function (root) {
  'use strict';

  const API = 'https://api.a-network.net/market';
  const REFRESH_MS = 60_000;
  const HISTORY_MS = 5 * 60_000;
  const FAV_KEY = 'anet:dex:favorites';
  // market: its Trade tab market (dex-terminal.js MARKETS); chain: the network badge on its logo.
  const ASSETS = Object.freeze([
    { sym: 'ANET', label: 'ANET', name: 'A Network Layer 1', logo: 'anet', cats: ['anet'], p2p: true },
    { sym: 'WANET', label: 'wANET', name: 'Wrapped ANET', net: 'BNB Chain', logo: 'anet', chain: 'bnb', cats: ['anet'], market: '56:ANET/BNB' },
    { sym: 'BTC', label: 'BTC', name: 'Bitcoin', logo: 'btcb', cats: [], market: '56:BTCB/USDT' },
    { sym: 'ETH', label: 'ETH', name: 'Ethereum', logo: 'eth', cats: [], market: '1:ETH/USDT' },
    { sym: 'BNB', label: 'BNB', name: 'BNB Chain', logo: 'bnb', cats: [], market: '56:BNB/USDT' },
    { sym: 'SOL', label: 'SOL', name: 'Solana', logo: 'sol', cats: [], market: 'solana:SOL/USDC' },
    { sym: 'USDT', label: 'USDT', name: 'Tether USD', logo: 'usdt', cats: ['stable'], market: '56:ANET/USDT' },
    { sym: 'USDC', label: 'USDC', name: 'USD Coin', logo: 'usdc', cats: ['stable'], market: '56:ANET/USDC' },
  ]);
  const POPULAR = ['WANET', 'BTC', 'ETH'];
  const EMPTY = { fav: 'Tap the star of an asset to keep it here.', none: 'No assets match your search.' };

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  /* ── Pure helpers ── */

  function fmtUsd(v) {
    const n = num(v);
    if (n == null) return '—';
    const a = Math.abs(n);
    if (a > 0 && a < 0.01) return `$${Number(n.toPrecision(3))}`;
    const digits = a >= 1 ? 2 : 4;
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  }
  const fmtPct = (v) => (num(v) == null ? '—' : `${num(v) >= 0 ? '+' : '−'}${Math.abs(num(v)).toFixed(2)}%`);
  const trend = (v) => (num(v) == null ? 'flat' : num(v) >= 0 ? 'up' : 'down');

  /** SVG polyline points for [[time ms, usd], …] in a w × h box; a flat series sits in the middle. */
  function sparkPoints(points, w = 120, h = 36, pad = 2) {
    if (!Array.isArray(points) || points.length < 2) return '';
    const ys = points.map((p) => p[1]);
    const min = Math.min(...ys), max = Math.max(...ys);
    const t0 = points[0][0], t1 = points[points.length - 1][0];
    const x = (t) => pad + ((t - t0) / ((t1 - t0) || 1)) * (w - 2 * pad);
    const y = (p) => (max === min ? h / 2 : h - pad - ((p - min) / (max - min)) * (h - 2 * pad));
    return points.map(([t, p]) => `${x(t).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  }

  /** The 24-hour low and high of the history and the live price, and where that price sits between them (0…1). */
  function rangeOf(points, price) {
    const ys = (Array.isArray(points) ? points.map((p) => p[1]) : []).concat(num(price) == null ? [] : [num(price)]);
    if (ys.length < 2) return null;
    const low = Math.min(...ys), high = Math.max(...ys);
    const at = num(price) == null ? ys[ys.length - 1] : num(price);
    return { low, high, pos: high === low ? 0.5 : Math.min(1, Math.max(0, (at - low) / (high - low))) };
  }

  /** The rows a category and a search show, in the chosen order (null: the listed order). */
  function visibleRows(rows, { cat = 'all', query = '', favs = new Set(), sort = null } = {}) {
    const q = String(query).trim().toLowerCase();
    let out = rows.filter((r) => (cat === 'all' || (cat === 'fav' ? favs.has(r.sym) : r.cats.includes(cat)))
      && (!q || `${r.label} ${r.name} ${r.net || ''} ${r.sym}`.toLowerCase().includes(q)));
    if (sort) {
      const val = (r) => (sort.key === 'name' ? r.label.toLowerCase() : sort.key === 'price' ? r.usd : r.change);
      out = out.slice().sort((a, b) => {
        const x = val(a), y = val(b);
        if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1; // unpriced last, either way
        return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1);
      });
    }
    return out;
  }

  /* ── State ── */

  const ui = { started: false, prices: null, pricesAt: 0, failed: false, history: {}, historyAt: 0, cat: 'all', query: '', sort: null, favs: loadFavs() };
  const $ = (id) => root.document.getElementById(id);

  function loadFavs() {
    try { return new Set(JSON.parse(root.localStorage.getItem(FAV_KEY) || '[]').filter((s) => ASSETS.some((a) => a.sym === s))); } catch (_) { return new Set(); }
  }
  function saveFavs() {
    try { root.localStorage.setItem(FAV_KEY, JSON.stringify([...ui.favs])); } catch (_) { /* not remembered */ }
  }

  /** Each asset with its price entry (usd, change, stale, liquidity); ANET (Layer 1) takes no number, whatever is sent. */
  function rowsOf(prices) {
    const assets = (prices && prices.assets) || {};
    return ASSETS.map((a) => {
      const p = (!a.p2p && assets[a.sym]) || null;
      return { ...a, usd: p ? num(p.usd) : null, change: p ? num(p.change_24h_pct) : null, stale: Boolean(p && p.stale), liquidity: p ? num(p.liquidity_usd) : null };
    });
  }
  const rows = () => rowsOf(ui.prices);

  /* ── Rendering ── */

  function logo(a, size = 32) {
    const badge = a.chain ? `<img class="tm-chain-badge" src="assets/img/chains/${a.chain}.png" alt="" width="${size / 2}" height="${size / 2}">` : '';
    return `<span class="tm-logo" style="width:${size}px;height:${size}px"><img src="assets/img/tokens/${a.logo}.png" alt="" width="${size}" height="${size}" decoding="async">${badge}</span>`;
  }
  const ARROW = '<svg class="mk-act-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';

  function priceCell(r) {
    if (r.p2p) return `<span class="mk-none"><span class="mk-none-long">No verified price</span><span class="mk-none-short" aria-hidden="true">—</span><button type="button" class="tip-btn" aria-label="Why ANET has no price" aria-expanded="false" aria-controls="tip-markets"></button></span>`;
    if (r.usd == null) return `<span class="mk-none">${ui.prices ? 'Unavailable' : '…'}</span>`;
    const stale = r.stale ? ' class="mk-price mk-stale" title="The last price read: its source is not answering right now"' : ' class="mk-price"';
    return `<span${stale}>${fmtUsd(r.usd)}</span><span class="mk-chg-sm ${trend(r.change)}">${fmtPct(r.change)}</span>`;
  }

  function sparkCell(r) {
    const h = ui.history[r.sym];
    const pts = h && sparkPoints(h.points);
    if (!pts) return '<span class="mk-none">—</span>';
    const dir = r.change != null ? trend(r.change) : (h.points[h.points.length - 1][1] >= h.points[0][1] ? 'up' : 'down');
    return `<svg class="mk-spark ${dir}" viewBox="0 0 120 36" width="120" height="36" role="img" aria-label="${esc(r.label)}, last 24 hours"><polyline points="${pts}"/></svg>`;
  }

  function rangeCell(r) {
    const h = ui.history[r.sym];
    const range = h && rangeOf(h.points, r.usd);
    if (!range) return '<span class="mk-none">—</span>';
    return `<div class="mk-range" aria-label="24h low ${esc(fmtUsd(range.low))}, high ${esc(fmtUsd(range.high))}">
      <span class="mk-range-bar"><span class="mk-range-dot" style="left:${(range.pos * 100).toFixed(1)}%"></span></span>
      <span class="mk-range-ends"><span>${fmtUsd(range.low)}</span><span>${fmtUsd(range.high)}</span></span></div>`;
  }

  function rowHtml(r) {
    const fav = ui.favs.has(r.sym);
    const action = r.p2p
      ? `<button class="btn btn-alt btn-sm mk-trade" type="button" data-mk-p2p="1" aria-label="Buy ANET (Layer 1) on P2P">P2P</button>`
      : `<button class="btn btn-alt btn-sm mk-trade" type="button" data-mk-trade="${r.sym}" aria-label="Trade ${esc(r.label)}"><span class="mk-act-text">Trade</span>${ARROW}</button>`;
    return `<div class="mk-row" role="row">
      <div class="mk-c mk-c-star" role="cell"><button class="mk-star" type="button" data-mk-fav="${r.sym}" aria-pressed="${fav}" aria-label="Favorite ${esc(r.label)}">${STAR}</button></div>
      <div class="mk-c mk-c-name" role="cell">${logo(r)}<span class="mk-name"><strong>${esc(r.label)}</strong><small>${esc(r.name)}${r.net ? `<span class="mk-net"> · ${esc(r.net)}</span>` : ''}</small></span></div>
      <div class="mk-c mk-c-price" role="cell">${priceCell(r)}</div>
      <div class="mk-c mk-c-chg" role="cell"><span class="${trend(r.change)}">${r.p2p ? '—' : fmtPct(r.change)}</span></div>
      <div class="mk-c mk-c-spark" role="cell">${sparkCell(r)}</div>
      <div class="mk-c mk-c-range" role="cell">${rangeCell(r)}</div>
      <div class="mk-c mk-c-act" role="cell">${action}</div>
    </div>`;
  }

  function renderRows() {
    const body = $('mk-rows');
    if (!body) return;
    const list = visibleRows(rows(), ui);
    body.innerHTML = list.length
      ? list.map(rowHtml).join('')
      : `<div class="mk-row mk-empty" role="row"><div class="mk-c" role="cell">${EMPTY[ui.cat === 'fav' && !ui.query ? 'fav' : 'none']}</div></div>`;
    for (const b of root.document.querySelectorAll('[data-mk-cat]')) b.setAttribute('aria-pressed', String(b.dataset.mkCat === ui.cat));
    for (const b of root.document.querySelectorAll('[data-mk-sort]')) {
      const on = ui.sort && ui.sort.key === b.dataset.mkSort;
      b.closest('[role="columnheader"]').setAttribute('aria-sort', on ? (ui.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    }
  }

  function renderPopular() {
    const box = $('mk-popular');
    if (!box) return;
    const all = rows();
    box.innerHTML = POPULAR.map((sym) => all.find((r) => r.sym === sym)).map((r) => `
      <li><button class="mk-pop-row" type="button" data-mk-trade="${r.sym}" aria-label="Trade ${esc(r.label)}">
        ${logo(r, 28)}<span class="mk-pop-name"><strong>${esc(r.label)}</strong><small>/USD</small></span>
        <span class="mk-pop-price">${r.usd == null ? (ui.prices ? 'Unavailable' : '…') : fmtUsd(r.usd)}</span>
        <span class="mk-pop-chg ${trend(r.change)}">${fmtPct(r.change)}</span>
      </button></li>`).join('');
    const wanet = all.find((r) => r.sym === 'WANET');
    const liq = $('mk-wanet-liq');
    if (liq) liq.textContent = wanet.liquidity != null ? `$${Math.round(wanet.liquidity).toLocaleString('en-US')}` : ui.prices ? 'Unavailable' : '…';
  }

  function renderNote() {
    const note = $('mk-updated');
    if (!note) return;
    if (!ui.prices) { note.textContent = ui.failed ? 'Prices are unavailable right now.' : 'Loading prices…'; return; }
    const at = new Date(ui.prices.updated_at || ui.pricesAt);
    const stale = rows().some((r) => r.stale);
    note.textContent = `Updated ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${stale ? ' · some prices delayed' : ''}${ui.failed ? ' · refresh failed, showing the last prices' : ''}`;
  }

  function render() { renderRows(); renderPopular(); renderNote(); }

  /* ── Loading ── */

  const getJson = (url) => root.fetch(url, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));

  async function loadPrices() {
    try {
      const d = await getJson(`${API}/prices`);
      if (!d || !d.assets) throw new Error('no prices');
      Object.assign(ui, { prices: d, pricesAt: Date.now(), failed: false });
    } catch (_) {
      ui.failed = true; // the last prices stay, with their time
    }
    render();
  }

  async function loadHistories() {
    ui.historyAt = Date.now();
    await Promise.all(ASSETS.filter((a) => !a.p2p).map(async (a) => {
      try {
        const h = await getJson(`${API}/history/${a.sym}?period=24h`);
        if (h && Array.isArray(h.points) && h.points.length >= 2) ui.history[a.sym] = h;
      } catch (_) { /* no chart for it this time */ }
    }));
    renderRows();
  }

  const shown = () => { const p = $('tab-prices'); return Boolean(p && p.classList.contains('active')) && !root.document.hidden; };

  /** Opens Trade on the asset's market, or P2P for ANET (Layer 1). */
  function trade(sym) {
    const a = ASSETS.find((x) => x.sym === sym);
    if (!a || typeof root.setTab !== 'function') return;
    if (a.p2p) { root.setTab('p2p'); return; }
    root.setTab('trade');
    if (root.AnetTerminal) root.AnetTerminal.selectMarket(a.market);
    const tabs = root.document.querySelector('.dex-tabs');
    if (tabs && tabs.scrollIntoView) tabs.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function bind() {
    const panel = $('tab-prices');
    panel.addEventListener('click', (e) => {
      const el = e.target.closest('[data-mk-cat],[data-mk-fav],[data-mk-sort],[data-mk-trade],[data-mk-p2p]');
      if (!el) return;
      const d = el.dataset;
      if (d.mkCat) ui.cat = d.mkCat;
      else if (d.mkFav) { if (!ui.favs.delete(d.mkFav)) ui.favs.add(d.mkFav); saveFavs(); }
      else if (d.mkSort) {
        const same = ui.sort && ui.sort.key === d.mkSort;
        const first = d.mkSort === 'name' ? 'asc' : 'desc';
        ui.sort = !same ? { key: d.mkSort, dir: first } : ui.sort.dir === first ? { key: d.mkSort, dir: first === 'asc' ? 'desc' : 'asc' } : null;
      } else if (d.mkTrade) return trade(d.mkTrade);
      else if (d.mkP2p) return trade('ANET');
      renderRows();
    });
    $('mk-search').addEventListener('input', (e) => { ui.query = e.target.value; renderRows(); });
  }

  /** The Markets tab opened: starts once, then refreshes what is older than its interval. */
  function open() {
    if (!$('tab-prices')) return;
    if (!ui.started) {
      ui.started = true;
      bind();
      render();
      loadPrices().then(loadHistories);
      root.setInterval(() => { if (shown()) loadPrices(); }, REFRESH_MS);
      root.setInterval(() => { if (shown()) loadHistories(); }, HISTORY_MS);
      return;
    }
    if (Date.now() - ui.pricesAt > REFRESH_MS) loadPrices();
    if (Date.now() - ui.historyAt > HISTORY_MS) loadHistories();
  }

  root.AnetMarkets = { open, trade, ASSETS, __test: { fmtUsd, fmtPct, sparkPoints, rangeOf, visibleRows, rowsOf } };
  if (root.document && root.document.getElementById) {
    const go = () => { const p = $('tab-prices'); if (p && p.classList.contains('active')) open(); };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', go);
    else go();
  }
})(typeof window !== 'undefined' ? window : globalThis);
