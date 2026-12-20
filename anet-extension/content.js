/**
 * ANET Core Wallet — content script (isolated world)
 * Relays messages between the in-page providers (inpage.js, which the manifest runs in the page's own
 * world) and the extension service worker via a long-lived port. `ns` is 'evm' for the EIP-1193 provider;
 * window.anet (ANET L1) sends none.
 */
(function () {
  'use strict';

  var CH = 'ANET_WALLET';
  var port = null;

  function forward(msg) {
    if (!msg) return;
    if (msg.type === 'response') {
      window.postMessage({ channel: CH, direction: 'from-extension', id: msg.id, result: msg.result, error: msg.error }, '*');
    } else if (msg.type === 'event') {
      window.postMessage({ channel: CH, direction: 'event', ns: msg.ns === 'evm' ? 'evm' : undefined, event: msg.event, payload: msg.payload }, '*');
    }
  }

  // Replies sent after the worker restarted; only for the site that made the request.
  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg && msg.origin === location.origin) forward(msg);
  });

  function ensurePort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: 'anet-page' });
    port.onMessage.addListener(forward);
    port.onDisconnect.addListener(function () { port = null; });
    return port;
  }

  // Page → extension
  window.addEventListener('message', function (evt) {
    if (evt.source !== window) return;
    var d = evt.data;
    if (!d || d.channel !== CH || d.direction !== 'to-extension') return;
    try {
      ensurePort().postMessage({ id: d.id, ns: d.ns === 'evm' ? 'evm' : undefined, method: d.method, params: d.params });
    } catch (_) {
      window.postMessage({ channel: CH, direction: 'from-extension', id: d.id, error: d.ns === 'evm' ? { code: 4900, message: 'Wallet unavailable' } : 'Wallet unavailable' }, '*');
    }
  });
})();
