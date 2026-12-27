/*
 * Post-Quantum Security & Migration Roadmap (a-network.net/post-quantum-roadmap/).
 * Everything shown comes from security/pqc-status.json, the same file external submissions use, plus live
 * chain heads read from the public nodes. Nothing is simulated: when a node does not answer, the page says
 * so and shows the manifest's last verified values. Data is written as text, never as HTML.
 * Pure helpers are exported as window.AnetPqc (tests/frontend/pqc-roadmap.test.mjs).
 */
(function (global) {
  'use strict';
  const MANIFEST = '../security/pqc-status.json';
  const NA = 'Not yet available';

  // Deployment status labels (one scale for every layer) and the separate audit scale.
  const STATUS = {
    research: ['Research', 'research'],
    spec: ['Specification approved', 'spec'],
    progress: ['Implementation in progress', 'progress'],
    implemented: ['Implemented', 'implemented'],
    devnet: ['Devnet verified', 'devnet'],
    testnet: ['Public testnet verified', 'testnet'],
    scheduled: ['Scheduled for mainnet', 'scheduled'],
    mainnet: ['Mainnet active', 'mainnet'],
    audited: ['Independently audited', 'audited'],
  };
  const AUDIT = {
    not_audited: ['Not audited', 'none'],
    in_review: ['Review in progress', 'progress'],
    audited: ['Independently audited', 'audited'],
    not_applicable: ['Not applicable', 'research'],
  };
  // Progress of each item inside a roadmap phase.
  const ITEM = { done: 'Done', active: 'In progress', next: 'Not started' };
  const CATEGORIES = { protocol: 'Layer 1 protocol', wallet: 'Wallets and keys', apps: 'Native protocol operations', external: 'External chains', tooling: 'SDKs and nodes' };

  const statusLabel = (id) => (STATUS[id] || [id])[0];
  const auditLabel = (id) => (AUDIT[id] || [id])[0];

  const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?Z)?$/.test(s) && !Number.isNaN(Date.parse(s));
  const isHttps = (s) => typeof s === 'string' && /^https:\/\/[^\s"<>]+$/.test(s);

  // Problems that must stop the page from showing the manifest (and fail the tests).
  function validate(m) {
    const out = [];
    if (!m || typeof m !== 'object') return ['manifest is not an object'];
    if (!isIsoDate(m.verified_at)) out.push('verified_at is not a date');
    for (const k of ['summary', 'release', 'audit', 'tests']) if (!m[k] || typeof m[k] !== 'object') out.push(`${k} missing`);
    for (const k of ['algorithms', 'milestones', 'known_limitations', 'evidence']) if (!Array.isArray(m[k])) out.push(`${k} missing`);
    for (const net of ['mainnet', 'testnet']) {
      const n = m.networks && m.networks[net];
      if (!n || !n.chain_id || !/^[0-9a-f]{64}$/.test(n.genesis_hash || '')) out.push(`networks.${net} incomplete`);
    }
    if (!Array.isArray(m.layers) || !m.layers.length) out.push('no layers');
    for (const l of m.layers || []) {
      const at = `layer ${l.id}`;
      if (!STATUS[l.pq_status]) out.push(`${at}: unknown pq_status ${l.pq_status}`);
      if (!AUDIT[l.audit_status]) out.push(`${at}: unknown audit_status ${l.audit_status}`);
      if (!CATEGORIES[l.category]) out.push(`${at}: unknown category ${l.category}`);
      if (!isIsoDate(l.verified_at)) out.push(`${at}: verified_at missing`);
      if (!Array.isArray(l.evidence) || !l.evidence.length) out.push(`${at}: no evidence`);
      for (const e of l.evidence || []) if (e.url !== null && !isHttps(e.url)) out.push(`${at}: evidence url ${e.url}`);
      // An activation height is published only once an approved amendment sets it.
      if (l.activation_height !== null && !(Number.isSafeInteger(l.activation_height) && l.activation_approved_by)) out.push(`${at}: unapproved activation_height`);
      if (l.audit_status === 'audited' && !(l.audit_report && isHttps(l.audit_report))) out.push(`${at}: audited without a report`);
      if (l.testnet_activation_position !== undefined && !Number.isSafeInteger(l.testnet_activation_position)) out.push(`${at}: testnet_activation_position`);
    }
    for (const p of m.milestones || []) {
      if (!STATUS[p.status]) out.push(`milestone ${p.id}: unknown status ${p.status}`);
      for (const it of p.items || []) if (typeof it !== 'string' && !(it && typeof it.text === 'string' && ITEM[it.state])) out.push(`milestone ${p.id}: bad item`);
    }
    for (const a of m.algorithms || []) if (!STATUS[a.status]) out.push(`algorithm ${a.name}: unknown status ${a.status}`);
    for (const e of m.evidence || []) if (e.url !== null && !isHttps(e.url)) out.push(`evidence ${e.title}: url`);
    return out;
  }

  function filterLayers(layers, { status = 'all', category = 'all' } = {}) {
    return (layers || []).filter((l) => (status === 'all' || l.pq_status === status) && (category === 'all' || l.category === category));
  }

  // A live /sync/head answer counts only if it is for the chain the manifest names.
  function liveHead(head, expected) {
    if (!head || typeof head.chain_id !== 'string' || !Number.isSafeInteger(head.tip_height)) return { state: 'unavailable' };
    if (head.chain_id !== expected.chain_id || head.genesis_hash !== expected.genesis_hash) return { state: 'mismatch', chain_id: head.chain_id };
    return { state: 'ok', tip: head.tip_height };
  }

  // The testnet's live post-quantum rule counts only if it is the rule and key the manifest pins.
  function pqLive(consensus, block, net) {
    const want = net && net.pq_block_authentication;
    const rule = consensus && consensus.post_quantum && consensus.post_quantum.block_authentication;
    if (!want || !rule || !block || !Number.isSafeInteger(block.block_height)) return { state: 'unavailable' };
    if (consensus.chain_id !== net.chain_id || rule.required_from_position !== want.required_from_position || rule.slh_dsa_public_key !== want.slh_dsa_public_key) return { state: 'mismatch' };
    // 7,856 signature bytes are 10,475 unpadded base64url characters.
    const signed = typeof block.producer_pq_signature === 'string' && /^[A-Za-z0-9_-]{10475}$/.test(block.producer_pq_signature);
    return { state: signed ? 'ok' : 'unsigned', from: rule.required_from_position, height: block.block_height };
  }

  function fmtDate(iso) {
    if (!isIsoDate(iso)) return NA;
    const d = new Date(iso);
    const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    return iso.length > 10 ? `${day}, ${d.toISOString().slice(11, 16)} UTC` : day;
  }

  /* ── DOM ── */
  const doc = global.document;
  const $ = (id) => doc && doc.getElementById(id);
  function el(tag, opts = {}, kids = []) {
    const n = doc.createElement(tag);
    if (opts.cls) n.className = opts.cls;
    if (opts.text !== undefined) n.textContent = String(opts.text);
    for (const [k, v] of Object.entries(opts.attrs || {})) n.setAttribute(k, v);
    for (const k of kids) if (k) n.appendChild(k);
    return n;
  }
  const pill = (label, cls) => el('span', { cls: `st ${cls}`, text: label });
  // A table cell that carries its column name, shown as a label when phones stack the table into cards.
  const cell = (label, opts = {}, kids = []) => el('td', { cls: opts.cls, attrs: { 'data-label': label } }, [el('div', { text: opts.text }, kids)]);
  function link(url, text) {
    if (!isHttps(url) && !(typeof url === 'string' && /^\.\.?\//.test(url))) return el('span', { cls: 'pqc-na', text: NA });
    const external = isHttps(url);
    return el('a', { text, attrs: external ? { href: url, target: '_blank', rel: 'noopener noreferrer' } : { href: url } });
  }

  // The fact cards are in the page already (so nothing shifts when the data arrives); only values are filled in.
  function renderFacts(m) {
    const set = (id, text) => { const n = $(id); if (n) n.textContent = text; };
    set('pqc-f-live', m.summary.post_quantum_live ? 'Live' : 'Not live');
    set('pqc-f-live-sub', `Today: ${m.summary.current_algorithms}`);
    set('pqc-f-release', `v${m.release.version}`);
    set('pqc-f-release-sub', `Commit ${m.release.commit.slice(0, 12)}`);
    set('pqc-live-mainnet', m.networks.mainnet.chain_id);
    set('pqc-live-testnet', m.networks.testnet.chain_id);
    set('pqc-f-target', m.summary.target_algorithms);
    set('pqc-f-verified', fmtDate(m.verified_at));
    set('pqc-f-audit', m.audit.summary);
    const pq = m.networks.testnet.pq_block_authentication;
    set('pqc-tn-pq', pq ? `Active from position ${pq.required_from_position.toLocaleString('en-US')}` : 'Not active');
  }

  function showPq(result, m) {
    const sub = $('pqc-tn-pq-sub');
    if (!sub) return;
    if (result.state === 'ok') sub.textContent = `Block ${result.height.toLocaleString('en-US')} carries its 7,856-byte SLH-DSA signature (live)`;
    else if (result.state === 'unsigned') sub.textContent = `Block ${result.height.toLocaleString('en-US')} has no SLH-DSA signature (live)`;
    else if (result.state === 'mismatch') sub.textContent = 'Node reports another rule or key: not shown';
    else sub.textContent = `Node unavailable; last verified ${fmtDate(m.verified_at)}`;
  }

  function showLive(net, result, m) {
    const value = $(`pqc-live-${net}`);
    const sub = value && value.parentNode.querySelector('.row-sub');
    if (!sub) return;
    if (result.state === 'ok') sub.textContent = `Tip: block ${result.tip.toLocaleString('en-US')} (live)`;
    else if (result.state === 'mismatch') sub.textContent = `Node answered for ${result.chain_id}, not this chain: not shown`;
    else sub.textContent = `Node unavailable; last verified ${fmtDate(m.verified_at)}`;
  }

  async function getJson(url) {
    try {
      const r = await global.fetch(url, { cache: 'no-store' });
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }

  async function loadLive(m) {
    for (const net of ['mainnet', 'testnet']) {
      const n = m.networks[net];
      const live = liveHead(await getJson(`${n.api}/sync/head`), n);
      showLive(net, live, m);
      if (net !== 'testnet' || !n.pq_block_authentication) continue;
      const tip = live.state === 'ok' ? live.tip : null;
      const [consensus, blocks] = tip === null ? [null, null] : await Promise.all([getJson(`${n.api}/network/consensus`), getJson(`${n.api}/blocks?from=${tip}&to=${tip}&position=true`)]);
      showPq(pqLive(consensus, Array.isArray(blocks) ? blocks[0] : null, n), m);
    }
  }

  function renderMatrix(m) {
    const body = $('pqc-matrix');
    if (!body) return;
    const status = ($('pqc-filter-status') || {}).value || 'all';
    const category = ($('pqc-filter-area') || {}).value || 'all';
    const rows = filterLayers(m.layers, { status, category });
    body.replaceChildren(...rows.map((l) => el('tr', {}, [
      el('th', { attrs: { scope: 'row' } }, [el('span', { text: l.name }), el('small', { text: CATEGORIES[l.category] })]),
      cell('Today', {}, [el('span', { text: l.current }), el('small', { text: l.current_status_note || '' })]),
      cell('Target', { text: l.target }),
      cell('Status', {}, [
        el('div', { cls: 'pqc-pills' }, [pill(statusLabel(l.pq_status), STATUS[l.pq_status][1]), pill(auditLabel(l.audit_status), AUDIT[l.audit_status][1])]),
        el('small', { text: `Mainnet activation: ${l.activation_height === null ? 'not set' : l.activation_height.toLocaleString('en-US')}${Number.isSafeInteger(l.testnet_activation_position) ? ` · Testnet: from position ${l.testnet_activation_position.toLocaleString('en-US')}` : ''}` }),
      ]),
      cell('Evidence', {}, [
        el('span', {}, l.evidence.map((e, i) => el('span', {}, [i ? doc.createTextNode(' · ') : null, e.url === null ? el('span', { cls: 'pqc-na', text: `${e.title}: ${NA}` }) : link(e.url, e.title)]))),
        el('small', { text: `Verified ${fmtDate(l.verified_at)}` }),
      ]),
    ])));
    const out = $('pqc-filter-count');
    if (out) out.textContent = `${rows.length} of ${m.layers.length} layers`;
  }

  function renderTimeline(m) {
    const list = $('pqc-timeline');
    if (!list) return;
    list.replaceChildren(...m.milestones.map((p, i) => {
      const bodyId = `pqc-phase-${p.id}`;
      const btn = el('button', { cls: 'pqc-phase', attrs: { type: 'button', 'aria-expanded': i === 0 ? 'true' : 'false', 'aria-controls': bodyId } }, [
        el('span', { cls: 'num', text: `Phase ${p.phase}` }),
        el('span', { cls: 'title', text: p.title }),
        pill(statusLabel(p.status), STATUS[p.status][1]),
        el('span', { cls: 'when', text: p.target }),
      ]);
      const body = el('div', { cls: 'pqc-phase-body', attrs: { id: bodyId } }, [
        el('ul', { cls: 'pqc-items' }, p.items.map((t) => (typeof t === 'string' ? el('li', { text: t }) : el('li', { cls: t.state }, [el('span', { cls: 'sr', text: `${ITEM[t.state]}: ` }), doc.createTextNode(t.text), el('span', { cls: 'st-item', text: ITEM[t.state], attrs: { 'aria-hidden': 'true' } })])))),
        p.note ? el('p', { cls: p.at_risk ? 'notice' : 'muted', text: p.note }) : null,
      ]);
      body.hidden = i !== 0;
      btn.addEventListener('click', () => {
        const open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(open));
        body.hidden = !open;
      });
      return el('li', {}, [btn, body]);
    }));
  }

  function renderAlgorithms(m) {
    const body = $('pqc-algos');
    if (!body) return;
    const value = (v, unit) => (v === null || v === undefined ? el('span', { cls: 'pqc-na', text: 'Not applicable' }) : el('span', { text: `${Number(v).toLocaleString('en-US')} ${unit}` }));
    body.replaceChildren(...m.algorithms.map((a) => el('tr', {}, [
      el('th', { attrs: { scope: 'row' } }, [el('span', { text: a.name }), el('small', { text: a.standard })]),
      cell('Use', { text: a.use }),
      cell('Public key', { cls: 'num' }, [value(a.public_key_bytes, 'B')]),
      cell('Signature or ciphertext', { cls: 'num' }, [value(a.signature_or_ciphertext_bytes, 'B')]),
      cell('Verify', {}, [value(a.verify_median_us, 'µs')]),
      cell('Status', {}, [pill(statusLabel(a.status), STATUS[a.status][1]), a.status_note ? el('small', { text: a.status_note }) : null]),
    ])));
  }

  function renderEvidence(m) {
    const list = $('pqc-evidence');
    if (!list) return;
    list.replaceChildren(...m.evidence.map((e) => {
      const main = el('span', { cls: 'row-main' }, [el('span', { text: e.title }), el('span', { cls: 'row-sub', text: e.url === null ? `${e.detail} · ${NA}` : e.detail })]);
      if (e.url === null) return el('li', { cls: 'na' }, [main]);
      const a = link(e.url, '');
      a.textContent = '';
      a.appendChild(main);
      a.appendChild(el('span', { cls: 'chev', text: '›', attrs: { 'aria-hidden': 'true' } }));
      return el('li', {}, [a]);
    }));
  }

  function renderTests(m) {
    const list = $('pqc-tests');
    if (!list) return;
    const t = m.tests;
    const n = (x) => Number(x).toLocaleString('en-US');
    const row = (label, value, sub) => el('li', {}, [el('span', { cls: 'row-main' }, [el('span', { text: label }), sub ? el('span', { cls: 'row-sub', text: sub }) : null]), el('span', { cls: 'row-value', text: value })]);
    list.replaceChildren(
      row('Post-quantum self-checks', `${n(t.self_checks.passed)} passed, ${n(t.self_checks.failed)} failed`, `Run ${fmtDate(t.run_at)}`),
      row('NIST known-answer suites', `${n(t.upstream_known_answer_suites.passed)} passed, ${n(t.upstream_known_answer_suites.failed)} failed`, t.upstream_known_answer_suites.note),
      row('Dependency audit (cargo audit)', `${n(t.cargo_audit.node_vulnerabilities + t.cargo_audit.pq_bench_vulnerabilities)} vulnerabilities`, `${n(t.cargo_audit.node_warnings)} warnings in ANET Core, ${n(t.cargo_audit.pq_bench_warnings)} in the benchmark`),
      row('Chain integrity', `${n(t.chain_integrity.failures)} failures`, `${n(t.chain_integrity.v4_block_hashes_recomputed)} block hashes and ${n(t.chain_integrity.producer_signatures_verified)} producer signatures re-verified; ${t.chain_integrity.source}`),
    );
    const nl = t.node_level_pq_tests;
    if (nl && typeof nl === 'object') {
      list.append(
        row(`ANET Core ${nl.anet_core_version} tests`, `${n(nl.anet_core_tests.passed)} passed, ${n(nl.anet_core_tests.failed)} failed`, `Including ${n(nl.pq_unit_tests)} post-quantum tests; run ${fmtDate(nl.run_at)}`),
        row('Public testnet, hybrid blocks', `${n(nl.testnet.blocks_verified)} blocks re-verified`, `From position ${n(nl.testnet.activation_position)}; ${n(nl.testnet.independent_fips205_blocks_verified)} blocks also checked by an independent FIPS 205 verifier; ${nl.testnet.downgrade_and_tamper_refused ? 'removed or changed signatures refused' : 'tampering not tested'}`),
        row('Mainnet history with the new release', `${n(nl.mainnet_replay.blocks_verified)} blocks, ${nl.mainnet_replay.result}`, `Every mainnet block to height ${n(nl.mainnet_replay.tip_height)} re-verified unchanged`),
      );
    } else list.append(row('Node-level post-quantum tests', NA, String(nl || '')));
  }

  function renderTransport(m) {
    const list = $('pqc-transport');
    const t = m.transport;
    if (!list || !t) return;
    list.replaceChildren(...t.endpoints.map((e) => el('li', {}, [el('span', { cls: 'row-main' }, [el('span', { text: e.host }), el('span', { cls: 'row-sub', text: e.edge })]), el('span', { cls: 'row-value', text: e.group })])));
    const note = $('pqc-transport-note');
    if (note) note.textContent = `Verified ${fmtDate(t.verified_at)} with ${t.method}. ${t.provided_by}.`;
  }

  function renderLimits(m) {
    const list = $('pqc-limits');
    if (list) list.replaceChildren(...m.known_limitations.map((t) => el('li', { text: t })));
  }

  async function start() {
    const note = $('pqc-load');
    let m = null;
    try {
      const r = await global.fetch(MANIFEST, { cache: 'no-store' });
      m = r.ok ? await r.json() : null;
    } catch (_) { m = null; }
    const problems = m ? validate(m) : ['not loaded'];
    if (problems.length) {
      if (note) { note.textContent = 'The verified status file could not be loaded or failed its checks, so no status is shown. Read it directly on GitHub.'; note.hidden = false; }
      const box = $('pqc-facts');
      if (box) box.hidden = true;
      return;
    }
    renderFacts(m);
    renderMatrix(m);
    renderTimeline(m);
    renderAlgorithms(m);
    renderEvidence(m);
    renderTests(m);
    renderTransport(m);
    renderLimits(m);
    for (const id of ['pqc-filter-status', 'pqc-filter-area']) { const s = $(id); if (s) s.addEventListener('change', () => renderMatrix(m)); }
    loadLive(m);
  }

  global.AnetPqc = { STATUS, AUDIT, ITEM, CATEGORIES, validate, filterLayers, liveHead, pqLive, fmtDate, statusLabel, auditLabel };
  if (doc && $('pqc-facts')) start();
})(this);
