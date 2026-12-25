/**
 * ANET Core Wallet — popup logic
 * ANET L1 reuses window.AnetWallet (same key derivation + signing the L1 verifies); BNB Smart Chain and
 * Ethereum use the keyring's EVM account (lib/keyring.js) and the fixed RPCs (lib/evm-core.js), and Swap on
 * BNB Smart Chain goes through A Network's fee router (lib/swap.js).
 * The keys stay encrypted in this extension's storage and are only decrypted in memory here to sign;
 * they are never sent anywhere.
 */
'use strict';

const API_BASE = 'https://explorer.a-network.net';
const SCAN_TX = 'https://a-network.net/scan.html#/tx/';
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;
// Pinned: this wallet signs only for the A Network mainnet. The chain id the node reports is checked against it, never adopted.
const CHAIN_ID = 'anet-private-mainnet-1';
let backupKeyHex = ''; // the secret on the backup screen (recovery phrase or private key)
let tokenMetaCache = null;
let FEE_INFO = null; // GET /network/fee; null → legacy rules
let net = 'anet'; // the popup's network: 'anet' | '56' (BNB Smart Chain) | '1' (Ethereum)
let sendPlan = null; // what the send confirm screen signs
let userTokens = {}; // imported tokens per chain (lib/user-tokens.js), from chrome.storage.local

const $ = (id) => document.getElementById(id);
const W = () => window.AnetWallet;
const K = () => window.AnetKeyring;
const EVM = () => window.AnetEvmCore;
const isEvm = () => net !== 'anet';
const evmChain = () => EVM().CHAINS[Number(net)];
// The chain's tokens: the wallet's own, then the ones the user imported.
const chainTokens = (chain) => [...chain.tokens, ...AnetUserTokens.list(userTokens, chain.id)];
const TIP_PHRASE = "From your recovery phrase, path m/44'/60'/0'/0/0: the same phrase shows this address in other wallets. One address for BNB Smart Chain and Ethereum.";
const TIP_KEY = 'This wallet has no recovery phrase, so this address uses the same private key as your ANET address: importing that key in another wallet shows it. One address for BNB Smart Chain and Ethereum.';

/* ── helpers ─────────────────────────────────────────────────────── */
function toast(msg, type = '') {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast ' + type; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}
function show(viewId) {
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== viewId; });
  $('lock-btn').hidden = !(W() && W().isUnlocked()) || viewId === 'view-backup';
  $('settings-btn').hidden = $('lock-btn').hidden;
}
function shortAddr(a) { return a ? a.slice(0, 8) + '…' + a.slice(-6) : ''; }
function toggleTip(id, open) {
  $(id).hidden = !open;
  document.querySelectorAll(`[data-tip="${id}"]`).forEach((b) => b.setAttribute('aria-expanded', String(open)));
}
function fmt(n, dp = 4) {
  if (n == null || !isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: dp });
}

// '' while the node is on the pinned chain, else why nothing may be signed. An unreachable node is not a mismatch.
async function chainError() {
  try {
    const res = await fetch(`${API_BASE}/sync/head`);
    const data = await res.json();
    if (data && data.chain_id && String(data.chain_id) !== CHAIN_ID) {
      return `The node reports chain "${String(data.chain_id).slice(0, 60)}", but this wallet only signs for ${CHAIN_ID}. Nothing was signed.`;
    }
  } catch (_) {}
  return '';
}

/* ── routing ─────────────────────────────────────────────────────── */
async function route() {
  const w = W();
  if (!w) { toast('Wallet module failed to load', 'err'); return; }
  if (!w.isUnlocked() && K()) { try { await K().resume(); } catch (_) {} } // unlocked elsewhere, before auto-lock
  if (w.isUnlocked()) { openDashboard(); return; }
  if (w.hasVault()) {
    $('unlock-addr').textContent = w.vaultAddress();
    show('view-unlock');
    return;
  }
  show('view-onboarding');
}

/* ── onboarding: welcome → password → recovery phrase → confirm 3 words → ready (or import) ── */
let backupFresh = false; // a new wallet's phrase must be confirmed before the wallet opens
let quiz = null; // { words, blanks: [3 positions], filled: [] }

function initOnboarding() {
  $('start-create').addEventListener('click', () => show('view-create'));
  $('start-import').addEventListener('click', () => show('view-import'));
  $('create-back').addEventListener('click', () => show('view-onboarding'));
  $('import-back').addEventListener('click', () => show('view-onboarding'));
  document.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => {
    const input = $(b.dataset.eye), shown = input.type === 'text';
    input.type = shown ? 'password' : 'text';
    b.setAttribute('aria-label', shown ? 'Show password' : 'Hide password');
  }));
  // Each button waits for a long enough password, typed twice, and the acknowledgment that nobody can reset it.
  const gate = (ids, btn, extra = () => true) => {
    const check = () => { $(btn).disabled = !($(ids[0]).value.length >= 8 && $(ids[0]).value === $(ids[1]).value && $(ids[2]).checked && extra()); };
    [...ids, 'import-secret'].forEach((id) => ['input', 'change'].forEach((t) => $(id).addEventListener(t, check)));
  };
  gate(['create-pw', 'create-pw2', 'create-ack'], 'create-btn');
  gate(['import-pw', 'import-pw2', 'import-ack'], 'import-btn', () => !!$('import-secret').value.trim());

  // A new wallet is a 12-word BIP-39 phrase: ANET from the phrase as in the A Network app, EVM from m/44'/60'/0'/0/0.
  $('create-btn').addEventListener('click', async () => {
    const pw = $('create-pw').value;
    if (pw.length < 8 || pw !== $('create-pw2').value) return toast('The passwords do not match', 'err');
    const btn = $('create-btn'); btn.disabled = true;
    try {
      const phrase = await K().create(pw);
      ['create-pw', 'create-pw2'].forEach((id) => { $(id).value = ''; });
      $('create-ack').checked = false;
      showBackup('phrase', phrase, true);
    } catch (e) { toast(e.message || 'Create failed', 'err'); btn.disabled = false; }
  });

  $('import-btn').addEventListener('click', async () => {
    let secret = $('import-secret').value.trim();
    const pw = $('import-pw').value;
    if (!secret) return toast('Enter your recovery phrase or key', 'err');
    if (pw.length < 8 || pw !== $('import-pw2').value) return toast('The passwords do not match', 'err');
    try {
      const standard = W().standardPhrase(secret);
      if (standard) {
        const asTyped = W().previewAddress(secret);
        const standardAddr = W().previewAddress(standard);
        const useStandard = window.confirm(
          'Your phrase has capital letters or extra spaces, and each version opens a different wallet.\n\n' +
          `OK: standard form (lowercase, single spaces)\n${standardAddr}\n\n` +
          `Cancel: exactly as typed\n${asTyped}\n\n` +
          'Phrases the A Network app creates today use the standard form.');
        if (useStandard) secret = standard;
      }
      await K().importSecret(secret, pw);
      ['import-secret', 'import-pw', 'import-pw2'].forEach((id) => { $(id).value = ''; });
      $('import-ack').checked = false;
      toast('Wallet imported', 'ok');
      openDashboard();
    } catch (e) { toast(e.message || 'Import failed', 'err'); }
  });

  $('backup-reveal').addEventListener('click', () => {
    $('backup-key').classList.remove('blurred');
    $('backup-reveal').hidden = true;
    $('copy-key-btn').disabled = false;
    $('backup-done-btn').disabled = false;
  });
  $('copy-key-btn').addEventListener('click', () => { navigator.clipboard.writeText(backupKeyHex); toast('Copied. Clear your clipboard after saving it.', 'ok'); });
  $('backup-done-btn').addEventListener('click', () => {
    if (backupFresh) { startQuiz(); return; }
    endBackup();
    openDashboard();
  });
  $('confirm-back').addEventListener('click', () => show('view-backup'));
  $('quiz-btn').addEventListener('click', () => { endBackup(); show('view-ready'); });
  $('ready-btn').addEventListener('click', openDashboard);
  document.querySelectorAll('[data-tip]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    toggleTip(b.dataset.tip, $(b.dataset.tip).hidden);
  }));
}

