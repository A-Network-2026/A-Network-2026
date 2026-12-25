/**
 * ANET Core Wallet — the Layer 1 networks (mainnet and the testnet) and the requests this wallet signs there for its
 * own screens: ANRC-20 transfers and swaps through the native DEX pools, in the shapes the node checks
 * (anet-chain docs/ANRC20_SPEC.md, docs/API.md) and the A Network DEX page sends (assets/js/dex.js).
 * Pure: the caller signs, sends and pays the ANET Core Wallet fee (lib/wallet-fee.js).
 */
(function (root) {
  'use strict';

  // The testnet runs every mainnet rule on its own chain id; test ANET has no value (anet-chain scripts/testnet).
  const NETWORKS = {
    anet: { name: 'A Network Layer 1', api: 'https://explorer.a-network.net', chainId: 'anet-private-mainnet-1', scan: 'https://a-network.net/scan.html', test: false },
    'anet-test': { name: 'A Network Testnet', api: 'https://testnet.a-network.net', chainId: 'anet-testnet-1', scan: 'https://a-network.net/scan.html?net=testnet', test: true },
  };
  // The native DEX takes every wallet once AIP-5 is active (node: unlocked_anet_trades_freely); before that only
  // wallets with 1,000 sessions. The testnet runs AIP-5 from block 1.
  const DEX_OPEN_HEIGHT = { 'anet-private-mainnet-1': 60000 };
  const MIN_SESSIONS = 1000;
  // The ANRC-20 tokens of the 2026 live tests stay on chain (ANRC-20 has no burn); the wallet shows them as archived.
  const ARCHIVED = { 'anet-private-mainnet-1': ['CJ', 'CJC', 'DG'] };
  const U64_MAX = 18446744073709551615n;

  const sym = (s) => String(s == null ? '' : s).trim().toUpperCase();
  const isArchived = (chainId, symbol) => (ARCHIVED[chainId] || []).includes(sym(symbol));

  /** Whether a wallet with `sessions` may use the native DEX in the block after `tipHeight`. */
  function dexOpen(chainId, tipHeight, sessions) {
    return Number(tipHeight) + 1 >= (DEX_OPEN_HEIGHT[chainId] || 0) || Number(sessions) >= MIN_SESSIONS;
  }

  /** A balance from the node (a string or a JSON number) as a BigInt; 0n when unreadable. */
  function big(v) {
    try { return typeof v === 'number' ? BigInt(Math.trunc(v)) : BigInt(String(v == null ? 0 : v).trim() || 0); } catch (_) { return 0n; }
  }

  /** "1.5" in a token of 6 decimals → "1500000"; null unless a positive amount that fits in u64. */
  function toUnits(text, decimals) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text == null ? '' : text).trim());
    if (!m || (m[2] || '').length > decimals) return null;
    const units = BigInt(m[1] + (m[2] || '').padEnd(decimals, '0'));
    return units > 0n && units <= U64_MAX ? units.toString() : null;
  }

  /** 1500000 in a token of 6 decimals → "1.5" (grouped: "1,500.5" for display; plain for an input). */
  function fromUnits(units, decimals, grouped = true) {
    const s = big(units).toString().padStart(decimals + 1, '0');
    const whole = s.slice(0, s.length - decimals);
    const frac = decimals ? s.slice(-decimals).replace(/0+$/, '') : '';
    return (grouped ? BigInt(whole).toLocaleString('en-US') : whole) + (frac ? '.' + frac : '');
  }

  /** The fixed network fee goes into a fee route's signed payload once active (GET /network/fee), as the node checks. */
  function withFee(payload, info) {
    const out = Object.assign({}, payload);
    delete out.network_fee_ants;
    if (info && info.active && (info.fee_routes || []).includes(payload.route)) out.network_fee_ants = Number(info.fixed_fee_ants);
    return out;
  }

  /** POST /tokens/anrc20/transfer. `sign(actionType, payload)` returns the auth envelope. */
  function tokenTransfer(sign, { to, symbol, amount }, info) {
    const t = { to: sym(to), symbol: sym(symbol), amount: String(amount) };
    const auth = sign('anrc20_transfer', withFee(Object.assign({ route: 'anrc20_transfer' }, t), info));
    return { path: '/tokens/anrc20/transfer', body: Object.assign({}, t, { auth }) };
  }

  /** POST /dex/swap/execute: ANET → token (anetToToken) or token → ANET; the node refuses it below `minOut`. */
  function swap(sign, { trader, symbol, amountIn, anetToToken, minOut }, info) {
    const s = { trader: sym(trader), token_symbol: sym(symbol), amount_in: String(amountIn), anet_to_token: !!anetToToken };
    const payload = Object.assign({ route: 'dex_swap' }, s, { min_amount_out: String(minOut), deadline_block: null });
    return { path: '/dex/swap/execute', body: Object.assign({}, s, { min_amount_out: String(minOut), auth: sign('dex_swap', withFee(payload, info)) }) };
  }

  root.AnetL1 = { NETWORKS, DEX_OPEN_HEIGHT, MIN_SESSIONS, ARCHIVED, isArchived, dexOpen, big, toUnits, fromUnits, withFee, tokenTransfer, swap };
})(typeof globalThis !== 'undefined' ? globalThis : this);
