// dex-onchain.js — fee engine, ABI encoding and Solana fee-account logic.
// Reference encodings come from ethers v6 (contracts workspace) and the
// compiled AnetFeeRouter artifact, so the browser's hand-rolled encoder is
// proven byte-for-byte compatible with the contract it calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deepEqual as looseDeepEqual } from 'node:assert'; // cross-realm (vm) structures
import { loadModules, loadEthers, feeRouterAbi } from './harness.mjs';

const ethers = await loadEthers();
const ctx = loadModules();
const api = ctx.AnetDexOnchain;
const T = api.__test;

const V2_ROUTER_ABI = [
  'function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable',
  'function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)',
  'function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)',
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[])',
];

const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const ANET = '0x791055A7d52AA392eaE8De04250497f33807E46A';
const USDT = '0x55d398326f99059fF775485246999027B3197955';
const USER = '0x1111111111111111111111111111111111111111';

test('module boots in a headless sandbox and exposes its public surface', () => {
  assert.ok(api, 'window.AnetDexOnchain missing');
  assert.equal(typeof api.setupSolanaFeeAccounts, 'function');
  assert.equal(typeof api.feeInfo, 'function');
  assert.ok(ctx.AnetPrices, 'legacy window.AnetPrices accessor must stay available for dex.js');
  assert.ok(ctx.AnetTerminal, 'terminal module must load alongside');
});

test('fee configuration matches the treasury wallets and the contract parameters', () => {
  assert.equal(api.FEE.evmTreasury, '0x4F7219FB43289DFB58CEe363DED15CeD19670A91', 'A Network company revenue treasury');
  looseDeepEqual({ ...api.ROUTER_TREASURY }, { '0x3eb86b47c570773f55476432ac8fdf9ec9cc9774': '0x9C7C1058fdc9b710f688ECb7562924D9AE771417' },
    'only the immutable 19 Dec 2026 router keeps paying the EVM Reserve Treasury');
  assert.equal(api.FEE.solTreasury, '7j33RFPkNvaKsPuz2qJ5SzwiwXA4iL12ujqM4g2tRLEz');
  assert.equal(api.FEE.numerator, 875n);
  assert.equal(api.FEE.denominator, 100_000n);
  assert.equal(api.FEE.pct, 0.875);
  assert.equal(api.FEE.solanaBps, 87, 'Jupiter only accepts whole bps; 0.875% rounds down in the user\'s favour');
  assert.ok(Number.isInteger(api.FEE.solanaBps));
  // the Solana treasury must be a valid 32-byte key
  const pk = new ctx.AnetSolana.PublicKey(api.FEE.solTreasury);
  assert.equal(pk.toBase58(), api.FEE.solTreasury);
});

test('splitFee reproduces AnetFeeRouter.quoteFee exactly', () => {
  const one = 10n ** 18n;
  const { feeUnits, swapIn } = T.splitFee(one);
  assert.equal(feeUnits, 8_750_000_000_000_000n);      // 0.00875 ether
  assert.equal(swapIn, 991_250_000_000_000_000n);
  assert.equal(feeUnits + swapIn, one);
  // rounds down like Solidity integer division
  looseDeepEqual(T.splitFee(1n), { feeUnits: 0n, swapIn: 1n });
  looseDeepEqual(T.splitFee(100_000n), { feeUnits: 875n, swapIn: 99_125n });
});

test('every hard-coded selector equals keccak256(signature)[0:4]', () => {
  for (const [sig, selector] of Object.entries(T.SELECTORS)) {
    assert.equal(selector, ethers.id(sig).slice(0, 10), `selector mismatch for ${sig}`);
  }
});