function endBackup() {
  backupKeyHex = ''; backupFresh = false; quiz = null;
  $('backup-key').textContent = '';
  $('quiz-grid').textContent = '';
}

// The backup screen: a phrase as numbered words, a key as text, hidden until Reveal. A new wallet goes on to the check.
function showBackup(kind, secret, fresh) {
  backupKeyHex = secret;
  backupFresh = !!fresh && kind === 'phrase';
  $('backup-title').textContent = kind === 'phrase' ? 'Save your recovery phrase' : 'Your private key';
  $('backup-text').textContent = kind === 'phrase'
    ? 'Write the 12 words down in order and keep them offline. Anyone with them controls your funds.'
    : 'This wallet has no recovery phrase. Keep this key offline: anyone with it controls your funds.';
  const box = $('backup-key');
  box.textContent = '';
  box.className = kind === 'phrase' ? 'key-box words blurred' : 'key-box blurred';
  if (kind === 'phrase') {
    String(secret).split(/\s+/).forEach((w, i) => {
      const cell = document.createElement('span');
      const n = document.createElement('b'); n.textContent = String(i + 1);
      cell.append(n, document.createTextNode(w));
      box.appendChild(cell);
    });
  } else box.textContent = secret;
  $('backup-reveal').hidden = false;
  $('copy-key-btn').disabled = true;
  $('backup-done-btn').disabled = true;
  $('backup-done-btn').textContent = backupFresh ? 'Continue' : 'Done';
  show('view-backup');
}

// Three random words of the new phrase are left blank; the user taps them in order.
function startQuiz() {
  const words = String(backupKeyHex).split(/\s+/);
  const blanks = new Set();
  const r = new Uint32Array(1);
  while (blanks.size < 3) { crypto.getRandomValues(r); blanks.add(r[0] % words.length); }
  quiz = { words, blanks: [...blanks].sort((a, b) => a - b), filled: [] };
  renderQuiz();
  show('view-confirm');
}

function renderQuiz() {
  const grid = $('quiz-grid');
  grid.textContent = '';
  quiz.words.forEach((w, i) => {
    const k = quiz.blanks.indexOf(i);
    const cell = document.createElement('span');
    const n = document.createElement('b'); n.textContent = String(i + 1);
    cell.append(n, document.createTextNode(k < 0 ? w : (quiz.filled[k] || '')));
    if (k >= 0) cell.className = quiz.filled[k] ? 'blank filled' : k === quiz.filled.length ? 'blank next' : 'blank';
    grid.appendChild(cell);
  });
  const choices = $('quiz-choices');
  choices.textContent = '';
  const used = quiz.filled.slice();
  quiz.blanks.map((i) => quiz.words[i]).sort().forEach((w) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = w;
    const at = used.indexOf(w);
    if (at >= 0) { used.splice(at, 1); b.disabled = true; }
    b.addEventListener('click', () => {
      const want = quiz.words[quiz.blanks[quiz.filled.length]];
      if (w !== want) { toast(`That is not word ${quiz.blanks[quiz.filled.length] + 1}. Check your written phrase.`, 'err'); return; }
      quiz.filled.push(w);
      renderQuiz();
    });
    choices.appendChild(b);
  });
  $('quiz-btn').disabled = quiz.filled.length < quiz.blanks.length;
}

/* ── unlock ──────────────────────────────────────────────────────── */
function initUnlock() {
  const doUnlock = async () => {
    const btn = $('unlock-btn'); btn.disabled = true;
    try {
      await K().unlock($('unlock-pw').value);
      $('unlock-pw').value = '';
      openDashboard();
    } catch (e) { toast('Wrong password', 'err'); } finally { btn.disabled = false; }
  };
  $('unlock-btn').addEventListener('click', doUnlock);
  $('unlock-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') doUnlock(); });
  $('forget-btn').addEventListener('click', async () => {
    if (!confirm('Remove this wallet from this browser? Make sure you have your recovery phrase or key backed up.')) return;
    await K().forget(); route();
  });
}

/* ── dashboard ───────────────────────────────────────────────────── */
async function openDashboard() {
  show('view-dashboard');
  renderAccount();
  if (isEvm()) { loadEvmBalance(); return; }
  const addr = W().currentAddress();
  loadBalance(addr);
  showPrimaryName(addr);
}

// The address of the popup's network: ANET… on L1, the EVM account on BNB Smart Chain and Ethereum.
function currentAddress() { return isEvm() ? K().evmAddress() : W().currentAddress(); }

function renderAccount() {
  const addr = currentAddress();
  $('net-select').value = net;
  $('net-icon').src = isEvm() ? `icons/chain-${net}.svg` : 'icons/icon-32.png';
  $('dash-addr').textContent = addr ? addr.slice(0, isEvm() ? 6 : 8) + '…' + addr.slice(-4) : '';
  $('dash-addr').title = addr;
  $('asset-list').textContent = ''; // the other network's rows never linger while this one loads
  $('activity-list').textContent = '';
  showTab(dashTab);
  $('evm-tip-btn').hidden = !isEvm();
  $('evm-tip-text').textContent = K() && K().evmSource() === 'phrase' ? TIP_PHRASE : TIP_KEY;
  toggleTip('evm-tip', false);
  toggleTip('tip-buy', false);
  $('names-link').hidden = isEvm();
  $('buy-row').hidden = isEvm();
  $('nav-swap').hidden = net !== '56';
  $('import-token-btn').hidden = !isEvm();
}

async function loadEvmBalance() {
  const chain = evmChain(), id = chain.id, addr = K().evmAddress();
  $('bal-lbl').textContent = chain.symbol;
  $('bal-anet').textContent = '…';
  $('bal-ants').textContent = chain.name;
  $('dash-name').hidden = true;
  showLocked({ locked: 0, next: null });
  $('asset-list').textContent = '';
  const native = tokenRow({ symbol: chain.symbol, name: chain.symbol === 'ETH' ? 'Ether' : chain.symbol, sub: chain.name, amount: '…' });
  try {
    const wei = BigInt(await EVM().rpc(id, 'eth_getBalance', [addr, 'latest']));
    if (Number(net) !== id) return;
    $('bal-anet').textContent = EVM().formatUnits(wei, 18, 5);
    native.textContent = EVM().formatUnits(wei, 18, 6);
  } catch (_) {
    if (Number(net) !== id) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = `${chain.name}: balance unavailable`;
    native.textContent = '—';
  }
  chainTokens(chain).forEach((t) => {
    const amt = tokenRow({ symbol: t.symbol, name: t.symbol, sub: chain.name, amount: '…', badge: `icons/chain-${id}.svg` });
    EVM().tokenBalance(id, t.address, addr)
      .then((v) => { amt.textContent = EVM().formatUnits(v, t.decimals, 4); })
      .catch(() => { amt.textContent = '—'; });
  });
}

