// assets/js/pqc-roadmap.js and security/pqc-status.json — the post-quantum page shows only a manifest that passes its
// checks: known status labels, evidence on every layer, no activation height without an approval, no audit claim
// without a report, and live heads only from the chain the manifest names.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { read, ROOT } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/pqc-roadmap.js'), ctx, { filename: 'pqc-roadmap.js' });
const P = ctx.AnetPqc;
const manifest = () => JSON.parse(read('security/pqc-status.json'));
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the published manifest passes validation and claims nothing that is not live', () => {
  const m = manifest();
  assert.deepEqual(plain(P.validate(m)), []);
  assert.equal(m.summary.post_quantum_live, false);
  assert.equal(m.audit.status, 'not_audited');
  for (const l of m.layers) {
    assert.ok(!['mainnet', 'scheduled', 'audited'].includes(l.pq_status), `${l.id}: ${l.pq_status}`);
    assert.equal(l.activation_height, null, l.id);
    assert.equal(l.audit_status, 'not_audited', l.id);
  }
});

test('validate: unknown labels, unapproved heights, unreported audits and bad links are refused', () => {
  const broken = (edit) => { const m = manifest(); edit(m); return plain(P.validate(m)); };
  assert.match(broken((m) => { m.layers[0].pq_status = 'quantum_safe'; }).join(), /unknown pq_status quantum_safe/);
  assert.match(broken((m) => { m.layers[0].activation_height = 70000; }).join(), /unapproved activation_height/);
  assert.deepEqual(broken((m) => { m.layers[0].activation_height = 70000; m.layers[0].activation_approved_by = 'AIP-9'; }), []);
  assert.match(broken((m) => { m.layers[0].audit_status = 'audited'; }).join(), /audited without a report/);
  assert.match(broken((m) => { m.layers[0].evidence = []; }).join(), /no evidence/);
  assert.match(broken((m) => { m.layers[0].evidence[0].url = 'javascript:alert(1)'; }).join(), /evidence url/);
  assert.match(broken((m) => { m.networks.testnet.genesis_hash = 'abc'; }).join(), /networks.testnet incomplete/);
  assert.match(broken((m) => { delete m.tests; }).join(), /tests missing/);
  assert.deepEqual(plain(P.validate(null)), ['manifest is not an object']);
});

test('validate: a bad testnet position or roadmap item state is refused', () => {
  const broken = (edit) => { const m = manifest(); edit(m); return plain(P.validate(m)).join(); };
  assert.match(broken((m) => { m.layers[0].testnet_activation_position = '110'; }), /testnet_activation_position/);
  assert.match(broken((m) => { m.milestones[0].items[0] = { text: 'x', state: 'finished' }; }), /bad item/);
});

test('pqLive: the live testnet rule shows only with the pinned key and position', () => {
  const net = manifest().networks.testnet;
  const want = net.pq_block_authentication;
  const consensus = { chain_id: net.chain_id, post_quantum: { block_authentication: { required_from_position: want.required_from_position, slh_dsa_public_key: want.slh_dsa_public_key } } };
  const block = { block_height: 120, producer_pq_signature: 'A'.repeat(10475) };
  assert.deepEqual(plain(P.pqLive(consensus, block, net)), { state: 'ok', from: want.required_from_position, height: 120 });
  assert.equal(P.pqLive(consensus, { block_height: 120 }, net).state, 'unsigned');
  assert.equal(P.pqLive(consensus, { ...block, producer_pq_signature: 'A'.repeat(10474) }, net).state, 'unsigned');
  const otherKey = JSON.parse(JSON.stringify(consensus));
  otherKey.post_quantum.block_authentication.slh_dsa_public_key = '00'.repeat(32);
  assert.equal(P.pqLive(otherKey, block, net).state, 'mismatch');
  assert.equal(P.pqLive({ ...consensus, chain_id: 'anet-private-mainnet-1' }, block, net).state, 'mismatch');
  assert.equal(P.pqLive(null, block, net).state, 'unavailable');
});

test('filterLayers: status and area filters combine', () => {
  const layers = [{ pq_status: 'draft', category: 'protocol' }, { pq_status: 'research', category: 'protocol' }, { pq_status: 'draft', category: 'wallet' }];
  assert.equal(P.filterLayers(layers).length, 3);
  assert.equal(P.filterLayers(layers, { status: 'draft' }).length, 2);
  assert.equal(P.filterLayers(layers, { status: 'draft', category: 'protocol' }).length, 1);
  assert.equal(P.filterLayers(layers, { status: 'mainnet' }).length, 0);
});

test('liveHead: a node answering for another chain or genesis is not shown as live', () => {
  const net = manifest().networks.mainnet;
  assert.deepEqual(plain(P.liveHead({ chain_id: net.chain_id, genesis_hash: net.genesis_hash, tip_height: 52432 }, net)), { state: 'ok', tip: 52432 });
  assert.equal(P.liveHead({ chain_id: 'anet-testnet-1', genesis_hash: net.genesis_hash, tip_height: 9 }, net).state, 'mismatch');
  assert.equal(P.liveHead({ chain_id: net.chain_id, genesis_hash: '00'.repeat(32), tip_height: 9 }, net).state, 'mismatch');
  assert.equal(P.liveHead(null, net).state, 'unavailable');
  assert.equal(P.liveHead({ chain_id: net.chain_id, tip_height: 'x' }, net).state, 'unavailable');
});

test('the page has every section anchor and the containers the script fills', () => {
  const html = read('post-quantum-roadmap/index.html');
  for (const id of ['overview', 'threat', 'architecture', 'standards', 'hybrid', 'roadmap', 'readiness', 'evidence', 'migration', 'limitations', 'references', 'faq']) {
    assert.ok(html.includes(`id="${id}"`), id);
    assert.ok(html.includes(`href="#${id}"`), `index link ${id}`);
  }
  for (const id of ['pqc-facts', 'pqc-load', 'pqc-matrix', 'pqc-filter-status', 'pqc-filter-area', 'pqc-timeline', 'pqc-algos', 'pqc-evidence', 'pqc-tests', 'pqc-limits']) assert.ok(html.includes(`id="${id}"`), id);
  for (const s of Object.keys(P.STATUS)) assert.ok(html.includes(`<option value="${s}">`), `status filter ${s}`);
  for (const c of Object.keys(P.CATEGORIES)) assert.ok(html.includes(`<option value="${c}">`), `area filter ${c}`);
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  for (const net of Object.values(manifest().networks)) assert.ok(csp.includes(new URL(net.api).origin), `connect-src ${net.api}`);
});

test('security/pqc-status.json is the exact manifest sealed on Layer 1, and its archive matches', () => {
  const seal = JSON.parse(read('security/pqc-seal.json')).versions[0];
  const live = fs.readFileSync(path.join(ROOT, 'security/pqc-status.json'));
  assert.equal(crypto.createHash('sha256').update(live).digest('hex'), seal.document_sha256, 'changed without a new sealed version');
  assert.equal(JSON.parse(live).manifest_version, seal.manifest_version);
  assert.ok(fs.readFileSync(path.join(ROOT, `security/pqc-status-v${seal.manifest_version}.json`)).equals(live), 'archive differs');
});