test('toUnits / fromUnits round-trip and reject garbage', () => {
  assert.equal(T.toUnits('1.5', 18), 1_500_000_000_000_000_000n);
  assert.equal(T.toUnits('0.000001', 6), 1n);
  assert.equal(T.toUnits('123', 0), 123n);
  assert.equal(T.toUnits('1e5', 18), 0n);
  assert.equal(T.toUnits('abc', 18), 0n);
  assert.equal(T.toUnits('.', 18), 0n);
  assert.equal(T.fromUnits(1_500_000_000_000_000_000n, 18), '1.5');
  assert.equal(T.fromUnits(1n, 6), '0.000001');
  assert.equal(T.fromUnits(0n, 18), '0');
  assert.equal(T.fromUnits(T.toUnits('0.00875', 18), 18), '0.00875');
});

test('slipFloor applies the slippage tolerance with 2-decimal precision', () => {
  assert.equal(T.slipFloor(10_000n, 2), 9_800n);
  assert.equal(T.slipFloor(10_000n, 0.5), 9_950n);
  assert.equal(T.slipFloor(10_000n, 12), 8_800n);
});

test('evmPath routes directly through the wrapped native or hops via it', () => {
  const dex = api.EVM_DEX[56];
  const toks = Object.fromEntries(api.ONCHAIN_TOKENS[56].map(t => [t.symbol, t]));
  looseDeepEqual(T.evmPath(56, toks.BNB, toks.ANET), [dex.wrapped, toks.ANET.addr]);
  looseDeepEqual(T.evmPath(56, toks.ANET, toks.BNB), [toks.ANET.addr, dex.wrapped]);
  looseDeepEqual(T.evmPath(56, toks.USDT, toks.ANET), [toks.USDT.addr, dex.wrapped, toks.ANET.addr]);
});

test('wDLTX trades through its ANET pool, and the route label names the hops', () => {
  const dex = api.EVM_DEX[56];
  const toks = Object.fromEntries(api.ONCHAIN_TOKENS[56].map(t => [t.symbol, t]));
  const W = api.ANET_PAIRED_TOKENS[56].find(t => t.symbol === 'wDLTX');
  looseDeepEqual(T.evmPath(56, W, toks.ANET), [W.addr, ANET]);
  looseDeepEqual(T.evmPath(56, toks.ANET, W), [ANET, W.addr]);
  looseDeepEqual(T.evmPath(56, W, toks.BNB), [W.addr, ANET, dex.wrapped]);
  looseDeepEqual(T.evmPath(56, toks.USDT, W), [USDT, dex.wrapped, ANET, W.addr]);
  assert.equal(T.routeVia(56, T.evmPath(56, toks.USDT, W)), 'via BNB → ANET');
  assert.equal(T.routeVia(56, T.evmPath(56, W, toks.ANET)), 'direct');
});

test('wDLTX is listed only once its ANET pool exists and holds at least 10 ANET', async () => {
  const pool = '0x4444444444444444444444444444444444444444';
  const word = (v) => BigInt(v).toString(16).padStart(64, '0');
  const anet = (n) => BigInt(n) * 10n ** 18n; // ANET is token0 (lower address than wDLTX)
  const mkFetch = (pairAddr, r0, r1) => async (_url, init) => {
    const body = JSON.parse(init.body);
    const data = body.params[0].data;
    let result;
    if (data.startsWith(T.SELECTORS['getPair(address,address)'])) result = '0x' + word(pairAddr);
    else if (data === T.SELECTORS['getReserves()']) result = '0x' + word(r0) + word(r1) + word(0);
    else throw new Error('unexpected call ' + data);
    return { json: async () => ({ jsonrpc: '2.0', id: body.id, result }) };
  };
  const live = loadModules({ fetch: mkFetch(pool, anet(50), anet(800_000)) });
  await live.AnetDexOnchain.__test.listAnetPairedTokens();
  const listed = live.AnetDexOnchain.ONCHAIN_TOKENS[56].filter(t => t.symbol === 'wDLTX');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].pair, pool);

  for (const [pairAddr, r0, r1] of [['0x' + '0'.repeat(40), anet(50), anet(1)], [pool, anet(50), 0n], [pool, anet(5), anet(80_000)]]) {
    const closed = loadModules({ fetch: mkFetch(pairAddr, r0, r1) });
    await closed.AnetDexOnchain.__test.listAnetPairedTokens();
    assert.ok(!closed.AnetDexOnchain.ONCHAIN_TOKENS[56].some(t => t.symbol === 'wDLTX'));
  }
});

