/*
 * Member Portal (portal.html): the A Network account behind every A Network website.
 *
 * Sign-in is A Network single sign-on (ANET Auth, assets/js/anet-auth.js, client "anet-portal"):
 * approval in the A Network app, email and password, or a linked EVM wallet / Pi account, all on
 * https://api.a-network.net. Only existing A Network accounts can sign in. Once signed in the
 * portal shows the account, its sign-in methods (link / unlink EVM wallets and Pi) and every
 * signed-in browser, each of which can be signed out remotely.
 */
(function (global) {
  'use strict';

  const Auth = global.AnetAuth;
  const CLIENT_ID = 'anet-portal';
  const SCOPE = 'openid wallet account';
  const REDIRECT = global.location.origin + '/portal.html';
  const METHOD_LABELS = { app: 'A Network app', password: 'Email and password', evm: 'EVM wallet', pi: 'Pi Network' };
  const L1 = 'https://explorer.a-network.net';
  // wANET (BNB Chain): BEP-20, 18 decimals; BscScan and wallets show it as ANET.
  const WANET_BSC = '0x791055A7d52AA392eaE8De04250497f33807E46A';
  const P2P_SESSIONS = 1000;

  const $ = (id) => document.getElementById(id);
  let account = null;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key === 'className') node.className = value;
      else node.setAttribute(key, value);
    });
    (children || []).forEach((child) => child && node.appendChild(child));
    return node;
  }

  function show(id, text, tone) {
    const node = $(id);
    node.textContent = text || '';
    node.className = 'pane-status' + (tone ? ' ' + tone : '');
  }

  function notice(text) {
    $('portalNotice').textContent = text;
    $('portalNotice').hidden = !text;
  }

  function fail(text) {
    $('portalError').textContent = text || '';
    $('portalError').hidden = !text;
  }

  function shortAddress(value) {
    const s = String(value || '');
    return s.length > 18 ? s.slice(0, 10) + '…' + s.slice(-6) : s;
  }

  function when(value) {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return '—';
    const minutes = Math.round((Date.now() - time) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return minutes + ' min ago';
    if (minutes < 24 * 60) return Math.round(minutes / 60) + ' h ago';
    return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function signIn(prompt) {
    show('signInStatus', 'Opening A Network sign-in…');
    const loginHint = prompt === 'login' && account && account.email ? account.email : undefined;
    Auth.beginLogin({ clientId: CLIENT_ID, redirectUri: REDIRECT, scope: SCOPE, prompt: prompt, loginHint: loginHint })
      .catch((err) => show('signInStatus', err.message || 'Could not open sign-in.', 'error'));
  }

  function signedOut(message) {
    account = null;
    $('dashboardView').hidden = true;
    $('signInView').hidden = false;
    if (message) show('signInStatus', message, 'error');
  }

  function needsReauth(err) {
    if (!err || err.status !== 403 || !err.body || err.body.error !== 'reauth_required') return false;
    $('reauthNotice').hidden = false;
    $('reauthNotice').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return true;
  }

  async function call(path, opts) {
    try {
      return await Auth.api(path, opts);
    } catch (err) {
      if (err.status === 401) {
        signedOut('Your sign-in ended. Sign in again to continue.');
        throw Object.assign(new Error(''), { handled: true });
      }
      throw err;
    }
  }

  function methodRow({ title, sub, pill, pillTone, action }) {
    return el('li', { className: 'dash-row' }, [
      el('div', { className: 'row-main' }, [
        el('span', { className: 'row-title', text: title }),
        sub ? el('span', { className: 'row-sub', text: sub }) : null,
      ]),
      pill ? el('span', { className: 'pill' + (pillTone ? ' ' + pillTone : ''), text: pill }) : null,
      action || null,
    ]);
  }

  function unlinkButton(identity, name) {
    const btn = el('button', { type: 'button', className: 'btn btn-alt btn-sm', text: 'Unlink', 'aria-label': 'Unlink ' + name });
    btn.addEventListener('click', async () => {
      if (!global.confirm('Unlink ' + name + '? It will no longer sign in to your A Network account.')) return;
      btn.disabled = true;
      try {
        await call('/oauth/identities/' + encodeURIComponent(identity.id) + '/unlink', { method: 'POST' });
        notice(name + ' was unlinked.');
        await load();
      } catch (err) {
        btn.disabled = false;
        if (!err.handled && !needsReauth(err)) show('methodStatus', err.message, 'error');
      }
    });
    return btn;
  }

  function renderMethods(data) {
    const list = $('dashMethods');
    list.replaceChildren();
    list.appendChild(methodRow({ title: 'A Network app', sub: 'Approve sign-ins on your phone', pill: 'On', pillTone: 'good' }));
    list.appendChild(methodRow({
      title: 'Email and password',
      sub: data.email || '',
      pill: data.has_password ? 'On' : 'Not set',
      pillTone: data.has_password ? 'good' : '',
    }));
    const evm = data.identities.filter((i) => i.provider === 'evm');
    const pi = data.identities.find((i) => i.provider === 'pi');
    evm.forEach((identity) => {
      list.appendChild(methodRow({
        title: 'EVM wallet',
        sub: shortAddress(identity.label) + (identity.last_used_at ? ' · used ' + when(identity.last_used_at) : ''),
        action: unlinkButton(identity, 'EVM wallet ' + shortAddress(identity.label)),
      }));
    });
    if (pi) {
      list.appendChild(methodRow({
        title: 'Pi Network',
        sub: (pi.label ? '@' + pi.label : 'Pi account') + (pi.last_used_at ? ' · used ' + when(pi.last_used_at) : ''),
        action: unlinkButton(pi, 'Pi account'),
      }));
    }
    $('linkPiBtn').hidden = Boolean(pi) || !data.pi_available;
    $('linkEvmBtn').hidden = evm.length >= 5;
  }

  function renderSessions(data) {
    const list = $('dashSessions');
    list.replaceChildren();
    if (!data.sessions.length) {
      list.appendChild(el('li', { className: 'dash-empty', text: 'No browsers are signed in.' }));
    }
    data.sessions.forEach((session) => {
      const current = session.id === data.current_session_id;
      const details = [METHOD_LABELS[session.method] || session.method];
      if (session.sites.length) details.push(session.sites.join(', '));
      if (session.ip) details.push(session.ip);
      const btn = el('button', { type: 'button', className: 'btn btn-alt btn-sm', text: 'Sign out', 'aria-label': 'Sign out ' + session.browser });
      btn.addEventListener('click', async () => {
        if (!global.confirm('Sign out ' + session.browser + (current ? ' (this browser)' : '') + ' from every A Network site?')) return;
        btn.disabled = true;
        try {
          await call('/oauth/sessions/' + encodeURIComponent(session.id) + '/revoke', { method: 'POST' });
          if (current) return Auth.signOutEverywhere(REDIRECT);
          notice(session.browser + ' was signed out.');
          await load();
        } catch (err) {
          btn.disabled = false;
          if (!err.handled) show('sessionStatus', err.message, 'error');
        }
      });
      list.appendChild(el('li', { className: 'dash-row session-row' }, [
        el('div', { className: 'row-main' }, [
          el('span', { className: 'row-title', text: session.browser }),
          el('span', { className: 'row-sub', text: details.join(' · ') }),
          el('span', { className: 'row-sub', text: 'Active ' + when(session.last_seen_at) + ' · signed in ' + when(session.created_at) }),
        ]),
        current ? el('span', { className: 'pill good', text: 'This browser' }) : null,
        btn,
      ]));
    });
    $('revokeOthersBtn').hidden = data.sessions.length < 2;
  }

  // Integer amounts as decimal text, without float rounding.
  function units(value, decimals, shown) {
    const scale = 10n ** BigInt(decimals);
    const big = BigInt(value || 0);
    const fraction = (big % scale).toString().padStart(decimals, '0').slice(0, shown).replace(/0+$/, '');
    return (big / scale).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
  }

  async function renderPortfolio(data) {
    const wallet = data.wallet_address;
    if (!wallet) {
      show('portfolioStatus', 'This account has no wallet yet.');
      return;
    }
    try {
      const res = await fetch(L1 + '/accounts/' + encodeURIComponent(wallet));
      if (!res.ok) throw new Error('Layer 1 answered ' + res.status);
      const l1 = await res.json();
      $('pfAnet').textContent = units(l1.ants_balance, 8, 8) + ' ANET';
      $('pfAnetSub').textContent = 'Unlocked ' + units(l1.unlocked_ants, 8, 8) + ' · Locked ' + units(l1.locked_ants, 8, 8);
      $('pfWanetL1').textContent = units((l1.asset_balances || {}).WANET, 8, 8) + ' wANET';
      const sessions = Number(l1.sessions || 0);
      $('pfSessions').textContent = sessions.toLocaleString('en-US');
      const canSell = sessions >= P2P_SESSIONS;
      $('pfP2p').textContent = canSell ? 'Can sell P2P' : '1,000 to sell P2P';
      $('pfP2p').className = 'pill' + (canSell ? ' good' : '');
      $('pfP2p').hidden = false;
    } catch (err) {
      show('portfolioStatus', 'Layer 1 could not be read right now. Try again later.', 'error');
    }
    const evm = data.identities
      .filter((identity) => identity.provider === 'evm' && /^0x[0-9a-fA-F]{40}$/.test(identity.label || ''))
      .map((identity) => identity.label);
    if (!evm.length) {
      $('pfWanetBscSub').textContent = 'Link an EVM wallet to see it';
      return;
    }
    try {
      const balances = await Promise.all(evm.map((address) => global.AnetRpc.call(56, 'eth_call', [
        { to: WANET_BSC, data: '0x70a08231' + address.slice(2).toLowerCase().padStart(64, '0') },
        'latest',
      ])));
      const total = balances.reduce((sum, hex) => sum + BigInt(hex && hex !== '0x' ? hex : '0x0'), 0n);
      $('pfWanetBsc').textContent = units(total, 18, 8) + ' wANET';
      $('pfWanetBscSub').textContent = evm.length === 1 ? 'In ' + shortAddress(evm[0]) : 'In ' + evm.length + ' linked EVM wallets';
    } catch (err) {
      $('pfWanetBscSub').textContent = 'BNB Chain could not be read right now';
    }
  }

  function render(data) {
    account = data;
    $('signInView').hidden = true;
    $('dashboardView').hidden = false;
    $('dashEmail').textContent = data.email || 'Signed in';
    $('dashEmailRow').textContent = data.email || '—';
    $('dashWallet').textContent = data.wallet_address || '—';
    $('dashSince').textContent = data.member_since ? new Date(data.member_since).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
    const badge = { blue: 'Blue badge', gold: 'Gold badge' }[data.badge];
    $('dashBadge').textContent = badge || 'No badge';
    $('dashBadge').className = 'pill' + (badge ? ' good' : '');
    $('dashProfile').href = data.wallet_address ? 'profile.html?wallet=' + encodeURIComponent(data.wallet_address) : 'profile.html';
    renderMethods(data);
    renderSessions(data);
    renderPortfolio(data);
  }

  async function load() {
    try {
      render(await call('/oauth/account'));
    } catch (err) {
      if (!err.handled) fail(err.message || 'Could not load your account.');
    }
  }

  function hexOf(text) {
    return '0x' + Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function linkEvm() {
    const eth = global.ethereum;
    show('methodStatus', '');
    if (!eth || typeof eth.request !== 'function') {
      show('methodStatus', 'No EVM wallet found. Open this page in your wallet app’s browser (MetaMask, OKX Wallet, Trust Wallet) or install a wallet extension.', 'error');
      return;
    }
    const btn = $('linkEvmBtn');
    btn.disabled = true;
    try {
      const accounts = await eth.request({ method: 'eth_requestAccounts' });
      const address = accounts && accounts[0];
      if (!address) throw new Error('Your wallet did not share an address.');
      const chainId = await eth.request({ method: 'eth_chainId' }).catch(() => '0x1');
      const challenge = await call('/oauth/identities/evm/challenge', { body: { address, chain_id: String(chainId || '0x1') } });
      show('methodStatus', 'Confirm the message in your wallet. It is free and moves nothing.');
      const signature = await eth.request({ method: 'personal_sign', params: [hexOf(challenge.message), address] });
      await call('/oauth/identities/evm', { body: { id: challenge.id, signature } });
      show('methodStatus', '');
      notice('EVM wallet ' + shortAddress(address) + ' can now sign in to your account.');
      await load();
    } catch (err) {
      if (err.handled || needsReauth(err)) return;
      const cancelled = err && (err.code === 4001 || err.code === 'ACTION_REJECTED');
      show('methodStatus', cancelled ? 'You cancelled the request in your wallet.' : (err.message || 'Could not link the wallet.'), 'error');
    } finally {
      btn.disabled = false;
    }
  }

  function readHashFlag() {
    const match = /^#pi=(linked|reauth|unavailable)$/.exec(global.location.hash);
    if (!match) return null;
    global.history.replaceState(null, '', global.location.pathname + global.location.search);
    return match[1];
  }

  async function init() {
    if (!Auth) return fail('The sign-in script did not load. Reload the page.');
    Auth.configure({ clientId: CLIENT_ID });
    const flag = readHashFlag();

    $('signInBtn').addEventListener('click', () => signIn());
    $('reauthBtn').addEventListener('click', () => signIn('login'));
    $('signOutBtn').addEventListener('click', () => Auth.signOutEverywhere(REDIRECT));
    $('linkEvmBtn').addEventListener('click', linkEvm);
    $('linkPiBtn').addEventListener('click', () => global.location.assign(Auth.API + '/oauth/link/pi'));
    $('revokeOthersBtn').addEventListener('click', async () => {
      if (!global.confirm('Sign out every other browser from every A Network site?')) return;
      try {
        const res = await call('/oauth/sessions/revoke-others', { method: 'POST' });
        notice(res.revoked === 1 ? '1 browser was signed out.' : res.revoked + ' browsers were signed out.');
        await load();
      } catch (err) {
        if (!err.handled) show('sessionStatus', err.message, 'error');
      }
    });

    try {
      await Auth.handleRedirect();
    } catch (err) {
      fail(err.message);
    }
    if (!Auth.session()) {
      signedOut(flag === 'reauth' ? 'Sign in with your email and password to link your Pi account.' : '');
      return;
    }
    await load();
    if (flag === 'linked') notice('Your Pi account can now sign in to your A Network account.');
    if (flag === 'unavailable') show('methodStatus', 'Pi sign-in is not available yet.', 'error');
    if (flag === 'reauth') {
      $('reauthText').textContent = 'For your security, sign in again with your email and password, then link Pi.';
      $('reauthNotice').hidden = false;
    }
  }

  global.AnetPortal = { units };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
