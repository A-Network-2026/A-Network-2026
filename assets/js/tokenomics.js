/*
 * Tokenomics page (a-network.net/tokenomics/): the live native ANET (L1) supply, wANET (BNB Chain) and the
 * emission schedule, read in the visitor's browser. Native supply, best source first: a public ANET Core
 * follower's GET /supply (0.10.0), its GET /node/status ledger (0.9.0: no burns or locked coins), then the
 * explorer's GET /stats/investor (outstanding only; also the session metrics). wANET: public BNB Chain nodes.
 * A figure a source does not provide shows "Data unavailable"; nothing is estimated. Amounts are exact BigInt
 * ANTS (1 ANET = 100,000,000 ANTS) or wei. Pure functions: AnetTokenomics (tests/frontend/tokenomics.test.mjs).
 */
(function (root) {
  'use strict';

  const L1 = 'https://explorer.a-network.net';
  const FOLLOWERS = ['https://anet-private-mainnet.onrender.com', 'https://anet-i5.tailaadc35.ts.net'];
  const CHAIN_ID = 'anet-private-mainnet-1';
  const ANTS_PER_ANET = 100000000n;
  const MAX_SUPPLY_ANTS = 21000000n * ANTS_PER_ANET;
  // Whitepaper 5.10, issuance checkpoint (block position 4,777, 28 June 2026): native ANET that entered Layer 1
  // before it without an activation receipt. Fixed history, itemized on the page; /supply reports it live.
  const LEGACY_ISSUANCE_ANTS = 25189021715n;
  // Mirror of anet-chain src/activation.rs (also published at GET /network/consensus → issuance).
  const SCHEDULE = { launchSessions: 500000n, launchReward: 4882812n, baseReward: 262144n, interval: 4000000000n, maxStage: 19n };

  const BSC_RPC = ['https://bsc-dataseed.bnbchain.org', 'https://bsc-dataseed1.binance.org', 'https://bsc-rpc.publicnode.com'];
  const TOKEN = '0x791055A7d52AA392eaE8De04250497f33807E46A';
  const VAULT = '0x31438362a7667ce5559500023D025c7c14168B49';
  const PAIR = '0xB90071e377A31A6EA2cFDeBE19a4d5226c420b6B'; // PancakeSwap v2 ANET/WBNB, the pool the DEX and wANET pages use
  const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
  const WEI = 10n ** 18n;
  const SEL = { totalSupply: '0x18160ddd', decimals: '0x313ce567', owner: '0x8da5cb5b', balanceOf: '0x70a08231' };

  // Mutually exclusive, they add up to the maximum supply.
  const CATEGORIES = [
    { key: 'remaining', label: 'Remaining unissued', color: '#7b8599' },
    { key: 'locked', label: 'Issued & locked (vesting)', color: '#b54708' },
    { key: 'spendable', label: 'Issued & unlocked', color: '#067647' },
    { key: 'burned', label: 'Burned', color: '#b42318' },
  ];
  const HOLDINGS = [
    { key: 'vault', label: 'Bridge vault', color: '#1d4ed8' },
    { key: 'pool', label: 'Liquidity pool', color: '#0e7490' },
    { key: 'external', label: 'Outside vault and pool', color: '#7c3aed' },
  ];

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  /** A non-negative integer (JSON number or decimal string) as BigInt, else null. */
  function big(v) {
    if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? BigInt(v) : null;
    return typeof v === 'string' && /^\d{1,30}$/.test(v) ? BigInt(v) : null;
  }
  /** An eth_call / eth_blockNumber answer ('0x…') as BigInt, else null. */
  const hexBig = (h) => (typeof h === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(h) ? BigInt(h) : null);
  const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  /** Exact decimal text of an integer amount, at most `shown` decimals (truncated): units(25189021715n, 8) → '251.89021715'. */
  function units(value, decimals, shown = decimals) {
    const scale = 10n ** BigInt(decimals);
    const fraction = (value % scale).toString().padStart(decimals, '0').slice(0, shown).replace(/0+$/, '');
    return group((value / scale).toString()) + (fraction ? '.' + fraction : '');
  }

  /** Share of `part` in `whole`, rounded to four decimals, never shown as 0% or 100% unless it is exactly that. */
  function pct(part, whole) {
    if (part == null || whole == null || whole <= 0n) return '';
    if (part === 0n) return '0%';
    if (part === whole) return '100%';
    const tenThousandths = (part * 2000000n + whole) / (2n * whole);
    if (tenThousandths === 0n) return '<0.0001%';
    if (tenThousandths >= 1000000n) return '>99.9999%';
    return units(tenThousandths, 4) + '%';
  }

  /** Halving stage after `sessions` verified network sessions (activation.rs halving_stage). */
  function stageOf(sessions) {
    if (sessions < SCHEDULE.launchSessions) return 0n;
    const stage = (sessions - SCHEDULE.launchSessions) / SCHEDULE.interval;
    return stage > SCHEDULE.maxStage ? SCHEDULE.maxStage : stage;
  }

  /** Reward in ANTS of the next session after `sessions` (activation.rs session_reward_ants). */
  const rewardAt = (sessions) => (sessions < SCHEDULE.launchSessions ? SCHEDULE.launchReward : SCHEDULE.baseReward >> stageOf(sessions));

  /** The launch tranche, then stages 0..19: session range, reward, issuance capacity of the stage and cumulative. */
  function emissionTable() {
    let cumulative = SCHEDULE.launchSessions * SCHEDULE.launchReward;
    const rows = [{ stage: 'launch', from: 0n, to: SCHEDULE.launchSessions, reward: SCHEDULE.launchReward, issued: cumulative, cumulative }];
    for (let stage = 0n; stage <= SCHEDULE.maxStage; stage++) {
      const from = SCHEDULE.launchSessions + stage * SCHEDULE.interval;
      const reward = SCHEDULE.baseReward >> stage;
      const issued = reward * SCHEDULE.interval;
      cumulative += issued;
      rows.push({ stage: Number(stage), from, to: stage === SCHEDULE.maxStage ? null : from + SCHEDULE.interval, reward, issued, cumulative });
    }
    return rows;
  }

  /** Answers each source must give before it is used. */
  const usable = {
    supply: (j) => isObj(j) && j.chain_id === CHAIN_ID,
    status: (j) => isObj(j) && isObj(j.head) && j.head.chain_id === CHAIN_ID && isObj(j.ledger),
    investor: (j) => isObj(j) && j.chain_id === CHAIN_ID,
  };

  /** All four checks of the supply accounting, or null when a figure is missing. */
  function reconciles(r) {
    const keys = ['max', 'activation', 'legacy', 'burned', 'outstanding', 'locked', 'spendable', 'remaining'];
    if (keys.some((k) => r[k] == null)) return null;
    return r.max === MAX_SUPPLY_ANTS
      && r.remaining === r.max - r.activation - r.legacy
      && r.outstanding === r.legacy + r.activation - r.burned
      && r.outstanding === r.locked + r.spendable;
  }

  /**
   * The native supply from the best usable source: `supply` (GET /supply), `status` (GET /node/status) or
   * `investor` (GET /stats/investor, also the session metrics). Rows a source does not give stay null
   * ("Data unavailable"); the maximum and the legacy-era issuance are fixed facts. `categories` is set only
   * when every figure is present and the accounting reconciles.
   */
  function supplyModel({ supply, status, investor } = {}) {
    const inv = usable.investor(investor) ? investor : null;
    const sup = usable.supply(supply) ? supply : null;
    const led = !sup && usable.status(status) ? status.ledger : null;
    const rows = { max: MAX_SUPPLY_ANTS, issued: null, activation: null, legacy: LEGACY_ISSUANCE_ANTS, burned: null, outstanding: null, locked: null, spendable: null, remaining: null };
    const model = { source: null, label: '', height: null, time: null, rows, check: null, categories: null };
    if (sup) {
      Object.assign(rows, {
        max: big(sup.max_supply_ants), activation: big(sup.activation_issued_ants), legacy: big(sup.legacy_issuance_ants), burned: big(sup.burned_ants),
        outstanding: big(sup.outstanding_ants), locked: big(sup.locked_ants), spendable: big(sup.spendable_ants), remaining: big(sup.remaining_ants),
      });
      rows.issued = big(sup.issued_ants);
      if (rows.issued == null && rows.activation != null && rows.legacy != null) rows.issued = rows.activation + rows.legacy;
      model.source = 'supply';
      model.label = typeof sup.source === 'string' ? sup.source.slice(0, 80) : '';
      model.height = big(sup.height);
      model.time = sup.block_time == null ? null : sup.block_time;
      model.check = reconciles(rows);
      if (model.check != null && sup.reconciles === false) model.check = false;
      if (model.check) model.categories = CATEGORIES.map((c) => ({ ...c, value: rows[c.key] }));
    } else if (led) {
      // ANET Core 0.9.0 reports no burns and no locked coins: those rows stay unavailable.
      Object.assign(rows, { max: big(led.max_supply_ants), activation: big(led.activation_credited_ants), legacy: big(led.legacy_issuance_ants), outstanding: big(led.native_supply_ants) });
      if (rows.activation != null && rows.legacy != null) rows.issued = rows.activation + rows.legacy;
      if (rows.issued != null && rows.max != null && rows.max >= rows.issued) rows.remaining = rows.max - rows.issued;
      model.source = 'status';
      model.label = typeof status.version === 'string' ? `ANET Core ${status.version.slice(0, 20)} follower` : 'ANET Core follower';
      model.height = big(status.head.tip_height);
      model.time = led.tip_time || status.last_sync_at || null;
    } else if (inv) {
      rows.outstanding = big(inv.native_supply_ants);
      model.source = 'investor';
      model.height = big(inv.latest_block_height);
    }
    const m = inv && isObj(inv.metrics) ? inv.metrics : {};
    const sessions = big(m.total_sessions);
    const toHalving = big(m.remaining_sessions_to_halving);
    model.metrics = {
      stage: big(m.halving_stage),
      maxStage: big(m.max_halving_stage),
      sessions,
      reward: big(m.current_reward_per_session_ants),
      nextReward: big(m.next_reward_per_session_ants),
      toHalving,
      nextThreshold: sessions != null && toHalving != null ? sessions + toHalving : null,
      pending: big(m.total_accumulated_ants),
    };
    return model;
  }

  const BURN_KINDS = {
    export: 'Export to wANET (BNB Chain)',
    activation_clawback: 'Activation clawback',
    native_burn: 'Native burn',
    seat_burn: 'Bootstrap seat burned',
    seat_move: 'Bootstrap seat moved (not burned)',
  };
  const wallet = (v) => (typeof v === 'string' && /^ANET[0-9A-F]{36}$/.test(v) ? v : null);

  /** GET /burns (ANET Core 0.11.0): the sealed burn records a follower verified, newest first; null if unusable. */
  function burnsModel(j) {
    if (!isObj(j) || j.chain_id !== CHAIN_ID || !Array.isArray(j.records)) return null;
    const records = [];
    for (const r of j.records) {
      const height = isObj(r) ? big(r.height) : null;
      const ants = isObj(r) ? big(r.ants) : null;
      if (height == null || ants == null || !Object.prototype.hasOwnProperty.call(BURN_KINDS, r.kind)) continue;
      records.push({ height, kind: r.kind, label: BURN_KINDS[r.kind], wallet: wallet(r.wallet_or_seat), to: wallet(r.to), ants, burned: r.kind !== 'seat_move' });
    }
    return { count: big(j.count), burned: big(j.burned_ants_total), moved: big(j.moved_ants_total), records };
  }

  /** wANET (BNB Chain) from the answers to [blockNumber, totalSupply, decimals, owner, balanceOf(vault), balanceOf(pool), WBNB balanceOf(pool)]. */
  function wanetModel(answers) {
    const [blockHex, totalHex, decimalsHex, ownerHex, vaultHex, poolHex, poolWbnbHex] = Array.isArray(answers) ? answers : [];
    const decimals = hexBig(decimalsHex);
    const amount = (h) => (decimals === 18n ? hexBig(h) : null); // every amount below is formatted with 18 decimals
    const owner = typeof ownerHex === 'string' && /^0x[0-9a-fA-F]{64}$/.test(ownerHex) ? '0x' + ownerHex.slice(26).toLowerCase() : null;
    const m = {
      block: hexBig(blockHex), decimals, total: amount(totalHex), vault: amount(vaultHex), pool: amount(poolHex), poolWbnb: hexBig(poolWbnbHex),
      owner, renounced: owner == null ? null : /^0x0{40}$/.test(owner), fixed: null, external: null, holdings: null,
    };
    if (m.total != null) m.fixed = m.total === 21000000n * WEI;
    if (m.total != null && m.vault != null && m.pool != null && m.vault + m.pool <= m.total) {
      m.external = m.total - m.vault - m.pool;
      m.holdings = HOLDINGS.map((h) => ({ ...h, value: m[h.key] }));
    }
    return m;
  }

  root.AnetTokenomics = {
    CHAIN_ID, MAX_SUPPLY_ANTS, LEGACY_ISSUANCE_ANTS, SCHEDULE, TOKEN, VAULT, PAIR, WBNB, SEL, FOLLOWERS,
    big, hexBig, units, pct, stageOf, rewardAt, emissionTable, usable, reconciles, supplyModel, burnsModel, wanetModel,
  };

  /* ── Page ───────────────────────────────────────────────────────────── */
  const doc = root.document;
  if (!doc || !doc.getElementById('tk-supply-status')) return;
  const $ = (id) => doc.getElementById(id);
  const NA = 'Data unavailable';
  const SVG = 'http://www.w3.org/2000/svg';
  const R = 15.91549; // circumference 100, so dash lengths are percentages
  const anet = (ants) => units(ants, 8) + ' ANET';
  const wanet = (wei) => units(wei, 18, 2) + ' wANET';
  // Two decimals, unless that would show a non-zero amount as 0.
  const brief = (value, decimals) => (value > 0n && units(value, decimals, 2) === '0' ? units(value, decimals) : units(value, decimals, 2));
  const n = (v) => group(v.toString());

  function utc(value) {
    const d = value == null ? new Date() : new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + d.toISOString().slice(11, 16) + ' UTC';
  }

  function node(tag, attrs, text) {
    const el = tag.startsWith('svg:') ? doc.createElementNS(SVG, tag.slice(4)) : doc.createElement(tag);
    for (const k in attrs || {}) el.setAttribute(k, attrs[k]);
    if (text != null) el.textContent = text;
    return el;
  }
  const link = (href, text) => node('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text + ' ↗');
  const local = (href, text) => node('a', { href }, text);

  /** A table cell: the value, or "Data unavailable"; an optional second line. */
  function cell(id, value, sub) {
    const el = $(id);
    if (!el) return;
    el.textContent = value == null ? NA : value;
    el.classList.toggle('tok-na', value == null);
    if (value != null && sub) el.appendChild(node('small', null, sub));
  }

  function status(id, parts) {
    const el = $(id);
    el.textContent = '';
    for (const p of parts) el.append(p);
  }

  function donut(figure, parts, total, label) {
    const old = figure.querySelector('svg');
    if (old) old.remove();
    const svg = node('svg:svg', { viewBox: '0 0 42 42', role: 'img', 'aria-label': label });
    svg.appendChild(node('svg:circle', { class: 'tok-track', cx: 21, cy: 21, r: R }));
    const ring = node('svg:g', { transform: 'rotate(-90 21 21)' });
    let done = 0;
    for (const p of parts) {
      const share = Number((p.value * 1000000n) / total) / 10000;
      if (share <= 0) continue;
      ring.appendChild(node('svg:circle', { cx: 21, cy: 21, r: R, stroke: p.color, 'stroke-dasharray': `${share} ${(100 - share).toFixed(4)}`, 'stroke-dashoffset': (-done).toFixed(4) }));
      done += share;
    }
    svg.appendChild(ring);
    figure.insertBefore(svg, figure.firstChild);
  }

  function legend(list, parts, total, fmt) {
    list.textContent = '';
    for (const p of parts) {
      const value = node('span', { class: 'tok-val' });
      value.append(node('b', null, pct(p.value, total)), node('small', null, fmt(p.value)));
      const swatch = node('span', { class: 'tok-swatch' });
      swatch.style.background = p.color;
      const li = node('li');
      li.append(swatch, node('span', null, p.label), value);
      list.appendChild(li);
    }
  }

  /* ── Native supply ── */
  async function getJson(url, init) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(url, Object.assign({ headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined }, init));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  let nowSessions = null;

  function renderSupply(model) {
    const r = model.rows;
    const m = model.metrics;
    cell('tk-max', anet(r.max));
    cell('tk-issued', r.issued == null ? null : anet(r.issued));
    cell('tk-activation', r.activation == null ? null : anet(r.activation));
    cell('tk-legacy', r.legacy == null ? null : anet(r.legacy), model.source === 'supply' || model.source === 'status' ? '' : 'Fixed since 28 Jun 2026 (whitepaper 5.10)');
    cell('tk-burned', r.burned == null ? null : anet(r.burned));
    cell('tk-outstanding', r.outstanding == null ? null : anet(r.outstanding));
    cell('tk-locked', r.locked == null ? null : anet(r.locked));
    cell('tk-circulating', r.spendable == null ? null : anet(r.spendable), r.spendable == null ? '' : 'Includes DEX pools and escrow');
    cell('tk-remaining', r.remaining == null ? null : anet(r.remaining));
    cell('tk-stage', m.stage == null ? null : `Stage ${m.stage} of ${m.maxStage == null ? SCHEDULE.maxStage : m.maxStage}`);
    cell('tk-reward', m.reward == null ? null : `${n(m.reward)} ANTS`, m.reward == null ? '' : `${units(m.reward, 8)} ANET` + (m.nextReward == null ? '' : ` · next ${n(m.nextReward)} ANTS`));
    cell('tk-sessions', m.sessions == null ? null : n(m.sessions));
    cell('tk-threshold', m.nextThreshold == null ? null : `${n(m.nextThreshold)} sessions`, m.toHalving == null ? '' : `${n(m.toHalving)} to go`);
    cell('tk-pending', m.pending == null ? null : anet(m.pending));

    const chart = $('tk-supply-chart');
    const note = $('tk-supply-note');
    chart.hidden = !model.categories;
    if (model.categories) {
      const parts = model.categories;
      donut($('tk-supply-donut'), parts, r.max, 'Native supply: ' + parts.map((p) => `${p.label} ${pct(p.value, r.max)}`).join(', '));
      legend($('tk-supply-legend'), parts, r.max, (v) => brief(v, 8) + ' ANET');
    }
    note.hidden = Boolean(model.categories);
    note.textContent = model.categories ? '' : model.source === 'supply'
      ? (model.check === false ? 'The figures from the source do not add up, so the chart is not drawn. Check them on your own node.' : 'The source did not report every category, so the chart is not drawn.')
      : model.source
        ? 'Burned, locked and unlocked figures need a node on ANET Core 0.10.0; until one answers, they show Data unavailable.'
        : 'Layer 1 could not be reached, so live figures show Data unavailable and the chart is not drawn.';

    if (!model.source) {
      status('tk-supply-status', ['Layer 1 could not be reached right now. Try Refresh.']);
    } else {
      const parts = ['Live · '];
      if (model.height != null) parts.push(local('../scan.html?q=' + model.height, 'Block #' + n(model.height)), ' · ');
      parts.push(model.time != null && utc(model.time) ? utc(model.time) : 'read ' + utc(null), ' · ', link(model.url, 'GET ' + new URL(model.url).pathname));
      if (model.label) parts.push(' · ' + model.label);
      status('tk-supply-status', parts);
    }
    $('tk-pending-src').textContent = m.pending == null ? '' : 'GET /stats/investor · read ' + utc(null);
    nowSessions = m.sessions;
    renderEmission();
  }

  async function loadSupply() {
    const section = $('supply');
    section.setAttribute('aria-busy', 'true');
    status('tk-supply-status', ['Loading live data from Layer 1…']);
    const tries = [
      ...FOLLOWERS.map((host) => ({ kind: 'supply', url: host + '/supply' })),
      ...FOLLOWERS.map((host) => ({ kind: 'status', url: host + '/node/status' })),
      { kind: 'investor', url: L1 + '/stats/investor' },
    ];
    const answers = await Promise.all(tries.map((t) => getJson(t.url).then((json) => ({ ...t, json }), () => null)));
    const best = (kind) => answers.find((a) => a && a.kind === kind && usable[kind](a.json)) || null;
    const picked = { supply: best('supply'), status: best('status'), investor: best('investor') };
    const model = supplyModel({ supply: picked.supply && picked.supply.json, status: picked.status && picked.status.json, investor: picked.investor && picked.investor.json });
    model.url = model.source ? picked[model.source].url : null;
    renderSupply(model);
    const host = model.source === 'supply' ? new URL(model.url).origin : null;
    renderBurns(host ? await getJson(host + '/burns?limit=50').then(burnsModel, () => null) : null);
    section.setAttribute('aria-busy', 'false');
  }

  function renderBurns(model) {
    const body = $('tk-burns-body');
    body.textContent = '';
    $('tk-burns-count').textContent = model && model.count != null ? `(${n(model.count)})` : '';
    $('tk-burns-note').textContent = !model
      ? 'Burn records need a node on ANET Core 0.11.0; until one answers, they show Data unavailable.'
      : model.records.length ? '' : 'No burn records yet.';
    for (const r of model ? model.records : []) {
      const who = node('td');
      if (r.wallet) who.appendChild(local('../scan.html?q=' + r.wallet, r.wallet.slice(0, 8) + '…' + r.wallet.slice(-4)));
      if (r.to) who.append(' → ', local('../scan.html?q=' + r.to, r.to.slice(0, 8) + '…' + r.to.slice(-4)));
      const block = node('td');
      block.appendChild(local('../scan.html?q=' + r.height, '#' + n(r.height)));
      const tr = node('tr');
      tr.append(block, node('td', null, r.label), who, node('td', { class: 'num' }, units(r.ants, 8)));
      body.appendChild(tr);
    }
  }

  /* ── wANET (BNB Chain) ── */
  const pad32 = (address) => address.slice(2).toLowerCase().padStart(64, '0');

  async function bscBatch(calls) {
    const body = JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: '2.0', id, method, params })));
    let last = null;
    for (const url of BSC_RPC) {
      try {
        const answer = await getJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        const byId = new Map((Array.isArray(answer) ? answer : []).map((r) => [r && r.id, r]));
        const results = calls.map((_, id) => { const r = byId.get(id); return r && typeof r.result === 'string' ? r.result : null; });
        if (results.some((x) => x == null)) throw new Error('incomplete answer');
        return { host: new URL(url).host, results };
      } catch (e) {
        last = e;
      }
    }
    throw last || new Error('no BNB Chain node answered');
  }

  function renderWanet(m, host) {
    cell('tk-w-total', m.total == null ? null : wanet(m.total), m.fixed == null ? '' : m.fixed ? 'Fixed: exactly 21,000,000' : 'Not 21,000,000: check BscScan');
    cell('tk-w-decimals', m.decimals == null ? null : String(m.decimals));
    cell('tk-w-owner', m.renounced == null ? null : m.renounced ? 'Renounced' : `${m.owner.slice(0, 8)}…${m.owner.slice(-6)}`, m.renounced ? '0x000…000' : 'Not renounced: check BscScan');
    cell('tk-w-vault', m.vault == null ? null : wanet(m.vault));
    cell('tk-w-pool', m.pool == null ? null : wanet(m.pool), m.poolWbnb == null ? '' : `+ ${units(m.poolWbnb, 18, 4)} WBNB`);
    cell('tk-w-external', m.external == null ? null : wanet(m.external));
    $('tk-wanet-chart').hidden = !m.holdings;
    if (m.holdings) {
      donut($('tk-wanet-donut'), m.holdings, m.total, 'wANET (BNB Chain) holdings: ' + m.holdings.map((p) => `${p.label} ${pct(p.value, m.total)}`).join(', '));
      legend($('tk-wanet-legend'), m.holdings, m.total, (v) => brief(v, 18));
      $('tk-wanet-center').textContent = units(m.total, 18, 0);
    }
    if (!host) return;
    const parts = ['Live · '];
    if (m.block != null) parts.push(link('https://bscscan.com/block/' + m.block, 'BNB Chain block #' + n(m.block)), ' · ');
    parts.push('read ' + utc(null) + ' via ' + host);
    status('tk-wanet-status', parts);
  }

  async function loadWanet() {
    const section = $('wanet');
    section.setAttribute('aria-busy', 'true');
    status('tk-wanet-status', ['Reading BNB Chain…']);
    const call = (to, data) => ['eth_call', [{ to, data }, 'latest']];
    try {
      const { host, results } = await bscBatch([
        ['eth_blockNumber', []],
        call(TOKEN, SEL.totalSupply), call(TOKEN, SEL.decimals), call(TOKEN, SEL.owner),
        call(TOKEN, SEL.balanceOf + pad32(VAULT)), call(TOKEN, SEL.balanceOf + pad32(PAIR)), call(WBNB, SEL.balanceOf + pad32(PAIR)),
      ]);
      renderWanet(wanetModel(results), host);
    } catch (e) {
      renderWanet(wanetModel(null), '');
      status('tk-wanet-status', ['BNB Chain could not be reached right now (three public nodes tried). Try Refresh, or check ', link('https://bscscan.com/token/' + TOKEN, 'BscScan'), '.']);
    }
    section.setAttribute('aria-busy', 'false');
  }

  /* ── Emission schedule ── */
  function renderEmission() {
    const host = $('tk-emission-chart');
    const rows = emissionTable();
    // Drawn 1:1 at the container's width, so the 13px labels are never scaled down on phones.
    const W = Math.round(Math.min(Math.max(host.clientWidth || 640, 240), 960));
    const narrow = W < 520;
    const H = narrow ? 240 : 290;
    const pad = { l: 60, r: narrow ? 36 : 48, t: 8, b: 30 };
    const xMax = 80000000000;
    const X = (s) => pad.l + (Math.min(Number(s), xMax) / xMax) * (W - pad.l - pad.r);
    // Headroom above both lines keeps the top band free for the labels.
    const Y = (ants) => pad.t + (1 - Number(ants) / (Number(SCHEDULE.baseReward) * 1.2)) * (H - pad.t - pad.b);
    const C = (ants) => pad.t + (1 - Number(ants) / (Number(MAX_SUPPLY_ANTS) * 1.12)) * (H - pad.t - pad.b);
    const svg = node('svg:svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Emission schedule: the reward per session halves every 4,000,000,000 network sessions, from 262,144 ANTS at stage 0 to 0 at stage 19; cumulative issuance capacity approaches 20,995,894.06 ANET, under the 21,000,000 cap. The table below lists every stage.' });
    const text = (x, y, value, anchor, cls) => svg.appendChild(node('svg:text', { x, y, 'text-anchor': anchor, class: cls || '' }, value));
    for (const v of [0n, 65536n, 131072n, 196608n, 262144n]) {
      svg.appendChild(node('svg:line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), class: 'tok-grid' }));
      text(pad.l - 6, Y(v) + 4, n(v), 'end');
    }
    for (const v of [0n, 5000000n, 10000000n, 15000000n]) text(W - pad.r + 5, C(v * ANTS_PER_ANET) + 4, v === 0n ? '0' : `${v / 1000000n}M`, 'start', 'tok-axis-c');
    const step = narrow ? 20 : 10;
    for (let b = 0; b <= 80; b += step) text(X(b * 1e9), H - pad.b + 17, b ? `${b}B` : '0', 'middle');
    svg.appendChild(node('svg:line', { x1: pad.l, x2: W - pad.r, y1: C(MAX_SUPPLY_ANTS), y2: C(MAX_SUPPLY_ANTS), class: 'tok-cap' }));
    text(W - pad.r, C(MAX_SUPPLY_ANTS) - 5, '21,000,000 ANET cap', 'end', 'tok-cap-label');
    let reward = '';
    let capacity = `M${X(0)},${C(0)} L${X(rows[0].to)},${C(rows[0].cumulative)}`;
    for (const row of rows.slice(1)) {
      const to = row.to == null ? xMax : row.to;
      reward += `${reward ? 'V' : `M${X(row.from)},`}${Y(row.reward)}H${X(to)}`;
      capacity += ` L${X(to)},${C(row.cumulative)}`;
    }
    svg.appendChild(node('svg:path', { d: capacity, class: 'tok-capacity' }));
    svg.appendChild(node('svg:path', { d: reward, class: 'tok-reward' }));
    if (nowSessions != null) {
      const x = X(nowSessions);
      svg.appendChild(node('svg:line', { x1: x, x2: x, y1: pad.t, y2: H - pad.b, class: 'tok-now' }));
      text(x + 5, pad.t + 8, `Now · stage ${stageOf(nowSessions)}`, 'start', 'tok-now-label');
    }
    host.textContent = '';
    host.appendChild(svg);
    host.dataset.width = String(host.clientWidth);

    const body = $('tk-emission-table');
    body.textContent = '';
    const current = nowSessions == null ? null : stageOf(nowSessions);
    for (const row of rows) {
      const tr = node('tr');
      if (row.stage === 'launch') tr.className = 'tok-done';
      else if (current != null && nowSessions >= SCHEDULE.launchSessions && BigInt(row.stage) === current) tr.className = 'tok-current';
      const label = row.stage === 'launch' ? 'Launch tranche (completed)' : `Stage ${row.stage}` + (tr.className === 'tok-current' ? ' · now' : '');
      for (const value of [label, n(row.from) + (row.to == null ? '+' : '–' + n(row.to)), `${n(row.reward)} ANTS`, units(row.issued, 8), units(row.cumulative, 8)]) tr.appendChild(node('td', null, value));
      body.appendChild(tr);
    }
    const nowEl = $('tk-emission-now');
    nowEl.textContent = nowSessions == null
      ? 'Live session count: Data unavailable.'
      : `Now: stage ${stageOf(nowSessions)} · ${n(nowSessions)} verified network sessions (live).`;
  }

  let frame = 0;
  root.addEventListener('resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const host = $('tk-emission-chart');
      if (Math.abs(host.clientWidth - Number(host.dataset.width || 0)) > 8) renderEmission();
    });
  });

  $('tk-supply-refresh').addEventListener('click', loadSupply);
  $('tk-wanet-refresh').addEventListener('click', loadWanet);
  renderEmission();
  loadSupply();
  loadWanet();
})(typeof window !== 'undefined' ? window : globalThis);
