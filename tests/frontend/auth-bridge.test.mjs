// assets/js/auth-bridge.js — the QR landing page opens the app; the Pi Sign-in callback hands the fragment on.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

function run(page, { search = '', hash = '' } = {}) {
  const els = { openApp: { href: '../index.html', hidden: false }, bridgeStatus: { textContent: '' }, piStatus: { textContent: '' } };
  const ctx = {
    URLSearchParams,
    document: { body: { getAttribute: () => page }, getElementById: (id) => els[id] },
    location: { search, hash, replace: (url) => { ctx.replaced = url; } },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('assets/js/auth-bridge.js'), ctx, { filename: 'auth-bridge.js' });
  return { ctx, els };
}

test('the approve page opens only well-formed sign-in requests in the app', () => {
  const ok = run('approve', { search: '?r=AbCdEfGhIjKlMnOpQrStUv' });
  assert.equal(ok.els.openApp.href, 'anetwork://login?request=AbCdEfGhIjKlMnOpQrStUv');
  for (const search of ['', '?r=short', '?r=AbCdEfGhIjKlMnOpQrStU%22', '?r=javascript:alert(1)']) {
    const bad = run('approve', { search });
    assert.equal(bad.els.openApp.hidden, true, search);
    assert.match(bad.els.bridgeStatus.textContent, /not valid/);
  }
});

test('the Pi callback forwards the fragment to the A Network sign-in page only', () => {
  const ok = run('pi-callback', { hash: '#access_token=abc&state=1f2e' });
  assert.equal(ok.ctx.replaced, 'https://api.a-network.net/oauth/pi/return#access_token=abc&state=1f2e');
  const empty = run('pi-callback', { hash: '' });
  assert.equal(empty.ctx.replaced, undefined);
  assert.match(empty.els.piStatus.textContent, /did not return/);
});
