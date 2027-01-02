// assets/js/dex-markets.js — the DEX's Markets tab: which rows a category, search and sort show; ANET (Layer 1) never
// takes a price; the last-24-hours line and range; Trade opens the asset's market (or P2P for ANET).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

function load(extra = {}) {
  const ctx = { console, localStorage: { getItem: () => null, setItem() {} }, ...extra };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('assets/js/dex-markets.js'), ctx, { filename: 'dex-markets.js' });
  return ctx;
}
const M = load().AnetMarkets.__test;
const plain = (v) => JSON.parse(JSON.stringify(v));

const PRICES = {
  assets: {
    ANET: { usd: 99, note: 'No verified market price available' }, // never shown, whatever is sent
    WANET: { usd: 13.71, change_24h_pct: -2.85, liquidity_usd: 28851.34, stale: true },
    BTC: { usd: 88000, change_24h_pct: 1.5 },
    ETH: { usd: 1521.28, change_24h_pct: -5.67 },
    USDT: { usd: 0.9993, change_24h_pct: 0.02 },
  },
};

test('ANET (Layer 1) has no price, even if one is sent; the others carry theirs, stale marked', () => {
  const rows = M.rowsOf(PRICES);
  const bySym = Object.fromEntries(rows.map((r) => [r.sym, r]));
  assert.equal(bySym.ANET.usd, null);
  assert.equal(bySym.ANET.change, null);
  assert.deepEqual([bySym.WANET.usd, bySym.WANET.stale, bySym.WANET.liquidity], [13.71, true, 28851.34]);
  assert.equal(bySym.SOL.usd, null, 'not sent: no number');
});

test('categories, favorites and search; a sort keeps unpriced rows last in either direction', () => {
  const rows = M.rowsOf(PRICES);
  const syms = (opts) => plain(M.visibleRows(rows, opts).map((r) => r.sym));
  assert.deepEqual(syms({ cat: 'anet' }), ['ANET', 'WANET']);
  assert.deepEqual(syms({ cat: 'stable' }), ['USDT', 'USDC']);
  assert.deepEqual(syms({ cat: 'fav', favs: new Set(['ETH', 'BTC']) }), ['BTC', 'ETH']);
  assert.deepEqual(syms({ query: 'bnb chain' }), ['WANET', 'BNB'], 'a network name finds its assets');
  assert.deepEqual(syms({ query: 'bitc' }), ['BTC']);
  const priced = ['BTC', 'ETH', 'WANET', 'USDT'];
  assert.deepEqual(syms({ sort: { key: 'price', dir: 'desc' } }).slice(0, 4), priced);
  assert.deepEqual(syms({ sort: { key: 'price', dir: 'asc' } }).slice(0, 4), [...priced].reverse());
  assert.deepEqual(syms({ sort: { key: 'price', dir: 'asc' } }).slice(4).sort(), ['ANET', 'BNB', 'SOL', 'USDC']);
  assert.deepEqual(syms({ sort: { key: 'change', dir: 'desc' } }).slice(0, 2), ['BTC', 'USDT']);
});

test('the last 24 hours: a rising line ends top right, a flat one sits in the middle; the range includes the live price', () => {
  const pts = M.sparkPoints([[0, 10], [50, 15], [100, 20]], 120, 36, 2).split(' ').map((p) => p.split(',').map(Number));
  assert.deepEqual(pts[0], [2, 34]);
  assert.deepEqual(pts[2], [118, 2]);
  assert.ok(M.sparkPoints([[0, 1], [1, 1]], 120, 36).split(' ').every((p) => p.endsWith(',18.0')));
  assert.equal(M.sparkPoints([[0, 1]]), '', 'one point draws nothing');
  assert.deepEqual(plain(M.rangeOf([[0, 10], [1, 20]], 25)), { low: 10, high: 25, pos: 1 });
  assert.equal(M.rangeOf([[0, 10], [1, 20]], 15).pos, 0.5);
  assert.equal(M.rangeOf([], null), null);
  assert.equal(M.fmtUsd(88123.456), '$88,123.46');
  assert.equal(M.fmtUsd(0.99931), '$0.9993');
  assert.equal(M.fmtPct(-2.854), '−2.85%');
});

test('Trade opens the Trade tab on the asset\'s market; ANET (Layer 1) opens P2P', () => {
  const calls = [];
  const page = load({
    setTab: (name) => calls.push(['tab', name]),
    AnetTerminal: { selectMarket: (id) => calls.push(['market', id]) },
    document: { getElementById: () => null, querySelector: () => null, readyState: 'complete' },
  });
  page.AnetMarkets.trade('WANET');
  page.AnetMarkets.trade('SOL');
  page.AnetMarkets.trade('ANET');
  assert.deepEqual(calls, [['tab', 'trade'], ['market', '56:ANET/BNB'], ['tab', 'trade'], ['market', 'solana:SOL/USDC'], ['tab', 'p2p']]);
  // Every market it opens is one the terminal has.
  const terminal = read('assets/js/dex-terminal.js');
  for (const a of page.AnetMarkets.ASSETS.filter((x) => x.market)) assert.ok(terminal.includes(`id: '${a.market}'`), a.market);
});
