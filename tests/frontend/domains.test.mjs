// assets/js/domains.js — .ant name rules, signed payloads and exact ANET/ANTS conversion (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, fakeDom, settle } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/domains.js'), ctx, { filename: 'domains.js' });
const D = ctx.AnetDomains;
// Objects built in the sandbox have its own prototypes; compare plain copies (types are preserved).
const plain = (value) => JSON.parse(JSON.stringify(value));
const ADDRESS = 'ANET' + 'AB12'.repeat(9);

test('normalizeName trims, lowercases A-Z and adds .ant', () => {
  assert.equal(D.normalizeName(' DigitalGold '), 'digitalgold.ant');
  assert.equal(D.normalizeName('a-1.ANT'), 'a-1.ant');
  assert.equal(D.normalizeName('x'.repeat(62)), 'x'.repeat(62) + '.ant');
});

test('normalizeName rejects invalid, punycode and look-alike names', () => {
  // 'd\u0456gitalgold' uses a Cyrillic і; '\uff41net' starts with a full-width ａ.
  for (const name of ['', '.ant', 'a.b.ant', '-a', 'a-', 'xn--80ak6aa92e', 'a b', 'd\u0456gitalgold', '\uff41net', 'a_b', 'x'.repeat(63)]) {
    assert.throws(() => D.normalizeName(name), /\.ant name/, `should reject ${JSON.stringify(name)}`);
  }
});

test('buildPayload returns exactly the payload the node rebuilds', () => {
  assert.deepEqual(plain(D.buildPayload('ant_list', 'Gold', { kind: 'domain-auction', priceAnts: 10000, durationHours: 24 })),
    { route: 'ant_list', name: 'gold.ant', kind: 'domain-auction', price_ants: '10000', duration_hours: 24 });
  assert.deepEqual(plain(D.buildPayload('ant_bid', 'gold.ant', { listingId: 3, amountAnts: 12000 })),
    { route: 'ant_bid', name: 'gold.ant', listing_id: '3', amount_ants: '12000' });
  assert.deepEqual(plain(D.buildPayload('ant_set_primary', '', {})), { route: 'ant_set_primary', name: '' });
  assert.deepEqual(plain(D.buildPayload('ant_transfer', 'gold', { to: ` ${ADDRESS.toLowerCase()} ` })),
    { route: 'ant_transfer', name: 'gold.ant', to: ADDRESS });
  assert.deepEqual(plain(D.buildPayload('ant_list', 'gold', { kind: 'fixed', priceAnts: '5', durationHours: 24 })),
    { route: 'ant_list', name: 'gold.ant', kind: 'fixed', price_ants: '5', duration_hours: 0 }, 'fixed listings never carry a duration');
});

test('buildPayload rejects bad addresses and listing terms before signing', () => {
  assert.throws(() => D.buildPayload('ant_set_resolver', 'gold', { address: 'ANET123' }), /valid ANET address/);
  assert.throws(() => D.buildPayload('ant_list', 'gold', { kind: 'domain-auction', priceAnts: 9999, durationHours: 24 }), /10000 ANTS/);
  assert.throws(() => D.buildPayload('ant_list', 'gold', { kind: 'auction', priceAnts: 1, durationHours: 169 }), /1–168 hours/);
  assert.throws(() => D.buildPayload('ant_bid', 'gold', { listingId: 1, amountAnts: 1.5 }), /whole number/);
});

test('anetToAnts / antsToAnet convert exactly with up to 8 decimals', () => {
  assert.equal(D.anetToAnts('1.5'), '150000000');
  assert.equal(D.anetToAnts('0.00000001'), '1');
  assert.equal(D.anetToAnts('184467440737.09551615'), '18446744073709551615', 'u64 max is exact (no floating point)');
  for (const bad of ['1.123456789', '', '-1', '1e3', '.5', '184467440737.09551616']) assert.throws(() => D.anetToAnts(bad), undefined, bad);
  assert.equal(D.antsToAnet(150000000), '1.50000000');
  assert.equal(D.antsToAnet('1'), '0.00000001');
});

