// anet-extension 1.4.0 (ANET Core Wallet): Swap on BNB Smart Chain through A Network's AnetFeeRouter.
// lib/swap.js against the compiled contract ABI and the DEX page's own builders (assets/js/dex-onchain.js), and
// the popup's Swap screen against a fake BNB Smart Chain: router check, exact approval (step 1 of 2), chain guard.
// 1.8.0: Swap on the KyberSwap networks (lib/kyber.js) against a fake KyberSwap API and a fake Base.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadModules, loadEthers, feeRouterAbi } from './harness.mjs';

const ethers = await loadEthers();
const dex = loadModules().AnetDexOnchain; // the DEX page's fee engine, network disabled
const ext = (file) => read('anet-extension/' + file);
const ROUTER = '0x3eb86b47c570773f55476432ac8fdf9ec9cc9774';
const ROUTER_TREASURY = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417'; // fixed in the AnetFeeRouter above
const TREASURY = '0x4F7219FB43289DFB58CEe363DED15CeD19670A91'; // A Network company revenue treasury
const PANCAKE = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const ME = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const OTHER = '0x' + '11'.repeat(20);
const KYBER_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5';
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const pad = (a) => a.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const word = (v) => BigInt(v).toString(16).padStart(64, '0');
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x)));

function swapLib(fetch) {
  const ctx = vm.createContext({ fetch });
  for (const f of ['lib/evm-core.js', 'lib/swap.js']) vm.runInContext(ext(f), ctx, { filename: f });
  return { S: ctx.AnetSwap, E: ctx.AnetEvmCore };
}

// A BNB Smart Chain node as far as a swap needs it: the fee router's getters, PancakeSwap V2 pools with
// fixed reserves (0.25 % fee), balances and allowances, gas and receipts.
function fakeBsc({ fee = 875n, treasury = ROUTER_TREASURY, bnb = 10n ** 19n, allowance = 0n } = {}) {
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

test('fee destinations: KyberSwap swaps pay the company revenue treasury; BNB Chain swaps pin the immutable router and its treasury', () => {
  const ctx = vm.createContext({ fetch: async () => { throw new Error('offline'); }, ethers });
  for (const f of ['lib/evm-core.js', 'lib/swap.js', 'lib/kyber.js']) vm.runInContext(ext(f), ctx, { filename: f });
  assert.equal(ctx.AnetKyber.TREASURY, TREASURY);
  assert.deepEqual([ctx.AnetSwap.FEE_ROUTER, ctx.AnetSwap.TREASURY], [ROUTER, ROUTER_TREASURY]);
  assert.equal(dex.ROUTER_TREASURY[ROUTER], ROUTER_TREASURY, 'the same pin as the DEX page');
});

test('the fee router is refused unless it reports fee 875 and the pinned treasury', async () => {
  assert.equal(await swapLib(fakeBsc().fetch).S.verifyFeeRouter(), true);
  await assert.rejects(swapLib(fakeBsc({ fee: 900n }).fetch).S.verifyFeeRouter(), /fee 900 and treasury 0x9c7c/i);
  await assert.rejects(swapLib(fakeBsc({ treasury: '0x' + '11'.repeat(20) }).fetch).S.verifyFeeRouter(), /treasury 0x1111/);
  const silent = async (_u, init) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: JSON.parse(init.body).id, result: '0x' }) });
  await assert.rejects(swapLib(silent).S.verifyFeeRouter(), /fee null and treasury unknown/, 'no contract there');
});

