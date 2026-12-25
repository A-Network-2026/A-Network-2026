/**
 * ANET Core Wallet — fixed network fee (protocol amendment v4.9, node 0.4.0).
 * GET /network/fee → { active, fixed_fee_ants, legacy_min_fee_ants, fee_routes, payload_key, … }.
 * An old node (404) or a network error means "not active" (legacy rules).
 */
(function (global) {
  'use strict';

  var NODE = 'https://explorer.a-network.net';
  var ANTS_PER_ANET = 100000000;
  var FALLBACK = { active: false, fixed_fee_ants: 25000, legacy_min_fee_ants: 1000, fee_routes: [], payload_key: 'network_fee_ants' };

  // `node`: the Layer 1 node to ask (the testnet's for the testnet); mainnet by default.
  async function load(node) {
    try {
      var res = await fetch((node || NODE) + '/network/fee', { cache: 'no-store' });
      if (res.ok) return Object.assign({}, FALLBACK, await res.json());
    } catch (_) { /* offline or old node: legacy rules */ }
    return Object.assign({}, FALLBACK);
  }

  // Native transfers sign exactly the fixed fee once active, else the legacy minimum.
  function transferFeeAnts(info) {
    return info && info.active ? Number(info.fixed_fee_ants) : Number((info && info.legacy_min_fee_ants) || 1000);
  }

  // 25000 → "0.00025 ANET (25,000 ANTS)"
  function describe(ants) {
    var n = Number(ants) || 0;
    return (n / ANTS_PER_ANET).toFixed(8).replace(/\.?0+$/, '') + ' ANET (' + n.toLocaleString('en-US') + ' ANTS)';
  }

  global.AnetNetworkFee = { load: load, transferFeeAnts: transferFeeAnts, describe: describe };
})(typeof window !== 'undefined' ? window : this);
