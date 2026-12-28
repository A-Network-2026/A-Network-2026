/**
 * ANET Core Wallet — portfolio across this wallet's accounts and networks. Each holding is counted once (network,
 * address and asset), so an account listed twice never doubles a balance. Only priced holdings add to the total;
 * unpriced ones (ANET on Layer 1, unknown tokens) are listed apart and never count as zero. Values are for display.
 */
(function (root) {
  'use strict';

  // holdings: [{ account, network, address, symbol, amount (decimal string), ...extra }]; priceOf(h) → { usd } | null.
  function summarize(holdings, priceOf) {
    const seen = new Set();
    const rows = [];
    for (const h of holdings || []) {
      const key = [h.network, String(h.address).toLowerCase(), String(h.symbol).toUpperCase()].join('|');
      if (seen.has(key) || !(Number(h.amount) > 0)) continue;
      seen.add(key);
      const p = priceOf ? priceOf(h) : null;
      rows.push(Object.assign({}, h, { usd: p && typeof p.usd === 'number' ? Number(h.amount) * p.usd : null, stale: !!(p && p.stale) }));
    }
    const priced = rows.filter((r) => r.usd != null);
    const total = priced.reduce((n, r) => n + r.usd, 0);
    const accounts = {};
    for (const r of rows) {
      const a = (accounts[r.account] ||= { account: r.account, usd: 0, rows: [] });
      a.rows.push(r);
      if (r.usd != null) a.usd += r.usd;
    }
    const bySymbol = {};
    for (const r of priced) bySymbol[r.symbol.toUpperCase()] = (bySymbol[r.symbol.toUpperCase()] || 0) + r.usd;
    const allocation = Object.entries(bySymbol).map(([symbol, usd]) => ({ symbol, usd, pct: total > 0 ? (usd / total) * 100 : 0 }))
      .sort((x, y) => y.usd - x.usd);
    return { total, rows, accounts: Object.values(accounts), allocation, unpriced: rows.filter((r) => r.usd == null), stale: priced.some((r) => r.stale) };
  }

  root.AnetPortfolio = { summarize };
})(typeof globalThis !== 'undefined' ? globalThis : this);
