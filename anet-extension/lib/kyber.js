/**
 * ANET Core Wallet: Swap on the EVM networks KyberSwap serves, through its aggregator API and its router
 * (MetaAggregationRouterV2). 0.875 % of what the user swaps goes to the A Network treasury inside the swap, the same
 * fee as MetaMask's: KyberSwap charges it from the input token (chargeFeeBy currency_in) and the rest is swapped.
 * A quote is used only when it carries exactly that fee to the treasury, and a built transaction only when it goes
 * to the pinned router with the value shown and its decoded order is that quote: the same tokens and amount, the output
 * to the wallet, the fee to the treasury and a signed minimum no lower than the one shown. 1 % slippage, a 20-minute
 * deadline. No keys here.
 */
(function (root) {
  'use strict';

  const E = () => root.AnetEvmCore;
  const API = 'https://aggregator-api.kyberswap.com';
  const CLIENT = 'anet-core-wallet';
  // KyberSwap's chain names (docs.kyberswap.com, Aggregator API: chain identifiers).
  const SLUGS = { 1: 'ethereum', 42161: 'arbitrum', 10: 'optimism', 137: 'polygon', 8453: 'base', 59144: 'linea', 43114: 'avalanche', 143: 'monad' };
  const ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5'; // MetaAggregationRouterV2, the same address on each of them
  const TREASURY = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417'; // EVM Reserve Treasury (lib/swap.js)
  const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
  const FEE_NUMERATOR = 875n;
  const FEE_DENOMINATOR = 100000n;
  const SLIPPAGE_BPS = 100;
  const DEADLINE_SEC = 1200;
  const MAX_AGE_SEC = 120; // a built swap older than this is reviewed again
  const SWAP_GAS = 500000n; // gas set aside for one swap (MAX)

  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const word = (a) => String(a).replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const supports = (chainId) => Object.prototype.hasOwnProperty.call(SLUGS, chainId);
  const fee = (amountIn) => (BigInt(amountIn) * FEE_NUMERATOR) / FEE_DENOMINATOR;
  const minOut = (out) => (BigInt(out) * BigInt(10000 - SLIPPAGE_BPS)) / 10000n;
  const big = (v) => (/^\d+$/.test(String(v)) ? BigInt(v) : null);

  // MetaAggregationRouterV2's swap entry points: the order inside the call KyberSwap built, as it will be signed.
  const DESC = '(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags,bytes permit)';
  const EXEC = `(address callTarget,address approveTarget,bytes targetData,${DESC} desc,bytes clientData)`;
  let router = null;
  function swapOrder(data) {
    try {
      router = router || new root.ethers.Interface([`function swap(${EXEC} execution)`, `function swapGeneric(${EXEC} execution)`,
        `function swapSimpleMode(address caller,${DESC} desc,bytes executorData,bytes clientData)`]);
      const call = router.parseTransaction({ data });
      return call ? (call.name === 'swapSimpleMode' ? call.args.desc : call.args.execution.desc) : null;
    } catch (_) { return null; }
  }
  // The built order must be the quoted swap: same tokens and amount, output to the wallet, exactly A Network's fee to
  // its treasury, and a signed minimum no lower than the one shown (the estimate less 1 % slippage).
  function checkOrder(d, q, sender, out) {
    const list = (v) => Array.from(v || []);
    return !!d && same(d.srcToken, q.summary.tokenIn) && same(d.dstToken, q.summary.tokenOut) && same(d.dstReceiver, sender)
      && BigInt(d.amount) === BigInt(q.summary.amountIn) && list(d.feeReceivers).length === 1 && same(list(d.feeReceivers)[0], TREASURY)
      && list(d.feeAmounts).length === 1 && BigInt(list(d.feeAmounts)[0]) === BigInt(q.fee) && BigInt(d.minReturnAmount) >= minOut(out);
  }

  // KyberSwap's error codes, in words a user can act on.
  const ERRORS = { 4005: 'The amount is too small.', 4007: 'The amount is too small.', 4008: 'No route for this pair right now.', 4009: 'The amount is too large.', 4010: 'No route for this pair right now.', 4011: 'KyberSwap does not list one of these tokens.' };

  async function api(url, init, fetchImpl) {
    const req = Object.assign({}, init);
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) req.signal = AbortSignal.timeout(15000);
    let res, body;
    try {
      res = await (fetchImpl || root.fetch)(url, req);
      body = await res.json();
    } catch (_) { throw new Error('KyberSwap could not be reached. Try again.'); }
    if (!res.ok || !body || body.code !== 0 || !body.data) throw new Error(ERRORS[body && body.code] || 'KyberSwap gave no quote for this swap.');
    return body.data;
  }

  /** A quote for swapping `amountIn` of `from` (address null: the native coin) to `to`, with A Network's fee. */
  async function quote(chainId, { from, to, amountIn }, fetchImpl) {
    if (!supports(chainId)) throw new Error('Swap is not available on this network.');
    const amount = BigInt(amountIn), cut = fee(amount);
    const tokenIn = from.address || NATIVE, tokenOut = to.address || NATIVE;
    if (same(tokenIn, tokenOut)) throw new Error('Choose two different assets.');
    if (cut <= 0n) throw new Error('The amount is too small.');
    const q = { tokenIn, tokenOut, amountIn: amount.toString(), feeAmount: cut.toString(), chargeFeeBy: 'currency_in', isInBps: 'false', feeReceiver: TREASURY };
    const query = Object.keys(q).map((k) => `${k}=${encodeURIComponent(q[k])}`).join('&');
    const data = await api(`${API}/${SLUGS[chainId]}/api/v1/routes?${query}`, { headers: { 'x-client-id': CLIENT } }, fetchImpl);
    const s = data.routeSummary || {}, x = s.extraFee || {};
    if (!same(x.feeReceiver, TREASURY) || String(x.feeAmount) !== cut.toString() || x.chargeFeeBy !== 'currency_in' || String(x.isInBps) === 'true') {
      throw new Error('KyberSwap quoted without A Network\'s fee to its treasury, so this swap is not offered. Nothing was sent.');
    }
    const out = big(s.amountOut);
    if (!same(s.tokenIn, tokenIn) || !same(s.tokenOut, tokenOut) || String(s.amountIn) !== amount.toString() || out == null) {
      throw new Error('KyberSwap quoted another swap. Nothing was sent.');
    }
    if (out <= 0n) throw new Error('No price for this pair right now.');
    const gas = big(s.gas), price = big(s.gasPrice), inUsd = Number(s.amountInUsd), outUsd = Number(s.amountOutUsd);
    // At KyberSwap's prices: what reaches the wallet against what is swapped after the fee.
    const impact = inUsd > 0 && outUsd > 0 ? Math.max(0, 1 - outUsd / (inUsd * (1 - Number(FEE_NUMERATOR) / Number(FEE_DENOMINATOR)))) * 100 : null;
    return { summary: s, fee: cut, out, minOut: minOut(out), impact, gasWei: gas != null && price != null ? gas * price : null };
  }

  /**
   * The swap transaction for a quote: built by KyberSwap for `sender` (who also receives), refused unless it goes to
   * the pinned router with the value of the quote, and names the wallet and the treasury.
   */
  async function build(chainId, q, sender, fetchImpl, nowMs = Date.now()) {
    const deadline = Math.floor(nowMs / 1000) + DEADLINE_SEC;
    const data = await api(`${API}/${SLUGS[chainId]}/api/v1/route/build`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-client-id': CLIENT },
      body: JSON.stringify({ routeSummary: q.summary, sender, recipient: sender, slippageTolerance: SLIPPAGE_BPS, deadline, source: CLIENT }),
    }, fetchImpl);
    if (!same(data.routerAddress, ROUTER)) throw new Error(`KyberSwap answered with another router (${String(data.routerAddress).slice(0, 42)}). Nothing was sent.`);
    const value = same(q.summary.tokenIn, NATIVE) ? BigInt(q.summary.amountIn) : 0n;
    const hex = String(data.data || '').toLowerCase(), out = big(data.amountOut);
    if (!E().isData(hex) || hex.length < 10 || out == null || big(data.transactionValue || '0') !== value) {
      throw new Error('KyberSwap\'s transaction does not match this swap. Nothing was sent.');
    }
    const order = swapOrder(hex);
    if (!checkOrder(order, q, sender, out)) {
      throw new Error('KyberSwap\'s transaction does not match the swap shown (tokens, amount, recipient, fee or minimum received). Nothing was sent.');
    }
    return { to: ROUTER, value, data: hex, out, minOut: BigInt(order.minReturnAmount), deadline, builtAt: nowMs };
  }

  /** Step 1 of 2 for a token: allow the router exactly this amount, never more. */
  const approveTx = (token, amount) => ({ to: token.address, value: 0n, data: E().encodeApprove(ROUTER, amount) });

  async function allowance(chainId, token, owner, fetchImpl) {
    const data = '0xdd62ed3e' + word(owner) + word(ROUTER);
    return BigInt(await E().rpc(chainId, 'eth_call', [{ to: token.address, data }, 'latest'], fetchImpl) || '0x0');
  }

  root.AnetKyber = {
    API, CLIENT, SLUGS, ROUTER, TREASURY, NATIVE, SLIPPAGE_BPS, DEADLINE_SEC, MAX_AGE_SEC, SWAP_GAS,
    supports, fee, minOut, quote, build, approveTx, allowance,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
