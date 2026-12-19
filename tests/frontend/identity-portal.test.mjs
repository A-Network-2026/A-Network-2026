// assets/js/identity-portal.js — NFT Identity portal helpers: Pay and Create gating, status and order views,
// PI amounts, badge options, the owner claim, design and upload integrity, viewer zoom and the Layer 1 lookup
// (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console, crypto: globalThis.crypto, TextEncoder, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary') };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/identity-portal.js'), ctx, { filename: 'identity-portal.js' });
const P = ctx.AnetIdentityPortal;
// Objects built in the sandbox have its own prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const sorted = (obj) => JSON.stringify(Object.fromEntries(Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : 1))));

const OWNER = 'ANET' + 'AB12'.repeat(9);
const OTHER = 'ANET' + 'CD34'.repeat(9);
const ID = 'ANID-' + sha256('anet-nft-identity-v1|' + OWNER).slice(0, 20).toUpperCase();
const MH = 'a'.repeat(64);
const AH = 'b'.repeat(64);
const CHAIN = 'anet-private-mainnet-1';

function signedEnvelope(payload, overrides = {}) {
  const nonce = 1764636205710;
  const preimage = `action-v1|nft_identity_claim|${OWNER}|${nonce}|${nonce}|${CHAIN}|${sorted(payload)}`;
  return { wallet: OWNER, nonce, timestamp: new Date(nonce).toISOString(), chain_id: CHAIN, payload, signature: 'ab'.repeat(65), action_hash: sha256(preimage), ...overrides };
}

test('Pay is enabled only while checkout is open and all three boxes are ticked; Create needs a checked design', () => {
  const ready = { paymentsOpen: true, terms: true, privacy: true, nftAck: true, busy: false };
  assert.equal(P.checkoutGate(ready).enabled, true);
  for (const key of ['terms', 'privacy', 'nftAck']) assert.equal(P.checkoutGate({ ...ready, [key]: false }).enabled, false, key);
  assert.equal(P.checkoutGate({ ...ready, busy: true }).enabled, false);
  assert.deepEqual(plain(P.checkoutGate({ ...ready, paymentsOpen: false }).reasons), ['Checkout is not open yet — no payment can be made.']);

  const theme = { mode: 'theme', nameOk: true, previewReady: true, busy: false };
  assert.equal(P.createGate(theme).enabled, true);
  assert.deepEqual(plain(P.createGate({ ...theme, previewReady: false }).reasons), ['Wait for the preview.']);
  assert.deepEqual(plain(P.createGate({ ...theme, nameOk: false }).reasons), ['Enter a display name.']);
  assert.equal(P.createGate({ ...theme, busy: true }).enabled, false);

  const upload = { mode: 'upload', nameOk: true, uploadReady: true, rights: true, busy: false };
  assert.equal(P.createGate(upload).enabled, true, 'a paid order can be completed even while checkout is paused');
  assert.deepEqual(plain(P.createGate({ ...upload, uploadReady: false }).reasons), ['Upload your artwork.']);
  assert.deepEqual(plain(P.createGate({ ...upload, uploadReady: false, uploading: true }).reasons), ['Wait until your image is processed.']);
  assert.deepEqual(plain(P.createGate({ ...upload, rights: false }).reasons), ['Confirm that you own the rights to the image.']);
});

test('paymentsOpen fails closed unless payments_enabled is true and the amount and wallet match', () => {
  const live = { price: '20', currency: 'PI', network: 'Pi Mainnet', receiving_wallet: P.RECEIVING_WALLET, payments_enabled: true };
  for (const config of [null, {}, { ...live, payments_enabled: false }, { ...live, payments_enabled: 'true' },
    { ...live, price: '25' }, { ...live, currency: 'USD' }, { ...live, receiving_wallet: 'G' + 'A'.repeat(55) }]) {
    assert.equal(P.paymentsOpen(config), false, JSON.stringify(config));
  }
  assert.equal(P.paymentsOpen(live), true);
  assert.equal(P.paymentsOpen({ payments_enabled: true }), true);
});

