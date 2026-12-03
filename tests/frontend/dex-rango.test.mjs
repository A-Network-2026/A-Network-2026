// assets/js/dex-rango.js — the Cross-chain tab: Rango widget configuration, affiliate fee and frame URL (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/dex-rango.js'), ctx, { filename: 'dex-rango.js' });
const R = ctx.AnetRango;
const plain = (value) => JSON.parse(JSON.stringify(value));
const TREASURY = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417';

test('the tab stays off until both the API key and the affiliate code are set', () => {
  assert.equal(R.configured(), false, 'shipped without a key');
  assert.equal(R.configured({ apiKey: 'k', affiliateRef: '' }), false);
  assert.equal(R.configured({ apiKey: ' ', affiliateRef: 'ref' }), false);
  assert.equal(R.configured({ apiKey: 'k', affiliateRef: 'ref' }), true);
});

test('the widget charges the 0.875% interface fee to the EVM Reserve Treasury on every EVM chain', () => {
  const config = plain(R.widgetConfig({ apiKey: ' key ', affiliateRef: ' ref ', walletConnectProjectId: '' }));
  assert.equal(config.apiKey, 'key');
  assert.equal(config.affiliate.ref, 'ref');
  assert.equal(config.affiliate.percent, 0.875);
  assert.equal(R.TREASURY, TREASURY);
  assert.ok(['ETH', 'BSC', 'POLYGON', 'ARBITRUM', 'BASE'].every((chain) => config.affiliate.wallets[chain] === TREASURY));
  assert.equal(Object.keys(config.affiliate.wallets).length, R.EVM_CHAINS.length);
  assert.deepEqual(config.to, { blockchain: 'BSC' });
  assert.equal(config.features.customTokens, 'visible');
  assert.equal('walletConnectProjectId' in config, false);
  assert.equal(R.widgetConfig({ apiKey: 'k', affiliateRef: 'r', walletConnectProjectId: 'wc' }).walletConnectProjectId, 'wc');
});

test('the frame URL carries the configuration the way Rango\u2019s loader does', () => {
  const url = R.widgetUrl(R.widgetConfig({ apiKey: 'k', affiliateRef: 'r' }));
  assert.ok(url.startsWith('https://widget.rango.exchange/?config='));
  const config = JSON.parse(new URL(url).searchParams.get('config'));
  assert.equal(config.theme.colors.light.primary, '$2f6bff', 'colours starting with # are written with $');
  assert.equal(config.affiliate.percent, 0.875);
});