// The official logos (A Network's own; the others as the DEX shows them, assets/img/tokens).
const TOKEN_LOGOS = { ANET: 'icons/icon-128.png', WANET: 'icons/icon-128.png', BNB: 'icons/tokens/bnb.png', ETH: 'icons/tokens/eth.png', USDT: 'icons/tokens/usdt.png', USDC: 'icons/tokens/usdc.png' };

// One row of a token list (the Tokens tab unless `list`): logo (a token carries its network's badge), name, network
// and amount. Returns the amount.
function tokenRow({ symbol, name, sub, amount, badge }, list = $('asset-list')) {
  const row = document.createElement('div'); row.className = 'asset-row';
  const icon = document.createElement('span'); icon.className = 'tok';
  const logo = TOKEN_LOGOS[String(symbol).toUpperCase()];
  if (logo) { const img = document.createElement('img'); img.src = logo; img.alt = ''; icon.appendChild(img); } else { icon.classList.add('initials'); icon.textContent = String(symbol).slice(0, 2).toUpperCase(); }
  if (badge) { const b = document.createElement('img'); b.className = 'badge'; b.src = badge; b.alt = ''; icon.appendChild(b); }
  const text = document.createElement('span'); text.className = 'tok-text';
  const nm = document.createElement('b'); nm.textContent = name;
  const sb = document.createElement('small'); sb.textContent = sub;
  text.append(nm, sb);
  const amt = document.createElement('span'); amt.className = 'tok-amt'; amt.textContent = amount;
  row.append(icon, text, amt);
  list.appendChild(row);
  return amt;
}

/* ── Tokens / Activity tabs ── */
let dashTab = 'tokens';
function showTab(tab) {
  dashTab = tab === 'activity' ? 'activity' : 'tokens';
  [['tab-tokens', 'tokens'], ['tab-activity', 'activity']].forEach(([id, name]) => {
    $(id).classList.toggle('active', name === dashTab);
    $(id).setAttribute('aria-selected', String(name === dashTab));
  });
  $('asset-list').hidden = dashTab !== 'tokens';
  $('activity-list').hidden = dashTab !== 'activity';
  if (dashTab === 'activity') loadActivity();
}

const ARROW = {
  out: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8.5 7H17v8.5"/></svg>',
  in: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 7L7 17"/><path d="M15.5 17H7V8.5"/></svg>',
};

function listNote(text, href, label) {
  const p = document.createElement('p'); p.className = 'empty'; p.textContent = text;
  if (href) { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label; p.append(' ', a); }
  $('activity-list').appendChild(p);
}

// ANET L1 transfers from GET /accounts/:address/activity, newest first; BNB Smart Chain and Ethereum keep theirs on the explorer.
async function loadActivity() {
  const list = $('activity-list');
  list.textContent = '';
  if (isEvm()) {
    const chain = evmChain();
    return listNote(`Your ${chain.name} transactions are on ${chain.explorerName}.`, EVM().explorerAddress(chain.id, K().evmAddress()), `Open ${chain.explorerName}`);
  }
  const addr = W().currentAddress();
  listNote('Loading…');
  try {
    const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}/activity?limit=50`);
    const data = await res.json().catch(() => ({}));
    if (isEvm() || dashTab !== 'activity' || W().currentAddress() !== addr) return;
    list.textContent = '';
    const rows = (Array.isArray(data.history) ? data.history : [])
      .filter((h) => h.transaction_type === 'wallet_transfer' && (h.direction === 'incoming' || h.direction === 'outgoing'))
      .slice(0, 20);
    if (!rows.length) return listNote('No ANET transfers yet.');
    rows.forEach((h) => list.appendChild(activityRow(h)));
    listNote('', `https://a-network.net/scan.html#/address/${encodeURIComponent(addr)}`, 'View all on AnetScan');
  } catch (_) {
    list.textContent = '';
    listNote('Activity is unavailable right now. Try Refresh.');
  }
}

function activityRow(h) {
  const out = h.direction === 'outgoing';
  const fee = out && h.to_address === AnetWalletFee.FEE_WALLET;
  const row = document.createElement(h.tx_hash ? 'a' : 'div');
  row.className = 'asset-row act';
  if (h.tx_hash) { row.href = SCAN_TX + encodeURIComponent(h.tx_hash); row.target = '_blank'; row.rel = 'noopener'; }
  const icon = document.createElement('span'); icon.className = `tok act-ico ${out ? 'out' : 'in'}`; icon.innerHTML = ARROW[out ? 'out' : 'in'];
  const text = document.createElement('span'); text.className = 'tok-text';
  const title = document.createElement('b'); title.textContent = fee ? 'Wallet fee' : out ? 'Sent' : 'Received';
  const party = String(out ? h.to_address : h.from_address);
  const sub = document.createElement('small');
  sub.textContent = `${out ? 'To' : 'From'} ${party.slice(0, 8)}…${party.slice(-4)}`;
  text.append(title, sub);
  const amt = document.createElement('span'); amt.className = `tok-amt ${out ? '' : 'plus'}`;
  amt.textContent = `${out ? '−' : '+'}${anetText(Number(h.amount) || 0)}`;
  const when = new Date(h.confirmed_at || h.created_at);
  const st = document.createElement('small');
  st.textContent = h.status !== 'confirmed' ? 'Pending' : isNaN(when) ? '' : when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  amt.appendChild(st);
  row.append(icon, text, amt);
  return row;
}

async function evmAvailable(chain, token) {
  const addr = K().evmAddress();
  if (token) return EVM().tokenBalance(chain.id, token.address, addr);
  return BigInt(await EVM().rpc(chain.id, 'eth_getBalance', [addr, 'latest']));
}

/* Same rules as the node (anet-chain docs/ANT_DOMAINS_SPEC.md §1). */
function normalizeAntName(input) {
  const lower = String(input || '').trim().replace(/[A-Z]/g, (ch) => ch.toLowerCase());
  const label = lower.endsWith('.ant') ? lower.slice(0, -4) : lower;
  if (!/^[a-z0-9-]{1,62}$/.test(label) || label.startsWith('-') || label.endsWith('-') || label.includes('--')) {
    throw new Error('Invalid .ant name');
  }
  return label + '.ant';
}