test('checkout sends only the acceptance; the design and the signed claim are sent to /design and /create', () => {
  const versions = { terms: 'nft-terms-2026-12-19', payment: 'nft-payment-2026-12-19', privacy: 'privacy-2026-12-11', badge: 'badge-2026-12-03' };
  const accept = { terms: true, privacy: true, nft_ack: true };
  assert.deepEqual(plain(P.buildCheckoutBody({ accept, config: { policy_versions: versions }, locale: 'en-US' })), { accept, policy_versions: versions, locale: 'en-US' });
  assert.deepEqual(plain(P.buildCheckoutBody({ accept, config: null }).policy_versions), versions, 'falls back to the published versions');
  assert.throws(() => P.buildCheckoutBody({ accept: { ...accept, privacy: false } }), /three boxes/);

  assert.deepEqual(plain(P.designRequest({ mode: 'theme', displayName: '  Ada   Lovelace ', theme: 'ruby', frame: 'hex' })),
    { design: 'theme', display_name: 'Ada Lovelace', theme: 'ruby', frame: 'hex' });
  assert.deepEqual(plain(P.designRequest({ mode: 'upload', displayName: 'Ada', theme: 'ruby', frame: 'hex' })), { design: 'upload', display_name: 'Ada' });
  assert.throws(() => P.designRequest({ mode: 'theme', displayName: 'Ada', theme: 'neon', frame: 'hex' }), /theme/);
  assert.throws(() => P.designRequest({ mode: 'video', displayName: 'Ada' }), /official design or upload/);

  const claimAuth = { wallet: OWNER };
  assert.deepEqual(plain(P.buildCreateBody({ design: 'upload', display_name: 'Ada' }, claimAuth)), { design: 'upload', display_name: 'Ada', claim_auth: claimAuth });
  assert.throws(() => P.buildCreateBody({ design: 'upload', display_name: 'Ada' }, null), /Sign the claim/);
});

test('normalizeDisplayName mirrors the server rules (1–32 letters, digits, spaces, dots, underscores, hyphens)', () => {
  assert.equal(P.normalizeDisplayName('  Ada   Lovelace '), 'Ada Lovelace');
  assert.equal(P.normalizeDisplayName('名前_01'), '名前_01');
  assert.equal(P.normalizeDisplayName('Zoe\u0308'), 'Zo\u00eb', 'NFC');
  assert.equal(P.normalizeDisplayName('x'.repeat(32)), 'x'.repeat(32));
  for (const bad of ['', '   ', 'x'.repeat(33), '___', 'a<b>', 'smile 😀', 'tab\tname', 'zero\u200bwidth']) {
    assert.throws(() => P.normalizeDisplayName(bad), /Display name/, JSON.stringify(bad));
  }
});

const WALLET = 'GCXTRFKVR6M4YCALE2IZABF6BUT22IXECK2GKTOMVCC2C5IIXTXEH5N5';
const order = (over = {}) => ({
  order_id: 'f3a1c2d4-0b5e-4e8f-9a7b-1c2d3e4f5a6b', kind: 'nft', amount: '20', currency: 'PI', received: '0.0000000',
  to_address: WALLET, memo: '4829175530', status: 'awaiting_payment', expires_at: '2026-12-03T06:00:00.000Z', paid_at: null, ...over,
});

test('stroopsOf and formatPi keep exact stroop precision (1 PI = 10^7) and refuse anything but plain decimals', () => {
  assert.equal(P.stroopsOf('20'), 200000000n);
  assert.equal(P.stroopsOf('19.9000000'), 199000000n);
  assert.equal(P.stroopsOf(' 0.0000001 '), 1n);
  for (const bad of ['', '-1', '1e3', '20.12345678', '.5', '20.', '0x10', 'NaN', null]) assert.equal(P.stroopsOf(bad), null, String(bad));
  assert.equal(P.formatPi(0n), '0');
  assert.equal(P.formatPi(199000000n), '19.9');
  assert.equal(P.formatPi(1n), '0.0000001');
  assert.equal(P.formatPi(P.stroopsOf('20') - P.stroopsOf('19.9999999')), '0.0000001', 'no float rounding');
});

test('NFT orders are shown at 20 or 40 PI only, and the Pay step shows the account\'s price', () => {
  assert.equal(P.orderView(order({ amount: '40', pay_amount: '40.0048210' })).amount, '40');
  assert.equal(P.orderView(order({ amount: '30' })), null);
  assert.equal(P.orderView(order({ kind: 'badge', tier: 'blue', amount: '40' })), null, 'badges keep their own price');
  assert.equal(P.statusView({ status: 'none', nft_price: '40' }).nftPrice, '40');
  assert.equal(P.statusView({ status: 'none', nft_price: '35' }).nftPrice, '20', 'unpublished prices fall back');
});

