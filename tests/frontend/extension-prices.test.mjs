// ANET Core Wallet prices (anet-extension/lib/prices.js): USD from A Network's market API only, with time and staleness;
// ANET (Layer 1) is never priced and never takes wANET's price; test networks have no value.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const NOW = Date.parse('2026-12-28T03:00:00Z');
const ASSETS = {
  BNB: { usd: 460.16, change_24h_pct: -1.2, at: '2026-12-28T02:59:00Z', source: 'coingecko', stale: false },
  WANET: { usd: 13.88, change_24h_pct: -1.2, at: '2026-12-28T02:59:30Z', source: 'dexscreener', liquidity_usd: 29391, stale: false },
  USDT: { usd: 0.9994, at: '2026-12-28T02:40:00Z', source: 'coingecko', stale: false },
  ETH: { usd: 1558.1, at: '2026-12-28T02:59:00Z', source: 'coingecko', stale: true },
  ANET: { usd: null, note: 'No verified market price available' },
};

function lib(fetchImpl, stored = {}) {
  const local = { ...stored };
  const ctx = vm.createContext({ fetch: fetchImpl, chrome: { storage: { local: { get: async (k) => ({ [k]: local[k] }), set: async (o) => Object.assign(local, o) } } } });
  vm.runInContext(read('anet-extension/lib/prices.js'), ctx);
  return { P: ctx.AnetPrices, local };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test('ANET (L1) has no verified price whatever the API holds; wANET keeps its own; test coins have no value', async () => {
  const { P } = lib(async () => ({ ok: true, json: async () => ({ assets: { ...ASSETS, ANET: { usd: 13.88 } } }) }));
  const prices = await P.load(undefined, NOW);
  assert.deepEqual(plain(P.priceOf(prices, 'ANET', { now: NOW })), { usd: null, note: 'No verified market price available' });
  assert.equal(P.priceOf(prices, 'wANET', { now: NOW }).usd, 13.88);
  assert.equal(P.priceOf(prices, 'BNB', { testnet: true, now: NOW }), null, 'Sepolia ETH, tBNB and test ANET are worth nothing');
  assert.equal(P.priceOf(prices, 'tBNB', { now: NOW }), null);
  assert.equal(P.priceOf(prices, 'DOGE', { now: NOW }), null, 'unknown: unpriced, not zero');
  assert.equal(P.priceOf(prices, 'USDT', { now: NOW }).stale, true, 'older than 15 minutes');
  assert.equal(P.priceOf(prices, 'ETH', { now: NOW }).stale, true, 'the API marked it stale');
  assert.equal(P.priceOf(prices, 'BNB', { now: NOW }).stale, false);
  assert.equal(P.fmtUsd(P.value('1.5', P.priceOf(prices, 'BNB', { now: NOW }))), '$690.24');
  assert.equal(P.fmtUsd(P.value('0.00001', P.priceOf(prices, 'USDT', { now: NOW }))), '< $0.01');
  assert.equal(P.value('1', null), null);
  assert.equal(P.fmtPrice(0.0557), '$0.0557');
});

test('prices are read at most once a minute and kept; an API outage keeps the last ones with their age', async () => {
  let calls = 0, up = true;
  const { P, local } = lib(async (url) => { calls++; assert.equal(url, 'https://api.a-network.net/market/prices'); if (!up) throw new Error('offline'); return { ok: true, json: async () => ({ assets: ASSETS }) }; });
  await P.load(undefined, NOW);
  await P.load(undefined, NOW + 30_000);
  assert.equal(calls, 1);
  assert.equal(local['acw:prices'].assets.BNB.usd, 460.16, 'kept on the device');
  up = false;
  const later = await P.load(undefined, NOW + 20 * 60_000);
  assert.equal(calls, 2);
  assert.equal(P.priceOf(later, 'BNB', { now: NOW + 20 * 60_000 }).stale, true, 'the last price, marked out of date');

  const fresh = lib(async () => { throw new Error('offline'); }, { 'acw:prices': { at: NOW - 3600_000, assets: ASSETS } });
  assert.equal(fresh.P.priceOf(await fresh.P.load(undefined, NOW), 'BNB', { now: NOW }).usd, 460.16, 'a new page starts from the stored prices');
});

test('history: a chart only from real points; none for ANET (L1) or unknown periods', async () => {
  const asked = [];
  const { P } = lib(async (url) => {
    asked.push(url);
    if (url.includes('/BNB?period=24h')) return { ok: true, json: async () => ({ points: [[1, 458], [2, 460]], source: 'binance (USDT)' }) };
    if (url.includes('/WANET?period=1h')) return { ok: true, json: async () => ({ points: [[1, 13.9]] }) };
    return { ok: false, json: async () => ({ error: 'history_unavailable' }) };
  });
  assert.deepEqual(plain((await P.history('BNB', '24h')).points), [[1, 458], [2, 460]]);
  assert.equal(await P.history('WANET', '1h'), null, 'one point is not a chart');
  assert.equal(await P.history('ANET', '24h'), null);
  assert.equal(await P.history('BNB', '5y'), null);
  assert.ok(!asked.some((u) => u.includes('/history/ANET?') || u.includes('5y')), 'never asked');
});

test('portfolio: each holding counted once; the total adds only priced assets; ANET (L1) and unknown tokens stay apart', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('anet-extension/lib/portfolio.js'), ctx);
  const prices = { BNB: { usd: 400 }, USDT: { usd: 1, stale: true }, WANET: { usd: 10 } };
  const s = ctx.AnetPortfolio.summarize([
    { account: 'Account 1', network: 'BNB Smart Chain', address: '0xAA', symbol: 'BNB', amount: '0.5' },
    { account: 'Account 1', network: 'BNB Smart Chain', address: '0xaa', symbol: 'bnb', amount: '0.5' }, // the same holding again
    { account: 'Account 1', network: 'BNB Smart Chain', address: '0xAA', symbol: 'wANET', amount: '2' },
    { account: 'Account 1', network: 'A Network Layer 1', address: 'ANET1', symbol: 'ANET', amount: '30' },
    { account: 'Savings', network: 'Ethereum', address: '0xBB', symbol: 'USDT', amount: '100' },
    { account: 'Savings', network: 'Ethereum', address: '0xBB', symbol: 'MEME', amount: '5000' },
    { account: 'Savings', network: 'Ethereum', address: '0xBB', symbol: 'USDC', amount: '0' },
  ], (h) => prices[String(h.symbol).toUpperCase()] || null);
  assert.equal(s.total, 200 + 20 + 100, 'BNB once, wANET at its own price, USDT; nothing for ANET or MEME');
  assert.deepEqual(plain(s.accounts.map((a) => [a.account, a.usd, a.rows.length])), [['Account 1', 220, 3], ['Savings', 100, 2]]);
  assert.deepEqual(plain(s.unpriced.map((r) => r.symbol)), ['ANET', 'MEME'], 'unpriced, not zero');
  assert.deepEqual(plain(s.allocation.map((a) => [a.symbol, Math.round(a.pct)])), [['BNB', 63], ['USDT', 31], ['WANET', 6]]);
  assert.equal(s.stale, true);
});
