// assets/js/marketplace.js — the Creator NFT Marketplace: amounts, royalties, token and metadata checks, the exact
// signed payloads and the buy/fee gates (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, fakeDom, settle } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/marketplace.js'), ctx, { filename: 'marketplace.js' });
const M = ctx.AnetMarket;
const plain = (value) => JSON.parse(JSON.stringify(value));

const ID = 'ACN-6C3E44EB491C5F619A2C';
const CREATOR = 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA';
const OWNER = 'ANET6944C13C29BAD50748B19D83E7B79CB06CC1';
const CONTENT = 'ab'.repeat(32);
const META = 'cd'.repeat(32);
const token = (over = {}) => ({
  standard: 'anet-creator-nft-v1', token_id: ID, creator: CREATOR, owner: OWNER, content_hash: CONTENT, metadata_hash: META,
  royalty_bps: 500, minted_height: 45001, minted_at: '2026-12-05T00:00:00.000Z',
  listing: { price_ants: 150000000, listed_height: 45002, listed_at: '2026-12-05T00:01:00.000Z', royalty_ants: 7500000, seller_ants: 142500000 },
  last_sale_ants: null, sales_count: 0, pending: false, ...over,
});

test('anetToAnts reads up to 8 decimals exactly and refuses anything else', () => {
  assert.equal(M.anetToAnts('1.5'), 150000000);
  assert.equal(M.anetToAnts(' 0.0001 '), 10000);
  assert.equal(M.anetToAnts('.25'), 25000000);
  assert.equal(M.anetToAnts('1,000'), 100000000000);
  assert.equal(M.anetToAnts('21000000'), 2100000000000000);
  for (const bad of ['', '-1', '1e3', '0.123456789', 'abc', '1.2.3', '123456789']) {
    assert.throws(() => M.anetToAnts(bad), /Enter an amount in ANET/, bad);
  }
});

test('formatAnet prints whole ANTS without rounding', () => {
  assert.equal(M.formatAnet(150000000), '1.5');
  assert.equal(M.formatAnet(25000), '0.00025');
  assert.equal(M.formatAnet(100000000000), '1,000');
  assert.equal(M.formatAnet(1), '0.00000001');
  assert.equal(M.formatAnet(-1), '—');
  assert.equal(M.formatAnet(1.5), '—');
});

test('royaltyBps accepts 0–10% with up to 2 decimals', () => {
  assert.equal(M.royaltyBps('0'), 0);
  assert.equal(M.royaltyBps('2.5'), 250);
  assert.equal(M.royaltyBps('10 %'), 1000);
  assert.equal(M.royaltyBps('7.25%'), 725);
  for (const bad of ['10.01', '11', '-1', '1.234', 'five', '']) assert.throws(() => M.royaltyBps(bad), /from 0 to 10%/, bad);
  assert.equal(M.royaltyText(250), '2.5%');
});

test('tokenView keeps only well-formed tokens and builds the artwork URL from the content hash', () => {
  assert.deepEqual(plain(M.tokenView(token())), {
    id: ID, creator: CREATOR, owner: OWNER, contentHash: CONTENT, metadataHash: META, royaltyBps: 500,
    image: `https://api.a-network.net/creator-nft/artwork/${CONTENT}.webp`, price: 150000000, lastSale: null, sales: 0,
    mintedHeight: 45001, pending: false,
  });
  assert.equal(M.tokenView(token({ listing: null })).price, null);
  assert.equal(M.tokenView(token({ listing: { price_ants: 9999 } })).price, null, 'below the chain minimum');
  for (const bad of [{ token_id: 'ACN-123' }, { owner: 'ANETxyz' }, { content_hash: 'AB'.repeat(32) }, { royalty_bps: 1001 }, { metadata_hash: '' }]) {
    assert.equal(M.tokenView(token(bad)), null, JSON.stringify(bad));
  }
  assert.equal(M.tokenView(null), null);
});

test('metadataView shows a title only when the metadata names this artwork, creator and royalty', () => {
  const view = M.tokenView(token());
  const meta = (over = {}) => ({
    standard: 'anet-creator-nft-v1', name: '  Sunrise  ', description: 'Over the bay', creator: CREATOR, content_hash: CONTENT,
    image: `https://api.a-network.net/creator-nft/artwork/${CONTENT}.webp`, royalty_bps: 500, ...over,
  });
  assert.deepEqual(plain(M.metadataView(meta(), view)), { name: 'Sunrise', description: 'Over the bay' });
  for (const bad of [{ creator: OWNER }, { content_hash: 'ef'.repeat(32) }, { image: 'https://evil.example/x.webp' }, { royalty_bps: 1000 }, { standard: 'other' }, { name: ' ' }]) {
    assert.equal(M.metadataView(meta(bad), view), null, JSON.stringify(bad));
  }
});