test('orderView maps an order to awaiting, underpaid, confirming or paid, with the amount still due', () => {
  const awaiting = P.orderView(order());
  assert.deepEqual(plain(awaiting), {
    id: 'f3a1c2d4-0b5e-4e8f-9a7b-1c2d3e4f5a6b', kind: 'nft', tier: '', memo: '4829175530', key: 'awaiting', open: true,
    label: 'NFT Identity · one time', amount: '20', received: '0', due: '20', exact: '', tone: 'info', title: 'Awaiting payment',
    text: 'This page checks for it every 10 seconds.', expiresAt: '2026-12-03T06:00:00.000Z',
  });
  const under = P.orderView(order({ received: '19.9000000' }));
  assert.equal(under.key, 'underpaid');
  assert.equal(under.open, true);
  assert.equal(under.title, 'Received 19.9 of 20 PI — send the rest with the same memo');
  assert.equal(under.due, '0.1');
  assert.equal(P.orderView(order({ received: '19.9999999' })).due, '0.0000001');
  assert.equal(P.orderView(order({ received: '20.5' })).key, 'confirming');
  const paid = P.orderView(order({ status: 'paid', received: '20', paid_at: '2026-12-02T07:00:00Z' }));
  assert.equal(paid.key, 'paid');
  assert.equal(paid.title, 'Paid ✓');
  assert.equal(paid.open, false);
  for (const [status, key] of [['issued', 'paid'], ['payment_review', 'review'], ['expired', 'expired'], ['cancelled', 'cancelled'], ['constructor', 'unknown']]) {
    assert.equal(P.orderView(order({ status })).key, key, status);
    assert.equal(P.orderView(order({ status })).open, false, status);
  }
  const blue = P.orderView(order({ kind: 'badge', tier: 'blue', amount: '5' }));
  assert.equal(blue.label, 'Premium (Blue) · 30 days');
  assert.equal(blue.due, '5');
  assert.equal(P.orderView(order({ kind: 'badge', tier: 'gold', amount: '10.0000000' })).label, 'Business (Gold) · 30 days');
});

test('orderView shows the exact amount that replaces the memo, only for a fresh payment, and fails closed on a bad one', () => {
  assert.equal(P.orderView(order({ pay_amount: '20.004821' })).exact, '20.004821');
  assert.equal(P.orderView(order({ pay_amount: '20.0000010' })).exact, '20.000001');
  assert.equal(P.orderView(order({ kind: 'badge', tier: 'blue', amount: '5', pay_amount: '5.009999' })).exact, '5.009999');
  assert.equal(P.orderView(order({ pay_amount: '20.099999' })).exact, '20.099999', 'up to 99,999 exact amounts per price');
  assert.equal(P.orderView(order({ pay_amount: null })).exact, '');
  const under = P.orderView(order({ pay_amount: '20.004821', received: '19' }));
  assert.equal(under.exact, '', 'a top-up needs the memo');
  assert.equal(under.due, '1');
  for (const pay of ['20', '19.999999', '20.1', '20.1000000', '21', 'abc', '', '-20.004821']) {
    assert.equal(P.orderView(order({ pay_amount: pay })), null, String(pay));
  }
});

test('orderView fails closed unless the order pays the published price in PI to A Network\'s wallet with a 10-digit memo', () => {
  for (const over of [
    { to_address: 'G' + 'A'.repeat(55) }, { to_address: undefined }, { currency: 'USD' }, { amount: '2' }, { amount: '20.1' },
    { memo: '0482917553' }, { memo: '48291755' }, { memo: '4829175530a' }, { order_id: '' }, { order_id: '<script>' },
    { kind: 'gift' }, { kind: 'badge', tier: 'red', amount: '5' }, { kind: 'badge', tier: 'gold', amount: '5' }, { received: '-1' },
  ]) {
    assert.equal(P.orderView(order(over)), null, JSON.stringify(over));
  }
  assert.equal(P.orderView(null), null);
});

test('statusView maps every NFT status to a portal view and a step of Sign in → Pay → Create → Done', () => {
  const cases = {
    none: ['none', 'pay'], awaiting_payment: ['awaiting_payment', 'pay'], paid_awaiting_design: ['design', 'create'],
    paid_pending_issuance: ['processing', 'done'], issued: ['issued', 'done'], payment_review: ['review', 'pay'], revoked: ['revoked', ''], surprise: ['unknown', ''],
  };
  for (const [status, [key, step]] of Object.entries(cases)) {
    assert.equal(P.statusView({ status }).key, key, status);
    assert.equal(P.statusView({ nft: { status } }).key, key, 'nft.' + status);
    assert.equal(P.statusView({ status }).step, step, 'step of ' + status);
  }
  for (const raw of [null, {}, { status: 'surprise' }, { status: 'awaiting_payment' }, { status: 'toString' }, { status: 'paid_awaiting_design' }]) {
    assert.equal(P.statusView(raw).canPay, false, JSON.stringify(raw));
  }
  assert.equal(P.statusView({ status: 'none' }).canPay, true);
  assert.equal(P.statusView({ status: 'paid_awaiting_design' }).canDesign, true);
  assert.equal(P.statusView({ status: 'paid_pending_issuance' }).canDesign, false);

  const awaiting = P.statusView({ nft: { status: 'awaiting_payment', identity_id: ID }, open_orders: [order({ received: '19.9' }), order({ memo: 'bad' })], payments_enabled: true });
  assert.equal(awaiting.orders.length, 1, 'an order that fails the checks is dropped');
  assert.equal(awaiting.nftOrder.key, 'underpaid');
  assert.equal(awaiting.poll, 10000);
  assert.equal(awaiting.showBadges, false);
  assert.equal(P.statusView({ status: 'issued' }).poll, 0);
  assert.equal(P.statusView({ status: 'paid_awaiting_design' }).showBadges, true, 'a paid order already counts for badges');
});

