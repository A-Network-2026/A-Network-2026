// assets/js/wanet.js — only our own pool prices wANET, the supply is read exactly from the chain, the L1
// export status follows the node's answer, and tokenlist.json lists the same contract as the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/wanet.js'), ctx, { filename: 'wanet.js' });
const W = ctx.AnetWanet;
const plain = (value) => JSON.parse(JSON.stringify(value));
const pool = (over = {}) => ({
  pairs: [{
    chainId: 'bsc', pairAddress: W.PAIR, baseToken: { address: W.TOKEN, symbol: 'ANET' },
    priceUsd: '10.24', priceNative: '0.02283', priceChange: { h24: -3.77 },
    liquidity: { usd: 24852.77 }, volume: { h24: 709.24 }, ...over,
  }],
});
const wei = (anet) => '0x' + (BigInt(anet) * 10n ** 18n).toString(16);

test('pairStats: only the PancakeSwap ANET/WBNB pool of our contract', () => {
  assert.deepEqual(plain(W.pairStats(pool())), { priceUsd: 10.24, priceBnb: 0.02283, change24h: -3.77, liquidityUsd: 24852.77, volume24hUsd: 709.24 });
  assert.equal(W.pairStats({ pair: pool().pairs[0], pairs: null }).priceUsd, 10.24, 'single-pair answer');
  assert.equal(W.pairStats(pool({ pairAddress: '0x' + '1'.repeat(40) })), null, 'another pool');
  assert.equal(W.pairStats(pool({ baseToken: { address: '0x' + '2'.repeat(40) } })), null, 'a copycat token');
  assert.equal(W.pairStats(pool({ priceUsd: '0' })), null);
  assert.equal(W.pairStats(null), null);
});

test('fmtUsd and fmtPct', () => {
  assert.equal(W.fmtUsd(10.24), '$10.24');
  assert.equal(W.fmtUsd(24852.77, 0), '$24,853');
  assert.equal(W.fmtUsd(0.00123456), '$0.001235');
  assert.equal(W.fmtUsd(NaN), '—');
  assert.equal(W.fmtPct(-3.77), '−3.77%');
  assert.equal(W.fmtPct(1.5), '+1.50%');
  assert.equal(W.fmtPct(0), '0.00%');
});

test('supply: the vault and the rest add up to the total, and only 21 million or less counts as capped', () => {
  const vault = '0x' + (10499898020348000000000000n).toString(16);
  assert.deepEqual(plain(W.supply(wei(21000000), vault)), { total: 21000000, vault: 10499898, outside: 10500102, withinCap: true });
  assert.equal(W.supply(wei(21000001), wei(0)).withinCap, false);
  assert.equal(W.supply(wei(1), wei(2)), null, 'vault above the total');
  assert.equal(W.supply('0x', wei(1)), null, 'empty answer');
});

test('exportState: open, closed by the node switch, or unknown', () => {
  assert.equal(W.exportState(200, '[]'), 'open');
  assert.equal(W.exportState(404, '{"error":"bridge burn endpoint is disabled on this node"}'), 'closed');
  assert.equal(W.exportState(404, 'Not Found'), 'unknown');
  assert.equal(W.exportState(502, ''), 'unknown');
});

test('tokenlist.json and the page show the same contract', () => {
  const list = JSON.parse(read('tokenlist.json'));
  assert.deepEqual(plain(list.tokens.map((t) => [t.chainId, t.address, t.symbol, t.decimals])), [[56, W.TOKEN, 'ANET', 18]]);
  assert.ok(read('wanet/index.html').includes(W.TOKEN));
  assert.ok(read('assets/img/tokens/anet-256.png').length > 0);
});