// The names page with a fake DOM, node and wallet (ANET Core Wallet, or a wallet saved by an earlier version).
function namesPage({ spendable, refuse = () => false, vault = false }) {
  const { document, el, find } = fakeDom();
  el('dn-search-form'); // the page runs only where its search form exists
  const log = { confirms: [], signed: [], feeSigned: [], posts: [] };
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const signAction = async (type, payload) => { log.signed.push(type); return { wallet: ADDRESS, payload }; };
  const signTransfer = async (opts) => { log.feeSigned.push(JSON.parse(JSON.stringify(opts))); return { tx_hash: 'fe'.repeat(32) }; };
  const page = {
    console, URL, setTimeout: (fn) => setImmediate(fn), document,
    location: { href: 'https://a-network.net/domains.html' }, history: { replaceState() {} }, addEventListener() {},
    confirm: (text) => { log.confirms.push(text); return true; },
    fetch: async (url, init = {}) => {
      const path = url.replace('https://explorer.a-network.net', '');
      if (init.method === 'POST') {
        if (refuse(path)) return reply(400, { error: `${path} refused` });
        log.posts.push([path, JSON.parse(init.body)]);
        return reply(200, {});
      }
      if (path === '/sync/head') return reply(200, { chain_id: 'anet-private-mainnet-1', tip_height: 100 });
      if (path === `/accounts/${ADDRESS}`) return reply(200, { spendable_ants: spendable });
      if (path.startsWith(`/accounts/${ADDRESS}/activity`)) return reply(200, { next_nonce: 7 });
      if (path === '/domains/name/gold.ant') return reply(200, { name: 'gold.ant', available: true, pending: false });
      return reply(200, {});
    },
    AnetAuth: { networkFee: async () => ({ active: true, fixed_fee_ants: 25000 }), withNetworkFee: (action, payload) => ({ ...payload, network_fee_ants: 25000 }) },
    AnetUI: { balances: (account) => ({ spendable: account.spendable_ants || 0, locked: 0, next: null }) },
  };
  if (vault) page.AnetWallet = { hasVault: () => true, vaultAddress: () => ADDRESS, isUnlocked: () => true, unlock: async () => ADDRESS, lock() {}, onLock() {}, signAction, signTransfer };
  else page.anet = { isAnet: true, getAddress: async () => ADDRESS, connect: async () => ({ address: ADDRESS }), disconnect: async () => {}, on() {}, signAction, signTransfer };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(read('assets/js/domains.js'), page, { filename: 'domains.js' });
  const register = async () => {
    await settle();
    if (vault) await el('dn-unlock-form').fire('submit');
    el('dn-search-input').value = 'gold';
    await el('dn-search-form').fire('submit');
    await settle();
    await find(el('dn-search-result'), 'Register gold.ant').fire('click');
    await settle();
  };
  return { log, register };
}

test('page: registering pays the ANET Core Wallet fee once Layer 1 accepts the name, from spendable ANET only', async () => {
  const ext = { console };
  ext.window = ext;
  vm.createContext(ext);
  vm.runInContext(read('anet-extension/lib/wallet-fee.js'), ext, { filename: 'wallet-fee.js' });
  assert.equal(D.WALLET_FEE_ADDRESS, ext.AnetWalletFee.FEE_WALLET, 'the names page pays the address the extension uses');
  const fee = { to: D.WALLET_FEE_ADDRESS, amountAnts: 25000, feeAnts: 25000, payload: { memo: 'ANET Core Wallet fee for registering gold.ant' } };

  const paid = namesPage({ spendable: 75_000 });
  await paid.register();
  assert.match(paid.log.confirms[0], /ANET Core Wallet fee: 0\.00025 ANET \(25,000 ANTS\)/);
  assert.deepEqual(paid.log.signed, ['ant_register']);
  assert.deepEqual(paid.log.feeSigned, [{ ...fee, broadcast: false }]);
  assert.deepEqual(paid.log.posts.map(([path]) => path), ['/domains/register', '/transactions'], 'the fee is sent after the registration');
  assert.equal(paid.log.posts[1][1].tx_hash, 'fe'.repeat(32));

  const refused = namesPage({ spendable: 75_000, refuse: (path) => path === '/domains/register' });
  await refused.register();
  assert.equal(refused.log.feeSigned.length, 1);
  assert.deepEqual(refused.log.posts, [], 'a refused registration sends no fee');

  const vesting = namesPage({ spendable: 74_999 });
  await vesting.register();
  assert.doesNotMatch(vesting.log.confirms[0], /ANET Core Wallet fee/);
  assert.deepEqual(vesting.log.feeSigned, [], 'one ANTS short: registered with the network fee only');
  assert.deepEqual(vesting.log.posts.map(([path]) => path), ['/domains/register']);

  const saved = namesPage({ spendable: 75_000, vault: true });
  await saved.register();
  assert.deepEqual(saved.log.feeSigned, [{ ...fee, nonce: 7, chainId: 'anet-private-mainnet-1' }]);
  assert.deepEqual(saved.log.posts.map(([path]) => path), ['/domains/register', '/transactions']);
});