test('statusView: paid identity waiting for its block, issued identity and badge display', () => {
  const pending = P.statusView({ status: 'paid_pending_issuance', identity_id: ID, issuance: { activation_height: 44650, next_block_height: 44403, active: false }, verified_sessions: 930 });
  assert.equal(pending.title, 'NFT Identity created ✓');
  assert.equal(pending.message, 'Sealed on the ANET L1 from block 44,650. Next block: 44,403. No further payment is needed.');
  assert.equal(pending.showBadges, true);
  assert.equal(pending.poll, 60000);
  assert.equal(pending.sessions, 930);
  assert.equal(pending.permanentSessions, 1000);
  assert.match(P.statusView({ status: 'paid_pending_issuance', issuance: { activation_height: 44650, next_block_height: 44700, active: true } }).message, /being sealed .* now/);
  assert.match(P.statusView({ status: 'paid_pending_issuance', issuance: null }).message, /sealed on the ANET L1 automatically/);
  const issuedWebp = P.statusView({ status: 'issued', identity_id: ID, image_url: 'https://api.a-network.net/nft-identity/artwork/' + ID + '.webp' });
  assert.equal(issuedWebp.imageUrl, 'https://api.a-network.net/nft-identity/artwork/' + ID + '.webp', 'the image URL is used as the API returns it');
  assert.equal(P.statusView({ status: 'issued', image_url: 'http://evil.example/a.png' }).imageUrl, '', 'only https images');

  const badges = { blue: { active: true, permanent: false, active_until: '2027-01-01T00:00:00Z' }, gold: { active: false, permanent: false, active_until: null } };
  const issued = P.statusView({ status: 'issued', identity_id: ID.toLowerCase(), nft: { block_height: '44651' }, badges });
  assert.equal(issued.identityId, ID);
  assert.equal(issued.blockHeight, 44651);
  assert.equal(issued.badge, 'blue', 'derived from the badges when the server sends no display badge');
  assert.deepEqual(plain(issued.badges.blue), { active: true, permanent: false, activeUntil: '2027-01-01T00:00:00Z' });
  assert.equal(P.statusView({ status: 'issued', badge: 'gold', badges }).badge, 'gold', 'the server display badge wins');
  assert.equal(P.statusView({ status: 'issued', badges: { gold: { permanent: true } } }).badge, 'gold', 'a permanent badge counts as active');
  assert.equal(P.statusView({ status: 'revoked', badge: 'gold' }).badge, 'none');
});

test('badgeOptions: badges need a paid NFT Identity, Gold needs an active Blue badge, permanent badges are not sold again', () => {
  const view = (status, badges = {}, open_orders = []) => P.statusView({ status, badges, open_orders });
  const byTier = (v) => Object.fromEntries(P.badgeOptions(v).map((o) => [o.tier, plain(o)]));

  const none = byTier(view('none'));
  assert.equal(none.blue.canBuy, false);
  assert.equal(none.blue.hint, 'Requires an NFT Identity');

  const fresh = byTier(view('paid_pending_issuance'));
  assert.deepEqual([fresh.blue.canBuy, fresh.blue.action, fresh.blue.price, fresh.blue.label], [true, 'Buy', '5', 'Premium (Blue)']);
  assert.deepEqual([fresh.gold.canBuy, fresh.gold.hint, fresh.gold.price], [false, 'Requires an active Blue badge', '10']);

  const blue = byTier(view('issued', { blue: { active: true, active_until: '2027-01-01T00:00:00Z' } }));
  assert.deepEqual([blue.blue.state, blue.blue.action, blue.blue.activeUntil], ['active', 'Add 30 days', '2027-01-01T00:00:00Z']);
  assert.deepEqual([blue.gold.canBuy, blue.gold.hint, blue.gold.action], [true, '', 'Buy']);

  const permanent = byTier(view('issued', { blue: { active: true, permanent: true }, gold: { permanent: true } }));
  assert.deepEqual([permanent.blue.state, permanent.blue.canBuy, permanent.gold.canBuy], ['permanent', false, false]);

  const pending = byTier(view('issued', {}, [order({ kind: 'badge', tier: 'blue', amount: '5' })]));
  assert.deepEqual([pending.blue.action, pending.blue.canBuy, pending.blue.pending.memo], ['Show payment details', false, '4829175530']);
});

