/**
 * ANET Core Wallet — in-page providers (the manifest runs this file in the page's own world at
 * document_start, before the page's scripts).
 *
 * window.anet: the A Network Layer 1 provider (unchanged since 1.2):
 *   await window.anet.connect()                 → { address }
 *   await window.anet.getAddress()              → 'ANET…' | null
 *   await window.anet.getBalance()              → { ants, anet, assets }
 *   await window.anet.signAction(type, payload) → signed auth object
 *   await window.anet.signTransfer({ to, amountAnts }) → signed tx object
 *   await window.anet.request({ method, params })
 *   window.anet.on('accountsChanged'|'connect'|'disconnect', cb)
 *
 * EIP-1193 provider for the EVM networks of lib/evm-core.js (0x38, 0x1, 0x2105, …), announced with EIP-6963
 * (rdns net.a-network.wallet). It becomes window.ethereum only when no other wallet set that.
 *
 * All signing happens inside the extension (the private keys never reach the page). Requests are
 * relayed to the extension via window.postMessage.
 */
(function () {
  'use strict';
  if (window.anet) return;

  var CH = 'ANET_WALLET';
  var callbacks = {};   // id → { resolve, reject }
  var listeners = {};   // ANET L1 events: event → [fn]
  var evmListeners = {}; // EVM events: event → [fn]
  var reqId = 0;

  function send(method, params, ns) {
    return new Promise(function (resolve, reject) {
      var id = CH + ':' + (++reqId) + ':' + Date.now();
      callbacks[id] = { resolve: resolve, reject: reject, ns: ns };
      window.postMessage({ channel: CH, direction: 'to-extension', id: id, ns: ns, method: method, params: params }, '*');
    });
  }

  function toError(err) {
    if (err && typeof err === 'object') {
      var e = new Error(String(err.message || 'Request failed'));
      if (err.code != null) e.code = err.code;
      if (err.data !== undefined) e.data = err.data;
      return e;
    }
    return new Error(String(err));
  }

  function emit(map, event, payload) {
    (map[event] || []).slice().forEach(function (fn) { try { fn(payload); } catch (_) {} });
  }

  window.addEventListener('message', function (evt) {
    if (evt.source !== window) return;
    var d = evt.data;
    if (!d || d.channel !== CH) return;

    if (d.direction === 'from-extension' && d.id && callbacks[d.id]) {
      var cb = callbacks[d.id];
      delete callbacks[d.id];
      if (d.error) cb.reject(toError(d.error));
      else cb.resolve(d.result);
    }
    if (d.direction === 'event' && d.event) emit(d.ns === 'evm' ? evmListeners : listeners, d.event, d.payload);
  });

  var provider = {
    isAnet: true,
    chain: 'anet-l1',

    connect: function () { return send('connect', {}); },
    disconnect: function () { return send('disconnect', {}); },
    getAddress: function () { return send('getAddress', {}); },
    accounts: function () { return send('getAddress', {}).then(function (a) { return a ? [a] : []; }); },
    getBalance: function () { return send('getBalance', {}); },
    signAction: function (actionType, payload) { return send('signAction', { actionType: actionType, payload: payload }); },
    signTransfer: function (opts) { return send('signTransfer', opts || {}); },
    request: function (args) {
      args = args || {};
      return send(String(args.method || ''), args.params || {});
    },
    on: function (event, fn) {
      if (typeof fn !== 'function') return;
      (listeners[event] = listeners[event] || []).push(fn);
    },
    removeListener: function (event, fn) {
      listeners[event] = (listeners[event] || []).filter(function (x) { return x !== fn; });
    }
  };

  Object.defineProperty(window, 'anet', { value: provider, writable: false, configurable: false });
  window.dispatchEvent(new Event('anet#initialized'));

  /* ── EIP-1193: BNB Smart Chain and Ethereum ─────────────────────── */
  var ethereum = {
    isAnetCoreWallet: true,
    request: function (args) {
      if (!args || typeof args !== 'object' || typeof args.method !== 'string' || !args.method) {
        return Promise.reject(toError({ code: -32600, message: 'request() needs { method, params }.' }));
      }
      return send(args.method, args.params == null ? [] : args.params, 'evm');
    },
    enable: function () { return ethereum.request({ method: 'eth_requestAccounts' }); },
    on: function (event, fn) {
      if (typeof fn === 'function') (evmListeners[event] = evmListeners[event] || []).push(fn);
      return ethereum;
    },
    removeListener: function (event, fn) {
      evmListeners[event] = (evmListeners[event] || []).filter(function (x) { return x !== fn; });
      return ethereum;
    }
  };
  ethereum.addListener = ethereum.on;
  ethereum.off = ethereum.removeListener;

  var ICON = 'data:image/png;base64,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';
  var uuid = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : 'acw-' + Date.now() + '-' + Math.floor(Math.random() * 1e9);
  var info = Object.freeze({ uuid: uuid, name: 'ANET Core Wallet', icon: ICON, rdns: 'net.a-network.wallet' });
  function announce() {
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: info, provider: ethereum }) }));
  }
  window.addEventListener('eip6963:requestProvider', announce);
  announce();

  // Never replace another wallet's window.ethereum.
  if (typeof window.ethereum === 'undefined') {
    try { window.ethereum = ethereum; window.dispatchEvent(new Event('ethereum#initialized')); } catch (_) {}
  }
})();
