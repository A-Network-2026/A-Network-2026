/*
 * ANET Auth browser client ("Continue with A Network").
 *
 * OAuth 2.0 Authorization Code + PKCE (S256) against https://api.a-network.net,
 * plus the helpers every A Network web app needs after sign-in: the wallet
 * ownership proof, mobile-app signing requests and the fixed network fee.
 * Tokens live in sessionStorage only; they identify the account and can never
 * sign or authorize a transaction — the wallet (extension or app) signs locally.
 */
(function () {
  'use strict';

  var API = 'https://api.a-network.net';
  var NODE = 'https://explorer.a-network.net';
  var TX_KEY = 'anet_auth_tx';
  var SESSION_KEY = 'anet_auth_session';
  // Each client (DEX, NFT portal) keeps its own session in the same tab.
  var currentClient = null;

  function configure(opts) {
    currentClient = (opts && opts.clientId) || null;
  }

  function sessionKey() {
    return SESSION_KEY + ':' + (currentClient || '');
  }
  var FEE_FALLBACK = { active: false, fixed_fee_ants: 25000, legacy_min_fee_ants: 1000, fee_routes: [], payload_key: 'network_fee_ants' };

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomString(size) {
    var bytes = new Uint8Array(size || 32);
    crypto.getRandomValues(bytes);
    return b64url(bytes);
  }

  async function pkceChallenge(verifier) {
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return b64url(new Uint8Array(digest));
  }

  function store() {
    try { return window.sessionStorage; } catch (_) { return window.localStorage; }
  }

  function readJson(key) {
    try { return JSON.parse(store().getItem(key) || 'null'); } catch (_) { return null; }
  }

  async function authorizeUrl(opts) {
    currentClient = opts.clientId;
    var verifier = randomString(48);
    var tx = {
      clientId: opts.clientId,
      redirectUri: opts.redirectUri,
      state: randomString(24),
      nonce: randomString(24),
      verifier: verifier,
      silent: opts.prompt === 'none',
      createdAt: Date.now(),
    };
    store().setItem(TX_KEY, JSON.stringify(tx));
    var params = new URLSearchParams({
      response_type: 'code',
      client_id: opts.clientId,
      redirect_uri: opts.redirectUri,
      scope: opts.scope || 'openid profile wallet',
      state: tx.state,
      nonce: tx.nonce,
      code_challenge: await pkceChallenge(verifier),
      code_challenge_method: 'S256',
    });
    // prompt=none: come straight back (signed in or not); prompt=login: always ask again.
    if (opts.prompt === 'none' || opts.prompt === 'login') params.set('prompt', opts.prompt);
    if (opts.loginHint) params.set('login_hint', opts.loginHint);
    return API + '/oauth/authorize?' + params.toString();
  }

  async function beginLogin(opts) {
    window.location.assign(await authorizeUrl(opts));
  }

  function decodeJwtPayload(token) {
    var part = String(token || '').split('.')[1] || '';
    var json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decodeURIComponent(escape(json)));
  }

  // Completes the redirect leg. Returns the session, or null when the URL carries
  // no authorization response. Throws on any mismatch (state, nonce, issuer...).
  async function handleRedirect(url) {
    var current = new URL(url || window.location.href);
    var code = current.searchParams.get('code');
    var error = current.searchParams.get('error');
    if (!code && !error) return null;
    var tx = readJson(TX_KEY);
    store().removeItem(TX_KEY);
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, '', current.origin + current.pathname + current.hash);
    }
    if (!tx || current.searchParams.get('state') !== tx.state) throw new Error('Sign-in response does not match this browser session. Please try again.');
    if (currentClient && tx.clientId !== currentClient) throw new Error('Sign-in response belongs to another A Network app. Please try again.');
    currentClient = tx.clientId;
    if (error === 'login_required' && tx.silent) return null;
    if (error) throw new Error(current.searchParams.get('error_description') || 'Sign-in was cancelled.');
    if (Date.now() - tx.createdAt > 10 * 60 * 1000) throw new Error('Sign-in took too long. Please try again.');

    var res = await fetch(API + '/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: tx.redirectUri,
        client_id: tx.clientId,
        code_verifier: tx.verifier,
      }).toString(),
    });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok || !body.access_token) throw new Error(body.error_description || body.error || 'Sign-in failed.');
    var claims = decodeJwtPayload(body.id_token);
    if (claims.iss !== API || claims.aud !== tx.clientId || claims.nonce !== tx.nonce || claims.exp * 1000 < Date.now()) {
      throw new Error('Sign-in token failed validation.');
    }
    var session = {
      clientId: tx.clientId,
      accessToken: body.access_token,
      expiresAt: Date.now() + Number(body.expires_in || 0) * 1000,
      scope: body.scope || '',
      sub: claims.sub,
    };
    store().setItem(sessionKey(), JSON.stringify(session));
    return session;
  }

  function session() {
    if (!currentClient) return null;
    var s = readJson(sessionKey());
    if (!s || !s.accessToken || s.clientId !== currentClient || s.expiresAt <= Date.now() + 5000) {
      store().removeItem(sessionKey());
      return null;
    }
    return s;
  }

  async function api(path, opts) {
    var s = session();
    if (!s) throw new Error('Please continue with A Network first.');
    opts = opts || {};
    var headers = Object.assign({ authorization: 'Bearer ' + s.accessToken }, opts.body ? { 'content-type': 'application/json' } : {});
    var res = await fetch(API + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    var data = await res.json().catch(function () { return {}; });
    // An authenticator refusal is not a signed-out session.
    if (res.status === 401 && !String((data && data.code) || '').startsWith('TOTP_')) store().removeItem(sessionKey());
    if (!res.ok) {
      var err = new Error(data.error_description || data.message || data.error || ('Request failed (' + res.status + ')'));
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  }

  async function logout() {
    var s = session();
    store().removeItem(sessionKey());
    if (!s) return;
    await fetch(API + '/oauth/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: s.accessToken, client_id: s.clientId }).toString(),
    }).catch(function () {});
  }

  // Ends the A Network session of this browser on every site, then returns to `returnTo`
  // (which must be a registered redirect URI of an A Network site).
  async function signOutEverywhere(returnTo) {
    await logout();
    window.location.assign(API + '/oauth/logout?post_logout_redirect_uri=' + encodeURIComponent(returnTo));
  }

  // Ask the A Network app to sign (wallet proof, action or transfer). Resolves
  // with the signed result once the user approves on their phone.
  async function requestAppSignature(body, opts) {
    opts = opts || {};
    var created = await api('/oauth/sign-requests', { body: body });
    if (opts.onCreated) opts.onCreated(created);
    var deadline = Date.parse(created.expires_at) || (Date.now() + 5 * 60 * 1000);
    while (Date.now() < deadline) {
      await new Promise(function (r) { setTimeout(r, opts.intervalMs || 2500); });
      var status = await api('/oauth/sign-requests/' + encodeURIComponent(created.id));
      if (status.status === 'approved') return status.result;
      if (status.status === 'rejected') throw new Error('The request was rejected in the A Network app.');
      if (status.status === 'expired') break;
    }
    throw new Error('The signing request expired. Please try again.');
  }

  var feeCache = null;
  async function networkFee() {
    if (feeCache && feeCache.at > Date.now() - 30000) return feeCache.info;
    var info = FEE_FALLBACK;
    try {
      var res = await fetch(NODE + '/network/fee');
      if (res.ok) info = Object.assign({}, FEE_FALLBACK, await res.json());
    } catch (_) { /* old node or offline: legacy rules */ }
    feeCache = { at: Date.now(), info: info };
    return info;
  }

  // Signed payloads on fee routes must carry the fixed fee once it is active,
  // and must not carry it before activation.
  function withNetworkFee(route, payload, info) {
    var out = Object.assign({}, payload);
    delete out.network_fee_ants;
    if (info && info.active && (info.fee_routes || []).indexOf(route) >= 0) out.network_fee_ants = info.fixed_fee_ants;
    return out;
  }

  function transferFeeAnts(info) {
    return info && info.active ? info.fixed_fee_ants : (info && info.legacy_min_fee_ants) || 1000;
  }

  function isMobile() {
    return /Android|iPhone|iPad|iPod/i.test((navigator && navigator.userAgent) || '');
  }

  window.AnetAuth = {
    API: API,
    NODE: NODE,
    configure: configure,
    authorizeUrl: authorizeUrl,
    beginLogin: beginLogin,
    handleRedirect: handleRedirect,
    session: session,
    api: api,
    logout: logout,
    signOutEverywhere: signOutEverywhere,
    requestAppSignature: requestAppSignature,
    networkFee: networkFee,
    withNetworkFee: withNetworkFee,
    transferFeeAnts: transferFeeAnts,
    isMobile: isMobile,
    _pkceChallenge: pkceChallenge,
  };
})();
