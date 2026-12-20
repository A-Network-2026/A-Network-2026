/* Status page: two read-only checks of A Network Layer 1, made from the visitor's browser.
 *   GET https://explorer.a-network.net/health
 *   GET https://anet-private-mainnet.onrender.com/node/status
 * Nothing is estimated: a value a source does not give, or any failure, shows "Data unavailable".
 * Answers are written with textContent only. Pure parsers are exported as window.WalletStatus. */
(function (global) {
  'use strict';

  const CHECKS = [
    { id: 'explorer', url: 'https://explorer.a-network.net/health', parse: parseHealth },
    { id: 'follower', url: 'https://anet-private-mainnet.onrender.com/node/status', parse: parseNodeStatus },
  ];
  const UNAVAILABLE = 'Data unavailable';
  const TIMEOUT_MS = 10000;
  const REFRESH_MS = 60000;

  const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
  const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= (max || 120);
  const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const num = (v) => Number(v).toLocaleString('en-US');

  /** GET /health → { ok, rows } or null when the answer is not what the node documents. */
  function parseHealth(body) {
    if (!isObject(body) || !isText(body.status, 40)) return null;
    return {
      ok: body.status === 'ok',
      rows: [
        ['Status', body.status],
        ['Chain ID', isText(body.chain_id) ? body.chain_id : UNAVAILABLE],
        ['Latest block', isCount(body.latest_block_height) ? num(body.latest_block_height) : UNAVAILABLE],
      ],
    };
  }

  /** GET /node/status of an ANET Core follower → { ok, rows } or null. */
  function parseNodeStatus(body, now) {
    if (!isObject(body) || !isObject(body.head)) return null;
    const head = body.head;
    const peers = Array.isArray(body.peers) ? body.peers.filter(isObject) : null;
    const synced = peers ? peers.filter((p) => p.state === 'in_sync').length : null;
    const when = typeof body.last_sync_at === 'string' ? Date.parse(body.last_sync_at) : NaN;
    const ago = Number.isFinite(when) ? Math.max(0, Math.round(((now == null ? Date.now() : now) - when) / 1000)) : null;
    const lastError = body.last_error === null ? 'None' : isText(body.last_error, 200) ? body.last_error : UNAVAILABLE;
    return {
      ok: body.last_error === null && isCount(head.tip_height),
      rows: [
        ['Role', isText(body.role, 40) ? body.role : UNAVAILABLE],
        ['Software', isText(body.version, 40) ? 'ANET Core ' + body.version : UNAVAILABLE],
        ['Chain ID', isText(head.chain_id) ? head.chain_id : UNAVAILABLE],
        ['Tip height', isCount(head.tip_height) ? num(head.tip_height) : UNAVAILABLE],
        ['Peers in sync', peers && peers.length ? `${synced} of ${peers.length}` : UNAVAILABLE],
        ['Last sync', ago == null ? UNAVAILABLE : `${num(ago)} s ago`],
        ['Last error', lastError],
      ],
    };
  }

  global.WalletStatus = { parseHealth, parseNodeStatus, UNAVAILABLE };

  const document = global.document;
  if (!document || !document.getElementById('status-refresh')) return;

  const $ = (id) => document.getElementById(id);

  function setState(id, kind, text) {
    const node = $('st-' + id + '-state');
    node.className = 'state ' + kind;
    node.textContent = text;
  }

  function setRows(id, rows) {
    const dl = $('st-' + id + '-rows');
    dl.textContent = '';
    for (const [label, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      dl.append(dt, dd);
    }
  }

  const stamp = () => new Date().toISOString().slice(11, 19) + ' UTC';

  async function run(check) {
    setState(check.id, 'wait', 'Checking…');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(check.url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const parsed = check.parse(await res.json());
      if (!parsed) throw new Error('unexpected answer');
      setRows(check.id, parsed.rows);
      setState(check.id, parsed.ok ? 'ok' : 'off', parsed.ok ? 'Reachable' : 'Reported a problem');
      return true;
    } catch (_) {
      setRows(check.id, [['Result', UNAVAILABLE]]);
      setState(check.id, 'off', UNAVAILABLE);
      return false;
    } finally {
      clearTimeout(timer);
      $('st-' + check.id + '-time').textContent = 'Checked ' + stamp();
    }
  }

  let running = false;
  async function refresh() {
    if (running) return;
    running = true;
    $('status-refresh').disabled = true;
    try {
      await Promise.all(CHECKS.map(run));
    } finally {
      running = false;
      $('status-refresh').disabled = false;
    }
  }

  $('status-refresh').addEventListener('click', refresh);
  $('status-refresh').hidden = false;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
  refresh();
})(window);
