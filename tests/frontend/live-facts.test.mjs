// assets/js/live-facts.js — the homepage and investor overview show only what the public APIs answer: the P2P
// countdown follows the chain, and a figure that cannot be read says "Unavailable" instead of a guess.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/live-facts.js'), ctx, { filename: 'live-facts.js' });
const { facts, load } = ctx.AnetLiveFacts;

const supply = (height) => ({
  anet: { height, total: '350.73032954', max: 21000000, circulating: '251.89020715', inputs: { locked_ants: '9884012239', burned_ants: '0' }, read_at: '2027-01-02T08:01:49.672Z' },
  wanet: { total: '20999821.608', circulating: '2856755.378' },
});
const market = (trading) => ({ offers: [], trading: { open: false, suspended: false, activation_height: 60000, ...trading } });

test('the P2P figure counts down to the activation block, then follows the market', () => {
  const before = facts(supply(54866), market());
  assert.equal(before.p2p, '5,134');
  assert.equal(before['p2p-sub'], 'blocks until block 60,000');
  assert.equal(facts(supply(60000), market()).p2p, 'Opening', 'at the block, before the market reports open');
  assert.equal(facts(supply(60003), market({ open: true })).p2p, 'Open');
  assert.equal(facts(supply(60100), market({ suspended: true })).p2p, 'Paused');
});

test('figures are formatted from the answer, never invented', () => {
  const f = facts(supply(54866), market());
  assert.equal(f.height, '54,866');
  assert.equal(f.issued, '350.73');
  assert.equal(f.locked, '98.84');
  assert.equal(f.wanetCirculating, '2,856,755');
  const none = facts(null, null);
  assert.equal(Object.values(none).filter((v) => v !== null).length, 0, 'no API answer, no figure');
});

test('unreadable figures show "Unavailable" on the page', async () => {
  const nodes = ['height', 'p2p', 'read-at'].map((key) => ({
    key, textContent: '…', classes: new Set(),
    getAttribute() { return this.key; },
    classList: { toggle(name, on) { on ? this.owner.classes.add(name) : this.owner.classes.delete(name); } },
  }));
  for (const n of nodes) n.classList.owner = n;
  ctx.fetch = async () => ({ ok: false, json: async () => ({}) });
  await load({ querySelectorAll: () => nodes });
  assert.deepEqual(nodes.map((n) => n.textContent), ['Unavailable', 'Unavailable', 'Live figures unavailable right now']);
  assert.ok(nodes[0].classes.has('is-unavailable'));
});