test('requestFields and signedPayload rebuild exactly what the node signs', () => {
  assert.deepEqual(plain(M.requestFields('buy', { token_id: ID.toLowerCase(), price_ants: 150000000, extra: 1 })), { token_id: ID, price_ants: 150000000 });
  assert.deepEqual(plain(M.requestFields('transfer', { token_id: ID, to: ` ${OWNER.toLowerCase()} ` })), { token_id: ID, to: OWNER });
  assert.deepEqual(plain(M.requestFields('mint', { content_hash: CONTENT.toUpperCase(), metadata_hash: META, royalty_bps: 0 })), { content_hash: CONTENT, metadata_hash: META, royalty_bps: 0 });
  assert.deepEqual(plain(M.requestFields('cancel', { token_id: ID })), { token_id: ID });
  assert.throws(() => M.requestFields('list', { token_id: ID, price_ants: 9999 }), /at least 0.0001 ANET/);
  assert.throws(() => M.requestFields('mint', { content_hash: CONTENT, metadata_hash: META, royalty_bps: 1001 }), /0 to 10%/);
  assert.throws(() => M.requestFields('transfer', { token_id: ID, to: 'ANET123' }), /valid ANET wallet/);
  assert.throws(() => M.requestFields('burn', {}), /Unknown action/);

  const fields = M.requestFields('list', { token_id: ID, price_ants: 200000000 });
  assert.deepEqual(plain(M.signedPayload('list', fields, { active: true })), { route: 'cnft_list', token_id: ID, price_ants: 200000000, network_fee_ants: 25000 });
  assert.deepEqual(plain(M.signedPayload('list', fields, { active: false })), { route: 'cnft_list', token_id: ID, price_ants: 200000000 });
});

test('summaryOf describes the action for the app in at most 200 characters', () => {
  assert.equal(M.summaryOf('buy', { token_id: ID, price_ants: 150000000 }, 'Sunrise'), 'Buy “Sunrise” for 1.5 ANET · Network fee: 0.00025 ANET');
  assert.equal(M.summaryOf('mint', { royalty_bps: 250 }, 'Sunrise'), 'Publish “Sunrise” as a Creator NFT (royalty 2.5%) · Network fee: 0.00025 ANET');
  assert.equal(M.summaryOf('transfer', { token_id: ID, to: OWNER }, ''), `Send ${ID} to ${OWNER} · Network fee: 0.00025 ANET`);
  assert.ok(M.summaryOf('list', { token_id: ID, price_ants: 10000 }, 'x'.repeat(300)).length <= 200);
});

test('buyBlock explains the 1,000-session rule and the balance needed before anything is signed', () => {
  const t = M.tokenView(token());
  const me = (over = {}) => ({ wallet: CREATOR, sessions: 1200, balance: 150025000, feeAnts: 25000, ...over });
  assert.equal(M.buyBlock(t, me()), '');
  assert.equal(M.buyBlock(t, null), 'Sign in with A Network to buy.');
  assert.equal(M.buyBlock(t, me({ wallet: OWNER })), 'You own this NFT.');
  assert.equal(M.buyBlock(t, me({ sessions: 935 })), 'Buying needs 1,000 completed mining sessions. You have 935.');
  assert.equal(M.buyBlock(t, me({ balance: 150024999 })), 'Not enough ANET: this needs 1.50025 ANET with the network fee. You have 1.50024999 ANET.');
  assert.equal(M.buyBlock(M.tokenView(token({ listing: null })), me()), 'This NFT is not for sale.');
  assert.equal(M.feeBlock(me({ balance: 25000 })), '');
  assert.match(M.feeBlock(me({ balance: 0 })), /reaches Layer 1 at 1,000 completed mining sessions/);
});

test('appDeepLink only links to the app scheme; checkUpload accepts PNG, JPEG and WebP up to 5 MB', () => {
  assert.equal(M.appDeepLink({ deep_link: 'anetwork://sign?request=abc-123' }), 'anetwork://sign?request=abc-123');
  assert.equal(M.appDeepLink({ deep_link: 'https://evil.example', id: 'abc' }), 'anetwork://sign?request=abc');
  assert.equal(M.appDeepLink({ id: 'a b' }), '');
  assert.equal(M.checkUpload({ type: 'image/jpg', size: 10 }), 'image/jpeg');
  assert.throws(() => M.checkUpload({ type: 'image/svg+xml', size: 10 }), /PNG, JPEG or WebP/);
  assert.throws(() => M.checkUpload({ type: 'image/png', size: 5 * 1024 * 1024 + 1 }), /5 MB or smaller/);
  assert.throws(() => M.checkUpload({ type: 'image/png', size: 0 }), /empty/);
});

test('errorText maps service errors to plain sentences', () => {
  assert.match(M.errorText({ body: { error: 'identity_required' } }), /NFT Identity/);
  assert.equal(M.errorText({ body: { error: 'invalid_image', message: 'image must be at least 256×256 pixels' } }), 'This image was not accepted: image must be at least 256×256 pixels.');
  assert.match(M.errorText({ status: 401 }), /sign-in has expired/);
  assert.equal(M.errorText({ status: 400, node: true, message: 'the listing price of ACN-X is 5 ANTS' }), 'the listing price of ACN-X is 5 ANTS');
  assert.match(M.errorText(new Error('Failed to fetch')), /Could not reach A Network/);
});

