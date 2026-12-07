/*
 * Governance page (a-network.net/governance/): the community vote on the A Network Governance Charter.
 * Sign-in is ANET Auth (assets/js/anet-auth.js, client "anet-governance"). Everything shown comes from
 * https://api.a-network.net/governance (?client=web) and is written as text, never as HTML.
 * Pure helpers are exported as window.AnetGovernance (tests/frontend/governance.test.mjs).
 */
(function (global) {
  'use strict';
  const API = 'https://api.a-network.net/governance';
  const CLIENT_ID = 'anet-governance';
  const SCOPE = 'openid profile';
  const DAY = 86400000;

  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const shortDate = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const longDate = (ms) => new Date(ms).toLocaleString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
  });

  // GET /status → the state chip.
  function phase(status, now) {
    if (!status || !status.governanceEnabled || !status.proposalId) return { key: 'off', label: 'Not open yet', cls: 'plain' };
    if (status.status === 'closed') {
      const labels = { approved: ['Approved', 'good'], rejected: ['Not approved', 'bad'], no_quorum: ['Not approved: too few ballots', 'warn'] };
      const [label, cls] = labels[status.outcome] || ['Closed', 'plain'];
      return { key: 'closed', label, cls };
    }
    const start = Date.parse(status.startDate);
    const end = Date.parse(status.endDate);
    if (!(now >= start)) return { key: 'upcoming', label: 'Opens ' + shortDate(start), cls: 'plain' };
    if (now < end) {
      const days = Math.ceil((end - now) / DAY);
      return { key: 'open', label: 'Open · ' + days + (days === 1 ? ' day left' : ' days left'), cls: 'good live' };
    }
    return { key: 'counting', label: 'Closed · counting', cls: 'plain' };
  }

  // Ballots cast against the quorum (all GET /results shows while voting is open).
  function quorumView(results) {
    const total = Math.max(0, Number(results && results.totalVotes) || 0);
    const quorum = Math.max(0, Number(results && results.quorum) || 0);
    return {
      total,
      quorum,
      reached: quorum > 0 && total >= quorum,
      percent: quorum > 0 ? Math.min(100, Math.floor((total * 100) / quorum)) : 0,
      text: num(total) + ' of ' + num(quorum) + ' ballots needed',
    };
  }

  // The frozen result once voting has closed.
  function finalView(results) {
    const yes = Math.max(0, Number(results && results.yes) || 0);
    const no = Math.max(0, Number(results && results.no) || 0);
    const total = yes + no;
    const pct = (n) => (total ? Math.round((n * 1000) / total) / 10 : 0);
    return { yes, no, total, yesPct: pct(yes), noPct: pct(no), twoThirds: total > 0 && yes * 3 >= total * 2 };
  }

  // Proposal text → paragraphs (bullets start with "•").
  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  }

  global.AnetGovernance = { phase, quorumView, finalView, paragraphs, CLIENT_ID, SCOPE };

  const document = global.document;
  if (!document || !document.getElementById('gov-proposal-title')) return;

  const $ = (id) => document.getElementById(id);
  const Auth = global.AnetAuth;
  const state = { status: null, proposal: null, results: null, elig: null };

  const setText = (id, text) => { $(id).textContent = text; };
  const show = (id, on) => { $(id).hidden = !on; };
  function setMsg(text, kind) {
    const el = $('gov-msg');
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  async function getJson(path) {
    const res = await global.fetch(API + path + (path.includes('?') ? '&' : '?') + 'client=web', {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || 'Request failed (' + res.status + ')');
    return body;
  }

  function renderProposal() {
    const ph = phase(state.status, Date.now());
    const chip = $('gov-state');
    chip.textContent = ph.label;
    chip.className = 'chip ' + ph.cls;
    const p = state.proposal;
    if (!p) {
      setText('gov-proposal-title', 'No vote is open');
      return;
    }
    setText('gov-proposal-title', p.title);
    setText('gov-dates', longDate(Date.parse(p.startDate)) + ' to ' + longDate(Date.parse(p.endDate)));
    const box = $('gov-description');
    box.textContent = '';
    paragraphs(p.description).forEach((text) => {
      const el = document.createElement('p');
      el.textContent = text;
      box.appendChild(el);
    });
  }

  function renderResults() {
    const r = state.results || {};
    show('gov-final', Boolean(r.final));
    show('gov-progress', !r.final);
    if (r.final) {
      const f = finalView(r);
      setText('gov-yes', num(f.yes) + ' (' + f.yesPct + '%)');
      setText('gov-no', num(f.no) + ' (' + f.noPct + '%)');
      setText('gov-total', num(f.total));
      setText('gov-sha', r.ballotsSha256 || '');
      $('gov-ballots').href = API + '/ballots' + (state.proposal ? '?proposal=' + encodeURIComponent(state.proposal.slug) : '');
      return;
    }
    const q = quorumView(r);
    setText('gov-count', q.text);
    $('gov-bar-fill').style.width = q.percent + '%';
  }

  function renderAccount() {
    const signedIn = Boolean(Auth && Auth.session());
    show('gov-signin', !signedIn);
    show('gov-account', signedIn);
    if (!signedIn || !state.elig) return;
    const e = state.elig;
    const list = $('gov-reqs');
    list.textContent = '';
    (e.requirements || []).forEach((req) => {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'row-main';
      label.textContent = req.label;
      const value = document.createElement('span');
      value.className = 'chip ' + (req.met ? 'good' : 'warn');
      value.textContent = req.met ? 'Yes' : 'Not yet';
      li.append(label, value);
      list.appendChild(li);
    });
    show('gov-voted', Boolean(e.hasVoted));
    if (e.hasVoted) {
      show('gov-form', false);
      setText('gov-my-choice', e.myChoice || '');
      setText('gov-receipt', e.receipt || '');
      return;
    }
    const ph = phase(state.status, Date.now());
    show('gov-form', Boolean(e.accountEligible) && ph.key === 'open');
    if (!e.accountEligible) setText('gov-note', 'Your account doesn’t meet every requirement yet.');
    else if (ph.key === 'upcoming') setText('gov-note', 'You can vote when voting opens.');
    else if (ph.key !== 'open') setText('gov-note', 'Voting is closed.');
    else setText('gov-note', '');
  }

  function render() {
    renderProposal();
    renderResults();
    renderAccount();
  }

  $('gov-login').addEventListener('click', async () => {
    try {
      await Auth.beginLogin({ clientId: CLIENT_ID, redirectUri: global.location.origin + '/governance/', scope: SCOPE });
    } catch (err) {
      setMsg(err.message, 'bad');
    }
  });

  $('gov-logout').addEventListener('click', async () => {
    await Auth.logout().catch(() => {});
    state.elig = null;
    setMsg('');
    render();
  });

  $('gov-copy').addEventListener('click', async () => {
    try {
      await global.navigator.clipboard.writeText($('gov-receipt').textContent);
      setMsg('Receipt copied.', 'good');
    } catch (_) {
      setMsg('Select the receipt and copy it.', 'warn');
    }
  });

  $('gov-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const picked = document.querySelector('input[name="gov-choice"]:checked');
    const choice = picked ? picked.value : '';
    if (choice !== 'YES' && choice !== 'NO') {
      setMsg('Choose YES or NO.', 'bad');
      return;
    }
    if (!global.confirm('Vote ' + choice + '? A vote can’t be changed.')) return;
    const button = $('gov-submit');
    button.disabled = true;
    setMsg('Recording your vote…');
    try {
      const res = await Auth.api('/governance/vote', { body: { choice, reason: $('gov-reason').value, client: 'web' } });
      state.elig = Object.assign({}, state.elig, { hasVoted: true, myChoice: res.choice, receipt: res.receipt });
      state.results = Object.assign({}, state.results, { totalVotes: res.totalVotes });
      render();
      setMsg('Your vote is recorded.', 'good');
    } catch (err) {
      setMsg(err.message, 'bad');
    } finally {
      button.disabled = false;
    }
  });

  (async function boot() {
    if (Auth && typeof Auth.configure === 'function') Auth.configure({ clientId: CLIENT_ID });
    try {
      if (Auth) await Auth.handleRedirect();
    } catch (err) {
      setMsg(err.message, 'bad');
    }
    try {
      const [status, proposal, results] = await Promise.all([
        getJson('/status'),
        getJson('/proposal').then((b) => b.proposal).catch(() => null),
        getJson('/results'),
      ]);
      Object.assign(state, { status, proposal, results });
    } catch (_) {
      setMsg('Governance could not load. Reload the page.', 'bad');
    }
    if (Auth && Auth.session()) {
      try {
        state.elig = await Auth.api('/governance/eligibility?client=web');
      } catch (err) {
        setMsg(err.message, 'bad');
      }
    }
    render();
  })();
})(window);
