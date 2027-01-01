/*
 * ANET Core Wallet app: runs the browser extension's wallet page (popup.html and its scripts, copied into
 * assets/web by tool/sync_web.mjs, unchanged) inside the app's WebView.
 *
 * Before any wallet script runs, this receives the stored data from the app (Android Keystore / iOS
 * Keychain) and provides what the extension page expects:
 *  - chrome.storage.local, persisted by the app; chrome.storage.session, in memory only (gone when the app
 *    closes, so a cold start is always locked); chrome.storage.onChanged; chrome.runtime.getManifest;
 *  - localStorage (the password-encrypted keystore and settings), persisted by the app instead of the
 *    WebView's own storage.
 * POSTs to Layer 1, the RPC relay, the testnet faucet and the P2P market (api.a-network.net/p2p, and /p2p-testnet for its
 * Testnet, with the P2P wallet session's bearer token) go through the app, because those servers allow cross-origin calls only from A Network
 * websites and the extension; reads (GET) stay in the WebView;
 * links open in the browser; the clipboard is the app's.
 */
(function () {
  'use strict';

  const pending = new Map();
  let seq = 0;
  const call = (op, args) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    window.AnetNative.postMessage(JSON.stringify({ id, op, args: args === undefined ? null : args }));
  });

  // A request header, from a plain object (any case) or a Headers object.
  const headerOf = (options, name) => {
    const h = options && options.headers;
    if (!h) return '';
    if (typeof h.get === 'function') return h.get(name) || '';
    const key = Object.keys(h).find((k) => k.toLowerCase() === name);
    return key ? String(h[key]) : '';
  };

  const listeners = [];
  const emit = (changes, area) => listeners.forEach((fn) => { try { fn(changes, area); } catch (_) {} });
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const pick = (store, keys) => {
    if (keys == null) return copy(store);
    if (typeof keys === 'string') keys = [keys];
    if (Array.isArray(keys)) return copy(Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]])));
    return copy(Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in store ? store[k] : d])));
  };

  // A chrome.storage area over `store`; `persist` saves the whole area in the app after each change.
  function area(name, store, persist) {
    return {
      async get(keys) { return pick(store, keys); },
      async set(items) {
        const changes = {};
        for (const [k, v] of Object.entries(items || {})) { changes[k] = { oldValue: store[k], newValue: copy(v) }; store[k] = copy(v); }
        if (persist) await persist(store);
        emit(changes, name);
      },
      async remove(keys) {
        const changes = {};
        for (const k of [].concat(keys)) if (k in store) { changes[k] = { oldValue: store[k] }; delete store[k]; }
        if (persist) await persist(store);
        if (Object.keys(changes).length) emit(changes, name);
      },
      async clear() { await this.remove(Object.keys(store)); },
    };
  }

  // localStorage over the app's secure storage: reads are synchronous from memory, every write saves the whole map.
  function storage(data) {
    const map = new Map(Object.entries(data || {}));
    const save = () => { call('save', { key: 'ls', value: Object.fromEntries(map) }).catch(() => {}); };
    return {
      getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
      setItem: (k, v) => { map.set(String(k), String(v)); save(); },
      removeItem: (k) => { if (map.delete(String(k))) save(); },
      clear: () => { map.clear(); save(); },
      key: (i) => Array.from(map.keys())[i] ?? null,
      get length() { return map.size; },
    };
  }

  const session = {};
  // Auto-lock while the app was in the background: an expired session is removed, and the wallet page locks.
  function checkSession() {
    const rec = session['acw:session'];
    if (rec && !(rec.until > Date.now()) && window.chrome) window.chrome.storage.session.remove('acw:session');
  }

  window.__anetBridge = {
    resolve(id, ok, value) {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) p.resolve(value); else p.reject(new Error(String(value)));
    },
    resumed: checkSession,
  };

  const load = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.body.appendChild(s);
  });

  async function boot() {
    const init = await call('init');
    Object.defineProperty(window, 'localStorage', { value: storage(init.ls), configurable: true });
    const local = init.local || {};
    window.chrome = {
      runtime: {
        id: 'com.anetwork.wallet',
        getManifest: () => ({ version: init.version }),
        getURL: (path) => path,
        sendMessage: async () => ({}),
      },
      storage: {
        local: area('local', local, (s) => call('save', { key: 'local', value: s })),
        session: area('session', session, null),
        onChanged: {
          addListener: (fn) => listeners.push(fn),
          removeListener: (fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
        },
      },
    };

    // Biometric unlock (lib/biometric_unlock.dart): the page gets back only the password it turned it on with.
    window.AnetApp = { bio: (action, password) => call('bio', { action, password: password == null ? null : String(password) }) };

    const writeText = (text) => call('clipboard', String(text));
    try {
      if (navigator.clipboard) navigator.clipboard.writeText = writeText;
      else Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    } catch (_) { Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true }); }

    const webFetch = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      const url = String(typeof input === 'string' ? input : (input && input.url) || '');
      const method = String((options && options.method) || 'GET').toUpperCase();
      if (method === 'POST' && /^https:\/\/((explorer|testnet|rpc)\.a-network\.net\/|api\.a-network\.net\/(faucet|p2p|p2p-testnet)\/)/.test(url)) {
        const args = { url, body: String((options && options.body) || '') };
        // The P2P wallet session goes to the P2P API only (mainnet's or the testnet's); the app checks it again
        // (bridge_policy.dart postHeaders).
        const authorization = headerOf(options, 'authorization');
        if (authorization && /^https:\/\/api\.a-network\.net\/p2p(-testnet)?\//.test(url)) args.authorization = authorization;
        const r = await call('post', args);
        return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
      }
      return webFetch(input, options);
    };

    // Web links (AnetScan, the DEX, explorers, privacy and support pages) open in the browser.
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (a && /^https?:/i.test(a.href)) { e.preventDefault(); call('open', a.href); }
    }, true);
    window.open = (url) => { if (url && /^https?:/i.test(String(url))) call('open', String(url)); return null; };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSession(); });

    // The page is worded for the browser extension.
    const forget = document.getElementById('forget-btn');
    if (forget) forget.textContent = 'Remove wallet from this device';
    const privacy = document.querySelector('a[href="https://a-network.net/privacy.html"]');
    if (privacy) privacy.href = 'https://a-network.net/wallet-extension-privacy.html#app';
    const pageConfirm = window.confirm.bind(window);
    window.confirm = (message) => pageConfirm(String(message).replace('from this browser', 'from this device'));

    for (const src of window.__ANET_SCRIPTS || []) await load(src);
    document.dispatchEvent(new Event('DOMContentLoaded'));
  }

  boot().catch((e) => {
    document.body.textContent = `ANET Core Wallet could not start: ${e.message}`;
  });
})();