async function showPrimaryName(addr) {
  for (const id of ['dash-name', 'receive-name']) $(id).hidden = true;
  try {
    const res = await fetch(`${API_BASE}/domains/reverse/${encodeURIComponent(addr)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.name || isEvm()) return;
    for (const id of ['dash-name', 'receive-name']) {
      $(id).textContent = `Your .ant name: ${data.name}`;
      $(id).hidden = false;
    }
  } catch (_) {}
}

/* A .ant name resolves to the wallet it currently points to; transfers are
   always signed to that address, never to the name. */
async function resolveRecipient(input) {
  const raw = String(input || '').trim();
  if (!/\.ant$/i.test(raw)) {
    const to = raw.toUpperCase();
    if (!W().isValidAddress(to)) throw new Error('Enter a valid ANET address or .ant name');
    return { to, name: '' };
  }
  const name = normalizeAntName(raw);
  const res = await fetch(`${API_BASE}/domains/name/${encodeURIComponent(name)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Name lookup failed');
  if (!data.registered || !W().isValidAddress(data.resolver || '')) throw new Error(`${name} is not registered`);
  return { to: data.resolver, name };
}

async function nextNonce(addr) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}/activity?limit=1`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Number.isSafeInteger(data.next_nonce)) throw new Error(data.error || 'Could not read your next transaction nonce');
  return data.next_nonce;
}

async function loadBalance(addr) {
  $('bal-lbl').textContent = 'ANET';
  $('bal-anet').textContent = '…';
  try {
    const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}`);
    const data = await res.json().catch(() => ({}));
    if (isEvm()) return; // switched to BNB Smart Chain / Ethereum meanwhile
    // AIP-2: the balance shown (and Send's MAX) is the spendable part; locked ANET gets its own line.
    const bal = AnetVesting.balances(data);
    const ants = bal.spendable;
    const anet = ants / ANTS_PER_ANET;
    $('bal-anet').textContent = fmt(anet, 4);
    $('bal-ants').textContent = fmt(ants, 0) + ' ANTS';
    showLocked(bal);
    $('send-avail').textContent = `Available: ${anetText(ants)}`;
    $('send-avail').dataset.ants = String(ants);
    await renderAssets(data.asset_balances || {}, ants);
  } catch (e) {
    if (isEvm()) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = 'balance unavailable';
    showLocked({ locked: 0, next: null });
    await renderAssets({}, null);
  }
}

function showLocked({ locked, next }) {
  $('bal-locked').hidden = !(locked > 0);
  $('bal-locked-amt').textContent = fmt(locked / ANTS_PER_ANET, 8);
  $('locked-next').hidden = !next;
  $('locked-next').textContent = next ? `Next unlock: ${fmt(next.ants / ANTS_PER_ANET, 8)} ANET on ${next.date}.` : '';
  if (!(locked > 0)) toggleLockedTip(false);
}

function toggleLockedTip(open) {
  $('locked-tip').hidden = !open;
  $('locked-tip-btn').setAttribute('aria-expanded', String(open));
}

async function loadTokenMetadata() {
  if (tokenMetaCache) return tokenMetaCache;
  try {
    const res = await fetch(`${API_BASE}/tokens/anrc20`);
    const rows = await res.json().catch(() => []);
    tokenMetaCache = Array.isArray(rows)
      ? rows.reduce((acc, token) => {
          const symbol = String(token.symbol || '').toUpperCase();
          if (symbol) acc[symbol] = token;
          return acc;
        }, {})
      : {};
  } catch (_) {
    tokenMetaCache = {};
  }
  return tokenMetaCache;
}

function formatAssetUnits(units, decimals) {
  const amount = Number(units || 0) / Math.pow(10, decimals);
  return fmt(amount, amount >= 1 ? 6 : 8);
}

async function renderAssets(rawBalances, ants) {
  const list = $('asset-list');
  if (!list) return;
  const meta = await loadTokenMetadata();
  if (isEvm()) return;
  const entries = Object.entries(rawBalances || {})
    .map(([symbolRaw, unitsRaw]) => {
      const symbol = String(symbolRaw || '').toUpperCase();
      const units = Number(unitsRaw || 0);
      const decimals = Number(meta[symbol]?.decimals ?? (symbol === 'WANET' ? 8 : DEFAULT_ASSET_DECIMALS));
      return { symbol, units, decimals };
    })
    .filter((asset) => asset.symbol && Number.isFinite(asset.units) && asset.units > 0)
    .sort((a, b) => a.symbol.localeCompare(b.symbol));

  list.textContent = '';
  tokenRow({ symbol: 'ANET', name: 'ANET', sub: 'A Network Layer 1 · spendable', amount: ants == null ? '—' : fmt(ants / ANTS_PER_ANET, 8) });
  entries.forEach((asset) => tokenRow({ symbol: asset.symbol, name: asset.symbol, sub: 'ANRC-20 · Layer 1', amount: formatAssetUnits(asset.units, asset.decimals) }));
  // Next on Layer 1: buying and selling ANET for ANRC-20 tokens in the wallet.
  const soon = document.createElement('span'); soon.className = 'pill'; soon.textContent = 'Coming soon';
  tokenRow({ symbol: 'ANET', name: 'Buy & sell ANET', sub: 'With ANRC-20 tokens', amount: '' }).appendChild(soon);
}

function initDashboard() {
  $('copy-addr-btn').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('refresh-btn').addEventListener('click', openDashboard);
  $('tab-tokens').addEventListener('click', () => showTab('tokens'));
  $('tab-activity').addEventListener('click', () => showTab('activity'));
  $('locked-tip-btn').addEventListener('click', () => toggleLockedTip($('locked-tip').hidden));
  $('lock-btn').addEventListener('click', doLock);
  $('net-select').addEventListener('change', (e) => switchNetwork(e.target.value));
  $('nav-receive').addEventListener('click', openReceive);
  $('receive-back').addEventListener('click', openDashboard);
  $('receive-copy').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('nav-send').addEventListener('click', openSend);
  $('import-token-btn').addEventListener('click', openImport);
  $('it-back').addEventListener('click', openDashboard);
  $('it-address').addEventListener('input', checkImport);
  $('it-add').addEventListener('click', addImport);
  $('send-asset').addEventListener('change', () => showEvmAvailable());
  $('send-back').addEventListener('click', openDashboard);
  $('send-max').addEventListener('click', async () => {
    if (isEvm()) { $('send-amount').value = await evmMax(); return; }
    const max = Number($('send-avail').dataset.ants || 0) - anetSendPlan(0).total;
    $('send-amount').value = (Math.max(0, max) / ANTS_PER_ANET).toFixed(8);
  });
  $('send-btn').addEventListener('click', doSend);
  $('sc-ok').addEventListener('click', confirmSend);
  $('sc-cancel').addEventListener('click', () => show('view-send'));
  $('sc-done').addEventListener('click', openDashboard);
  $('nav-swap').addEventListener('click', openSwap);
  $('swap-back').addEventListener('click', openDashboard);
  ['swap-from', 'swap-to', 'swap-amount'].forEach((id) => $(id).addEventListener('input', refreshSwap));
  $('swap-max').addEventListener('click', swapMax);
  $('swap-btn').addEventListener('click', reviewSwap);
  $('swc-ok').addEventListener('click', confirmSwap);
  $('swc-cancel').addEventListener('click', () => { show('view-swap'); renderSwapQuote(); });
  $('swc-done').addEventListener('click', openDashboard);
  $('reveal-btn').addEventListener('click', doReveal);
  $('sites-btn').addEventListener('click', openSites);
  $('sites-back').addEventListener('click', openDashboard);
}

async function doLock() {
  if (K()) await K().lock(); else W().lock();
  route();
}

// BNB Smart Chain and Ethereum: the chain the connected sites use too (they hear chainChanged).
async function switchNetwork(value) {
  net = value === '56' || value === '1' ? value : 'anet';
  const set = { popupNet: net };
  if (isEvm()) set.evmChainId = Number(net);
  try { await chrome.storage.local.set(set); } catch (_) {}
  openDashboard();
}