test('buildBadgeCheckoutBody and txidOf send only valid requests', () => {
  const versions = { terms: 'nft-terms-2026-12-19', payment: 'nft-payment-2026-12-19', privacy: 'privacy-2026-12-11', badge: 'badge-2026-12-03' };
  assert.deepEqual(plain(P.buildBadgeCheckoutBody({ tier: 'gold', accept: true, config: null, locale: 'en-PH' })),
    { tier: 'gold', accept: { badge: true, payment: true }, policy_versions: versions, locale: 'en-PH' });
  assert.throws(() => P.buildBadgeCheckoutBody({ tier: 'blue', accept: false }), /Badge Policy/);
  assert.throws(() => P.buildBadgeCheckoutBody({ tier: 'constructor', accept: true }), /Choose a badge/);
  assert.equal(P.txidOf(' ' + 'AB'.repeat(32) + ' '), 'ab'.repeat(32));
  for (const bad of ['', 'ab'.repeat(31), 'zz'.repeat(32), '0x' + 'ab'.repeat(32)]) assert.throws(() => P.txidOf(bad), /64 characters/, bad);
});

test('errorText turns API error codes into short messages', () => {
  const err = (status, error) => Object.assign(new Error(error), { status, body: { error } });
  assert.equal(P.errorText(err(409, 'blue_required')), 'Business (Gold) needs an active Premium (Blue) badge first.');
  assert.equal(P.errorText(err(409, 'nft_required')), 'Badges need an NFT Identity first.');
  assert.match(P.errorText(err(409, 'policy_outdated')), /Reload this page/);
  assert.equal(P.errorText(err(409, 'payments_disabled')), P.CLOSED_MESSAGE);
  assert.match(P.errorText(err(429, 'rate_limited')), /Too many requests/);
  assert.match(P.errorText(new TypeError('Failed to fetch')), /Could not reach A Network/);
});

