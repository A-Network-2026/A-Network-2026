// assets/js/anet-auth.js — PKCE (S256), network-fee payload rules and transfer fees (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function loadAuth(fetchImpl) {
  const ctx = {
    console, URL, URLSearchParams, TextEncoder, crypto: globalThis.crypto,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    fetch: fetchImpl || (async () => { throw new Error('network disabled in tests'); }),
    sessionStorage: memoryStorage(),
    localStorage: memoryStorage(),
    navigator: { userAgent: 'node' },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('assets/js/anet-auth.js'), ctx, { filename: 'anet-auth.js' });
  return ctx;
}

// Objects built in the sandbox have its own prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const ACTIVE = { active: true, fixed_fee_ants: 25000, legacy_min_fee_ants: 1000, payload_key: 'network_fee_ants', fee_routes: ['dex_swap', 'bridge_burn', 'ant_register'] };
const INACTIVE = { ...ACTIVE, active: false };

test('PKCE S256 challenge matches RFC 7636 appendix B', async () => {
  const { AnetAuth } = loadAuth();
  // Value from the RFC text (https://www.rfc-editor.org/rfc/rfc7636#appendix-B).
  assert.equal(await AnetAuth._pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('authorizeUrl sends the S256 challenge of the stored verifier, state and nonce', async () => {
  const ctx = loadAuth();
  const url = new URL(await ctx.AnetAuth.authorizeUrl({ clientId: 'anet-dex', redirectUri: 'https://a-network.net/dex.html', scope: 'openid profile wallet' }));
  const tx = JSON.parse(ctx.sessionStorage.getItem('anet_auth_tx'));
  const q = Object.fromEntries(url.searchParams);
  assert.equal(url.origin + url.pathname, 'https://api.a-network.net/oauth/authorize');
  assert.equal(q.response_type, 'code');
  assert.equal(q.client_id, 'anet-dex');
  assert.equal(q.redirect_uri, 'https://a-network.net/dex.html');
  assert.equal(q.scope, 'openid profile wallet');
  assert.equal(q.code_challenge_method, 'S256');
  assert.match(tx.verifier, /^[A-Za-z0-9_-]{43,128}$/, 'RFC 7636 verifier alphabet and length');
  assert.equal(q.code_challenge, await ctx.AnetAuth._pkceChallenge(tx.verifier));
  assert.equal(q.state, tx.state);
  assert.equal(q.nonce, tx.nonce);
});

test('withNetworkFee adds network_fee_ants only on fee routes while the fee is active', () => {
  const { AnetAuth } = loadAuth();
  const swap = { route: 'dex_swap', trader: 'ANET' + 'AB12'.repeat(9), amount_in: '100000000' };
  const signed = AnetAuth.withNetworkFee('dex_swap', swap, ACTIVE);
  assert.deepEqual(plain(signed), { ...swap, network_fee_ants: 25000 });
  assert.equal(typeof signed.network_fee_ants, 'number', 'the fee is a JSON number in the signed payload');
  assert.equal('network_fee_ants' in swap, false, 'the caller payload (request body) is not mutated');

  const proof = { route: 'anet_auth_wallet_proof', challenge: 'c1', client_id: 'anet-dex' };
  assert.deepEqual(plain(AnetAuth.withNetworkFee('anet_auth_wallet_proof', proof, ACTIVE)), proof, 'auth is exempt');
  assert.deepEqual(plain(AnetAuth.withNetworkFee('app_activity', { route: 'app_activity', network_fee_ants: 25000 }, ACTIVE)),
    { route: 'app_activity' }, 'stripped on exempt routes');
});

test('withNetworkFee strips network_fee_ants before activation', () => {
  const { AnetAuth } = loadAuth();
  const payload = { route: 'ant_register', name: 'gold.ant', network_fee_ants: 25000 };
  assert.deepEqual(plain(AnetAuth.withNetworkFee('ant_register', payload, INACTIVE)), { route: 'ant_register', name: 'gold.ant' });
  assert.deepEqual(plain(AnetAuth.withNetworkFee('ant_register', payload, null)), { route: 'ant_register', name: 'gold.ant' });
});

test('transferFeeAnts is the fixed fee when active and the legacy minimum otherwise', () => {
  const { AnetAuth } = loadAuth();
  assert.equal(AnetAuth.transferFeeAnts(ACTIVE), 25000);
  assert.equal(AnetAuth.transferFeeAnts(INACTIVE), 1000);
  assert.equal(AnetAuth.transferFeeAnts(null), 1000);
});

test('networkFee treats an old node (404) as inactive and otherwise reads the live rules', async () => {
  const old = loadAuth(async () => ({ ok: false, status: 404, json: async () => ({ error: 'not found' }) }));
  const legacy = await old.AnetAuth.networkFee();
  assert.equal(legacy.active, false);
  assert.equal(old.AnetAuth.transferFeeAnts(legacy), 1000);

  const urls = [];
  const live = loadAuth(async (url) => { urls.push(String(url)); return { ok: true, status: 200, json: async () => ACTIVE }; });
  const info = await live.AnetAuth.networkFee();
  assert.deepEqual(urls, ['https://explorer.a-network.net/network/fee']);
  assert.equal(info.active, true);
  assert.equal(live.AnetAuth.transferFeeAnts(info), 25000);
});

test('each client keeps its own session in the same tab', () => {
  const ctx = loadAuth();
  const store = ctx.sessionStorage;
  const later = Date.now() + 600000;
  store.setItem('anet_auth_session:anet-dex', JSON.stringify({ clientId: 'anet-dex', accessToken: 'dex-token', expiresAt: later }));
  store.setItem('anet_auth_session:anet-nft-portal', JSON.stringify({ clientId: 'anet-nft-portal', accessToken: 'portal-token', expiresAt: later }));
  assert.equal(ctx.AnetAuth.session(), null, 'no session until the page declares its client');
  ctx.AnetAuth.configure({ clientId: 'anet-dex' });
  assert.equal(ctx.AnetAuth.session().accessToken, 'dex-token');
  ctx.AnetAuth.configure({ clientId: 'anet-nft-portal' });
  assert.equal(ctx.AnetAuth.session().accessToken, 'portal-token');
  store.setItem('anet_auth_session:anet-dex', JSON.stringify({ clientId: 'anet-nft-portal', accessToken: 'misfiled', expiresAt: later }));
  ctx.AnetAuth.configure({ clientId: 'anet-dex' });
  assert.equal(ctx.AnetAuth.session(), null, 'a session issued to another client is never used');
});

test('prompt=none and prompt=login reach the authorize URL; a silent miss is not an error', async () => {
  const ctx = loadAuth(async () => { throw new Error('no token exchange expected'); });
  const opts = { clientId: 'anet-portal', redirectUri: 'https://a-network.net/portal.html', scope: 'openid account' };
  assert.equal(new URL(await ctx.AnetAuth.authorizeUrl({ ...opts, prompt: 'login' })).searchParams.get('prompt'), 'login');
  assert.equal(new URL(await ctx.AnetAuth.authorizeUrl({ ...opts, prompt: 'select_account' })).searchParams.has('prompt'), false);
  const silent = new URL(await ctx.AnetAuth.authorizeUrl({ ...opts, prompt: 'none' }));
  assert.equal(silent.searchParams.get('prompt'), 'none');
  const state = JSON.parse(ctx.sessionStorage.getItem('anet_auth_tx')).state;
  assert.equal(await ctx.AnetAuth.handleRedirect(`https://a-network.net/portal.html?error=login_required&state=${state}`), null);

  await ctx.AnetAuth.authorizeUrl(opts);
  const visible = JSON.parse(ctx.sessionStorage.getItem('anet_auth_tx')).state;
  await assert.rejects(ctx.AnetAuth.handleRedirect(`https://a-network.net/portal.html?error=login_required&state=${visible}`));
});

test('signOutEverywhere revokes the token, then ends the A Network session and returns to the site', async () => {
  const calls = [];
  const ctx = loadAuth(async (url, init) => { calls.push([url, init && init.body]); return { ok: true, json: async () => ({}) }; });
  ctx.location = { assign: (url) => { ctx.assigned = url; } };
  ctx.AnetAuth.configure({ clientId: 'anet-portal' });
  ctx.sessionStorage.setItem('anet_auth_session:anet-portal', JSON.stringify({ clientId: 'anet-portal', accessToken: 'tok', expiresAt: Date.now() + 60000 }));
  await ctx.AnetAuth.signOutEverywhere('https://a-network.net/portal.html');
  assert.equal(calls[0][0], 'https://api.a-network.net/oauth/revoke');
  assert.match(calls[0][1], /token=tok/);
  assert.equal(ctx.assigned, 'https://api.a-network.net/oauth/logout?post_logout_redirect_uri=https%3A%2F%2Fa-network.net%2Fportal.html');
  assert.equal(ctx.AnetAuth.session(), null);
});

test('an authenticator refusal keeps the session; any other 401 ends it', async () => {
  const answers = [{ code: 'TOTP_REQUIRED', message: 'Enter the code from your authenticator app.' }, { error: 'invalid_token' }];
  const ctx = loadAuth(async () => ({ ok: false, status: 401, json: async () => answers.shift() }));
  ctx.AnetAuth.configure({ clientId: 'anet-portal' });
  ctx.sessionStorage.setItem('anet_auth_session:anet-portal', JSON.stringify({ clientId: 'anet-portal', accessToken: 'tok', expiresAt: Date.now() + 60000 }));
  await assert.rejects(ctx.AnetAuth.api('/nft-identity/pay/confirm', { body: { order_id: 1 } }), (e) => e.body.code === 'TOTP_REQUIRED');
  assert.notEqual(ctx.AnetAuth.session(), null);
  await assert.rejects(ctx.AnetAuth.api('/nft-identity/pay/confirm', { body: { order_id: 1 } }), (e) => e.status === 401);
  assert.equal(ctx.AnetAuth.session(), null);
});
