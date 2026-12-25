// anet-extension 1.4.0 (ANET Core Wallet): Swap on BNB Smart Chain through A Network's AnetFeeRouter.
// lib/swap.js against the compiled contract ABI and the DEX page's own builders (assets/js/dex-onchain.js), and
// the popup's Swap screen against a fake BNB Smart Chain: router check, exact approval (step 1 of 2), chain guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadModules, loadEthers, feeRouterAbi } from './harness.mjs';

const ethers = await loadEthers();
const dex = loadModules().AnetDexOnchain; // the DEX page's fee engine, network disabled
const ext = (file) => read('anet-extension/' + file);
const ROUTER = '0x3eb86b47c570773f55476432ac8fdf9ec9cc9774';
const TREASURY = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417';
const PANCAKE = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const ME = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const word = (v) => BigInt(v).toString(16).padStart(64, '0');
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x)));

function swapLib(fetch) {
  const ctx = vm.createContext({ fetch });
  for (const f of ['lib/evm-core.js', 'lib/swap.js']) vm.runInContext(ext(f), ctx, { filename: f });
  return { S: ctx.AnetSwap, E: ctx.AnetEvmCore };
}

// A BNB Smart Chain node as far as a swap needs it: the fee router's getters, PancakeSwap V2 pools with
// fixed reserves (0.25 % fee), balances and allowances, gas and receipts.
function fakeBsc({ fee = 875n, treasury = TREASURY, bnb = 10n ** 19n, allowance = 0n } = {}) {
  const state = { allowance, calls: [] };
  const reserves = (a, b) => (a.toLowerCase() === WBNB.toLowerCase() ? [10n ** 22n, 6n * 10n ** 24n] : [6n * 10n ** 24n, 10n ** 22n]); // 1 BNB ≈ 600 tokens
  const out = (amountIn, [rIn, rOut]) => (amountIn * 9975n * rOut) / (rIn * 10000n + amountIn * 9975n);
  const ethCall = ({ to, data }) => {
    const sel = data.slice(0, 10), args = data.slice(10).match(/.{64}/g) || [];
    if (to.toLowerCase() === ROUTER && sel === '0xe86dea4a') return '0x' + word(fee);
    if (to.toLowerCase() === ROUTER && sel === '0x61d027b3') return '0x' + word(BigInt(treasury));
    if (to === PANCAKE && sel === '0xd06ca61f') {
      const path = args.slice(3).map((w) => '0x' + w.slice(24));
      const amounts = [BigInt('0x' + args[0])];
      for (let i = 1; i < path.length; i++) amounts.push(out(amounts[i - 1], reserves(path[i - 1], path[i])));
      return '0x' + word(32) + word(amounts.length) + amounts.map(word).join('');
    }
    if (sel === '0x70a08231') return '0x' + word(1000n * 10n ** 18n);
    if (sel === '0xdd62ed3e') return '0x' + word(state.allowance);
    throw new Error('unexpected eth_call ' + to + ' ' + sel);
  };
  const results = {
    eth_call: ([call]) => ethCall(call), eth_getBalance: () => '0x' + bnb.toString(16), eth_getTransactionCount: () => '0x7',
    eth_estimateGas: () => '0x30d40', eth_gasPrice: () => '0x3b9aca00', eth_getTransactionReceipt: () => ({ status: '0x1', blockNumber: '0x1' }),
  };
  state.fetch = async (_url, init) => {
    const { method, params } = JSON.parse(init.body);
    state.calls.push(method);
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: results[method](params) }) };
  };
  return state;
}

test('each fee-router call is the compiled ABI encoding and the same transaction the DEX page builds', () => {
  const { S } = swapLib();
  const iface = new ethers.Interface(feeRouterAbi());
  const [BNB, WANET, USDT, USDC] = S.assets();
  const deadline = 1_900_000_000n, amountIn = 5n * 10n ** 18n, amountOutMin = 123_456_789n;
  const cases = [
    [BNB, WANET, 'swapExactETHForTokens', [amountOutMin, [WBNB, WANET.address], deadline], amountIn],
    [USDT, BNB, 'swapExactTokensForETH', [amountIn, amountOutMin, [USDT.address, WBNB], deadline], 0n],
    [USDT, USDC, 'swapExactTokensForTokens', [amountIn, amountOutMin, [USDT.address, WBNB, USDC.address], deadline], 0n],
  ];
  for (const [from, to, fn, args, value] of cases) {
    const tx = S.swapTx({ from, to, amountIn, amountOutMin, deadline });
    assert.equal(tx.to, dex.FEE_ROUTER[56], `${from.symbol} → ${to.symbol}: the DEX page's router`);
    assert.equal(tx.data, iface.encodeFunctionData(fn, args), `${from.symbol} → ${to.symbol}`);
    assert.equal(tx.value, value, 'BNB in is sent as value; the contract splits the fee');
    const site = dex.__test.buildFeeRouterCalldata({ fromNative: !from.address, toNative: !to.address, amountIn, minOut: amountOutMin, path: S.path(from, to), deadline });
    assert.equal(tx.data, site.data);
  }
  assert.throws(() => S.swapTx({ from: USDT, to: USDT, amountIn, amountOutMin, deadline }), /two different assets/);
});