test('checkDesign accepts only the exact claim of the requested design, bound to the owner, artwork and metadata', async () => {
  assert.equal(await P.identityIdFor(OWNER.toLowerCase()), ID);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Zo\u00eb</text></svg>';
  const request = { design: 'theme', display_name: 'Zo\u00eb', theme: 'pearl', frame: 'circle' };
  const metadata = { standard: 'anet-nft-identity-v1', identity_id: ID, owner: OWNER, name: 'Zo\u00eb', theme: 'pearl', frame: 'circle' };
  const claim = { route: 'nft_identity_claim', identity_id: ID, owner: OWNER, metadata_hash: sha256(sorted(metadata)), artwork_hash: sha256(svg) };
  const response = { design: 'theme', identity_id: ID, owner: OWNER, metadata, metadata_hash: claim.metadata_hash, artwork_hash: claim.artwork_hash, claim_payload: claim, svg };
  const result = P.designResult(response);
  assert.equal(result.imageSrc, 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64'));
  assert.deepEqual(plain(await P.checkDesign(result, { request })), claim);

  const bad = async (resp, expected, pattern) => assert.rejects(P.checkDesign(P.designResult({ ...response, ...resp }), { request, ...expected }), pattern);
  await bad({ design: 'upload' }, {}, /different design/);
  await bad({ claim_payload: { ...claim, extra: 1 } }, {}, /claim from the server is not valid/);
  await bad({ claim_payload: { ...claim, owner: OTHER } }, {}, /does not match the design/);
  await bad({ svg: svg + ' ' }, {}, /artwork does not match its hash/);
  await bad({ metadata: { ...metadata, theme: 'ruby' } }, {}, /metadata does not match its hash/);
  await assert.rejects(P.checkDesign(result, { request: { ...request, frame: 'hex' } }), /metadata does not match your design \(frame\)/);
  assert.throws(() => P.designResult({ svg: '<script>alert(1)</script>' }), /SVG/);

  // Own artwork: the claim must carry the hash of the processed image shown on the page.
  const art = 'c'.repeat(64);
  const upMeta = { standard: 'anet-nft-identity-v1', identity_id: ID, owner: OWNER, name: 'Ada', design: 'custom', image: 'https://api.a-network.net/nft-identity/artwork/' + ID + '.webp' };
  const upClaim = { route: 'nft_identity_claim', identity_id: ID, owner: OWNER, metadata_hash: sha256(sorted(upMeta)), artwork_hash: art };
  const up = P.designResult({ design: 'upload', identity_id: ID, owner: OWNER, metadata: upMeta, metadata_hash: upClaim.metadata_hash, artwork_hash: art, claim_payload: upClaim });
  const upRequest = { design: 'upload', display_name: 'Ada' };
  assert.deepEqual(plain(await P.checkDesign(up, { request: upRequest, uploadHash: art })), upClaim);
  await assert.rejects(P.checkDesign(up, { request: upRequest, uploadHash: 'd'.repeat(64) }), /not the image shown here/);
});

test('checkClaimAuth accepts a claim signed by the account wallet on mainnet for the exact payload only', async () => {
  const payload = { route: 'nft_identity_claim', identity_id: ID, owner: OWNER, metadata_hash: MH, artwork_hash: AH };
  const envelope = signedEnvelope(payload);
  const out = plain(await P.checkClaimAuth(envelope, payload));
  assert.deepEqual(out, envelope);
  assert.deepEqual(plain(await P.checkClaimAuth({ auth: envelope }, payload)), envelope, 'wrapped result');
  const micro = { ...envelope, nonce: String(envelope.nonce), timestamp: envelope.timestamp.replace('Z', '123Z') };
  assert.equal((await P.checkClaimAuth(micro, payload)).nonce, envelope.nonce, 'string nonce and microseconds are read like the server');

  await assert.rejects(P.checkClaimAuth(signedEnvelope(payload, { wallet: OTHER }), payload), /different wallet/);
  await assert.rejects(P.checkClaimAuth(signedEnvelope(payload, { chain_id: 'anet-testnet' }), payload), /different network/);
  await assert.rejects(P.checkClaimAuth(signedEnvelope({ ...payload, artwork_hash: 'c'.repeat(64) }), payload), /does not match your design/);
  await assert.rejects(P.checkClaimAuth({ ...envelope, action_hash: 'd'.repeat(64) }, payload), /integrity/);
  await assert.rejects(P.checkClaimAuth({ ...envelope, signature: 'ab' }, payload), /incomplete/);
});

test('own artwork: type, size and dimensions are checked before upload, and the processed WebP must match its hash', async () => {
  const png = (w, h) => {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b, 0);
    b.write('IHDR', 12, 'ascii');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return new Uint8Array(b);
  };
  assert.deepEqual(plain(P.imageInfo(png(1600, 900))), { mime: 'image/png', width: 1600, height: 900 });
  assert.equal(P.imageInfo(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null, 'GIF is not accepted');

  assert.equal(P.checkUpload({ type: 'image/png', size: 1000 }), null, 'type and size pass before the bytes are read');
  assert.throws(() => P.checkUpload({ type: 'image/gif', size: 1000 }), /PNG, JPEG or WebP/);
  assert.throws(() => P.checkUpload({ type: 'image/png', size: 0 }), /empty/);
  assert.throws(() => P.checkUpload({ type: 'image/png', size: P.MAX_UPLOAD_BYTES + 1 }), /5 MB or smaller/);
  assert.deepEqual(plain(P.checkUpload({ type: 'image/png', size: 1000, info: P.imageInfo(png(512, 300)) })), { mime: 'image/png', width: 512, height: 300 });
  assert.throws(() => P.checkUpload({ type: 'image/png', size: 1000, info: P.imageInfo(png(1200, 255)) }), /at least 256 × 256/);
  assert.throws(() => P.checkUpload({ type: 'image/png', size: 1000, info: P.imageInfo(png(8000, 6000)) }), /40 megapixels/);
  assert.throws(() => P.checkUpload({ type: '', size: 1000, info: null }), /PNG, JPEG or WebP/);
  assert.equal(P.dataUrlOf('image/png', new Uint8Array([1, 2, 3])), 'data:image/png;base64,AQID');
  assert.throws(() => P.dataUrlOf('image/svg+xml', new Uint8Array([1])), /PNG, JPEG or WebP/);

  // A 1200 × 1200 lossless WebP header (VP8L): width-1 and height-1 in 14 bits each.
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0, 'ascii');
  webp.writeUInt32LE(32, 4);
  webp.write('WEBPVP8L', 8, 'ascii');
  webp.writeUInt32LE(20, 16);
  webp[20] = 0x2f;
  webp.writeUInt32LE((1199) | (1199 << 14), 21);
  const image = 'data:image/webp;base64,' + webp.toString('base64');
  const hash = createHash('sha256').update(webp).digest('hex');
  assert.deepEqual(plain(await P.uploadResult({ artwork_hash: hash, image })), { hash, src: image, width: 1200, height: 1200 });
  await assert.rejects(P.uploadResult({ artwork_hash: 'e'.repeat(64), image }), /does not match its hash/);
  await assert.rejects(P.uploadResult({ artwork_hash: hash, image: 'data:image/png;base64,' + webp.toString('base64') }), /not valid/);
});

