/**
 * ANET Core Wallet: Swap on BNB Smart Chain. Every swap goes through A Network's AnetFeeRouter
 * (contracts/src/AnetFeeRouter.sol: no owner, nothing can be changed), which sends 0.875 % of the input to
 * the treasury and swaps the rest on PancakeSwap V2 in the same transaction, output to the sender.
 * The rules are the DEX page's (assets/js/dex-onchain.js): the router is used only once treasury() and
 * feeNumerator() read back as pinned here, paths go through WBNB, 2 % slippage, a 20-minute deadline.
 * Quotes are on-chain reads through the wallet's fixed RPCs (lib/evm-core.js). No keys here.
 */
(function (root) {
  'use strict';

  const E = () => root.AnetEvmCore;
  const CHAIN_ID = 56;
  const FEE_ROUTER = '0x3eb86b47c570773f55476432ac8fdf9ec9cc9774'; // AnetFeeRouter, verified on BscScan
  // Fixed in the immutable router: the EVM Reserve Treasury, whose key holder sweeps these fees to the company
  // revenue treasury (lib/kyber.js). A new router that pays the company revenue treasury replaces both lines.
  const TREASURY = '0x9C7C1058fdc9b710f688ECb7562924D9AE771417';
  const PANCAKE_V2 = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
  const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
  const FEE_NUMERATOR = 875n;
  const FEE_DENOMINATOR = 100000n;
  const SLIPPAGE_PCT = 2;
  const DEADLINE_SEC = 1200;
  const SWAP_GAS = 350000n; // gas set aside for one swap (MAX, and the estimate before an approval), as on the DEX page

  const SEL = {
    getAmountsOut: '0xd06ca61f', allowance: '0xdd62ed3e', feeNumerator: '0xe86dea4a', treasury: '0x61d027b3',
    swapExactETHForTokens: '0xde56a8ff', swapExactTokensForETH: '0x06c738dc', swapExactTokensForTokens: '0x1f263f59',
  };
  const word = (v) => (typeof v === 'string' ? v.replace(/^0x/, '').toLowerCase() : BigInt(v).toString(16)).padStart(64, '0');
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const pathWords = (p) => word(p.length) + p.map(word).join('');
  const call = (to, data, fetchImpl) => E().rpc(CHAIN_ID, 'eth_call', [{ to, data }, 'latest'], fetchImpl);

  function guard(chainId) {
    if (Number(chainId) !== CHAIN_ID) throw new Error('Swap works only on BNB Smart Chain.');
  }

  /** BNB (no address) and the wallet's BNB Smart Chain tokens. */
  const assets = () => [{ symbol: 'BNB', address: null, decimals: 18 }, ...E().CHAINS[CHAIN_ID].tokens];

  /** The PancakeSwap V2 path: BNB is WBNB, and two tokens trade through WBNB. */
  function path(from, to) {
    const a = from.address || WBNB, b = to.address || WBNB;
    if (same(a, b)) throw new Error('Choose two different assets.');
    return same(a, WBNB) || same(b, WBNB) ? [a, b] : [a, WBNB, b];
  }

  /** The router's own split (quoteFee): fee = amountIn × 875 / 100,000, the rest is swapped. */
  function splitFee(amountIn) {
    const fee = (BigInt(amountIn) * FEE_NUMERATOR) / FEE_DENOMINATOR;
    return { fee, swapIn: BigInt(amountIn) - fee };
  }

  /** The least the swap may return: the estimate less the slippage. */
  const minOut = (out, pct = SLIPPAGE_PCT) => (BigInt(out) * BigInt(Math.round((100 - pct) * 100))) / 10000n;
  const deadline = (nowMs = Date.now()) => BigInt(Math.floor(nowMs / 1000) + DEADLINE_SEC);

  /** The fee-router call: BNB in, BNB out, or token to token. */
  function swapTx({ from, to, amountIn, amountOutMin, deadline: until }) {
    const tail = pathWords(path(from, to));
    if (!from.address) {
      return { to: FEE_ROUTER, value: BigInt(amountIn), data: SEL.swapExactETHForTokens + word(amountOutMin) + word(0x60) + word(until) + tail };
    }
    const sel = to.address ? SEL.swapExactTokensForTokens : SEL.swapExactTokensForETH;
    return { to: FEE_ROUTER, value: 0n, data: sel + word(amountIn) + word(amountOutMin) + word(0x80) + word(until) + tail };
  }

  /** Step 1 of 2 for a token: allow the fee router exactly this amount, never more. */
  const approveTx = (token, amount) => ({ to: token.address, value: 0n, data: E().encodeApprove(FEE_ROUTER, amount) });

  async function allowance(token, owner, fetchImpl) {
    return BigInt(await call(token.address, SEL.allowance + word(owner) + word(FEE_ROUTER), fetchImpl) || '0x0');
  }

  /** Refuses unless the router reports exactly the pinned fee and treasury. */
  async function verifyFeeRouter(fetchImpl) {
    const [num, treasury] = await Promise.all([call(FEE_ROUTER, SEL.feeNumerator, fetchImpl), call(FEE_ROUTER, SEL.treasury, fetchImpl)]);
    const fee = /^0x[0-9a-fA-F]{64}$/.test(num) ? BigInt(num) : null;
    const to = /^0x0{24}[0-9a-fA-F]{40}$/.test(treasury) ? '0x' + treasury.slice(26) : '';
    if (fee !== FEE_NUMERATOR || !same(to, TREASURY)) {
      throw new Error(`AnetFeeRouter reports fee ${fee} and treasury ${to || 'unknown'}; expected ${FEE_NUMERATOR} and ${TREASURY}`);
    }
    return true;
  }

  async function amountsOut(amountIn, p, fetchImpl) {
    const hex = String(await call(PANCAKE_V2, SEL.getAmountsOut + word(amountIn) + word(0x40) + pathWords(p), fetchImpl) || '');
    const out = /^0x[0-9a-fA-F]{128,}$/.test(hex) ? BigInt('0x' + hex.slice(-64)) : 0n;
    if (out <= 0n) throw new Error('No price for this pair right now.');
    return out;
  }

  /**
   * An on-chain quote: the fee, the estimate for the rest, the minimum after slippage, and the price impact
   * against a quote for a thousandth of the amount (the pool fee cancels out).
   */
  async function quote({ from, to, amountIn }, fetchImpl) {
    const p = path(from, to);
    const { fee, swapIn } = splitFee(amountIn);
    if (swapIn <= 0n) throw new Error('The amount is too small.');
    const small = swapIn / 1000n;
    const [out, ref] = await Promise.all([amountsOut(swapIn, p, fetchImpl), small > 0n ? amountsOut(small, p, fetchImpl).catch(() => 0n) : 0n]);
    const impact = ref > 0n ? Math.max(0, 1 - (Number(out) * Number(small)) / (Number(ref) * Number(swapIn))) * 100 : null;
    return { path: p, fee, swapIn, out, minOut: minOut(out), impact };
  }

  root.AnetSwap = {
    CHAIN_ID, FEE_ROUTER, TREASURY, PANCAKE_V2, WBNB, SLIPPAGE_PCT, DEADLINE_SEC, SWAP_GAS,
    guard, assets, path, splitFee, minOut, deadline, swapTx, approveTx, allowance, verifyFeeRouter, quote,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
