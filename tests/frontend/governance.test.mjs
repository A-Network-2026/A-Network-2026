// assets/js/governance.js — the governance page's pure helpers: the state chip, quorum progress, the final
// split and the proposal paragraphs (no DOM, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/governance.js'), ctx, { filename: 'governance.js' });
const G = ctx.AnetGovernance;
const plain = (value) => JSON.parse(JSON.stringify(value));

const DAY = 86400000;
const OPENS = Date.parse('2026-12-14T12:00:00Z');
const CLOSES = Date.parse('2027-01-04T12:00:00Z');
const status = (extra = {}) => ({
  governanceEnabled: true, proposalId: 1, status: 'active',
  startDate: '2026-12-14T12:00:00.000Z', endDate: '2027-01-04T12:00:00.000Z', ...extra,
});

test('phase: off, upcoming, open with days left, counting, and each closed outcome', () => {
  assert.equal(G.phase({ governanceEnabled: false }, OPENS).key, 'off');
  assert.equal(G.phase(null, OPENS).key, 'off');
  assert.deepEqual(plain(G.phase(status(), OPENS - DAY)), { key: 'upcoming', label: 'Opens Dec 14, 2026', cls: 'plain' });
  assert.deepEqual(plain(G.phase(status(), OPENS)), { key: 'open', label: 'Open · 21 days left', cls: 'good live' });
  assert.equal(G.phase(status(), CLOSES - 3600000).label, 'Open · 1 day left');
  assert.equal(G.phase(status(), CLOSES).key, 'counting', 'past the deadline but not finalized yet');
  assert.deepEqual(plain(G.phase(status({ status: 'closed', outcome: 'approved' }), CLOSES)), { key: 'closed', label: 'Approved', cls: 'good' });
  assert.equal(G.phase(status({ status: 'closed', outcome: 'rejected' }), CLOSES).label, 'Not approved');
  assert.equal(G.phase(status({ status: 'closed', outcome: 'no_quorum' }), CLOSES).label, 'Not approved: too few ballots');
});

test('quorumView: ballots against the quorum, capped at 100%', () => {
  assert.deepEqual(plain(G.quorumView({ totalVotes: 1234, quorum: 5000 })),
    { total: 1234, quorum: 5000, reached: false, percent: 24, text: '1,234 of 5,000 ballots needed' });
  const over = G.quorumView({ totalVotes: 7000, quorum: 5000 });
  assert.equal(over.percent, 100);
  assert.equal(over.reached, true);
  assert.equal(G.quorumView({}).percent, 0);
});

test('finalView: the split, rounded to one decimal, and whether YES reached 2/3', () => {
  assert.deepEqual(plain(G.finalView({ yes: 4000, no: 2000 })),
    { yes: 4000, no: 2000, total: 6000, yesPct: 66.7, noPct: 33.3, twoThirds: true });
  assert.equal(G.finalView({ yes: 3999, no: 2001 }).twoThirds, false);
  assert.deepEqual(plain(G.finalView({})), { yes: 0, no: 0, total: 0, yesPct: 0, noPct: 0, twoThirds: false });
});

test('paragraphs splits the proposal text on blank lines and drops empty parts', () => {
  assert.deepEqual(plain(G.paragraphs('Rules:\n\n• One\n\n\n• Two\n\n')), ['Rules:', '• One', '• Two']);
  assert.deepEqual(plain(G.paragraphs(null)), []);
});

test('the page signs in as the governance client and never builds HTML from API data', () => {
  assert.equal(G.CLIENT_ID, 'anet-governance');
  const src = read('assets/js/governance.js');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
  const page = read('governance/index.html');
  assert.match(page, /connect-src 'self' https:\/\/api\.a-network\.net;/);
});