// KyberSwap's aggregator API as far as a swap needs it: 1 ETH = 1,500 USDC for what is left after the fee. The
// options change what it answers: the fee, the router, the value and the recipient of the built transaction.
// KyberSwap's MetaAggregationRouterV2 swap(...) call, encoded as its API builds it (checked against a real build).
const KYBER_DESC = '(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags,bytes permit)';
const kyberRouter = new ethers.Interface([`function swap((address callTarget,address approveTarget,bytes targetData,${KYBER_DESC} desc,bytes clientData) execution)`]);
const kyberCall = (d) => kyberRouter.encodeFunctionData('swap', [{ callTarget: OTHER, approveTarget: OTHER, targetData: '0x', clientData: '0x',
  desc: { srcReceivers: [], srcAmounts: [], flags: 0n, permit: '0x', ...d } }]).toLowerCase();

// `built` changes one field of the built order: { to, min, feeTo, cut, amount, dstToken }.
function fakeKyber({ feeReceiver = TREASURY, feeAmount, chargeFeeBy = 'currency_in', router = KYBER_ROUTER, value, to, built = {} } = {}) {
  const state = { requests: [], built: [] };
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  state.fetch = async (url, init = {}) => {
    state.requests.push({ url, init });
    if (url.includes('/api/v1/routes?')) {
      const q = new URL(url).searchParams, amountIn = BigInt(q.get('amountIn')), swapped = amountIn - BigInt(q.get('feeAmount'));
      const ethIn = q.get('tokenIn').toLowerCase() === NATIVE.toLowerCase();
      const amountOut = ethIn ? (swapped * 1500n) / 10n ** 12n : (swapped * 10n ** 12n) / 1500n;
      const usd = (v, decimals, price) => String((Number(v) / 10 ** decimals) * price);
      return json({ code: 0, message: 'successfully', data: { routerAddress: router, routeSummary: {
        tokenIn: q.get('tokenIn').toLowerCase(), amountIn: amountIn.toString(), amountInUsd: ethIn ? usd(amountIn, 18, 1500) : usd(amountIn, 6, 1),
        tokenOut: q.get('tokenOut').toLowerCase(), amountOut: amountOut.toString(), amountOutUsd: ethIn ? usd(amountOut, 6, 1) : usd(amountOut, 18, 1500),
        gas: '250000', gasPrice: '6000000', gasUsd: '0.004', route: [[]], routeID: 'r-1', checksum: '1', timestamp: '1798250000',
        extraFee: { feeAmount: String(feeAmount ?? q.get('feeAmount')), chargeFeeBy, isInBps: false, feeReceiver: feeReceiver.toLowerCase() },
      } } });
    }
    if (url.endsWith('/api/v1/route/build')) {
      const { routeSummary: s, recipient } = JSON.parse(init.body);
      const data = kyberCall({ srcToken: s.tokenIn, dstToken: built.dstToken || s.tokenOut, feeReceivers: [built.feeTo || TREASURY],
        feeAmounts: [built.cut ?? BigInt(s.extraFee.feeAmount)], dstReceiver: to || recipient, amount: built.amount ?? BigInt(s.amountIn),
        minReturnAmount: built.min ?? (BigInt(s.amountOut) * 99n) / 100n });
      state.built.push(data);
      return json({ code: 0, message: 'successfully', data: { amountIn: s.amountIn, amountOut: s.amountOut, gas: '250000', routerAddress: router,
        data, transactionValue: value ?? (s.tokenIn === NATIVE.toLowerCase() ? s.amountIn : '0') } });
    }
    return json({ code: 4008, message: 'route not found' }, 400);
  };
  return state;
}

// Base as far as a KyberSwap swap needs it: 10 ETH and 1,000 USDC, the router's USDC allowance, EIP-1559 fees.
function fakeBase({ allowance = 0n } = {}) {
  const state = { allowance };
  const results = {
    eth_call: ([{ data }]) => '0x' + word(data.startsWith('0xdd62ed3e') ? state.allowance : 1000n * 10n ** 6n),
    eth_getBalance: () => '0x' + (10n ** 19n).toString(16), eth_getTransactionCount: () => '0x3', eth_estimateGas: () => '0x30d40',
    eth_feeHistory: () => ({ baseFeePerGas: ['0x4c4b40', '0x4c4b40'], reward: [['0xf4240']] }), eth_gasPrice: () => '0x5b8d80',
    eth_getTransactionReceipt: () => ({ status: '0x1', blockNumber: '0x1' }),
  };
  state.fetch = async (_url, init) => {
    const { method, params } = JSON.parse(init.body);
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: results[method](params) }) };
  };
  return state;
}