// The Marketplace with a fake DOM, node, sign-in and ANET Core Wallet: what publishing signs and sends, in order.
function publishPage({ spendable, refuse = () => false }) {
  const { document, el } = fakeDom();
  el('mk-grid'); // the page runs only where its grid exists
  const log = { signed: [], feeSigned: [], posts: [] };
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const page = {
    console, URL, URLSearchParams, setTimeout: () => 0, clearTimeout() {}, document,
    location: { search: '', origin: 'https://a-network.net' },
    FileReader: class { readAsDataURL() { this.result = 'data:image/png;base64,AA=='; setImmediate(() => this.onload()); } },
    fetch: async (url, init = {}) => {
      const path = url.replace('https://explorer.a-network.net', '');
      if (init.method === 'POST') {
        if (refuse(path)) return reply(400, { error: `${path} refused` });
        log.posts.push([path, JSON.parse(init.body)]);
        return reply(200, path === '/creator-nft/mint' ? token({ owner: CREATOR, listing: null }) : {});
      }
      if (path === '/creator-nft/config') return reply(200, { active: true });
      if (path === `/accounts/${CREATOR}`) return reply(200, { sessions: 1200, spendable_ants: spendable });
      return reply(404, {});
    },
    AnetAuth: {
      configure() {}, handleRedirect: async () => false, session: () => ({ access_token: 'token' }),
      networkFee: async () => ({ active: true, fixed_fee_ants: 25000 }),
      api: async (path) => (path === '/oauth/userinfo'
        ? { wallet_address: CREATOR }
        : { mint_payload: { content_hash: CONTENT, metadata_hash: META, royalty_bps: 500 }, metadata: { name: 'Sunrise' } }),
    },
    AnetUI: { balances: (account) => ({ spendable: account.spendable_ants || 0, locked: 0, next: null }) },
    anet: {
      isAnet: true, getAddress: async () => CREATOR,
      signAction: async (type, payload) => { log.signed.push(type); return { wallet: CREATOR, payload }; },
      signTransfer: async (opts) => { log.feeSigned.push(JSON.parse(JSON.stringify(opts))); return { tx_hash: 'fe'.repeat(32) }; },
    },
  };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(read('assets/js/marketplace.js'), page, { filename: 'marketplace.js' });
  const publish = async () => {
    await settle();
    el('mk-file').files = [{ name: 'art.png', type: 'image/png', size: 1000 }];
    await el('mk-file').fire('change');
    await settle();
    el('mk-name').value = 'Sunrise';
    el('mk-rights').checked = true;
    await el('mk-rights').fire('change');
    await el('mk-publish-form').fire('submit');
    await settle();
  };
  return { log, el, publish };
}

test('page: publishing pays the ANET Core Wallet fee once Layer 1 accepts the NFT, from spendable ANET only', async () => {
  const fee = { to: M.WALLET_FEE_ADDRESS, amountAnts: 25000, feeAnts: 25000, payload: { memo: 'ANET Core Wallet fee for publishing a Creator NFT' }, broadcast: false };
  assert.equal(M.WALLET_FEE_ADDRESS, 'ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52');

  const paid = publishPage({ spendable: 75_000 });
  await paid.publish();
  assert.equal(paid.el('mk-publish').textContent, 'Publish · 0.00075 ANET in fees');
  assert.deepEqual(paid.log.signed, ['cnft_mint']);
  assert.deepEqual(paid.log.feeSigned, [fee]);
  assert.deepEqual(paid.log.posts.map(([path]) => path), ['/creator-nft/mint', '/transactions'], 'the fee is sent after the NFT');
  assert.equal(paid.log.posts[1][1].tx_hash, 'fe'.repeat(32));
  assert.equal(paid.el('mk-publish-msg').textContent, 'Published. “Sunrise” is yours on Layer 1.');

  const refused = publishPage({ spendable: 75_000, refuse: (path) => path === '/creator-nft/mint' });
  await refused.publish();
  assert.equal(refused.log.feeSigned.length, 1);
  assert.deepEqual(refused.log.posts, [], 'a refused NFT sends no fee');

  const unsent = publishPage({ spendable: 75_000, refuse: (path) => path === '/transactions' });
  await unsent.publish();
  assert.deepEqual(unsent.log.posts.map(([path]) => path), ['/creator-nft/mint']);
  assert.match(unsent.el('mk-publish-msg').textContent, /^Published\. .* The ANET Core Wallet fee was not sent: \/transactions refused$/);

  const vesting = publishPage({ spendable: 74_999 });
  await vesting.publish();
  assert.equal(vesting.el('mk-publish').textContent, 'Publish · 0.00025 ANET fee');
  assert.deepEqual(vesting.log.feeSigned, [], 'one ANTS short: published with the network fee only');
  assert.deepEqual(vesting.log.posts.map(([path]) => path), ['/creator-nft/mint']);
});
