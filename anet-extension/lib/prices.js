/**
 * ANET Core Wallet — USD prices from A Network's market data API (rmp-site routes/market.js), which caches public
 * providers server-side: no provider is called from here and no key ships in the wallet. Read at most once a minute
 * and kept with its time; a price older than 15 minutes is shown as possibly out of date. ANET (Layer 1) has no
 * verified market price and never takes wANET's. Test networks have no value. Values are for display only:
 * amounts themselves stay exact integers everywhere else.
 */
(function (root) {
  'use strict';

  const API = 'https://api.a-network.net/market';
  const KEY = 'acw:prices';
  const REFRESH_MS = 60_000;
  const STALE_MS = 15 * 60_000;
  const NO_PRICE = 'No verified market price available';
  const PERIODS = ['1h', '24h', '7d', '30d', '90d', '1y', 'all'];

  let mem = null; // { at: fetched ms, assets }
  const store = () => (root.chrome && root.chrome.storage && root.chrome.storage.local) || null;

  async function load(fetchImpl, now = Date.now()) {
    if (mem && now - mem.at < REFRESH_MS) return mem;
    if (!mem && store()) { try { const s = (await store().get(KEY))[KEY]; if (s && s.assets) mem = s; } catch (_) {} }
    if (mem && now - mem.at < REFRESH_MS) return mem;
    try {
      const res = await (fetchImpl || root.fetch)(`${API}/prices`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok || !d || !d.assets) throw new Error('no prices');
      mem = { at: now, assets: d.assets };
      if (store()) store().set({ [KEY]: mem }).catch(() => {});
    } catch (_) { /* keep the last prices; they show their age */ }
    return mem || { at: 0, assets: {} };
  }

  // The price entry of a wallet asset: { usd, change, at, stale, note } or null (no price is known or applies).
  function priceOf(prices, symbol, { testnet = false, now = Date.now() } = {}) {
    const sym = String(symbol || '').toUpperCase();
    if (testnet || /^T(BNB|ANET)$|^TEST /.test(sym)) return null;
    if (sym === 'ANET') return { usd: null, note: NO_PRICE };
    const p = prices && prices.assets && prices.assets[sym];
    if (!p || typeof p.usd !== 'number' || !(p.usd > 0)) return null;
    const at = Date.parse(p.at || '') || prices.at || 0;
    return { usd: p.usd, change: typeof p.change_24h_pct === 'number' ? p.change_24h_pct : null, at, source: p.source || '', liquidity: p.liquidity_usd || null, stale: !!p.stale || now - Math.max(at, 0) > STALE_MS };
  }

  // A display amount (a decimal string or number) times a price, or null.
  function value(amount, price) {
    const n = Number(String(amount == null ? '' : amount).replace(/,/g, ''));
    return price && typeof price.usd === 'number' && Number.isFinite(n) ? n * price.usd : null;
  }

  function fmtUsd(v) {
    if (v == null || !Number.isFinite(v)) return '';
    if (v > 0 && v < 0.01) return '< $0.01';
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtPrice(usd) {
    if (!(usd > 0)) return '';
    const digits = usd >= 1 ? 2 : Math.min(8, 2 - Math.floor(Math.log10(usd)) + 2);
    return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits });
  }

  /** Price history for a chart: { points: [[ms, usd], …], source } or null when there is none for that period. */
  async function history(symbol, period, fetchImpl) {
    const sym = String(symbol || '').toUpperCase();
    if (sym === 'ANET' || !PERIODS.includes(period)) return null;
    try {
      const res = await (fetchImpl || root.fetch)(`${API}/history/${encodeURIComponent(sym)}?period=${period}`);
      const d = await res.json();
      return res.ok && d && Array.isArray(d.points) && d.points.length >= 2 ? d : null;
    } catch (_) { return null; }
  }

  root.AnetPrices = { API, NO_PRICE, PERIODS, STALE_MS, load, priceOf, value, fmtUsd, fmtPrice, history };
})(typeof globalThis !== 'undefined' ? globalThis : this);