test('KyberSwap is used only with A Network\'s fee to its treasury, through the pinned router, with exact approvals', async () => {
  const lib = (kyber) => {
    const ctx = vm.createContext({ fetch: kyber.fetch, ethers });
    for (const f of ['lib/evm-core.js', 'lib/kyber.js']) vm.runInContext(ext(f), ctx, { filename: f });
    return { KY: ctx.AnetKyber, E: ctx.AnetEvmCore };
  };
  const ETH = { symbol: 'ETH', address: null, decimals: 18 }, USDC = { symbol: 'USDC', address: BASE_USDC, decimals: 6 };
  const order = { from: ETH, to: USDC, amountIn: 10n ** 15n };
  const { KY, E } = lib(fakeKyber());
  const q = await KY.quote(8453, order);
  assert.equal(q.fee, 8750000000000n, '0.001 ETH pays 0.875 %: 8,750,000,000,000 wei');
  assert.equal(q.minOut, (q.out * 99n) / 100n, '1 % slippage');
  for (const wrong of [{ feeReceiver: OTHER }, { feeAmount: '8749999999999' }, { chargeFeeBy: 'currency_out' }]) {
    await assert.rejects(lib(fakeKyber(wrong)).KY.quote(8453, order), /without A Network's fee to its treasury/, Object.keys(wrong)[0]);
  }
  const tx = await KY.build(8453, q, ME);
  assert.deepEqual([tx.to, tx.value], [KYBER_ROUTER, 10n ** 15n]);
  await assert.rejects(lib(fakeKyber({ router: OTHER })).KY.build(8453, q, ME), /another router/);
  await assert.rejects(lib(fakeKyber({ value: '2000000000000000' })).KY.build(8453, q, ME), /does not match this swap/, 'more ETH than quoted');
  await assert.rejects(lib(fakeKyber({ to: OTHER })).KY.build(8453, q, ME), /does not match the swap shown/, 'output to someone else');
  // S9: the order inside the built call must be the swap shown, field by field.
  const shown = tx.minOut;
  assert.equal(shown, (tx.out * 99n) / 100n, 'the minimum shown is the one signed');
  for (const built of [{ min: shown - 1n }, { min: 0n }, { feeTo: OTHER }, { cut: q.fee + 1n }, { amount: 2n * 10n ** 15n }, { dstToken: OTHER }]) {
    await assert.rejects(lib(fakeKyber({ built })).KY.build(8453, q, ME), /does not match the swap shown/, JSON.stringify(plain(built)));
  }
  const better = await lib(fakeKyber({ built: { min: shown + 5n } })).KY.build(8453, q, ME);
  assert.equal(better.minOut, shown + 5n, 'a higher signed minimum is fine and is what the wallet shows');
  const garbage = fakeKyber();
  const real = garbage.fetch;
  garbage.fetch = async (url, init) => { const r = await real(url, init); if (!url.endsWith('/route/build')) return r; const b = await r.json(); b.data.data = '0xe21fd0e9' + pad(ME) + pad(TREASURY); return { ok: true, json: async () => b }; };
  await assert.rejects(lib(garbage).KY.build(8453, q, ME), /does not match the swap shown/, 'the old check passed calldata that merely contains both addresses');
  assert.deepEqual(JSON.parse(JSON.stringify(E.decodeCall(KY.approveTx(USDC, 5n)), (_, v) => (typeof v === 'bigint' ? v.toString() : v))),
    { kind: 'approve', spender: KYBER_ROUTER.toLowerCase(), amount: '5' }, 'exactly the amount, to the router');
  assert.deepEqual([8453, 1, 42161, 10, 137, 59144, 43114, 143, 324, 56, 1329].map((id) => KY.supports(id)),
    [true, true, true, true, true, true, true, true, false, false, false], 'not zkSync Era (KyberSwap answers 404), not BNB Smart Chain (fee router), not Sei');
});

/* ── the popup's Swap screen (the network shown alone: 'acw:view' 'net') ─── */
async function bootPopup({ net = '56', bsc = fakeBsc(), base = fakeBase(), kyber = fakeKyber(), stored = {} } = {}) {
  const els = {};
  const element = (id) => (els[id] ||= {
    id, hidden: false, disabled: false, value: '', className: '', style: {}, dataset: {}, listeners: {}, children: [], text: '',
    get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this.text = String(v); this.children = []; },
    addEventListener(type, fn) { this.listeners[type] = fn; }, setAttribute() {}, classList: { toggle() {}, add() {}, remove() {} },
    appendChild(n) { this.children.push(n); }, append(...n) { this.children.push(...n.map((x) => (typeof x === 'string' ? { textContent: x } : x))); },
  });
  const signed = [], saved = [];
  let ready = null;
  const json = (result) => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) });
  const ctx = vm.createContext({
    console, Promise, TextDecoder, setTimeout, clearTimeout, navigator: {}, URL,
    document: { getElementById: element, querySelectorAll: () => [], createElement: (tag) => element(tag + Math.random()), addEventListener: (t, fn) => { if (t === 'DOMContentLoaded') ready = fn; } },
    // The first RPC (A Network's relay) of BNB Smart Chain and Base are the fake nodes, KyberSwap the fake API; the
    // other networks and the ANET explorer answer zeros.
    fetch: async (url, init) => {
      const u = String(url);
      if (u === 'https://rpc.a-network.net/rpc/56') return bsc.fetch(u, init);
      if (u === 'https://rpc.a-network.net/rpc/8453') return base.fetch(u, init);
      if (u === 'https://api.a-network.net/market/prices') return { ok: true, json: async () => ({ assets: { BNB: { usd: 460.16, at: new Date().toISOString(), source: 'coingecko' }, USDT: { usd: 0.9994, at: new Date().toISOString(), source: 'coingecko' } } }) };
      return u.startsWith('https://aggregator-api.kyberswap.com/') ? kyber.fetch(u, init) : json('0x0');
    },
    chrome: { runtime: { sendMessage: async () => ({}), getManifest: () => ({ version: '1.4.0' }) }, storage: { local: {
      get: async (k) => { const all = { popupNet: net, evmChainId: Number(net), 'acw:view': 'net', ...stored }; return k == null ? all : Object.fromEntries([].concat(k).filter((x) => x in all).map((x) => [x, all[x]])); },
      set: async (o) => { saved.push(o); Object.assign(stored, o); },
    } } },
    confirm: () => true,
  });
  ctx.window = ctx;
  ctx.AnetWallet = { hasVault: () => true, isUnlocked: () => true, vaultAddress: () => 'ANET', currentAddress: () => 'ANET' };
  ctx.AnetKeyring = {
    resume: async () => true, touch: () => {}, evmAddress: () => ME, evmSource: () => 'phrase',
    activeAccount: () => ({ id: 'main', kind: 'main', index: 0, name: 'Account 1', address: 'ANET', evm: ME, phrase: true, active: true }),
    activeAddress: () => 'ANET', accounts: () => [], canAddAccount: () => true,
    signTransaction: async (request) => { signed.push(request); return '0xraw'; },
    broadcast: async () => {
      const last = signed.at(-1);
      if (last.data.startsWith('0x095ea7b3')) (last.chainId === 56 ? bsc : base).allowance = BigInt('0x' + last.data.slice(74)); // the approval is mined
      return '0x' + String(signed.length).repeat(64);
    },
  };
  ctx.ethers = ethers;
  for (const f of ['lib/network-fee.js', 'lib/vesting.js', 'lib/evm-core.js', 'lib/user-tokens.js', 'lib/anet-l1.js', 'lib/evm-history.js', 'lib/swap.js', 'lib/kyber.js', 'lib/prices.js', 'lib/approvals.js', 'lib/assets.js', 'popup.js']) vm.runInContext(ext(f), ctx, { filename: f });
  await ready();
  const rows = () => {
    const kids = element('swc-rows').children, o = {};
    for (let i = 0; i < kids.length; i += 2) o[kids[i].textContent] = kids[i + 1].textContent;
    return o;
  };
  // From / To are indexes into AnetSwap.assets(): BNB, wANET, USDT, USDC.
  const order = (from, to, amount) => { ctx.openSwap(); element('swap-from').value = String(from); element('swap-to').value = String(to); element('swap-amount').value = amount; };
  return { ctx, el: element, signed, saved, rows, order, bsc, kyber, E: ctx.AnetEvmCore, S: ctx.AnetSwap };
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