/* ── Import tokens (BNB Smart Chain / Ethereum) ── */
let importToken = null; // what Import adds, once the contract answered like a token

async function loadUserTokens() {
  try { userTokens = (await chrome.storage.local.get(AnetUserTokens.KEY))[AnetUserTokens.KEY] || {}; } catch (_) { userTokens = {}; }
}
async function saveUserTokens(store) {
  userTokens = store;
  await chrome.storage.local.set({ [AnetUserTokens.KEY]: store });
}

function openImport() {
  $('it-title').textContent = `Import tokens · ${evmChain().name}`;
  $('it-address').value = '';
  showImportCheck({});
  renderImported();
  toggleTip('tip-import', false);
  show('view-import-token');
}

function showImportCheck({ error, token, busy }) {
  importToken = token || null;
  $('it-add').disabled = !token;
  const info = $('it-info');
  info.className = error ? 'info err' : 'info';
  info.textContent = error || (busy ? 'Reading the token…' : '');
  const rows = $('it-preview');
  rows.textContent = '';
  rows.hidden = !token;
  if (token) [['Token', token.symbol], ['Decimals', String(token.decimals)], ['Network', evmChain().name]].forEach(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    rows.append(dt, dd);
  });
}

// The contract is read once the address is complete: bytecode, symbol and decimals, from the network's RPCs.
async function checkImport() {
  const chain = evmChain(), address = $('it-address').value.trim();
  const imported = AnetUserTokens.list(userTokens, chain.id);
  if (!address) return showImportCheck({});
  const pre = AnetUserTokens.check(chain, imported, address);
  if (pre.error) return showImportCheck(pre);
  showImportCheck({ busy: true });
  const [code, info] = await Promise.all([
    EVM().rpc(chain.id, 'eth_getCode', [address, 'latest']).catch(() => null),
    EVM().tokenInfo(chain.id, address).catch(() => null),
  ]);
  if ($('it-address').value.trim() !== address || evmChain() !== chain) return; // the address or network changed meanwhile
  if (code == null) return showImportCheck({ error: `${chain.name} could not be reached. Try again.` });
  showImportCheck(AnetUserTokens.check(chain, imported, address, info || {}, code));
}

async function addImport() {
  const token = importToken, chain = evmChain();
  if (!token) return;
  try { await saveUserTokens(AnetUserTokens.add(userTokens, chain.id, token)); } catch (_) { return showImportCheck({ error: 'The token could not be saved.' }); }
  toast(`${token.symbol} imported`, 'ok');
  openDashboard();
}

function renderImported() {
  const list = $('it-list'), chain = evmChain(), tokens = AnetUserTokens.list(userTokens, chain.id);
  list.textContent = '';
  list.hidden = !tokens.length;
  tokens.forEach((t) => {
    const btn = document.createElement('button'); btn.className = 'btn link danger'; btn.textContent = 'Remove';
    btn.setAttribute('aria-label', `Remove ${t.symbol}`);
    btn.addEventListener('click', async () => {
      try { await saveUserTokens(AnetUserTokens.remove(userTokens, chain.id, t.address)); } catch (_) {}
      renderImported();
    });
    tokenRow({ symbol: t.symbol, name: t.symbol, sub: shortAddr(t.address), amount: '' }, list).appendChild(btn);
  });
}

function openReceive() {
  const evm = isEvm();
  $('receive-title').textContent = evm ? `Receive on ${evmChain().name}` : 'Receive ANET';
  $('receive-note').textContent = evm
    ? 'Your address on BNB Smart Chain and Ethereum (the same on both). Send only assets of these networks to it.'
    : 'Share this address to receive ANET / ANTS on Layer 1.';
  $('receive-addr').textContent = currentAddress();
  if (evm) $('receive-name').hidden = true;
  show('view-receive');
}

async function openSend() {
  const evm = isEvm();
  $('send-info').textContent = ''; $('send-info').className = 'info';
  $('send-asset').hidden = !evm; $('send-asset-lbl').hidden = !evm;
  $('send-to-lbl').textContent = evm ? 'Recipient (0x…)' : 'Recipient address or .ant name';
  $('send-to').placeholder = evm ? '0x…' : 'ANET… or name.ant';
  $('send-amount-lbl').textContent = 'Amount';
  $('send-fee').hidden = true;
  toggleTip('tip-send-fee', false);
  if (!evm) {
    $('send-title').textContent = 'Send ANET';
    $('send-amount-lbl').textContent = 'Amount (ANET)';
    show('view-send');
    loadBalance(W().currentAddress());
    if (!FEE_INFO) FEE_INFO = await AnetNetworkFee.load();
    $('send-fee-amt').textContent = anetText(anetSendPlan(0).total);
    $('send-fee').hidden = false;
    return;
  }
  const chain = evmChain();
  $('send-title').textContent = `Send on ${chain.name}`;
  const sel = $('send-asset');
  sel.textContent = '';
  [{ symbol: chain.symbol, address: 'native' }, ...chainTokens(chain)].forEach((t) => {
    const o = document.createElement('option'); o.value = t.address; o.textContent = t.symbol; sel.appendChild(o);
  });
  show('view-send');
  showEvmAvailable();
}

function sendToken() { return chainTokens(evmChain()).find((t) => t.address === $('send-asset').value) || null; }

// "Available: …" of a token (null: the native coin) under Send or Swap.
async function showEvmAvailable(el = 'send-avail', token = sendToken()) {
  const chain = evmChain();
  $(el).textContent = 'Available: …';
  try {
    const v = await evmAvailable(chain, token);
    $(el).textContent = `Available: ${EVM().formatUnits(v, token ? token.decimals : 18, 6)} ${token ? token.symbol : chain.symbol}`;
  } catch (_) { $(el).textContent = 'Balance unavailable'; }
}

// All of a token; the native coin minus twice a plain transfer's fee at today's gas price.
async function evmMax() {
  const chain = evmChain(), token = sendToken();
  try {
    let v = await evmAvailable(chain, token);
    if (!token) v -= 21000n * 2n * BigInt(await EVM().rpc(chain.id, 'eth_gasPrice', []));
    return v > 0n ? EVM().formatUnits(v, token ? token.decimals : 18, 18).replace(/,/g, '') : '0';
  } catch (_) { return ''; }
}

async function doSend() { return isEvm() ? reviewSendEvm() : reviewSendAnet(); }
async function confirmSend() { return sendPlan && sendPlan.kind === 'evm' ? confirmSendEvm() : confirmSendAnet(); }

// A Send that cannot go ahead: the reason stays under the form.
function sendError(message) {
  const info = $('send-info');
  info.className = 'info err';
  info.textContent = message;
}

// "1.5" → 150000000 ANTS; null unless a positive amount with at most 8 decimals (no float rounding).
function toAnts(text) {
  const m = /^(\d{1,9})(?:\.(\d{1,8}))?$/.exec(String(text == null ? '' : text).trim());
  if (!m) return null;
  const ants = Number(m[1]) * ANTS_PER_ANET + Number((m[2] || '').padEnd(8, '0'));
  return Number.isSafeInteger(ants) && ants > 0 ? ants : null;
}

