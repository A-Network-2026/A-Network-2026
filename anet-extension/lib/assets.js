/**
 * ANET Core Wallet — All Networks: the assets of every enabled network in one list, and what Manage assets keeps.
 * Stored in chrome.storage.local and checked when read (anything unknown falls back to the default):
 *  - PREFS_KEY: hidden and pinned assets, pinned and disabled networks, and the sort;
 *  - VIEW_KEY: 'all' (All Networks, the default) or 'net' (the network picked in the selector: popupNet);
 *  - CACHE_KEY: the balances last read per network and address, shown at once when the wallet opens.
 * Pure: popup.js reads the balances and draws the rows. Values are for display only, from verified market prices
 * (lib/prices.js): never on a test network, never for ANET (Layer 1), an imported token or an ANRC-20 token.
 */
(function (root) {
  'use strict';

  const PREFS_KEY = 'acw:asset-prefs';
  const VIEW_KEY = 'acw:view';
  const CACHE_KEY = 'acw:balances';
  const TTL_MS = 90000; // balances younger than this are not read again, except by Refresh
  const MAX_CACHE = 120; // entries (network × address) kept, the newest
  const MAX_KEYS = 300;
  const SORTS = ['value', 'balance', 'name', 'network'];
  const NET = /^(anet|anet-test|[1-9]\d{0,11})$/;
  // An asset: its network, then 'native', a token's contract address (lowercase) or an ANRC-20 symbol.
  const ASSET = /^(anet|anet-test|[1-9]\d{0,11}):(native|0x[0-9a-f]{40}|[A-Z0-9_-]{1,16})$/;
  const CACHED = /^(anet|anet-test|[1-9]\d{0,11})\|[0-9a-z]{20,64}$/;

  const defaults = () => ({ hidden: [], pinned: [], pinnedNets: [], disabledNets: [], sort: 'value' });
  const strings = (v, ok) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ok(x)))].slice(0, MAX_KEYS) : []);

  /** The stored preferences, checked. ANET Mainnet is never turned off. */
  function prefs(raw) {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
      hidden: strings(r.hidden, (x) => ASSET.test(x)),
      pinned: strings(r.pinned, (x) => ASSET.test(x)),
      pinnedNets: strings(r.pinnedNets, (x) => NET.test(x)),
      disabledNets: strings(r.disabledNets, (x) => NET.test(x) && x !== 'anet'),
      sort: SORTS.includes(r.sort) ? r.sort : 'value',
    };
  }
  const view = (v) => (v === 'net' ? 'net' : 'all');
  const key = (network, id) => `${network}:${id}`;
  /** `list` with `item` added (at the end) or removed. */
  const toggle = (list, item, on) => [...list.filter((x) => x !== item), ...(on ? [item] : [])];

  /** Integer units (a bigint or a decimal string) of `decimals` as a Number, for sorting and values; null if unknown. */
  function amount(units, decimals) {
    if (units == null || units === '') return null;
    let s;
    try { s = BigInt(units).toString(); } catch (_) { return null; }
    if (s.startsWith('-') || !Number.isInteger(decimals) || decimals < 0) return null;
    s = s.padStart(decimals + 1, '0');
    return Number(`${s.slice(0, s.length - decimals)}.${s.slice(s.length - decimals) || '0'}`);
  }

  /**
   * Rows ({ key, net, test, symbol, native, priced, units, held, decimals, … }) with `amount` (shown), `held` (all of it:
   * for ANET also what is vesting or in P2P locks) and `usd`: `priceOf(symbol)` ({ usd, stale } or null) counts only for
   * a mainnet asset that may take a verified price (`priced`).
   */
  function valued(rows, priceOf) {
    return rows.map((r) => {
      const shown = amount(r.units, r.decimals);
      const held = r.held == null ? shown : amount(r.held, r.decimals);
      const p = !r.test && r.priced && shown != null && priceOf ? priceOf(r.symbol) : null;
      const usd = p && typeof p.usd === 'number' && Number.isFinite(p.usd) && p.usd > 0 ? shown * p.usd : null;
      return Object.assign({}, r, { amount: shown, held, usd, stale: usd != null && !!p.stale });
    });
  }

  /** What the list shows: rows on enabled networks, not hidden, and with Hide zero balances only held ones or `keep(row)`. */
  function visible(rows, p, { hideZero = false, keep = () => false } = {}) {
    return rows.filter((r) => !p.disabledNets.includes(r.net) && !p.hidden.includes(r.key) && (!hideZero || keep(r) || r.held > 0));
  }

  /**
   * Pinned first, then by `p.sort`: value (priced holdings by value, then other holdings, then empty ones), balance,
   * name or network. `order`: the networks in the selector's order.
   */
  function sorted(rows, p, order = []) {
    const at = (r) => { const i = order.indexOf(r.net); return i < 0 ? order.length : i; };
    const text = (a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });
    const byNet = (a, b) => at(a) - at(b) || Number(!a.native) - Number(!b.native) || text(a.symbol, b.symbol);
    const rank = (r) => (r.usd > 0 ? 0 : r.held > 0 ? 1 : 2);
    const cmp = {
      value: (a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.usd - a.usd : 0) || byNet(a, b),
      balance: (a, b) => (b.amount || 0) - (a.amount || 0) || byNet(a, b),
      name: (a, b) => text(a.symbol, b.symbol) || byNet(a, b),
      network: byNet,
    }[p.sort] || byNet;
    const pin = (r) => (p.pinned.includes(r.key) ? 0 : 1);
    return [...rows].sort((a, b) => pin(a) - pin(b) || cmp(a, b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /** The total of verified prices on mainnets: test networks and unpriced assets never count; `unpriced` lists the held ones. */
  function total(rows) {
    let usd = 0;
    let stale = false;
    let priced = 0;
    const unpriced = [];
    for (const r of rows) {
      if (r.test) continue;
      if (r.usd != null) { usd += r.usd; stale = stale || r.stale; priced += 1; } else if (r.held > 0) unpriced.push(r);
    }
    return { usd, stale, priced, unpriced };
  }

  /** Runs the async `tasks` at most `limit` at a time: [{ ok: true, value } | { ok: false, error }] in their order. */
  async function pool(tasks, limit = 3) {
    const out = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const i = next++;
        try { out[i] = { ok: true, value: await tasks[i]() }; } catch (error) { out[i] = { ok: false, error }; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), tasks.length) }, worker));
    return out;
  }

  const cacheKey = (network, address) => `${network}|${String(address || '').toLowerCase()}`;
  /** The stored balances, checked: { at, data } entries only, the newest MAX_CACHE. */
  function cache(raw) {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return Object.fromEntries(Object.entries(r)
      .filter(([k, e]) => CACHED.test(k) && e && typeof e === 'object' && Number.isFinite(e.at) && e.data && typeof e.data === 'object' && !Array.isArray(e.data))
      .sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CACHE));
  }
  /** Whether an entry was read less than TTL_MS ago. */
  const fresh = (entry, now = Date.now()) => !!entry && entry.at <= now && now - entry.at < TTL_MS;

  root.AnetAssets = { PREFS_KEY, VIEW_KEY, CACHE_KEY, TTL_MS, SORTS, defaults, prefs, view, key, toggle, amount, valued, visible, sorted, total, pool, cacheKey, cache, fresh };
})(typeof globalThis !== 'undefined' ? globalThis : this);