test('popup: no swap when the router does not verify or BNB cannot pay the gas, and none where no swap is offered', async () => {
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

  const sei = await bootPopup({ net: '1329' });
  assert.equal(sei.el('nav-swap').hidden, true, 'no Swap on Sei: neither the fee router nor KyberSwap serves it');
  sei.ctx.openSwap();
  assert.equal(sei.el('toast').textContent, 'Swap is not available on this network.');
  assert.throws(() => sei.S.guard(1), /only on BNB Smart Chain/);
  assert.deepEqual(sei.bsc.calls, [], 'nothing was asked of BNB Smart Chain');
});

test('popup: a swap reviewed by one account is never signed by another one opened since', async () => {
  const p = await bootPopup({ net: '8453' });
  p.order(0, 1, '0.5');
  await p.ctx.reviewSwap();
  p.ctx.AnetKeyring.evmAddress = () => '0x' + '22'.repeat(20); // another account is open now
  await p.ctx.confirmSwap();
  assert.equal(p.signed.length, 0, 'nothing signed');
  assert.equal(p.el('swc-ok').disabled, false, 'the user can go back and review again');
});

test('popup: on Base a swap goes through KyberSwap; the confirm screen shows the fee to the treasury and the router, and Confirm signs the built transaction', async () => {
  const p = await bootPopup({ net: '8453' });
  assert.equal(p.el('nav-swap').hidden, false, 'Swap is offered on Base');
  p.order(0, 1, '0.5'); // ETH → USDC
  await p.ctx.reviewSwap();
  const [quote, build] = p.kyber.requests;
  const url = new URL(quote.url);
  assert.equal(url.origin + url.pathname, 'https://aggregator-api.kyberswap.com/base/api/v1/routes');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: '500000000000000000', feeAmount: '4375000000000000', chargeFeeBy: 'currency_in', isInBps: 'false', feeReceiver: TREASURY,
  });
  assert.equal(quote.init.headers['x-client-id'], 'anet-core-wallet');
  const body = JSON.parse(build.init.body);
  assert.deepEqual({ ...body, routeSummary: body.routeSummary.routeID, deadline: Math.abs(body.deadline - (Date.now() / 1000 + 1200)) < 30 },
    { routeSummary: 'r-1', sender: ME, recipient: ME, slippageTolerance: 100, deadline: true, source: 'anet-core-wallet' });
  const shown = p.rows();
  assert.match(shown['Quote expires'], /^\d{1,2}:\d{2}:\d{2}.*\nbuilt again if older$/, 'when the quote runs out');
  delete shown['Quote expires'];
  assert.deepEqual(shown, {
    Network: 'Base',
    'You pay': '0.5 ETH',
    'You receive': '≈ 743.4375 USDC',
    'Minimum received': '736.003125 USDC\n1 % slippage',
    'Price impact': '<0.01 %',
    'A Network fee 0.875 %': '0.004375 ETH\n→ treasury 0x4F72…0A91',
    Route: 'KyberSwap',
    Router: '0x6131…37b5',
    'Network fee': '≈ 0.00000264 ETH (max)',
    Total: '≈ 0.50000264 ETH (max)',
  });
  assert.equal(p.signed.length, 0, 'nothing is signed before Confirm');

  await p.ctx.confirmSwap();
  const [tx] = p.signed;
  assert.deepEqual([tx.chainId, tx.to, tx.value, tx.type], [8453, KYBER_ROUTER, 5n * 10n ** 17n, 2], 'Base, the router, the ETH shown, EIP-1559');
  assert.equal(tx.data, p.kyber.built[0], 'exactly what KyberSwap built');
  assert.equal(String(kyberRouter.parseTransaction({ data: tx.data }).args.execution.desc.minReturnAmount), '736003125', 'with the minimum shown');
  assert.match(p.el('swc-info').textContent, /^✓ Swapped/);
  assert.equal(p.el('swc-info').children.at(-1).href, 'https://basescan.org/tx/0x' + '1'.repeat(64));
  const history = p.saved.find((o) => o['acw:evm-history'])['acw:evm-history'][8453][0];
  assert.deepEqual([history.title, history.detail], ['Swap', '0.5 ETH → USDC']);
});