test('viewer zoom (assets/js/anet-viewer.js) stays between 1× and 6× and never pans the artwork out of view', () => {
  const vctx = { console };
  vctx.window = vctx;
  vm.createContext(vctx);
  vm.runInContext(read('assets/js/anet-viewer.js'), vctx, { filename: 'anet-viewer.js' });
  const V = vctx.AnetViewer;
  const box = { width: 300, height: 300, stageWidth: 400, stageHeight: 600 };
  assert.deepEqual(plain(V.clampView({ scale: 9, x: 5000, y: -5000 }, box)), { scale: V.ZOOM_MAX, x: (300 * V.ZOOM_MAX - 400) / 2, y: -(300 * V.ZOOM_MAX - 600) / 2 });
  assert.deepEqual(plain(V.clampView({ scale: 0.2, x: 40, y: 40 }, box)), { scale: 1, x: 0, y: 0 }, 'at 1× the artwork stays centred');
  const zoomed = V.toggleZoom({ scale: 1, x: 0, y: 0 }, { x: 100, y: 0 }, box);
  assert.equal(zoomed.scale, V.ZOOM_TOGGLE);
  assert.equal(zoomed.x, -150, 'zooms in around the tapped point');
  assert.deepEqual(plain(V.toggleZoom(zoomed, { x: 0, y: 0 }, box)), { scale: 1, x: 0, y: 0 });
  assert.equal(V.zoomTo({ scale: 2, x: 0, y: 0 }, 0.5, { x: 0, y: 0 }, box).scale, 1);
  assert.equal(V.isOpen(), false);
});

test('isPortalSession only accepts a token issued to the portal with the nft scope', () => {
  assert.equal(P.isPortalSession({ clientId: 'anet-nft-portal', scope: 'openid profile wallet nft', accessToken: 't' }), true);
  for (const session of [null, { clientId: 'anet-dex', scope: 'openid profile wallet nft' }, { clientId: 'anet-nft-portal', scope: 'openid profile wallet' }, { clientId: 'anet-nft-portal', scope: 'openid nfts' }]) {
    assert.equal(P.isPortalSession(session), false, JSON.stringify(session));
  }
});

test('lookupQuery and verifyRecord trust only a sealed record that answers the query and derives from its owner', async () => {
  assert.deepEqual(plain(P.lookupQuery(` ${ID.toLowerCase()} `)), { kind: 'id', value: ID, path: '/identity/nft/id/' + ID });
  assert.deepEqual(plain(P.lookupQuery(OWNER.toLowerCase())), { kind: 'owner', value: OWNER, path: '/identity/nft/owner/' + OWNER });
  for (const bad of ['ANID-123', 'ANET123', '../admin', '']) assert.throws(() => P.lookupQuery(bad), /identity id/, bad);

  const record = { identity_id: ID, owner: OWNER, metadata_hash: MH, artwork_hash: AH, standard: 'anet-nft-identity-v1', status: 'sealed', block_height: 120, block_hash: 'c'.repeat(64), sealed_at: '2026-12-02T01:00:00Z' };
  const sealed = await P.verifyRecord(record, P.lookupQuery(ID));
  assert.equal(sealed.sealed, true);
  assert.equal(sealed.derived, true);
  assert.equal(sealed.blockHeight, 120);
  assert.equal(await P.verifyRecord(record, P.lookupQuery(OTHER)), null, 'a record for another wallet is "not found"');
  assert.equal(await P.verifyRecord({ error: 'not found' }, P.lookupQuery(ID)), null);
  assert.equal((await P.verifyRecord({ ...record, status: 'pending' }, P.lookupQuery(ID))).sealed, false);
  const forgedId = 'ANID-' + '0'.repeat(20);
  const forged = await P.verifyRecord({ ...record, identity_id: forgedId }, P.lookupQuery(forgedId));
  assert.equal(forged.derived, false);
  assert.equal(forged.sealed, false, 'an id that is not derived from the owner is never authentic');
});