test('AnetFeeRouter calldata matches the compiled contract ABI (ethers reference)', () => {
  const iface = new ethers.Interface(feeRouterAbi());
  const deadline = 1_900_000_000n;
  const minOut = 123_456_789n;
  const amountIn = 5n * 10n ** 18n;

  // native → token
  let built = T.buildFeeRouterCalldata({ fromNative: true, toNative: false, amountIn, minOut, path: [WBNB, ANET], deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactETHForTokens', [minOut, [WBNB, ANET], deadline]));
  assert.equal(built.value, amountIn, 'the full input is sent as value; the contract splits the fee');

  // token → native
  built = T.buildFeeRouterCalldata({ fromNative: false, toNative: true, amountIn, minOut, path: [ANET, WBNB], deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactTokensForETH', [amountIn, minOut, [ANET, WBNB], deadline]));
  assert.equal(built.value, 0n);

  // token → token (3-hop path)
  built = T.buildFeeRouterCalldata({ fromNative: false, toNative: false, amountIn, minOut, path: [USDT, WBNB, ANET], deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactTokensForTokens', [amountIn, minOut, [USDT, WBNB, ANET], deadline]));
});

test('public V2 router calldata (fallback path) matches the router ABI and pays the user', () => {
  const iface = new ethers.Interface(V2_ROUTER_ABI);
  const deadline = 1_900_000_000n, minOut = 777n, swapIn = 991_250_000_000_000_000n;

  let built = T.buildDexRouterCalldata({ fromNative: true, toNative: false, swapIn, minOut, path: [WBNB, ANET], to: USER, deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactETHForTokensSupportingFeeOnTransferTokens', [minOut, [WBNB, ANET], USER, deadline]));
  assert.equal(built.value, swapIn, 'only the post-fee amount is swapped');

  built = T.buildDexRouterCalldata({ fromNative: false, toNative: true, swapIn, minOut, path: [ANET, WBNB], to: USER, deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactTokensForETHSupportingFeeOnTransferTokens', [swapIn, minOut, [ANET, WBNB], USER, deadline]));

  built = T.buildDexRouterCalldata({ fromNative: false, toNative: false, swapIn, minOut, path: [USDT, WBNB, ANET], to: USER, deadline });
  assert.equal(built.data, iface.encodeFunctionData('swapExactTokensForTokensSupportingFeeOnTransferTokens', [swapIn, minOut, [USDT, WBNB, ANET], USER, deadline]));
});

test('cleanRevert extracts the venue revert reason', () => {
  assert.equal(T.cleanRevert('execution reverted: UniswapV2Router: INSUFFICIENT_OUTPUT_AMOUNT'), 'UniswapV2Router: INSUFFICIENT_OUTPUT_AMOUNT');
  assert.equal(T.cleanRevert('execution reverted'), 'execution reverted');
  assert.equal(T.cleanRevert('some RPC error'), 'some RPC error');
});

test('feeInfo: atomic only once the published router is verified on-chain (never a separate tx on BNB Chain), two-step where none is published, in-swap on Solana', () => {
  assert.equal(api.FEE_ROUTER[56], '0x3eb86b47c570773f55476432ac8fdf9ec9cc9774');
  const bsc = api.feeInfo(56);
  assert.equal(bsc.atomic, false);
  assert.match(bsc.label, /^0\.875% · (checking router|router unverified)$/);
  assert.equal(bsc.treasury, '0x9C7C1058fdc9b710f688ECb7562924D9AE771417', 'through the router, to the treasury fixed in it');
  assert.equal(api.feeInfo(1).label, '0.875% · separate tx');
  assert.equal(api.feeInfo(1).treasury, api.FEE.evmTreasury, 'the two-step fee goes to the company revenue treasury');
  const sol = api.feeInfo('solana');
  assert.equal(sol.atomic, true);
  assert.match(sol.label, /0\.87%/);
  assert.equal(sol.treasury, api.FEE.solTreasury);
});

test('verifyFeeRouter refuses a router whose on-chain parameters differ from the UI config', async () => {
  const addr = '0x2222222222222222222222222222222222222222';
  // `treasury`: an address, or a function of the router asked (the published router answers its own treasury).
  const mkFetch = (feeNum, treasury) => async (_url, init) => {
    const body = JSON.parse(init.body);
    const data = body.params[0].data;
    let result;
    if (data === T.SELECTORS['feeNumerator()']) result = '0x' + feeNum.toString(16).padStart(64, '0');
    else if (data === T.SELECTORS['treasury()']) result = '0x' + (typeof treasury === 'function' ? treasury(body.params[0].to) : treasury).slice(2).toLowerCase().padStart(64, '0');
    else throw new Error('unexpected call ' + data);
    return { json: async () => ({ jsonrpc: '2.0', id: body.id, result }) };
  };
  const good = loadModules({ fetch: mkFetch(875n, (to) => api.ROUTER_TREASURY[to.toLowerCase()] || api.FEE.evmTreasury) });
  good.AnetDexOnchain.FEE_ROUTER[56] = addr;
  assert.equal(await good.AnetDexOnchain.__test.verifyFeeRouter(56), true);
  assert.equal(good.AnetDexOnchain.feeInfo(56).atomic, true);
  assert.equal(good.AnetDexOnchain.feeInfo(56).router, addr);

  const wrongFee = loadModules({ fetch: mkFetch(1000n, api.FEE.evmTreasury) });
  wrongFee.AnetDexOnchain.FEE_ROUTER[56] = addr;
  const origErr = console.error; console.error = () => {};
  try {
    assert.equal(await wrongFee.AnetDexOnchain.__test.verifyFeeRouter(56), false);
    const wrongTreasury = loadModules({ fetch: mkFetch(875n, '0x3333333333333333333333333333333333333333') });
    wrongTreasury.AnetDexOnchain.FEE_ROUTER[56] = addr;
    assert.equal(await wrongTreasury.AnetDexOnchain.__test.verifyFeeRouter(56), false);
    assert.equal(wrongTreasury.AnetDexOnchain.feeInfo(56).atomic, false);
    assert.equal(wrongTreasury.AnetDexOnchain.feeInfo(56).blocked, true, 'blocked, never the two-step flow');
  } finally { console.error = origErr; }
});

test('verifyFeeRouter retries an unanswered check with back-off; a router it cannot verify blocks BNB Chain swaps', async () => {
  const addr = '0x2222222222222222222222222222222222222222';
  const net = { calls: 0, failures: 0, answering: true };
  const word = (hex) => '0x' + hex.padStart(64, '0');
  const fetchImpl = async (_url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    if (!body || body.method !== 'eth_call') throw new Error('offline');
    if (body.params[0].to === addr) net.calls++;
    if (!net.answering || (body.params[0].to === addr && net.failures-- > 0)) throw new Error('fetch failed');
    const treasury = api.ROUTER_TREASURY[body.params[0].to.toLowerCase()] || api.FEE.evmTreasury;
    const result = body.params[0].data === T.SELECTORS['feeNumerator()'] ? word((875n).toString(16)) : word(treasury.slice(2).toLowerCase());
    return { json: async () => ({ jsonrpc: '2.0', id: body.id, result }) };
  };
  const c = loadModules({ fetch: fetchImpl, rpc: false });
  const D = c.AnetDexOnchain;
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); // the boot check passes at once
  assert.equal(D.feeInfo(56).atomic, true);

  // Two unanswered attempts, then an answer.
  D.FEE_ROUTER[56] = addr;
  net.failures = 4;
  assert.equal(await D.__test.verifyFeeRouter(56, 1), true);
  assert.equal(net.calls, 6, 'three attempts of two reads');
  assert.equal(await D.__test.swapRouter(56, 1), addr);

  // Never answering: no fallback to a separate fee transfer; BNB Chain swaps are refused with a clear message.
  const origErr = console.error; console.error = () => {};
  try {
    net.answering = false;
    assert.equal(await D.__test.verifyFeeRouter(56, 1), false);
    assert.equal(D.__test.routerBlocked(56), true);
    looseDeepEqual([D.feeInfo(56).atomic, D.feeInfo(56).blocked, D.feeInfo(56).label], [false, true, '0.875% · router unverified']);
    await assert.rejects(D.__test.swapRouter(56, 1), /Swaps on this network are paused[\s\S]*Nothing was sent/);
    // ... and are allowed again once the router answers.
    net.answering = true;
    assert.equal(await D.__test.swapRouter(56, 1), addr);
    // A chain without a configured router keeps the two-step fee flow.
    assert.equal(await D.__test.swapRouter(1, 1), '');
    assert.equal(D.__test.routerBlocked(1), false);
  } finally { console.error = origErr; }
});

test('Solana: treasury fee token accounts derive to the on-chain-verified ATAs', () => {
  const treasury = api.FEE.solTreasury;
  const mint = (sym) => api.SOL_TOKENS.find(t => t.symbol === sym).mint;
  assert.equal(T.SOL_TOKEN_PROGRAM, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
  assert.equal(T.SOL_ATA_PROGRAM, 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
  assert.equal(T.deriveAta(treasury, mint('SOL')),  'DNLFjU4yTt2W9HbEj2f5TsYLHGiVV5TCdxopw479AFhZ');
  assert.equal(T.deriveAta(treasury, mint('USDC')), '2cVCwf4beGya6KMJG4wMfp6ufdkdUYoFdrULqDAjwWax');
  assert.equal(T.deriveAta(treasury, mint('USDT')), 'D9PEa91U4QhiBE72J4dnvoWNpMs8arCJVrtFHGbhws6Q');
});

test('Solana: CreateIdempotent ATA instruction has the canonical account layout', () => {
  const payer = '7j33RFPkNvaKsPuz2qJ5SzwiwXA4iL12ujqM4g2tRLEz';
  const usdc = api.SOL_TOKENS.find(t => t.symbol === 'USDC').mint;
  const ix = T.ataCreateIdempotentIx(payer, api.FEE.solTreasury, usdc);
  assert.equal(ix.programId.toBase58(), T.SOL_ATA_PROGRAM);
  looseDeepEqual(Array.from(ix.data), [1]);
  const keys = ix.keys.map(k => [k.pubkey.toBase58(), k.isSigner, k.isWritable]);
  looseDeepEqual(keys, [
    [payer, true, true],
    ['2cVCwf4beGya6KMJG4wMfp6ufdkdUYoFdrULqDAjwWax', false, true],
    [api.FEE.solTreasury, false, false],
    [usdc, false, false],
    ['11111111111111111111111111111111', false, false],
    [T.SOL_TOKEN_PROGRAM, false, false],
  ]);
  // The legacy Transaction accepts the plain-object instruction and compiles it.
  const tx = new ctx.AnetSolana.Transaction();
  tx.feePayer = new ctx.AnetSolana.PublicKey(payer);
  tx.recentBlockhash = '11111111111111111111111111111111';
  tx.add(ix);
  const msg = tx.compileMessage();
  assert.equal(msg.instructions.length, 1);
  assert.equal(msg.accountKeys.length, 6);
});

/* ── Funds check + approval reset (mocked RPC + wallet) ─────────────────── */
function mockChain({ native, tokenBal, allowance, gasPrice = 1_000_000_000n }) {
  const sent = [];
  const pad = (v) => '0x' + BigInt(v).toString(16).padStart(64, '0');
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
    const answer = (b) => {
      if (b.method === 'eth_getBalance') return pad(native);
      if (b.method === 'eth_gasPrice') return '0x' + gasPrice.toString(16);
      if (b.method === 'eth_getTransactionReceipt') return { status: '0x1', blockNumber: '0x10' };
      if (b.method === 'eth_call') {
        const data = b.params[0].data;
        if (data.startsWith('0x70a08231')) return pad(tokenBal);      // balanceOf
        if (data.startsWith('0xdd62ed3e')) return pad(allowance);     // allowance
      }
      throw new Error('unexpected ' + b.method);
    };
    if (Array.isArray(body)) return { json: async () => body.map(b => reply(b.id, answer(b))) };
    return { json: async () => reply(body.id, answer(body)) };
  };
  const c = loadModules({ fetch: fetchImpl });
  c.ethereum = { request: async ({ method, params }) => { if (method === 'eth_sendTransaction') { sent.push(params[0]); return '0x' + 'ab'.repeat(32); } throw new Error('unexpected ' + method); } };
  return { c, sent };
}

const USER2 = '0x1111111111111111111111111111111111111111';
const BNB = { symbol: 'BNB', native: true, decimals: 18 };
const ANET_TOK = { symbol: 'ANET', addr: ANET, decimals: 18 };

test('assertFunds blocks a native trade that could not afford the fee + swap gas (nothing is sent)', async () => {
  const { c } = mockChain({ native: 10n ** 18n, tokenBal: 0n, allowance: 0n });
  const F = c.AnetDexOnchain.__test;
  // 1 BNB balance: spending exactly 1 BNB across two transactions is impossible
  await assert.rejects(F.assertFunds(56, USER2, BNB, 10n ** 18n, 2), /Insufficient BNB[\s\S]*Nothing was sent/);
  // 0.9 BNB leaves ample headroom
  await F.assertFunds(56, USER2, BNB, 9n * 10n ** 17n, 2);
  // the reserve scales with gas price and never drops below the chain floor
  assert.ok(await F.gasReserve(56, 2) >= 1_000_000_000_000_000n);
  assert.ok(await F.gasReserve(1, 2) >= 4_000_000_000_000_000n);
});

test('assertFunds blocks an ERC-20 trade when the token balance or the gas balance is short', async () => {
  let m = mockChain({ native: 10n ** 18n, tokenBal: 5n * 10n ** 18n, allowance: 0n });
  await assert.rejects(m.c.AnetDexOnchain.__test.assertFunds(56, USER2, ANET_TOK, 6n * 10n ** 18n, 3), /Insufficient ANET balance/);
  await m.c.AnetDexOnchain.__test.assertFunds(56, USER2, ANET_TOK, 5n * 10n ** 18n, 3);
  m = mockChain({ native: 1_000n, tokenBal: 5n * 10n ** 18n, allowance: 0n });
  await assert.rejects(m.c.AnetDexOnchain.__test.assertFunds(56, USER2, ANET_TOK, 10n ** 18n, 3), /Not enough BNB for gas/);
});

test('ensureAllowance resets a stale non-zero allowance to 0 before approving (USDT-safe)', async () => {
  const spender = '0x9999999999999999999999999999999999999999';
  // stale allowance 5 < needed 10 → approve(0) then approve(10)
  let m = mockChain({ native: 10n ** 18n, tokenBal: 0n, allowance: 5n });
  await m.c.AnetDexOnchain.__test.ensureAllowance(56, ANET, USER2, spender, 10n, 'ANET', () => {});
  assert.equal(m.sent.length, 2);
  assert.equal(m.sent[0].data, '0x095ea7b3' + spender.slice(2).toLowerCase().padStart(64, '0') + '0'.repeat(64));
  assert.equal(m.sent[1].data, '0x095ea7b3' + spender.slice(2).toLowerCase().padStart(64, '0') + (10n).toString(16).padStart(64, '0'));
  // zero allowance → a single approve
  m = mockChain({ native: 10n ** 18n, tokenBal: 0n, allowance: 0n });
  await m.c.AnetDexOnchain.__test.ensureAllowance(56, ANET, USER2, spender, 10n, 'ANET', () => {});
  assert.equal(m.sent.length, 1);
  // sufficient allowance → nothing sent
  m = mockChain({ native: 10n ** 18n, tokenBal: 0n, allowance: 10n });
  await m.c.AnetDexOnchain.__test.ensureAllowance(56, ANET, USER2, spender, 10n, 'ANET', () => {});
  assert.equal(m.sent.length, 0);
});