test('popup: a token on a KyberSwap network is first approved for exactly the amount to KyberSwap\'s router; Swap shows only where a swap is offered', async () => {
  const p = await bootPopup({ net: '8453' });
  p.order(1, 0, '100'); // USDC → ETH
  await p.ctx.reviewSwap();
  assert.equal(p.el('swc-title').textContent, 'Approve USDC');
  assert.equal(p.rows().Spender, 'KyberSwap router 0x6131B5…6337b5');
  assert.equal(p.kyber.requests.filter((r) => r.url.endsWith('/route/build')).length, 0, 'nothing is built before the approval');
  await p.ctx.confirmSwap();
  assert.deepEqual(plain({ ...p.E.decodeCall(p.signed[0]), to: p.signed[0].to }), plain({ kind: 'approve', spender: KYBER_ROUTER.toLowerCase(), amount: 100n * 10n ** 6n, to: BASE_USDC }));
  assert.match(p.el('swc-step').textContent, /^Step 2 of 2/);
  await p.ctx.confirmSwap();
  assert.deepEqual([p.signed[1].to, p.signed[1].value], [KYBER_ROUTER, 0n], 'the swap itself sends no ETH');
  assert.match(p.el('swc-info').textContent, /^✓ Swapped/);

  for (const [chain, offered] of [['143', true], ['324', false], ['84532', false]]) {
    assert.equal((await bootPopup({ net: chain })).el('nav-swap').hidden, !offered, `chain ${chain}`);
  }
});

