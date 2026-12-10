/*
 * Transparency page (a-network.net/transparency/): the official Bitcoin donation address with its totals
 * read in the browser from two independent block explorers, supporter totals from the payment service,
 * and spending from data/treasury-ledger.json. Data is written as text, never as HTML.
 * Pure helpers are exported as window.AnetTransparency (tests/frontend/transparency.test.mjs).
 */
(function (global) {
  'use strict';
  const ADDRESS = 'bc1qyzdee7vhlcu87calyc4e00ez8l5gh2778tjvn7';
  const EXPLORERS = ['https://mempool.space/api', 'https://blockstream.info/api', 'https://mempool.emzy.de/api'];
  const SERVICE = 'https://api.a-network.net/support/transparency';
  const LEDGER = '../data/treasury-ledger.json';

  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const btc = (sats) => `${(Number(sats) / 1e8).toFixed(8).replace(/\.?0+$/, '')} BTC`;
  const amount = (sats) => (Math.abs(sats) >= 1e6 ? btc(sats) : `${num(sats)} sats`);

  // Esplora GET /address/:address → confirmed totals.
  function totals(stats) {
    const c = stats && stats.chain_stats;
    if (!c) return null;
    const received = Number(c.funded_txo_sum);
    const spent = Number(c.spent_txo_sum);
    if (!Number.isSafeInteger(received) || !Number.isSafeInteger(spent) || spent > received) return null;
    return { received, spent, balance: received - spent };
  }

  // Shown when at least two explorers report the same totals, or when only one answered (with a warning).
  function agree(results) {
    const ok = results.filter(Boolean);
    if (!ok.length) return { totals: null, state: 'none' };
    const count = (t) => ok.filter((o) => o.received === t.received && o.spent === t.spent).length;
    const best = ok.reduce((a, b) => (count(b) > count(a) ? b : a));
    if (count(best) >= 2) return { totals: best, state: 'agree', count: count(best) };
    return ok.length === 1 ? { totals: ok[0], state: 'one' } : { totals: null, state: 'disagree' };
  }

  // Donations and unexplained spending from the chain totals, the ledger and the service's supporter sum.
  // A ledger entry's `sats` left the address (sent plus fee); its `change_sats` came back to the address
  // in the same transaction, so explorers count it as both spent and received.
  function summary(chain, ledger, supporterSats) {
    const pre = (ledger && ledger.pre_launch) || {};
    const spending = (ledger && ledger.spending) || [];
    const listed = spending.reduce((sum, entry) => sum + Number(entry.sats || 0), 0);
    const change = spending.reduce((sum, entry) => sum + Number(entry.change_sats || 0), 0);
    return {
      donations: supporterSats == null ? null : Math.max(chain.received - Number(pre.received_sats || 0) - change - supporterSats, 0),
      unexplained: Math.max(chain.spent - Number(pre.spent_sats || 0) - listed - change, 0),
    };
  }

  global.AnetTransparency = { ADDRESS, totals, agree, summary };

  if (!global.document || !document.getElementById('tr-received')) return;

  const $ = (id) => document.getElementById(id);
  function getJson(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000);
    return fetch(url, { headers: { accept: 'application/json' }, signal: ctl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  function txLink(txid) {
    const a = document.createElement('a');
    a.href = `https://mempool.space/tx/${txid}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.className = 'num';
    a.textContent = `${txid.slice(0, 8)}…${txid.slice(-6)}`;
    return a;
  }

  function renderSpending(ledger) {
    const entries = (ledger && Array.isArray(ledger.spending)) ? ledger.spending : [];
    const rows = entries.map((entry) => {
      const tr = document.createElement('tr');
      for (const text of [entry.date, entry.purpose, amount(entry.sats)]) {
        const td = document.createElement('td');
        td.textContent = String(text || '');
        tr.append(td);
      }
      const td = document.createElement('td');
      if (/^[0-9a-f]{64}$/.test(entry.txid)) td.append(txLink(entry.txid));
      tr.append(td);
      return tr;
    });
    $('sp-rows').replaceChildren(...rows);
    $('sp-table').hidden = !rows.length;
    $('sp-empty').hidden = rows.length > 0;
    const pre = ledger && ledger.pre_launch;
    if (pre && pre.note) {
      const box = $('sp-pre');
      box.replaceChildren(document.createTextNode(`${pre.note} `));
      (pre.txids || []).filter((t) => /^[0-9a-f]{64}$/.test(t)).forEach((t, i) => {
        if (i) box.append(document.createTextNode(' · '));
        box.append(txLink(t));
      });
      box.hidden = false;
    }
  }

  function renderService(service) {
    const supporters = service && service.address === ADDRESS && service.supporter_payments ? service.supporter_payments : null;
    $('tr-supporters').textContent = supporters ? `${num(supporters.count)} · ${amount(supporters.sats)}` : 'Not available';
    const list = (service && service.address === ADDRESS && Array.isArray(service.public_supporters)) ? service.public_supporters : [];
    $('ps-list').replaceChildren(...list.map((s) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'row-label';
      name.textContent = String(s.name || '');
      const month = document.createElement('span');
      month.className = 'row-value';
      month.textContent = String(s.month || '');
      li.append(name, month);
      return li;
    }));
    $('ps-empty').hidden = list.length > 0;
    return supporters;
  }

  // Each part is shown as soon as its source answers; the totals wait for both explorers.
  async function start() {
    const ledgerP = getJson(LEDGER).then((ledger) => { renderSpending(ledger); return ledger; });
    const supportersP = getJson(SERVICE).then(renderService);
    const answers = await Promise.all(EXPLORERS.map((base) => getJson(`${base}/address/${ADDRESS}`)));
    const [ledger, supporters] = await Promise.all([ledgerP, supportersP]);
    const check = agree(answers.map(totals));
    const msg = $('tr-check');
    if (!check.totals) {
      for (const id of ['tr-received', 'tr-spent', 'tr-balance', 'tr-donations']) $(id).textContent = '—';
      msg.textContent = check.state === 'disagree'
        ? 'The block explorers don’t agree right now, so no totals are shown. Try again in a few minutes.'
        : 'The block explorers can’t be reached right now. Try again later.';
      msg.className = 'msg warn';
      return;
    }
    const t = check.totals;
    $('tr-received').textContent = amount(t.received);
    $('tr-spent').textContent = amount(t.spent);
    $('tr-balance').textContent = amount(t.balance);
    const s = summary(t, ledger, supporters ? Number(supporters.sats) : null);
    $('tr-donations').textContent = s.donations == null ? 'Not available' : amount(s.donations);
    if (ledger && s.unexplained > 0) {
      $('sp-unexplained').textContent = `${amount(s.unexplained)} spent on the blockchain is not in this list yet.`;
      $('sp-unexplained').hidden = false;
    }
    msg.textContent = check.state === 'agree'
      ? `Checked just now · ${check.count === 3 ? 'three' : 'two'} block explorers agree.`
      : 'Checked just now · only one block explorer answered.';
    msg.className = `msg ${check.state === 'agree' ? 'good' : 'warn'}`;
  }

  start();
})(typeof window !== 'undefined' ? window : globalThis);
