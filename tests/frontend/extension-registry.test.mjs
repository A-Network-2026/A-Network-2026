// anet-extension/lib/registry.js — the wallet's registry of networks and verified assets: official logos only for an
// asset recognized by network and contract (never by symbol), every logo a local, square, script-free file, each
// network's fee currency as its own specification names it, the gas check, and the bridged assets' official logos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { read, ROOT } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('anet-extension/lib/evm-core.js'), ctx, { filename: 'evm-core.js' });
vm.runInContext(read('anet-extension/lib/registry.js'), ctx, { filename: 'registry.js' });
const R = ctx.AnetRegistry;
const E = ctx.AnetEvmCore;
const EXT = `${ROOT}/anet-extension`;
const USDT_BSC = '0x55d398326f99059fF775485246999027B3197955';

test('an official logo only for a network\'s coin or a token the wallet lists, matched by contract, never by symbol', () => {
  assert.equal(R.logo({ chainId: 56, address: USDT_BSC }), 'icons/tokens/usdt.png');
  assert.equal(R.logo({ chainId: 56, address: USDT_BSC.toLowerCase() }), 'icons/tokens/usdt.png', 'any address case');
  assert.equal(R.logo({ chainId: 56, address: '0x1111111111111111111111111111111111111111' }), '', 'an imported token calling itself USDT');
  assert.equal(R.logo({ chainId: 1, address: USDT_BSC }), '', 'BNB Chain\'s USDT contract is not a token on Ethereum');
  assert.equal(R.logo({ l1: true, native: false }), '', 'an ANRC-20 token, whatever its symbol');
  assert.equal(R.logo({ l1: true, native: true }), 'icons/icon-128.png', 'ANET');
  assert.equal(R.logo({ chainId: 97, native: true }), 'icons/tokens/bnb.png', 'tBNB shows BNB\'s logo; the testnet marks stay');
  assert.equal(R.logo({ chainId: 97, address: '0xd87C0838a0bC87290FA1568687c3c657327d5575' }), '', 'a test token gets no issuer logo');
  assert.equal(R.logo(null), '');
  // Every mainnet's coin has its logo.
  for (const c of E.CHAIN_LIST.filter((x) => !x.testnet)) assert.ok(R.logo({ chainId: c.id, native: true }), c.name);
});

test('every logo is a local, square file; an SVG holds no script, no event handler and no outside reference', () => {
  const paths = new Set([...E.CHAIN_LIST.flatMap((c) => [R.logo({ chainId: c.id, native: true }), ...c.tokens.map((t) => R.logo({ chainId: c.id, address: t.address }))]),
    R.logo({ l1: true, native: true }), ...R.BRIDGED.flatMap((b) => [b.logo, b.badge])].filter(Boolean));
  for (const p of paths) {
    assert.ok(!/^[a-z]+:/i.test(p), `${p}: local`);
    assert.ok(fs.existsSync(`${EXT}/${p}`), `${p} exists`);
    if (p.endsWith('.svg')) {
      const svg = fs.readFileSync(`${EXT}/${p}`, 'utf8');
      const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) || [];
      assert.equal(w, h, `${p}: square`);
      assert.doesNotMatch(svg, /<script|<foreignObject|\son[a-z]+=|href="(?!#)|url\((?!#)/i, `${p}: nothing to run or fetch`);
    } else {
      const png = fs.readFileSync(`${EXT}/${p}`);
      assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), `${p}: square`);
    }
  }
});

test('each network\'s fee currency, the one its own specification names (the directive\'s table and every wallet network)', () => {
  const table = { anet: 'ANET', 1: 'ETH', 56: 'BNB', bitcoin: 'BTC', solana: 'SOL', 137: 'POL', 8453: 'ETH', 42161: 'ETH', 10: 'ETH', 43114: 'AVAX',
    tron: 'TRX', ton: 'TON', xrpl: 'XRP', cardano: 'ADA', sui: 'SUI', aptos: 'APT', polkadot: 'DOT', cosmoshub: 'ATOM' };
  for (const [net, symbol] of Object.entries(table)) assert.equal(R.gasOf(net).symbol, symbol, net);
  assert.equal(R.gasOf('anet').unit, 'ANTS');
  assert.match(R.gasOf('tron').mechanism, /Energy.*Bandwidth/);
  for (const c of E.CHAIN_LIST) assert.equal(R.gasOf(c.id).symbol, c.symbol, `${c.name} pays fees in its own coin`);
  assert.equal(R.gasOf('bitcoin').wallet, false, 'listed for its fee currency, not sent on');
  assert.equal(R.gasOf('nope'), null);
});

test('gas check: the fee, plus the amount when the amount is the fee coin itself; how to get the fee coin', () => {
  assert.deepEqual({ ...R.gasCheck({ balance: 10n, fee: 3n }) }, { enough: true, need: 3n, short: 0n });
  assert.deepEqual({ ...R.gasCheck({ balance: 10n, fee: 3n, value: 8n }) }, { enough: false, need: 11n, short: 1n });
  assert.equal(R.gasCheck({ balance: 0n, fee: 1n }).enough, false, 'a token send with no coin for its fee');
  assert.match(R.gasHelp(56), /^BNB pays the network fees on BNB Smart Chain, whatever asset you send/);
  assert.match(R.gasHelp(97), /tBNB.*Get test tokens/);
  assert.match(R.gasHelp('anet'), /ANET pays every fee on A Network/);
});

test('bridged assets: planned, with the official logo of the asset that backs them, A Network\'s badge and their origin', () => {
  assert.deepEqual([...R.BRIDGED.map((b) => b.symbol)], ['aUSDT', 'aUSDC', 'aBNB', 'aETH', 'aBTC', 'aSOL']);
  const official = { USDT: R.logo({ chainId: 56, address: USDT_BSC }), USDC: 'icons/tokens/usdc.png', BNB: R.logo({ chainId: 56, native: true }),
    ETH: R.logo({ chainId: 1, native: true }), BTC: R.coinLogo('BTC'), SOL: R.coinLogo('SOL') };
  for (const b of R.BRIDGED) {
    assert.equal(b.status, 'planned', `${b.symbol} is not live`);
    assert.equal(b.logo, official[b.origin.asset], `${b.symbol}: the same official logo as ${b.origin.asset}`);
    assert.equal(b.badge, 'icons/icon-32.png', `${b.symbol}: A Network's badge`);
    assert.match(b.name, new RegExp(`^${b.origin.asset} bridged from `), `${b.symbol}: says where it comes from`);
  }
});