test('the quote: the router\'s fee split, amountOutMin 2 % under the estimate (as on the DEX page), price impact from the pool', async () => {
  const bsc = fakeBsc();
  const { S } = swapLib(bsc.fetch);
  const T = dex.__test;
  const [BNB, WANET] = S.assets();
  const amountIn = 10n ** 18n;
  const q = await S.quote({ from: BNB, to: WANET, amountIn });
  const { feeUnits, swapIn } = T.splitFee(amountIn);
  assert.equal(q.fee, feeUnits);
  assert.equal(q.fee, 8_750_000_000_000_000n, 'amountIn × 875 / 100,000');
  assert.equal(q.swapIn, swapIn);
  const expected = (swapIn * 9975n * 6n * 10n ** 24n) / (10n ** 22n * 10000n + swapIn * 9975n);
  assert.equal(q.out, expected, 'PancakeSwap quotes the amount after the fee');
  assert.equal(q.minOut, T.slipFloor(expected, 2));
  assert.equal(q.minOut, (expected * 98n) / 100n);
  const impact = (0.9975 * Number(swapIn)) / (1e22 + 0.9975 * Number(swapIn)) * 100; // ≈ 0.0099 % in a 10,000 BNB pool
  assert.ok(Math.abs(q.impact - impact) < 1e-4, `impact ${q.impact} vs ${impact}`);
  assert.deepEqual(plain(q.path), [WBNB, WANET.address]);
});

test('the fee router is refused unless it reports fee 875 and the pinned treasury', async () => {
  assert.equal(await swapLib(fakeBsc().fetch).S.verifyFeeRouter(), true);
  await assert.rejects(swapLib(fakeBsc({ fee: 900n }).fetch).S.verifyFeeRouter(), /fee 900 and treasury 0x9c7c/i);
  await assert.rejects(swapLib(fakeBsc({ treasury: '0x' + '11'.repeat(20) }).fetch).S.verifyFeeRouter(), /treasury 0x1111/);
  const silent = async (_u, init) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: JSON.parse(init.body).id, result: '0x' }) });
  await assert.rejects(swapLib(silent).S.verifyFeeRouter(), /fee null and treasury unknown/, 'no contract there');
});

/* ── the popup's Swap screen ─────────────────────────────────────────────── */
async function bootPopup({ net = '56', bsc = fakeBsc() } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= {
    id, hidden: false, disabled: false, value: '', className: '', style: {}, dataset: {}, listeners: {}, children: [], text: '',
    get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this.text = String(v); this.children = []; },
    addEventListener(type, fn) { this.listeners[type] = fn; }, setAttribute() {}, classList: { toggle() {}, add() {}, remove() {} },
    appendChild(n) { this.children.push(n); }, append(...n) { this.children.push(...n.map((x) => (typeof x === 'string' ? { textContent: x } : x))); },
  });
  const signed = [];
  let ready = null;
  const json = (result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) });
  const ctx = vm.createContext({
    console, Promise, TextDecoder, setTimeout, clearTimeout, navigator: {}, URL,
    document: { getElementById: element, querySelectorAll: () => [], createElement: (tag) => element(tag + Math.random()), addEventListener: (t, fn) => { if (t === 'DOMContentLoaded') ready = fn; } },
    // BNB Smart Chain's first fixed RPC is the fake node; Ethereum and the ANET explorer answer zeros.
    fetch: async (url, init) => (String(url) === 'https://bsc-dataseed.binance.org' ? bsc.fetch(url, init) : json('0x0')),
    chrome: { runtime: { sendMessage: async () => ({}), getManifest: () => ({ version: '1.4.0' }) }, storage: { local: { get: async () => ({ popupNet: net, evmChainId: Number(net) }), set: async () => {} } } },
  });
  ctx.window = ctx;
  ctx.AnetWallet = { hasVault: () => true, isUnlocked: () => true, vaultAddress: () => 'ANET', currentAddress: () => 'ANET' };
  ctx.AnetKeyring = {
    resume: async () => true, touch: () => {}, evmAddress: () => ME, evmSource: () => 'phrase',
    signTransaction: async (request) => { signed.push(request); return '0xraw'; },
    broadcast: async () => {
      const last = signed.at(-1);
      if (last.data.startsWith('0x095ea7b3')) bsc.allowance = BigInt('0x' + last.data.slice(74)); // the approval is mined
      return '0x' + String(signed.length).repeat(64);
    },
  };
  for (const f of ['lib/network-fee.js', 'lib/vesting.js', 'lib/evm-core.js', 'lib/user-tokens.js', 'lib/anet-l1.js', 'lib/evm-history.js', 'lib/swap.js', 'popup.js']) vm.runInContext(ext(f), ctx, { filename: f });
  await ready();
  const rows = () => {
    const kids = element('swc-rows').children, o = {};
    for (let i = 0; i < kids.length; i += 2) o[kids[i].textContent] = kids[i + 1].textContent;
    return o;
  };
  // From / To are indexes into AnetSwap.assets(): BNB, wANET, USDT, USDC.
  const order = (from, to, amount) => { ctx.openSwap(); element('swap-from').value = String(from); element('swap-to').value = String(to); element('swap-amount').value = amount; };
  return { ctx, el: element, signed, rows, order, bsc, E: ctx.AnetEvmCore, S: ctx.AnetSwap };
}