// 150075000 → "1.50075 ANET"
function anetText(ants) {
  const whole = Math.floor(ants / ANTS_PER_ANET);
  const frac = String(ants % ANTS_PER_ANET).padStart(8, '0').replace(/0+$/, '');
  return `${whole.toLocaleString('en-US')}${frac ? `.${frac}` : ''} ANET`;
}

// What an ANET Send of `amountAnts` costs from this wallet: a network fee per transfer and the wallet fee.
function anetSendPlan(amountAnts) {
  return AnetWalletFee.plan(W().currentAddress(), amountAnts, AnetNetworkFee.transferFeeAnts(FEE_INFO));
}

// Spendable ANTS now (AIP-2: unlocked and not committed to queued transfers); a wallet Layer 1 has never seen holds 0.
async function spendableAnts(addr) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}`);
  if (res.status === 404) return 0;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Your balance could not be read. Try again.');
  return AnetVesting.balances(data).spendable;
}

async function broadcastAnet(signed) {
  const res = await fetch(`${API_BASE}/transactions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || 'Transaction rejected');
  return String(data.transaction_id || signed.tx_hash);
}

async function reviewSendEvm() {
  const chain = evmChain(), token = sendToken(), from = K().evmAddress();
  const to = $('send-to').value.trim();
  $('send-info').textContent = ''; $('send-info').className = 'info';
  if (!EVM().isAddress(to)) return sendError('Enter a valid 0x address.');
  let amount;
  try { amount = EVM().parseUnits($('send-amount').value, token ? token.decimals : 18); } catch (e) { return sendError(e.message); }
  if (amount <= 0n) return sendError('Enter an amount.');
  const tx = token
    ? { from, to: token.address, value: '0x0', data: EVM().encodeTransfer(to, amount) }
    : { from, to, value: EVM().toHex(amount), data: '0x' };
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const prep = await EVM().prepareTx(chain.id, tx);
    if (prep.request.gasLimit == null) throw new Error(`This transfer would fail: ${prep.estimateError}`);
    const sym = token ? token.symbol : chain.symbol;
    sendPlan = { kind: 'evm', chain, to, sym, amountText: EVM().formatUnits(amount, token ? token.decimals : 18, 8), prep };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// ANET L1: Send moves spendable ANET only, and the fees come from it too, so the wallet fee can always follow.
async function reviewSendAnet() {
  $('send-info').textContent = ''; $('send-info').className = 'info';
  const amountAnts = toAnts($('send-amount').value);
  if (!amountAnts) return sendError('Enter an amount in ANET (up to 8 decimals).');
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const target = await resolveRecipient($('send-to').value);
    FEE_INFO = await AnetNetworkFee.load();
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const plan = AnetWalletFee.plan(W().currentAddress(), amountAnts, fee);
    const spendable = await spendableAnts(W().currentAddress());
    if (plan.total > spendable) {
      throw new Error(`Not enough spendable ANET. With fees this send needs ${anetText(plan.total)}; you have ${anetText(spendable)}.`);
    }
    sendPlan = { kind: 'anet', target, amountAnts, fee, plan };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

function showSendConfirm() {
  const p = sendPlan;
  let rows;
  if (p.kind === 'anet') {
    $('sc-amount').textContent = anetText(p.amountAnts);
    $('sc-to').textContent = `to ${p.target.name || shortAddr(p.target.to)}`;
    rows = [
      ['Network', 'A Network Layer 1'],
      ['To', p.target.name ? `${p.target.name}\n${p.target.to}` : p.target.to],
      ['Amount', anetText(p.amountAnts)],
      ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\n2 transfers` : anetText(p.plan.networkFees)],
      ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
      ['Total', anetText(p.plan.total), 'total'],
    ];
  } else {
    $('sc-amount').textContent = `${p.amountText} ${p.sym}`;
    $('sc-to').textContent = `to ${shortAddr(p.to)}`;
    rows = [
      ['Network', p.chain.name],
      ['To', p.to],
      ['Amount', `${p.amountText} ${p.sym}`],
      ['Network fee', `≈ ${EVM().formatUnits(p.prep.feeWei, 18, 8)} ${p.chain.symbol}\nat most`],
    ];
  }
  const dl = $('sc-rows');
  dl.textContent = '';
  rows.forEach(([k, v, cls]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    if (cls) { dt.className = cls; dd.className = cls; }
    dl.append(dt, dd);
  });
  $('sc-fee-note').hidden = !(p.kind === 'anet' && p.plan.walletFee);
  toggleTip('tip-sc-fee', false);
  $('sc-info').textContent = ''; $('sc-info').className = 'info';
  $('sc-buttons').hidden = false;
  $('sc-ok').disabled = false; $('sc-cancel').disabled = false;
  $('sc-done').hidden = true;
  show('view-send-confirm');
}

// One line of a send's result, with the transaction on AnetScan when there is one.
function report(text, hash) {
  const line = document.createElement('p');
  line.textContent = hash ? `${text} ` : text;
  if (hash) {
    const link = document.createElement('a');
    link.href = SCAN_TX + encodeURIComponent(hash); link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${hash.slice(0, 12)}…`;
    line.appendChild(link);
  }
  $('sc-info').appendChild(line);
}

// The transfer, then (nonce + 1) the ANET Core Wallet fee: the fee is signed and sent only once Layer 1 has accepted
// the transfer, so a refused transfer never pays it.
async function confirmSendAnet() {
  const p = sendPlan, info = $('sc-info');
  let sent = '';
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    if (p.target.name && (await resolveRecipient(p.target.name)).to !== p.target.to) {
      throw new Error(`${p.target.name} now points to a different wallet. Cancel and review the send again.`);
    }
    // Checked again here: what Review read may have changed, and the fee must still be covered after the transfer.
    if (p.plan.total > await spendableAnts(W().currentAddress())) {
      throw new Error('Your spendable ANET changed and no longer covers this send with its fees. Cancel and review it again.');
    }
    const nonce = await nextNonce(W().currentAddress());
    const signed = W().signTransfer({ to: p.target.to, amountAnts: p.amountAnts, nonce, feeAnts: p.fee, chainId: CHAIN_ID });
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await broadcastAnet(signed);
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Sent ${anetText(p.amountAnts)} to ${p.target.name || shortAddr(p.target.to)}. Pending until the next block.`, sent);
    if (p.plan.walletFee) {
      try {
        const feeTx = W().signTransfer({
          to: AnetWalletFee.FEE_WALLET, amountAnts: p.plan.walletFee, nonce: nonce + 1, feeAnts: p.fee, chainId: CHAIN_ID,
          payload: { memo: AnetWalletFee.memo(sent) },
        });
        report(`ANET Core Wallet fee: ${anetText(p.plan.walletFee)}.`, await broadcastAnet(feeTx));
      } catch (e) {
        report(`The ANET Core Wallet fee was not sent (${e.message || 'refused'}). Your transfer is not affected.`);
      }
    }
    toast('Transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  }
  $('sc-done').hidden = false;
}

async function confirmSendEvm() {
  const p = sendPlan, info = $('sc-info'), from = K().evmAddress();
  let sent = false;
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  try {
    p.prep.request.nonce = Number(BigInt(await EVM().rpc(p.chain.id, 'eth_getTransactionCount', [from, 'pending'])));
    const hash = await K().broadcast(p.chain.id, await K().signTransaction(p.prep.request));
    sent = true;
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = `Sent ${p.amountText} ${p.sym}. `;
    info.appendChild(txLink(p.chain.id, hash));
    toast('Transaction sent', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  }
  $('sc-done').hidden = false;
}

// A transaction's explorer link (BscScan / Etherscan).
function txLink(chainId, hash) {
  const link = document.createElement('a');
  link.href = EVM().explorerTx(chainId, hash); link.target = '_blank'; link.rel = 'noopener';
  link.textContent = `${hash.slice(0, 18)}… on ${EVM().CHAINS[chainId].explorerName}`;
  return link;
}

// The receipt of a transaction, or null when it is not mined within about 90 seconds.
async function waitReceipt(chainId, hash) {
  for (let i = 0; i < 30; i++) {
    const receipt = await EVM().rpc(chainId, 'eth_getTransactionReceipt', [hash]).catch(() => null);
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return null;
}

/* ── swap (BNB Smart Chain only, through A Network's fee router: lib/swap.js) ── */
const S = () => window.AnetSwap;
let swapPlan = null; // what the confirm screen signs
let swapTimer = 0;
let swapSeq = 0;
const swapAsset = (id) => S().assets()[Number($(id).value)];
const units = (v, asset) => `${EVM().formatUnits(v, asset.decimals, 8)} ${asset.symbol}`;
const bnb = (wei) => `${EVM().formatUnits(wei, 18, 8)} BNB`;
const impactText = (pct) => (pct == null ? '—' : pct < 0.01 ? '<0.01 %' : `${pct.toFixed(2)} %`);

function openSwap() {
  try { S().guard(Number(net)); } catch (e) { return toast(e.message, 'err'); }
  ['swap-from', 'swap-to'].forEach((id, i) => {
    const sel = $(id);
    sel.textContent = '';
    S().assets().forEach((a, n) => {
      const o = document.createElement('option'); o.value = String(n); o.textContent = a.symbol; sel.appendChild(o);
    });
    sel.value = String(i); // BNB → wANET
  });
  $('swap-amount').value = '';
  show('view-swap');
  renderSwapQuote();
}

function refreshSwap() { clearTimeout(swapTimer); swapTimer = setTimeout(renderSwapQuote, 400); }

function swapOrder() {
  const from = swapAsset('swap-from'), to = swapAsset('swap-to');
  return { from, to, amountIn: EVM().parseUnits($('swap-amount').value, from.decimals) };
}

// What to sign next for a quoted swap: the exact approval when the fee router's allowance is short
// (step 1 of 2), else the swap itself. Checks the balances and that the transaction would not fail.
async function planSwap(order, q) {
  const { from, to, amountIn } = order, owner = K().evmAddress(), chain = EVM().CHAINS[S().CHAIN_ID];
  if ((await evmAvailable(chain, from.address ? from : null)) < amountIn) throw new Error(`Not enough ${from.symbol}.`);
  const needsApproval = !!from.address && (await S().allowance(from, owner)) < amountIn;
  const until = S().deadline();
  const tx = needsApproval ? S().approveTx(from, amountIn) : S().swapTx({ from, to, amountIn, amountOutMin: q.minOut, deadline: until });
  const prep = await EVM().prepareTx(chain.id, { from: owner, to: tx.to, value: EVM().toHex(tx.value), data: tx.data });
  if (prep.request.gasLimit == null) throw new Error(`This ${needsApproval ? 'approval' : 'swap'} would fail: ${prep.estimateError}`);
  const gasWei = prep.feeWei + (needsApproval ? S().SWAP_GAS * prep.request.gasPrice : 0n);
  if (prep.balanceWei < (from.address ? 0n : amountIn) + gasWei) throw new Error('Not enough BNB for the network fee.');
  return { ...order, q, needsApproval, until, prep, gasWei };
}

async function renderSwapQuote() {
  const seq = ++swapSeq;
  const from = swapAsset('swap-from');
  $('swap-btn').disabled = true;
  $('swap-quote').hidden = true;
  $('swap-info').textContent = '';
  showEvmAvailable('swap-avail', from.address ? from : null);
  if (!(parseFloat($('swap-amount').value) > 0)) return;
  try {
    const order = swapOrder();
    const q = await S().quote(order);
    if (seq !== swapSeq) return;
    $('sq-out').textContent = '≈ ' + units(q.out, order.to);
    $('sq-min').textContent = units(q.minOut, order.to);
    $('sq-impact').textContent = impactText(q.impact);
    $('sq-impact').className = q.impact > 3 ? 'warn' : '';
    $('sq-fee').textContent = units(q.fee, from);
    $('sq-gas').textContent = '…';
    $('swap-quote').hidden = false;
    const plan = await planSwap(order, q);
    if (seq !== swapSeq) return;
    $('sq-gas').textContent = '≈ ' + bnb(plan.gasWei);
    $('swap-btn').disabled = false;
  } catch (e) {
    if (seq !== swapSeq) return;
    $('sq-gas').textContent = '—';
    $('swap-info').textContent = e.message || 'No quote';
  }
}

// All of a token; BNB less the gas of two swaps at today's price.
async function swapMax() {
  const from = swapAsset('swap-from'), chain = EVM().CHAINS[S().CHAIN_ID];
  try {
    let v = await evmAvailable(chain, from.address ? from : null);
    if (!from.address) v -= 2n * S().SWAP_GAS * BigInt(await EVM().rpc(chain.id, 'eth_gasPrice', []));
    $('swap-amount').value = v > 0n ? EVM().formatUnits(v, from.decimals, 18).replace(/,/g, '') : '0';
  } catch (_) {}
  renderSwapQuote();
}

// Checks the fee router and quotes again, then shows what will be signed.
async function reviewSwap() {
  const btn = $('swap-btn');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    S().guard(Number(net));
    await S().verifyFeeRouter().catch((e) => {
      throw new Error(`Swap stopped: the A Network fee router could not be verified (${e.message}). Nothing was sent.`);
    });
    const order = swapOrder();
    swapPlan = await planSwap(order, await S().quote(order));
    showSwapConfirm(false);
  } catch (e) {
    $('swap-info').textContent = e.message;
  } finally { btn.disabled = false; btn.textContent = 'Review swap'; }
}

function showSwapConfirm(step2) {
  const p = swapPlan, router = `A Network fee router ${shortAddr(S().FEE_ROUTER)}`;
  $('swc-title').textContent = p.needsApproval ? `Approve ${p.from.symbol}` : 'Confirm swap';
  $('swc-step').textContent = p.needsApproval
    ? 'Step 1 of 2: allow the fee router to use exactly this amount. The swap follows.'
    : step2 ? 'Step 2 of 2: the swap.' : '';
  const rows = p.needsApproval
    ? [['Allowance', units(p.amountIn, p.from)], ['Spender', router]]
    : [['You pay', units(p.amountIn, p.from)], ['You receive', '≈ ' + units(p.q.out, p.to)], ['Minimum received', units(p.q.minOut, p.to)],
      ['Price impact', impactText(p.q.impact)], ['A Network fee 0.875 %', units(p.q.fee, p.from)], ['Contract', router]];
  const dl = $('swc-rows');
  dl.textContent = '';
  [['Network', 'BNB Smart Chain'], ...rows, ['Network fee', `≈ ${bnb(p.prep.feeWei)} (max)`]].forEach(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  });
  $('swc-info').textContent = '';
  $('swc-buttons').hidden = false;
  $('swc-ok').disabled = false;
  $('swc-done').hidden = true;
  show('view-swap-confirm');
}

// Signs exactly what the confirm screen shows (unlocked wallet, chain 56) and follows it on chain.
async function confirmSwap() {
  const p = swapPlan, id = S().CHAIN_ID, info = $('swc-info');
  let sent = false;
  $('swc-ok').disabled = true;
  try {
    S().guard(Number(net));
    if (!p.needsApproval && Date.now() / 1000 > Number(p.until) - 300) throw new Error('This quote is too old. Cancel and review the swap again.');
    p.prep.request.nonce = Number(BigInt(await EVM().rpc(id, 'eth_getTransactionCount', [K().evmAddress(), 'pending'])));
    const hash = await K().broadcast(id, await K().signTransaction(p.prep.request));
    sent = true;
    $('swc-buttons').hidden = true;
    const say = (text) => { info.textContent = text; info.appendChild(txLink(id, hash)); };
    say('Sent, waiting for BNB Smart Chain… ');
    const receipt = await waitReceipt(id, hash);
    const ok = !!receipt && receipt.status === '0x1';
    if (p.needsApproval && ok) {
      swapPlan = await planSwap(p, await S().quote(p));
      if (swapPlan.needsApproval) throw new Error('The approval is confirmed, but BNB Smart Chain does not show it yet. Review the swap again in a moment.');
      return showSwapConfirm(true);
    }
    if (p.needsApproval) say(receipt ? '✕ The approval failed, so the swap was not sent. ' : 'The approval is not confirmed yet, so the swap was not sent. ');
    else if (ok) say('✓ Swapped. ');
    else say(receipt ? '✕ The swap failed on chain: only the network fee was spent, no A Network fee was taken. ' : 'Sent, not confirmed yet. ');
    if (ok) toast('Swap confirmed', 'ok');
  } catch (e) {
    toast(e.message || 'Swap failed', 'err');
    if (!sent) { $('swc-ok').disabled = false; return; }
    info.append(' ' + (e.message || 'Swap failed'));
  }
  $('swc-done').hidden = false;
}

// Backup: the recovery phrase when the wallet has one, else the private key. Needs the password.
async function doReveal() {
  const pw = prompt('Enter your password to show your recovery phrase or key:');
  if (!pw) return;
  try {
    const { kind, secret } = await K().reveal(pw);
    showBackup(kind, secret, false);
  } catch (e) { toast('Wrong password', 'err'); }
}

// Sites approved for ANET L1 (window.anet) and for BNB Smart Chain / Ethereum (EIP-1193), each revocable.
async function openSites() {
  show('view-sites');
  const list = $('sites-list');
  const stored = await chrome.storage.local.get(['connectedSites', 'evmSites']);
  const groups = [['connectedSites', 'ANET L1'], ['evmSites', 'BNB Smart Chain · Ethereum']];
  list.textContent = '';
  let count = 0;
  groups.forEach(([key, label]) => {
    const sites = stored[key] || {};
    Object.keys(sites).forEach((origin) => {
      count += 1;
      const row = document.createElement('div');
      row.className = 'site-item';
      const span = document.createElement('span'); span.textContent = origin;
      const small = document.createElement('small'); small.textContent = label; span.appendChild(small);
      const btn = document.createElement('button'); btn.textContent = 'Disconnect';
      btn.addEventListener('click', async () => {
        delete sites[origin]; await chrome.storage.local.set({ [key]: sites }); openSites();
      });
      row.append(span, btn); list.appendChild(row);
    });
  });
  if (!count) {
    const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No connected sites yet.';
    list.appendChild(p);
  }
}

/* ── settings ────────────────────────────────────────────────────── */
function initSettings() {
  $('settings-btn').addEventListener('click', openSettings);
  $('settings-back').addEventListener('click', openDashboard);
  $('settings-lock').addEventListener('click', doLock);
  $('export-btn').addEventListener('click', exportAddresses);
  $('autolock-select').addEventListener('change', async (e) => {
    const min = Number(e.target.value);
    await chrome.storage.local.set({ autoLockMin: min });
    W().setAutoLockMs(min * 60000);
    if (K()) await K().touch(true);
    toast(`Auto-lock after ${min} min`, 'ok');
  });
  $('theme-select').addEventListener('change', (e) => {
    try {
      if (e.target.value === 'system') localStorage.removeItem('acw:theme');
      else localStorage.setItem('acw:theme', e.target.value);
    } catch (_) {}
    applyTheme();
  });
}

function applyTheme() {
  let t = null;
  try { t = localStorage.getItem('acw:theme'); } catch (_) {}
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
}

async function openSettings() {
  $('autolock-select').value = String(K() ? await K().autoLockMin() : 15);
  let t = 'system';
  try { t = localStorage.getItem('acw:theme') || 'system'; } catch (_) {}
  $('theme-select').value = t;
  $('version').textContent = `ANET Core Wallet ${chrome.runtime.getManifest().version}`;
  show('view-settings');
}

// Public addresses only: never a key or a phrase.
function exportAddresses() {
  const data = {
    wallet: 'ANET Core Wallet',
    exported: new Date().toISOString(),
    anet: { network: 'A Network Layer 1', address: W().currentAddress() },
    evm: {
      networks: ['BNB Smart Chain (56)', 'Ethereum (1)'],
      address: K().evmAddress(),
      derivation: K().evmSource() === 'phrase' ? "BIP-44 m/44'/60'/0'/0/0 of the recovery phrase" : 'the same private key as the ANET address',
    },
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'anet-core-wallet-addresses.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Addresses exported (public only)', 'ok');
}

// The popup opens on the network it showed last; on BNB Smart Chain / Ethereum, the chain the sites use.
async function loadNetwork() {
  try {
    const s = await chrome.storage.local.get(['popupNet', 'evmChainId']);
    if (s.popupNet && s.popupNet !== 'anet') net = String(Number(s.evmChainId) || s.popupNet);
  } catch (_) {}
  if (net !== 'anet' && !(EVM() && EVM().CHAINS[Number(net)])) net = 'anet';
}

// Auto-lock (the worker ends the session) and chain switches made by a site, while the popup is open.
function watchSession() {
  if (!chrome.storage.onChanged) return;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes['acw:session'] && !changes['acw:session'].newValue && W().isUnlocked()) {
      K().lockHere();
      route();
    }
    if (area === 'local' && changes.evmChainId && isEvm() && String(changes.evmChainId.newValue) !== net) {
      net = String(changes.evmChainId.newValue);
      if (W().isUnlocked()) openDashboard();
    }
  });
}

/* ── boot ────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  initOnboarding(); initUnlock(); initDashboard(); initSettings();
  AnetNetworkFee.load().then((info) => { FEE_INFO = info; });
  // keep the mirrored address in sync if a vault already exists
  if (W() && W().hasVault()) chrome.storage.local.set({ walletAddress: W().vaultAddress() });
  await loadNetwork();
  await loadUserTokens();
  watchSession();
  if (W() && W().onLock) W().onLock(() => route()); // the in-page auto-lock timer
  ['click', 'keydown'].forEach((type) => document.addEventListener(type, () => { if (K()) K().touch(); }));
  route();
});