test('popup: a swap can be entered in US dollars where the asset paid has a price; the token amount follows it exactly', async () => {
  const p = await bootPopup();
  p.ctx.openSwap();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  p.el('swap-from').value = '0'; // BNB
  p.el('swap-amount').value = '';
  await p.ctx.loadPrices();
  p.ctx.updateSwapUsd();
  assert.equal(p.el('swap-usd-toggle').hidden, false, 'BNB has a price');
  p.el('swap-usd-toggle').listeners.click();
  assert.deepEqual([p.el('swap-usd').hidden, p.el('swap-amount').hidden], [false, true]);
  p.el('swap-usd').value = '100';
  p.el('swap-usd').listeners.input({ target: p.el('swap-usd') });
  assert.equal(p.el('swap-amount').value, '0.21731571', '$100 at $460.16, 8 decimals, rounded down');
  assert.equal(p.el('swap-usd-note').textContent, '= 0.21731571 BNB at $460.16');
  p.el('swap-from').value = '1'; // wANET: no price in this answer
  p.ctx.updateSwapUsd();
  assert.deepEqual([p.el('swap-usd-toggle').hidden, p.el('swap-usd').hidden, p.el('swap-amount').hidden], [true, true, false], 'no price: back to the token amount');
});

test('approvals: kept per account, read live from the chain, and revoked to zero with one transaction', async () => {
  const ctx = vm.createContext({ chrome: { storage: { local: (() => { const m = {}; return { get: async (k) => ({ [k]: m[k] }), set: async (o) => Object.assign(m, o) }; })() } } });
  vm.runInContext(ext('lib/approvals.js'), ctx);
  const A = ctx.AnetApprovals;
  await A.record({ chainId: 8453, token: BASE_USDC, spender: KYBER_ROUTER, owner: ME, symbol: 'USDC' }, 1);
  await A.record({ chainId: 8453, token: BASE_USDC, spender: KYBER_ROUTER, owner: ME.toLowerCase(), symbol: 'USDC' }, 2);
  await A.record({ chainId: 56, token: '0x791055A7d52AA392eaE8De04250497f33807E46A', spender: OTHER, owner: OTHER, symbol: 'wANET' }, 3);
  assert.deepEqual(plain(await A.list(ME)).map((a) => [a.chainId, a.at]), [[8453, 2]], 'one entry per chain, token, spender and owner; only this owner\'s');
  assert.equal(A.revokeTx({ token: BASE_USDC, spender: KYBER_ROUTER, kind: 'token' }).data, '0x095ea7b3' + pad(KYBER_ROUTER) + '0'.repeat(64));
  assert.equal(A.revokeTx({ token: BASE_USDC, spender: OTHER, kind: 'all' }).data, '0xa22cb465' + pad(OTHER) + '0'.repeat(64));
  const asked = [];
  const rpc = async (chainId, method, [call]) => { asked.push(call.data.slice(0, 10)); return '0x' + (7n).toString(16).padStart(64, '0'); };
  assert.equal(await A.live(rpc, { chainId: 8453, token: BASE_USDC, spender: KYBER_ROUTER, owner: ME, kind: 'token' }), 7n);
  assert.equal(await A.live(rpc, { chainId: 8453, token: BASE_USDC, spender: OTHER, owner: ME, kind: 'all' }), 7n);
  assert.deepEqual(asked, ['0xdd62ed3e', '0xe985e9c5'], 'allowance(owner, spender), isApprovedForAll(owner, operator)');

  const base = fakeBase({ allowance: 5n * 10n ** 6n });
  const p = await bootPopup({ net: '8453', base, stored: { 'acw:approvals': [{ chainId: 8453, token: BASE_USDC, spender: KYBER_ROUTER, owner: ME, kind: 'token', symbol: 'USDC', at: 1 }] } });
  await p.ctx.openApprovals();
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  const row = p.el('approvals-list').children[0];
  const [amt, , revoke] = row.children[2].children; // amount, USD line, Revoke
  assert.equal(amt.textContent, '5 USDC', 'the live allowance');
  assert.equal(revoke.hidden, false);
  const confirms = [];
  p.ctx.confirm = (message) => { confirms.push(message); return true; };
  await revoke.listeners.click();
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  const tx = p.signed.at(-1);
  assert.deepEqual([tx.chainId, tx.to.toLowerCase(), tx.data], [8453, BASE_USDC.toLowerCase(), '0x095ea7b3' + pad(KYBER_ROUTER) + '0'.repeat(64)]);
  assert.equal(base.allowance, 0n, 'revoked on chain');
  assert.match(confirms[0], /^Revoke the USDC approval for KyberSwap router\?\n\nNetwork: Base\nNetwork fee: ≈ [\d.]+ ETH at most/, 'the asset, the network and the fee before signing');
});
