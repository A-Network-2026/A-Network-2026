// assets/js/nft-gallery.js — the public NFT Identity gallery: search input, item validation, the hero counts
// and the empty states (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/nft-gallery.js'), ctx, { filename: 'nft-gallery.js' });
const G = ctx.AnetNftGallery;
const plain = (value) => JSON.parse(JSON.stringify(value));

const ID = 'ANID-377862F36506B705B7C5';
const OWNER = 'ANET467DB4EEB1513402D5ACA10A3177FD669CAA';
const item = (over = {}) => ({
  identity_id: ID, name: 'Satoshi Nakamoto', owner: OWNER, design: 'theme', theme: 'pearl', frame: 'circle',
  image_url: `https://api.a-network.net/nft-identity/artwork/${ID}.svg`, metadata_url: `https://api.a-network.net/nft-identity/metadata/${ID}`,
  block_height: 44650, issued_at: '2026-12-03T06:00:00.000Z', badge: 'gold', ...over,
});

test('searchQuery sends an identity id or wallet upper-cased, a name as typed, and refuses anything else', () => {
  assert.deepEqual(plain(G.searchQuery('  ')), { q: '' });
  assert.deepEqual(plain(G.searchQuery(` ${ID.toLowerCase()} `)), { q: ID });
  assert.deepEqual(plain(G.searchQuery(OWNER.toLowerCase())), { q: OWNER });
  assert.deepEqual(plain(G.searchQuery(' Satoshi ')), { q: 'Satoshi' });
  assert.deepEqual(plain(G.searchQuery('José_1.0-b')), { q: 'José_1.0-b' });
  for (const bad of ['<script>', '100%', 'a'.repeat(33), 'name\u0000', 'O\'Brien']) {
    assert.equal(G.searchQuery(bad).error, G.SEARCH_HELP, bad);
  }
});

test('itemView shows only artwork served by A Network for that identity, and normalises the rest', () => {
  assert.deepEqual(plain(G.itemView(item())), {
    id: ID, owner: OWNER, image: `https://api.a-network.net/nft-identity/artwork/${ID}.svg`, name: 'Satoshi Nakamoto', badge: 'gold',
    design: 'Pearl design', block: 44650, verifyUrl: `identity/?id=${ID}`, profileUrl: `profile.html?wallet=${OWNER}`,
  });
  assert.equal(G.itemView(item({ design: 'custom', image_url: `https://api.a-network.net/nft-identity/artwork/${ID}.webp` })).design, 'Own artwork');
  assert.equal(G.itemView(item({ theme: 'plaid' })).design, 'Official design');
  assert.equal(G.itemView(item({ badge: 'platinum' })).badge, 'none');
  assert.equal(G.itemView(item({ badge: 'constructor' })).badge, 'none');
  assert.equal(G.itemView(item({ name: '  ' })).name, 'NFT Identity');
  assert.equal(G.itemView(item({ block_height: -1 })).block, null);
  assert.equal(G.itemView(item({ block_height: '44650' })).block, null);
  for (const over of [
    { identity_id: 'ANID-123' }, { identity_id: ID.toLowerCase() }, { owner: 'ANETXYZ' }, { image_url: 'https://evil.example/a.svg' },
    { image_url: `https://api.a-network.net/nft-identity/artwork/ANID-00000000000000000000.svg` }, { image_url: `javascript:alert(1)` },
    { image_url: `https://api.a-network.net/nft-identity/artwork/${ID}.png` },
  ]) {
    assert.equal(G.itemView(item(over)), null, JSON.stringify(over));
  }
  assert.equal(G.itemView(null), null);
});

test('summaryView counts sealed and waiting identities and names the activation block until sealing is active', () => {
  const waiting = G.summaryView({ total: 0, sealed: 0, waiting: 1, issuance: { activation_height: 44650, next_block_height: 44520, active: false } });
  assert.deepEqual(plain(waiting), {
    sealed: 0, waiting: 1, total: 0, startsAt: 44650, nextBlock: 44520, sealedText: '0 sealed', waitingText: '1 waiting to be sealed · from block 44,650',
  });
  const active = G.summaryView({ total: 1200, sealed: 1200, waiting: 2, issuance: { activation_height: 44650, next_block_height: 45001, active: true } });
  assert.deepEqual([active.sealedText, active.waitingText, active.startsAt], ['1,200 sealed', '2 waiting to be sealed', null]);
  assert.deepEqual(plain(G.summaryView({ sealed: -3, waiting: 'x', issuance: null })), {
    sealed: 0, waiting: 0, total: 0, startsAt: null, nextBlock: null, sealedText: '0 sealed', waitingText: '',
  });
});

test('emptyView explains a search without match, identities waiting for Layer 1 and an empty gallery', () => {
  const summary = G.summaryView({ sealed: 0, waiting: 1, issuance: { activation_height: 44650, next_block_height: 44520, active: false } });
  assert.deepEqual(plain(G.emptyView(summary, '')), {
    title: 'No NFT Identities sealed yet',
    text: '1 is waiting to be sealed. Layer 1 starts sealing NFT Identities at block 44,650 (next block: 44,520). Each one appears here as soon as it is sealed.',
  });
  assert.deepEqual(plain(G.emptyView(summary, 'Ada')), { title: 'No match', text: 'No sealed NFT Identity matches “Ada”.' });
  assert.equal(G.emptyView(G.summaryView({ waiting: 3, issuance: { active: true } }), '').text, '3 are waiting to be sealed. Each one appears here as soon as it is sealed.');
  assert.equal(G.emptyView(G.summaryView({}), '').title, 'No NFT Identities yet');
  assert.equal(G.shortId(ID), 'ANID-3778…B7C5');
});

test('nft.html is the gallery: shared design, strict CSP, the shared viewer and no inline script', () => {
  const html = read('nft.html');
  assert.match(html, /<link rel="stylesheet" href="assets\/css\/anet-ui\.css\?v=[^"]+">/);
  assert.match(html, /content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https:\/\/api\.a-network\.net; connect-src https:\/\/api\.a-network\.net;/);
  assert.ok(html.indexOf('assets/js/anet-viewer.js') < html.indexOf('assets/js/nft-gallery.js'));
  assert.doesNotMatch(html, /<script>|<script [^>]*>[^<]/, 'no inline script');
  assert.doesNotMatch(html, /scan\.(js|css)|nft-marketplace/, 'no part of the retired NFT explorer');
  for (const id of ['ng-grid', 'ng-q', 'ng-search-form', 'ng-sealed', 'ng-waiting', 'ng-empty', 'ng-error', 'ng-retry', 'ng-more', 'ng-clear', 'tip-gallery']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
});
