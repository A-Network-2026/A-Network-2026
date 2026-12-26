/* Testnet page (developers/testnet.html): the faucet form and the node status line.
 * The faucet is POST https://api.a-network.net/faucet/testnet { address } (rmp-site routes/testnetFaucet.js);
 * the status reads GET https://testnet.a-network.net/sync/head. CSP-safe (no inline code, text only, no HTML
 * from the network). Tested in tests/frontend/developers.test.mjs. */
(function (global) {
  'use strict';
  const document = global.document;
  const FAUCET_API = 'https://api.a-network.net/faucet/testnet';
  const TESTNET_NODE = 'https://testnet.a-network.net';
  const CHAIN_ID = 'anet-testnet-1';
  const ADDRESS = /^ANET[0-9A-F]{36}$/;
  const HASH = /^[0-9a-f]{64}$/;

  const MESSAGES = {
    invalid_address: 'Enter an ANET address: ANET and 36 characters, 0-9 and A-F.',
    address_limit: 'This address already claimed its test ANET this year.',
    ip_limit: 'Your network already got test ANET a few times today.',
    daily_cap: 'Today\'s test ANET is all given out. Try again after 00:00 UTC.',
    faucet_empty: 'The faucet is empty right now. Try again later.',
    not_available: 'The faucet is not open yet.',
    node_unavailable: 'The testnet node does not answer. Try again in a few minutes.',
    node_refused: 'The testnet node refused the transfer. Try again in a minute.',
  };
  const NETWORK_ERROR = 'The faucet did not answer. Check your connection and try again.';
  const OTHER_ERROR = 'The faucet is not working right now. Try again later.';

  function normalize(value) {
    return String(value || '').replace(/\s+/g, '').toUpperCase();
  }

  function later(seconds) {
    if (!(seconds > 0)) return '';
    const days = Math.round(seconds / 86400);
    if (days >= 2) return ` Try again in about ${days} days.`;
    const hours = Math.round(seconds / 3600);
    if (hours >= 1) return ` Try again in about ${hours} hour${hours === 1 ? '' : 's'}.`;
    const minutes = Math.max(1, Math.round(seconds / 60));
    return ` Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  }

  /** What to tell the user about the faucet's answer: { ok, text, hash }. */
  function explain(status, body) {
    const answer = body && typeof body === 'object' ? body : {};
    if (status === 202 && HASH.test(answer.tx_hash || '')) {
      return { ok: true, text: `${answer.amount_anet || '1'} test ANET sent.`, hash: answer.tx_hash };
    }
    if (status === 429 && !MESSAGES[answer.error]) return { ok: false, text: 'Too many requests. Try again in an hour.' };
    const text = MESSAGES[answer.error] || OTHER_ERROR;
    const wait = answer.error === 'address_limit' || answer.error === 'ip_limit' ? later(answer.retry_after_seconds) : '';
    return { ok: false, text: text + wait };
  }

  async function claim(fetchImpl, address) {
    let res;
    try {
      res = await fetchImpl(FAUCET_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ address }),
      });
    } catch (_) {
      return { ok: false, text: NETWORK_ERROR };
    }
    let body = null;
    try {
      body = await res.json();
    } catch (_) {}
    return explain(res.status, body);
  }

  function show(msg, kind, text, hash) {
    msg.className = kind ? `msg ${kind}` : 'msg';
    msg.textContent = text;
    if (hash) {
      const link = document.createElement('a');
      link.href = `${TESTNET_NODE}/transactions/${hash}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = `Transaction ${hash.slice(0, 10)}…`;
      msg.appendChild(document.createTextNode(' '));
      msg.appendChild(link);
    }
  }

  function bindFaucet(form, fetchImpl) {
    const input = form.querySelector('input');
    const button = form.querySelector('button[type="submit"]');
    const msg = form.querySelector('.msg');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const address = normalize(input.value);
      input.value = address;
      if (!ADDRESS.test(address)) {
        input.setAttribute('aria-invalid', 'true');
        show(msg, 'bad', MESSAGES.invalid_address);
        return;
      }
      input.removeAttribute('aria-invalid');
      button.disabled = true;
      show(msg, '', 'Sending…');
      const result = await claim(fetchImpl, address);
      show(msg, result.ok ? 'good' : 'bad', result.text, result.hash);
      button.disabled = false;
    });
  }

  async function showStatus(el, fetchImpl) {
    try {
      const res = await fetchImpl(`${TESTNET_NODE}/sync/head`, { headers: { accept: 'application/json' } });
      const head = await res.json();
      if (!res.ok || head.chain_id !== CHAIN_ID) throw new Error('not the testnet');
      el.textContent = `Online, block ${Number(head.tip_height).toLocaleString('en-US')}`;
    } catch (_) {
      el.textContent = 'Not online yet';
    }
  }

  global.AnetTestnet = { normalize, explain, claim, bindFaucet, showStatus, FAUCET_API, TESTNET_NODE };
  if (document) {
    const form = document.getElementById('faucet-form');
    if (form) bindFaucet(form, global.fetch.bind(global));
    const status = document.getElementById('tn-status');
    if (status) showStatus(status, global.fetch.bind(global));
  }
})(window);