test('a sealed identity revoked by support (metadata 410) is not shown as authentic; 404 or errors keep the on-chain result', async () => {
  const metadata = { standard: 'anet-nft-identity-v1', identity_id: ID, owner: OWNER, name: 'Ada', theme: 'pearl', frame: 'circle' };
  const body = sorted(metadata);
  const record = await P.verifyRecord({ identity_id: ID, owner: OWNER, metadata_hash: sha256(body), artwork_hash: AH, status: 'sealed', block_height: 4321 }, P.lookupQuery(ID));

  const revoked = await P.metadataCheck(410, null, record);
  assert.equal(revoked.state, 'revoked');
  assert.deepEqual(plain(P.verdictFor(record, revoked)), { tone: 'bad', text: 'Revoked by A Network support — the badge was removed; the Layer 1 record remains for history' });

  const authentic = 'Authentic: sealed on A Network Layer 1 at block #4,321.';
  assert.deepEqual(plain(await P.metadataCheck(200, body, record)), { state: 'ok', matches: true, image: '' });
  assert.deepEqual(plain(await P.metadataCheck(200, body + ' ', record)), { state: 'ok', matches: false, image: '' }, 'served metadata must hash to the sealed value');
  for (const [status, text] of [[404, null], [500, null], [0, null]]) {
    const meta = await P.metadataCheck(status, text, record);
    assert.equal(meta.state, 'unavailable', String(status));
    assert.deepEqual(plain(P.verdictFor(record, meta)), { tone: 'good', text: authentic });
  }
  assert.equal(P.verdictFor({ ...plain(record), status: 'pending', sealed: false }, revoked).tone, 'warn', 'revocation only overrides sealed records');
});

test('appDeepLink only ever links to the A Network app scheme', () => {
  const id = '6f1c1c8e-3a59-4c7e-9a43-6d1f0b0f4e21';
  assert.equal(P.appDeepLink({ id, deep_link: `anetwork://sign?request=${id}` }), `anetwork://sign?request=${id}`);
  assert.equal(P.appDeepLink({ id, deep_link: 'javascript:alert(1)' }), `anetwork://sign?request=${id}`);
  assert.equal(P.appDeepLink({ id: '<x>', deep_link: 'https://evil.example/' }), '');
});

test('identity/index.html: strict CSP without the Pi SDK, unchecked agreements with policy links, Pay and Create disabled', () => {
  const html = read('identity/index.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(html, /minepi|unsafe-eval|<script>/);
  const statements = {
    'nid-accept-terms': ['../nft-identity-terms.html', '../nft-payment-policy.html', 'final and non-refundable once confirmed, except failure to deliver or where the law requires otherwise'],
    'nid-accept-privacy': ['../privacy.html', 'public wallet address, payment records, NFT Identity and badge status'],
    'nid-accept-nft': ['optional, does not replace Pi Network KYC, does not bypass the 1,000-session requirement and does not guarantee financial returns'],
    'nid-accept-badge': ['../badge-policy.html', '../nft-payment-policy.html', 'does not renew automatically'],
    'nid-accept-rights': ['own this artwork or have the right to use it', '../nft-identity-terms.html'],
  };
  for (const [id, parts] of Object.entries(statements)) {
    assert.ok(html.includes(`<input type="checkbox" id="${id}">`), `${id} is unchecked by default`);
    const label = new RegExp(`<label for="${id}">([\\s\\S]*?)</label>`).exec(html);
    assert.ok(label, `${id} label`);
    for (const part of parts) assert.ok(label[1].includes(part), `${id}: ${part}`);
  }
  assert.doesNotMatch(html, /non-refundable after successful/);
  assert.ok(html.includes('Payments are final and non-refundable once confirmed, except failure to deliver or where the law requires otherwise.</p>'));
  for (const id of ['nid-pay-memo-label', 'nid-memo-warn-title', 'nid-memo-warn-text']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('<button type="button" id="nid-pay-start" class="btn btn-block" disabled>'));
  assert.ok(html.includes('<button type="button" id="nid-sign-create" class="btn btn-block" disabled>'));
  assert.ok(html.indexOf('id="nid-start"') < html.indexOf('id="nid-create"'), 'Pay comes before Create');
  assert.match(html, /<input id="nid-file" type="file" accept="image\/png,image\/jpeg,image\/webp"/);
  assert.ok(html.indexOf('assets/js/anet-viewer.js') < html.indexOf('assets/js/identity-portal.js'), 'the shared viewer loads first');
  assert.ok(html.includes('src="../assets/img/pi-wallet-qr.svg"'));
});
