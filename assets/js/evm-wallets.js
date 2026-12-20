/**
 * evm-wallets.js — the DEX's BNB Smart Chain / Ethereum wallets, found with EIP-6963.
 *
 * ANET Core Wallet (rdns net.a-network.wallet) is the primary wallet. Any other EIP-6963 wallet, or a
 * window.ethereum that announces nothing, stays available as "Other browser wallet" so funds held
 * elsewhere are never locked out. The choice is kept in localStorage.
 *
 * window.AnetEvmWallets:
 *   provider()      the chosen wallet's EIP-1193 provider (before any choice: ANET Core Wallet), or null
 *   core()          ANET Core Wallet's { info, provider } when installed
 *   others()        the other wallets: [{ info: { rdns, name, icon }, provider }]
 *   choose(rdns)    'net.a-network.wallet', another wallet's rdns, or 'injected'
 *   on(event, fn)   provider events of whichever wallet is chosen (moved over when the choice changes)
 *   onChange(fn)    a wallet appeared or the choice changed
 */
(function (root) {
  'use strict';

  var CORE = 'net.a-network.wallet';
  var KEY = 'anet:dex:evm-wallet';
  var found = {};          // rdns → { info, provider }
  var events = {};         // event → [fn]
  var bridges = {};        // event → the listener attached to `attached`
  var attached = null;
  var changeFns = [];

  function saved() { try { return root.localStorage.getItem(KEY) || ''; } catch (_) { return ''; } }

  function legacy() {
    var eth = root.ethereum;
    if (!eth || typeof eth.request !== 'function') return null;
    for (var k in found) if (found[k].provider === eth) return null; // already announced
    return { info: { rdns: 'injected', name: 'Browser wallet', icon: '' }, provider: eth };
  }

  function byId(id) { return id === 'injected' ? legacy() : (found[id] || null); }

  function current() {
    var id = saved();
    return id ? byId(id) : (found[CORE] || null);
  }

  function emit(event, payload) {
    (events[event] || []).slice().forEach(function (fn) { try { fn(payload); } catch (_) {} });
  }

  function attach(event) {
    if (!attached || typeof attached.on !== 'function' || bridges[event]) return;
    bridges[event] = function (payload) { emit(event, payload); };
    attached.on(event, bridges[event]);
  }

  function changed() {
    var w = current();
    var p = w ? w.provider : null;
    if (p !== attached) {
      if (attached && typeof attached.removeListener === 'function') {
        Object.keys(bridges).forEach(function (ev) { try { attached.removeListener(ev, bridges[ev]); } catch (_) {} });
      }
      bridges = {};
      attached = p;
      Object.keys(events).forEach(attach);
    }
    changeFns.forEach(function (fn) { try { fn(); } catch (_) {} });
  }

  root.addEventListener('eip6963:announceProvider', function (e) {
    var d = e && e.detail;
    if (!d || !d.info || typeof d.info.rdns !== 'string' || !d.provider || typeof d.provider.request !== 'function') return;
    var prev = found[d.info.rdns];
    if (prev && prev.provider === d.provider) return;
    var icon = String(d.info.icon || '');
    found[d.info.rdns] = {
      info: { rdns: d.info.rdns, name: String(d.info.name || d.info.rdns).slice(0, 40), icon: /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(icon) ? icon : '' },
      provider: d.provider,
    };
    changed();
  });

  root.AnetEvmWallets = {
    CORE_RDNS: CORE,
    INSTALL_URL: 'https://a-network.net/wallet/download.html',
    provider: function () { var w = current(); return w ? w.provider : null; },
    core: function () { return found[CORE] || null; },
    others: function () {
      var list = Object.keys(found).filter(function (k) { return k !== CORE; }).map(function (k) { return found[k]; });
      var l = legacy();
      if (l) list.push(l);
      return list;
    },
    isCore: function () { var w = current(); return !!w && w.info.rdns === CORE; },
    choose: function (id) {
      try { root.localStorage.setItem(KEY, String(id)); } catch (_) {}
      changed();
    },
    on: function (event, fn) {
      if (typeof fn !== 'function') return;
      (events[event] = events[event] || []).push(fn);
      attach(event);
    },
    onChange: function (fn) { if (typeof fn === 'function') changeFns.push(fn); },
  };

  root.dispatchEvent(new Event('eip6963:requestProvider'));
  changed(); // a saved choice of a wallet that announces nothing (window.ethereum)
})(window);