test('popup: a token swap first approves exactly the amount to the fee router (step 1 of 2), then signs the swap on chain 56', async () => {
  const p = await bootPopup();
  assert.equal(p.el('nav-swap').hidden, false, 'Swap is offered on BNB Smart Chain');
  p.order(2, 0, '25'); // USDT → BNB
  await p.ctx.reviewSwap();
  assert.equal(p.el('swc-title').textContent, 'Approve USDT');
  assert.match(p.el('swc-step').textContent, /^Step 1 of 2/);
  assert.equal(p.rows().Allowance, '25 USDT');
  assert.equal(p.signed.length, 0, 'nothing is signed before Confirm');

  await p.ctx.confirmSwap();
  const approval = p.E.decodeCall(p.signed[0]);
  assert.deepEqual(plain({ ...approval, chainId: p.signed[0].chainId, to: p.signed[0].to }),
    plain({ kind: 'approve', spender: ROUTER, amount: 25n * 10n ** 18n, chainId: 56, to: p.S.assets()[2].address }), 'exactly 25 USDT, never unlimited');
  assert.equal(p.signed[0].type, 0, 'a legacy EIP-155 transaction on BNB Smart Chain');

  assert.match(p.el('swc-step').textContent, /^Step 2 of 2/);
  const shown = p.rows();
  assert.equal(shown['A Network fee 0.875 %'], '0.21875 USDT');
  await p.ctx.confirmSwap();
  assert.equal(p.signed.length, 2);
  const swap = p.signed[1];
  assert.deepEqual([swap.chainId, swap.to, swap.value], [56, ROUTER, 0n]);
  const args = new ethers.Interface(feeRouterAbi()).decodeFunctionData('swapExactTokensForETH', swap.data);
  assert.equal(args[0], 25n * 10n ** 18n);
  assert.equal(`${p.E.formatUnits(args[1], 18, 8)} BNB`, shown['Minimum received'], 'amountOutMin is the minimum shown');
  assert.deepEqual([...args[2]], [p.S.assets()[2].address, WBNB]);
  assert.ok(Math.abs(Number(args[3]) - (Date.now() / 1000 + 1200)) < 30, '20-minute deadline');
  assert.match(p.el('swc-info').textContent, /^✓ Swapped/);
  assert.match(p.el('swc-info').children.at(-1).href, /^https:\/\/bscscan\.com\/tx\/0x2{64}$/);
});

test('popup: no swap when the router does not verify or BNB cannot pay the gas, and none off BNB Smart Chain', async () => {
  const wrong = await bootPopup({ bsc: fakeBsc({ fee: 900n }) });
  wrong.order(0, 1, '1'); // BNB → wANET
  await wrong.ctx.reviewSwap();
  assert.match(wrong.el('swap-info').textContent, /^Swap stopped: the A Network fee router could not be verified \(.*fee 900.*\)\. Nothing was sent\.$/);
  assert.equal(wrong.el('swc-title').textContent, '', 'no confirm screen');

  const poor = await bootPopup({ bsc: fakeBsc({ bnb: 10n ** 18n }) });
  poor.order(0, 1, '1'); // all of the BNB, nothing left for gas
  await poor.ctx.reviewSwap();
  assert.equal(poor.el('swap-info').textContent, 'Not enough BNB for the network fee.');
  assert.deepEqual([wrong.signed.length, poor.signed.length], [0, 0]);

  const eth = await bootPopup({ net: '1' });
  assert.equal(eth.el('nav-swap').hidden, true, 'no Swap on Ethereum');
  eth.ctx.openSwap();
  assert.equal(eth.el('toast').textContent, 'Swap works only on BNB Smart Chain.');
  assert.throws(() => eth.S.guard(1), /only on BNB Smart Chain/);
  assert.deepEqual(eth.bsc.calls, [], 'nothing was asked of BNB Smart Chain');
});
