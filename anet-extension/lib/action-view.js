/**
 * ANET Core Wallet — what a site's signed Layer 1 action does, in words, read from the payload itself (never from the
 * site's own description). describe(actionType, payload, ctx) →
 *   { known, title, rows: [[label, value]], outflow: [text], warnings: [text], blocked: '' | reason }
 * ctx: { account: the signing ANET address, feeInfo: GET /network/fee or null, decimals: { SYMBOL: n } }.
 * Amounts are whole numbers of ANTS or token units, formatted with BigInt (never floating point).
 */
(function (global) {
  'use strict';

  var ANTS = 100000000n;
  var FIXED_FEE = 25000n;
  // anet-chain src/fee.rs FEE_ROUTES: user-signed actions that pay the fixed network fee once it is active.
  var FEE_ROUTES = ['dex_wrap', 'dex_unwrap', 'dex_create_pool', 'dex_add_liquidity', 'dex_remove_liquidity', 'dex_swap',
    'bridge_burn', 'portal_lock', 'anrc20_create', 'anrc20_mint', 'anrc20_transfer', 'ant_register', 'ant_transfer',
    'ant_set_resolver', 'ant_set_primary', 'ant_list', 'ant_cancel', 'ant_buy', 'ant_bid', 'ant_settle', 'cnft_mint',
    'cnft_transfer', 'cnft_list', 'cnft_cancel', 'cnft_buy', 'htlc_lock', 'native_burn'];

  var TITLES = {
    htlc_lock: 'Lock ANET for a swap',
    dex_swap: 'Swap on the A Network DEX',
    dex_wrap: 'Wrap ANET into wANET',
    dex_unwrap: 'Unwrap wANET into ANET',
    dex_create_pool: 'Create a liquidity pool',
    dex_add_liquidity: 'Add liquidity',
    dex_remove_liquidity: 'Remove liquidity',
    bridge_burn: 'Export ANET to BNB Smart Chain',
    native_burn: 'Burn ANET',
    portal_lock: 'Lock ANET in the portal',
    anrc20_create: 'Create an ANRC-20 token',
    anrc20_mint: 'Mint ANRC-20 tokens',
    anrc20_transfer: 'Send ANRC-20 tokens',
    ant_register: 'Register a .ant name',
    ant_transfer: 'Transfer a .ant name',
    ant_set_resolver: 'Point a .ant name to an address',
    ant_set_primary: 'Set your primary .ant name',
    ant_list: 'List for sale',
    ant_cancel: 'Cancel a listing',
    ant_buy: 'Buy a listing',
    ant_bid: 'Bid on an auction',
    ant_settle: 'Settle an auction',
    cnft_mint: 'Mint a Creator NFT',
    cnft_transfer: 'Transfer a Creator NFT',
    cnft_list: 'List a Creator NFT for sale',
    cnft_cancel: 'Cancel a Creator NFT listing',
    cnft_buy: 'Buy a Creator NFT',
    anet_auth_wallet_proof: 'Prove you own this wallet',
    app_activity: 'Record app activity',
  };
  // Actions that move no funds (no fee, nothing leaves the wallet).
  var NO_FUNDS = ['anet_auth_wallet_proof', 'app_activity'];

  function whole(v) {
    if (typeof v === 'bigint') return v >= 0n ? v : null;
    var s = String(v == null ? '' : v).trim();
    return /^\d+$/.test(s) ? BigInt(s) : null;
  }
  function fixed(n, decimals) {
    if (n == null) return null;
    if (!decimals) return n.toString();
    var base = 10n ** BigInt(decimals), frac = (n % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    return (n / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '');
  }
  function anet(v) {
    var n = whole(v);
    return n == null ? null : fixed(n, 8) + ' ANET';
  }
  function tokens(v, symbol, decimals) {
    var n = whole(v), sym = String(symbol || '').toUpperCase() || 'tokens';
    if (n == null) return null;
    if (sym === 'ANET' || sym === 'WANET') return fixed(n, 8) + ' ' + (sym === 'WANET' ? 'wANET' : 'ANET');
    var d = decimals && Number.isInteger(decimals[sym]) ? decimals[sym] : null;
    return d == null ? n.toString() + ' units of ' + sym : fixed(n, d) + ' ' + sym;
  }

  function describe(actionType, payload, ctx) {
    var p = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    var c = ctx || {}, rows = [], outflow = [], warnings = [], blocked = '';
    var account = String(c.account || '').toUpperCase();
    var sym = String(p.token_symbol || p.symbol || '').toUpperCase();
    var known = Object.prototype.hasOwnProperty.call(TITLES, actionType);
    var shown = { route: 1, wallet: 1, sender: 1, network_fee_ants: 1 };
    var bad = function (reason) { if (!blocked) blocked = reason; };
    var row = function (key, label, value) {
      shown[key] = 1;
      if (value == null) { if (p[key] != null) bad('"' + key + '" is not a valid amount, so nothing will be signed.'); return; }
      rows.push([label, String(value)]);
    };
    var out = function (text) { if (text) outflow.push(text); };

    if (p.route != null && p.route !== actionType) bad('The request says "' + String(p.route).slice(0, 40) + '" but asks to sign "' + actionType + '". Nothing will be signed.');
    ['wallet', 'sender'].forEach(function (k) {
      if (p[k] != null && account && String(p[k]).toUpperCase() !== account) bad('The request is for another wallet (' + String(p[k]).slice(0, 44) + '). Nothing will be signed.');
    });

    switch (actionType) {
      case 'htlc_lock':
        row('amount_ants', 'Amount', anet(p.amount_ants)); out(anet(p.amount_ants));
        row('recipient', 'Recipient', p.recipient);
        row('expiry_height', 'Recipient can claim before', whole(p.expiry_height) == null ? null : 'block ' + whole(p.expiry_height));
        rows.push(['Refund', 'yours from block ' + (whole(p.expiry_height) == null ? '?' : whole(p.expiry_height)) + ' if not claimed']);
        row('hashlock', 'Secret hash', p.hashlock);
        if (p.deadline != null) row('deadline', 'Claim deadline', p.deadline);
        shown.deadline = 1;
        if (p.counter != null) row('counter', 'Other side of the swap', JSON.stringify(p.counter));
        shown.counter = 1;
        warnings.push('The recipient gets this ANET by revealing the swap secret before the block shown. Lock only for a trade you agreed to.');
        break;
      case 'dex_swap': {
        var anetIn = p.anet_to_token === true;
        shown.anet_to_token = 1;
        row('amount_in', 'You pay', anetIn ? anet(p.amount_in) : tokens(p.amount_in, sym, c.decimals));
        out(anetIn ? anet(p.amount_in) : tokens(p.amount_in, sym, c.decimals));
        var min = whole(p.min_amount_out);
        row('min_amount_out', 'You receive at least', p.min_amount_out == null ? undefined : (anetIn ? tokens(p.min_amount_out, sym, c.decimals) : anet(p.min_amount_out)));
        if (p.min_amount_out == null || min === 0n) warnings.push('No minimum amount to receive: you accept any amount the pool pays.');
        if (p.deadline_block != null) row('deadline_block', 'Valid until', whole(p.deadline_block) == null ? null : 'block ' + whole(p.deadline_block));
        shown.token_symbol = shown.symbol = 1;
        rows.unshift(['Pair', anetIn ? 'ANET → ' + (sym || '?') : (sym || '?') + ' → ANET']);
        break;
      }
      case 'dex_wrap':
        row('amount_ants', 'Amount', anet(p.amount_ants)); out(anet(p.amount_ants));
        rows.push(['You get', (anet(p.amount_ants) || '').replace(' ANET', ' wANET (Layer 1)')]);
        break;
      case 'dex_unwrap':
        row('amount_units', 'Amount', tokens(p.amount_units, 'WANET')); out(tokens(p.amount_units, 'WANET'));
        break;
      case 'dex_create_pool':
      case 'dex_add_liquidity':
        row('token_symbol', 'Pool', 'ANET / ' + (sym || '?'));
        row('anet_amount_ants', 'ANET', anet(p.anet_amount_ants)); out(anet(p.anet_amount_ants));
        row('token_amount_units', sym || 'Token', tokens(p.token_amount_units, sym, c.decimals)); out(tokens(p.token_amount_units, sym, c.decimals));
        if (p.fee_bps != null) row('fee_bps', 'Pool fee', whole(p.fee_bps) == null ? null : (Number(whole(p.fee_bps)) / 100) + '%');
        break;
      case 'dex_remove_liquidity':
        row('token_symbol', 'Pool', 'ANET / ' + (sym || '?'));
        row('lp_units', 'LP units', whole(p.lp_units) == null ? null : whole(p.lp_units).toString());
        break;
      case 'bridge_burn':
        row('amount_ants', 'Amount', anet(p.amount_ants)); out(anet(p.amount_ants));
        row('bsc_recipient', 'BNB Smart Chain recipient', p.bsc_recipient);
        warnings.push('This ANET is burned on Layer 1, and the bridge releases it to the recipient on BNB Smart Chain.');
        break;
      case 'native_burn':
        row('amount_ants', 'Amount', anet(p.amount_ants)); out(anet(p.amount_ants));
        warnings.push('Burned ANET is destroyed for good. It cannot be recovered.');
        break;
      case 'portal_lock':
        row('amount_ants', 'Amount', anet(p.amount_ants)); out(anet(p.amount_ants));
        break;
      case 'anrc20_transfer':
      case 'anrc20_mint':
        row('amount', 'Amount', tokens(p.amount, sym, c.decimals));
        if (actionType === 'anrc20_transfer') out(tokens(p.amount, sym, c.decimals));
        row('to', 'To', p.to);
        shown.token_symbol = shown.symbol = 1;
        break;
      case 'anrc20_create':
        row('symbol', 'Symbol', sym);
        if (p.name != null) row('name', 'Name', p.name);
        if (p.decimals != null) row('decimals', 'Decimals', whole(p.decimals) == null ? null : whole(p.decimals).toString());
        if (p.initial_supply != null) row('initial_supply', 'Initial supply', whole(p.initial_supply) == null ? null : whole(p.initial_supply).toString());
        if (p.mintable != null) row('mintable', 'More can be minted', p.mintable ? 'Yes' : 'No');
        break;
      case 'ant_buy':
      case 'cnft_buy':
        row('price_ants', 'Price', anet(p.price_ants)); out(anet(p.price_ants));
        break;
      case 'ant_bid':
        row('amount_ants', 'Bid', anet(p.amount_ants)); out(anet(p.amount_ants));
        break;
      case 'ant_list':
      case 'cnft_list':
        row('price_ants', 'Price', anet(p.price_ants));
        break;
      case 'anet_auth_wallet_proof':
        rows.push(['Moves funds', 'No']);
        break;
      default:
        break;
    }

    // Every other signed field stays visible, labeled by its key.
    Object.keys(p).sort().forEach(function (k) {
      if (shown[k]) return;
      var v = p[k];
      rows.push([k.replace(/_/g, ' '), v != null && typeof v === 'object' ? JSON.stringify(v) : String(v)]);
    });

    var info = c.feeInfo, feeKey = 'network_fee_ants';
    var routes = info && Array.isArray(info.fee_routes) && info.fee_routes.length ? info.fee_routes : FEE_ROUTES;
    var paysFee = routes.indexOf(actionType) >= 0 && NO_FUNDS.indexOf(actionType) < 0;
    if (p[feeKey] != null) {
      var fee = whole(p[feeKey]);
      rows.push(['Network fee', fee == null ? String(p[feeKey]) : anet(fee) + ' (' + fee.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' ANTS)']);
      if (fee == null) bad('The network fee is not a valid amount. Nothing will be signed.');
      else if (info && info.active && !paysFee) bad('This action takes no network fee, but the request adds one. Nothing will be signed.');
      else if (info && info.active && fee !== BigInt(info.fixed_fee_ants || FIXED_FEE)) bad('The network fee is exactly ' + anet(BigInt(info.fixed_fee_ants || FIXED_FEE)) + ', but the request says ' + anet(fee) + '. Nothing will be signed.');
      if (fee != null) out(anet(fee) + ' network fee');
    } else if (info && info.active && paysFee) {
      bad('This action must include the network fee (' + anet(BigInt(info.fixed_fee_ants || FIXED_FEE)) + '). Nothing will be signed.');
    }
    if (!known) warnings.push('This wallet does not recognize "' + actionType + '". Check every field, and sign only if you trust this site.');
    return { known: known, title: known ? TITLES[actionType] : 'Sign "' + actionType + '"', rows: rows, outflow: outflow, warnings: warnings, blocked: blocked };
  }

  global.AnetActionView = { describe: describe, FEE_ROUTES: FEE_ROUTES };
})(typeof window !== 'undefined' ? window : this);
