// assets/js/identity-portal.js — NFT Identity portal helpers: checkout gating, status views, the owner
// claim, preview integrity and the Layer 1 authenticity lookup (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console, crypto: globalThis.crypto, TextEncoder, btoa: (s) => Buffer.from(s, 'binary').toString('base64') };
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

test('payGate keeps payment disabled until checkout is open, the claim is signed and all three boxes are ticked', () => {
  const ready = { paymentsOpen: true, claimSigned: true, terms: true, privacy: true, nftAck: true, busy: false };
  assert.equal(P.payGate(ready).enabled, true);
  for (const key of ['claimSigned', 'terms', 'privacy', 'nftAck']) assert.equal(P.payGate({ ...ready, [key]: false }).enabled, false, key);
  assert.equal(P.payGate({ ...ready, busy: true }).enabled, false);
  const closed = P.payGate({ ...ready, paymentsOpen: false });
  assert.equal(closed.enabled, false);
  assert.deepEqual(plain(closed.reasons), ['Checkout is not open yet — no payment can be made.']);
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

test('buildCheckoutBody sends the design, acceptance and policy versions, and refuses incomplete acceptance', () => {
  const versions = { terms: 'nft-terms-2026-12-02', payment: 'nft-payment-2026-12-02', privacy: 'privacy-2026-12-02', badge: 'badge-2026-12-02' };
  const accept = { terms: true, privacy: true, nft_ack: true };
  const claimAuth = { wallet: OWNER };
  const input = { displayName: '  Ada   Lovelace ', theme: 'ember', frame: 'hex', accept, config: { policy_versions: versions }, locale: 'en-US', claimAuth };
  assert.deepEqual(plain(P.buildCheckoutBody(input)), {
    display_name: 'Ada Lovelace', theme: 'ember', frame: 'hex', accept, policy_versions: versions, locale: 'en-US', claim_auth: claimAuth,
  });
  assert.deepEqual(plain(P.buildCheckoutBody({ ...input, config: null }).policy_versions), versions, 'falls back to the published versions');
  assert.throws(() => P.buildCheckoutBody({ ...input, accept: { ...accept, privacy: false } }), /three boxes/);
  assert.throws(() => P.buildCheckoutBody({ ...input, claimAuth: null }), /Sign the claim/);
  assert.throws(() => P.buildCheckoutBody({ ...input, theme: 'neon' }), /theme/);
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

test('statusView maps every server status to one of the portal views; unknown or missing never offers checkout', () => {
  const cases = { none: 'none', awaiting_payment: 'awaiting_payment', paid_pending_issuance: 'processing', issued: 'issued', payment_review: 'review', revoked: 'revoked', surprise: 'unknown' };
  for (const [status, key] of Object.entries(cases)) assert.equal(P.statusView({ status }).key, key, status);
  assert.equal(P.statusView({ status: 'none' }).canCreate, true);
  for (const raw of [null, {}, { status: 'surprise' }, { status: 'awaiting_payment' }]) assert.equal(P.statusView(raw).canCreate, false);

  const invoice = '6f1c1c8e-3a59-4c7e-9a43-6d1f0b0f4e21';
  const expires = '2026-12-02T09:30:00.000Z';
  const awaiting = P.statusView({ status: 'awaiting_payment', identity_id: ID, nft: { status: 'awaiting_payment', identity_id: ID, invoice_id: invoice, block_height: null, expires_at: expires } });
  assert.equal(awaiting.invoiceId, invoice);
  assert.equal(awaiting.expiresAt, expires);
  assert.equal(awaiting.awaitingPayment, true);
  assert.equal(P.statusView({ status: 'paid_pending_issuance' }).poll, true);
});

test('statusView badge and progress: Blue below 1,000 verified sessions, Gold from 1,000, none unless issued', () => {
  const issued = P.statusView({ status: 'issued', identity_id: ID.toLowerCase(), nft: { block_height: '42' }, badge: 'blue', verified_sessions: 999 });
  assert.equal(issued.badge, 'BLUE');
  assert.equal(issued.identityId, ID);
  assert.equal(issued.blockHeight, 42);
  assert.deepEqual(plain(issued.progress), { value: 999, max: 1000, remaining: 1, percent: 99, gold: false });
  assert.equal(P.statusView({ status: 'issued', verified_sessions: 1000 }).badge, 'GOLD');
  assert.equal(P.statusView({ status: 'issued', verified_sessions: 1, badge: 'gold' }).badge, 'GOLD', 'server badge wins');
  const pending = P.statusView({ status: 'paid_pending_issuance', verified_sessions: 2500 });
  assert.equal(pending.badge, 'NONE');
  assert.equal(pending.badgeWhenIssued, 'GOLD');
  assert.deepEqual(plain(pending.progress), { value: 1000, max: 1000, remaining: 0, percent: 100, gold: true });
  assert.equal(P.statusView({ status: 'revoked', verified_sessions: 5000 }).badge, 'NONE');
});

test('buildClaimPayload returns exactly the SPEC §3 claim and rejects malformed server values', async () => {
  assert.equal(await P.identityIdFor(OWNER.toLowerCase()), ID);
  assert.deepEqual(plain(P.buildClaimPayload({ identityId: ID, owner: ` ${OWNER.toLowerCase()} `, metadataHash: MH, artworkHash: AH })),
    { route: 'nft_identity_claim', identity_id: ID, owner: OWNER, metadata_hash: MH, artwork_hash: AH });
  const good = { identityId: ID, owner: OWNER, metadataHash: MH, artworkHash: AH };
  for (const bad of [{ identityId: ID.toLowerCase() }, { identityId: 'ANID-123' }, { metadataHash: MH.toUpperCase() }, { artworkHash: 'b'.repeat(63) }]) {
    assert.throws(() => P.buildClaimPayload({ ...good, ...bad }), /server/, JSON.stringify(bad));
  }
  assert.throws(() => P.buildClaimPayload({ ...good, owner: 'ANET123' }), /ANET wallet/);
});

test('checkClaimAuth accepts a claim signed by the account wallet on mainnet for the exact payload only', async () => {
  const payload = plain(P.buildClaimPayload({ identityId: ID, owner: OWNER, metadataHash: MH, artworkHash: AH }));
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

test('previewFrom renders the SVG only as a data URL and checkPreview refuses hashes or metadata that do not match', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Zo\u00eb</text></svg>';
  const design = { display_name: 'Zo\u00eb', theme: 'ocean', frame: 'circle' };
  const metadata = { standard: 'anet-nft-identity-v1', identity_id: ID, owner: OWNER, name: design.display_name, theme: 'ocean', frame: 'circle' };
  const preview = P.previewFrom({ identity_id: ID, svg, metadata, metadata_hash: sha256(sorted(metadata)), artwork_hash: sha256(svg), verified_sessions: 12 });
  assert.equal(preview.imageSrc, 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64'));
  assert.equal(preview.claimReady, true);
  assert.equal(preview.verifiedSessions, 12);
  const expected = { identityId: ID, owner: OWNER, design };
  await P.checkPreview(preview, expected);
  await assert.rejects(P.checkPreview({ ...preview, artworkHash: sha256(svg + ' ') }, expected), /artwork/);
  await assert.rejects(P.checkPreview({ ...preview, metadataHash: MH }, expected), /metadata does not match its hash/);
  await assert.rejects(P.checkPreview(preview, { ...expected, design: { ...design, theme: 'ember' } }), /theme/);
  assert.throws(() => P.previewFrom({ svg: '<script>alert(1)</script>' }), /SVG/);
});

test('isPiBrowser recognises only the Pi Browser user agent', () => {
  assert.equal(P.isPiBrowser('Mozilla/5.0 (Linux; Android 11; SM-A805N Build/RP1A.200720.012; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/150.0.7871.46 Mobile Safari/537.36 PiBrowser/1.17.1'), true);
  assert.equal(P.isPiBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PiBrowser/1.9.0'), true);
  for (const ua of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'MyPiBrowserClone', '', undefined]) {
    assert.equal(P.isPiBrowser(ua), false, String(ua));
  }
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
  const metadata = { standard: 'anet-nft-identity-v1', identity_id: ID, owner: OWNER, name: 'Ada', theme: 'ocean', frame: 'circle' };
  const body = sorted(metadata);
  const record = await P.verifyRecord({ identity_id: ID, owner: OWNER, metadata_hash: sha256(body), artwork_hash: AH, status: 'sealed', block_height: 4321 }, P.lookupQuery(ID));

  const revoked = await P.metadataCheck(410, null, record);
  assert.equal(revoked.state, 'revoked');
  assert.deepEqual(plain(P.verdictFor(record, revoked)), { tone: 'bad', text: 'Revoked by A Network support — the badge was removed; the Layer 1 record remains for history' });

  const authentic = 'Authentic: sealed on A Network Layer 1 at block #4,321.';
  assert.deepEqual(plain(await P.metadataCheck(200, body, record)), { state: 'ok', matches: true });
  assert.deepEqual(plain(await P.metadataCheck(200, body + ' ', record)), { state: 'ok', matches: false }, 'served metadata must hash to the sealed value');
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

test('identity/index.html shows the three exact agreement statements unchecked, with payment disabled', () => {
  const html = read('identity/index.html');
  const statements = {
    'nid-accept-terms': 'I have read and agree to the NFT Identity Terms and Conditions and Payment Policy. I understand that the one-time 20 PI payment is non-refundable after successful NFT issuance, except where applicable law or the published policy requires otherwise.',
    'nid-accept-privacy': 'I acknowledge the Privacy Policy and understand how my account information, public wallet address, payment records, NFT Identity and profile badge status are processed.',
    'nid-accept-nft': 'I understand that NFT Identity is optional, does not replace Pi Network KYC, does not bypass the 1,000-session requirement and does not guarantee financial returns.',
  };
  for (const [id, text] of Object.entries(statements)) {
    assert.ok(html.includes(`<input type="checkbox" id="${id}">`), `${id} is unchecked by default`);
    assert.ok(html.includes(`<label for="${id}">${text}</label>`), `${id} label`);
  }
  assert.ok(html.includes('<button type="button" id="nid-pay" class="btn" disabled>'));
});
