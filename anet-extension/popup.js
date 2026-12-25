/**
 * ANET Core Wallet — popup logic
 * ANET L1 (mainnet, or the testnet once test networks are shown) reuses window.AnetWallet (same key derivation +
 * signing the L1 verifies) and signs ANRC-20 transfers and pool swaps itself (lib/anet-l1.js); BNB Smart Chain and
 * Ethereum use the keyring's EVM account (lib/keyring.js) and the fixed RPCs (lib/evm-core.js), and Swap on
 * BNB Smart Chain goes through A Network's fee router (lib/swap.js).
 * The keys stay encrypted in this extension's storage and are only decrypted in memory here to sign;
 * they are never sent anywhere.
 */
'use strict';

// The Layer 1 network shown last (lib/anet-l1.js: mainnet, or the testnet once test networks are shown). Each is
// pinned to its own chain id: the chain id the node reports is checked against it, never adopted.
let API_BASE = AnetL1.NETWORKS.anet.api;
let CHAIN_ID = AnetL1.NETWORKS.anet.chainId;
let SCAN = AnetL1.NETWORKS.anet.scan; // AnetScan, on the testnet for the testnet
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;
let backupKeyHex = ''; // the secret on the backup screen (recovery phrase or private key)
let tokenMetaCache = null;
let FEE_INFO = null; // GET /network/fee; null → legacy rules
let net = 'anet'; // the popup's network: 'anet' | 'anet-test' (Layer 1) | '56' (BNB Smart Chain) | '1' (Ethereum)
let showTestnets = false; // Settings → Show test networks
let sendPlan = null; // what the send confirm screen signs
let userTokens = {}; // imported tokens per chain (lib/user-tokens.js), from chrome.storage.local
let l1Assets = {}; // ANRC-20 balances of the shown Layer 1 account (GET /accounts/:address asset_balances)
let l1Pools = null; // GET /dex/pools of the shown Layer 1 network

const $ = (id) => document.getElementById(id);
const W = () => window.AnetWallet;
const K = () => window.AnetKeyring;
const EVM = () => window.AnetEvmCore;
const isEvm = () => net === '56' || net === '1';
const isTestnet = () => net === 'anet-test';
const l1Name = () => (AnetL1.NETWORKS[net] || AnetL1.NETWORKS.anet).name;
const scan = (path) => `${SCAN}#/${path}`;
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
  $('test-pill').hidden = !isTestnet();
  $('names-link').hidden = isEvm() || isTestnet();
  $('nav-trade').hidden = isTestnet(); // the testnet has no market: test ANET has no value
  $('nav-swap').hidden = net === '1'; // Layer 1 pools and BNB Smart Chain
  $('import-token-btn').hidden = false;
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

// ANET L1: transfers, ANRC-20 transfers and swaps from GET /accounts/:address/activity, newest first, each on AnetScan.
// BNB Smart Chain and Ethereum: what this wallet sent (lib/evm-history.js), each on the explorer, which has the rest.
const L1_ACTIVITY = ['wallet_transfer', 'TokenTransferred', 'SwapExecuted'];
async function loadActivity() {
  const list = $('activity-list');
  list.textContent = '';
  if (isEvm()) {
    const chain = evmChain();
    let store = {};
    try { store = (await chrome.storage.local.get(AnetEvmHistory.KEY))[AnetEvmHistory.KEY] || {}; } catch (_) {}
    if (!isEvm() || evmChain() !== chain || dashTab !== 'activity') return;
    list.textContent = '';
    const rows = AnetEvmHistory.list(store, chain.id);
    rows.forEach((e) => list.appendChild(evmActivityRow(chain, e)));
    return listNote(rows.length ? `Sent from this wallet. Received transfers are on ${chain.explorerName}.` : `Nothing sent from this wallet on ${chain.name} yet.`,
      EVM().explorerAddress(chain.id, K().evmAddress()), `Open ${chain.explorerName}`);
  }
  const addr = W().currentAddress(), api = API_BASE;
  listNote('Loading…');
  try {
    const res = await fetch(`${api}/accounts/${encodeURIComponent(addr)}/activity?limit=50`);
    const data = await res.json().catch(() => ({}));
    await loadTokenMetadata(); // token decimals for the amounts
    if (isEvm() || API_BASE !== api || dashTab !== 'activity' || W().currentAddress() !== addr) return;
    list.textContent = '';
    const rows = (Array.isArray(data.history) ? data.history : [])
      .filter((h) => L1_ACTIVITY.includes(h.transaction_type) && (h.transaction_type === 'SwapExecuted' || h.direction === 'incoming' || h.direction === 'outgoing'))
      .filter((h) => !(h.transaction_type === 'TokenTransferred' && tokenOf(h).symbol === 'ANET')) // the node's copy of an ANET transfer
      .slice(0, 20);
    if (!rows.length) return listNote('No activity yet.');
    rows.forEach((h) => list.appendChild(activityRow(h)));
    listNote('', scan(`address/${encodeURIComponent(addr)}`), 'View all on AnetScan');
  } catch (_) {
    list.textContent = '';
    listNote('Activity is unavailable right now. Try Refresh.');
  }
}

// One Activity row: icon, title, detail and amount; a link when there is a transaction (or block) to open.
function actRow({ href, out, title, detail, amount, when }) {
  const row = document.createElement(href ? 'a' : 'div');
  row.className = 'asset-row act';
  if (href) { row.href = href; row.target = '_blank'; row.rel = 'noopener'; }
  const icon = document.createElement('span'); icon.className = `tok act-ico ${out ? 'out' : 'in'}`; icon.innerHTML = ARROW[out ? 'out' : 'in'];
  const text = document.createElement('span'); text.className = 'tok-text';
  const t = document.createElement('b'); t.textContent = title;
  const sub = document.createElement('small'); sub.textContent = detail;
  text.append(t, sub);
  const amt = document.createElement('span'); amt.className = `tok-amt ${out ? '' : 'plus'}`;
  amt.textContent = amount;
  const st = document.createElement('small'); st.textContent = when;
  amt.appendChild(st);
  row.append(icon, text, amt);
  return row;
}

const dayText = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

// The token and amount of a TokenTransferred event (its attributes, else its description).
function tokenOf(h) {
  const ea = h.event_attributes || {}, m = /^(\d+) (\S+) token transfer/.exec(String(h.description || ''));
  return { symbol: String(ea.symbol || (m ? m[2] : '')).toUpperCase(), amount: String(ea.amount || (m ? m[1] : '')) };
}

// ANRC-20 transfers and swaps are signed actions: no transaction hash, but the action's hash, which AnetScan opens.
function actionHash(h) {
  try { return String(JSON.parse((h.event_attributes || {}).auth || '{}').action_hash || ''); } catch (_) { return ''; }
}

function activityRow(h) {
  const when = h.status !== 'confirmed' ? 'Pending' : dayText(h.confirmed_at || h.created_at);
  const hash = h.tx_hash || actionHash(h);
  const href = hash ? scan(`tx/${encodeURIComponent(hash)}`) : h.block_number ? scan(`block/${encodeURIComponent(h.block_number)}`) : '';
  const decimals = (symbol) => (symbol === 'ANET' ? 8 : decimalsOf((tokenMetaCache || {})[symbol], symbol));
  if (h.transaction_type === 'SwapExecuted') {
    const ea = h.event_attributes || {};
    const [from, to] = (String(ea.direction || '') || (/swap (\S+)->(\S+)/i.exec(String(h.description || '')) || []).slice(1).join('->')).split('->');
    const amount = to && ea.amount_out ? `+${AnetL1.fromUnits(ea.amount_out, decimals(to))} ${l1Sym(to)}` : '';
    return actRow({ href, out: false, title: 'Swap', detail: from && to ? `${from} → ${to}` : 'Layer 1 DEX', amount, when });
  }
  const out = h.direction === 'outgoing';
  const party = String(out ? h.to_address : h.from_address);
  const detail = `${out ? 'To' : 'From'} ${party.slice(0, 8)}…${party.slice(-4)}`;
  if (h.transaction_type === 'TokenTransferred') {
    const t = tokenOf(h);
    const amount = t.amount ? `${out ? '−' : '+'}${AnetL1.fromUnits(t.amount, decimals(t.symbol))} ${t.symbol}` : '';
    return actRow({ href, out, title: out ? 'Sent token' : 'Received token', detail, amount, when });
  }
  const fee = out && h.to_address === AnetWalletFee.FEE_WALLET;
  return actRow({ href, out, title: fee ? 'Wallet fee' : out ? 'Sent' : 'Received', detail, amount: `${out ? '−' : '+'}${anetText(Number(h.amount) || 0)}`, when });
}

// A transaction this wallet sent on BNB Smart Chain or Ethereum, on its explorer.
function evmActivityRow(chain, e) {
  return actRow({ href: EVM().explorerTx(chain.id, e.hash), out: true, title: e.title, detail: e.detail, amount: '', when: dayText(e.at) });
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
  const api = API_BASE;
  $('bal-lbl').textContent = isTestnet() ? 'Test ANET' : 'ANET';
  $('bal-anet').textContent = '…';
  try {
    const res = await fetch(`${api}/accounts/${encodeURIComponent(addr)}`);
    const data = await res.json().catch(() => ({}));
    if (isEvm() || API_BASE !== api) return; // switched network meanwhile
    // AIP-2: the balance shown (and Send's MAX) is the spendable part; locked ANET gets its own line.
    const bal = AnetVesting.balances(data);
    const ants = bal.spendable;
    const anet = ants / ANTS_PER_ANET;
    $('bal-anet').textContent = fmt(anet, 4);
    $('bal-ants').textContent = fmt(ants, 0) + ' ANTS';
    showLocked(bal);
    $('send-avail').dataset.ants = String(ants);
    l1Assets = Object.fromEntries(Object.entries(data.asset_balances || {}).map(([s, u]) => [String(s).toUpperCase(), u]));
    await renderAssets(l1Assets, ants);
    showL1SendAsset();
  } catch (e) {
    if (isEvm() || API_BASE !== api) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = 'balance unavailable';
    showLocked({ locked: 0, next: null });
    l1Assets = {};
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

// GET /tokens/anrc20 of the shown Layer 1 network, by symbol. Only a full answer is kept, with the node it came from;
// a failure is asked again next time.
let tokenMetaApi = '';
async function loadTokenMetadata() {
  const api = API_BASE;
  if (tokenMetaCache && tokenMetaApi === api) return tokenMetaCache;
  try {
    const res = await fetch(`${api}/tokens/anrc20`);
    const rows = res.ok ? await res.json().catch(() => null) : null;
    if (!Array.isArray(rows)) return {};
    const meta = rows.reduce((acc, token) => {
      const symbol = String(token.symbol || '').toUpperCase();
      if (symbol) acc[symbol] = token;
      return acc;
    }, {});
    if (API_BASE === api) { tokenMetaCache = meta; tokenMetaApi = api; }
    return meta;
  } catch (_) {
    return {};
  }
}

// The decimals a signed ANRC-20 amount is built with: the node's token list, else the imported token, else the
// token itself (GET /tokens/anrc20/:symbol). Never a default: without an answer nothing is signed.
async function signingDecimals(symbol) {
  const known = (await loadTokenMetadata())[symbol] || AnetUserTokens.list(userTokens, CHAIN_ID).find((t) => t.symbol === symbol);
  let d = Number(known && known.decimals);
  if (!(known && Number.isInteger(d))) {
    try {
      const res = await fetch(`${API_BASE}/tokens/anrc20/${encodeURIComponent(symbol)}`);
      d = res.ok ? Number((await res.json()).decimals) : NaN;
    } catch (_) { d = NaN; }
  }
  if (!Number.isInteger(d) || d < 0 || d > 18) throw new Error(`The decimals of ${symbol} could not be read from Layer 1. Try again.`);
  return d;
}

// An ANRC-20 token's decimals for display (GET /tokens/anrc20); the Layer 1 default when the node does not list it.
function decimalsOf(meta, symbol) {
  const d = Number(meta && meta.decimals);
  return Number.isInteger(d) && d >= 0 && d <= 18 ? d : String(symbol).toUpperCase() === 'WANET' ? 8 : DEFAULT_ASSET_DECIMALS;
}

const l1Units = (symbol) => AnetL1.big((l1Assets || {})[symbol]);
// The ANRC-20 tokens of the shown Layer 1 account: those it holds, then those the user imported (even at 0).
function l1Tokens() {
  const held = Object.keys(l1Assets || {}).filter((s) => l1Units(s) > 0n);
  return [...new Set([...held, ...AnetUserTokens.list(userTokens, CHAIN_ID).map((t) => t.symbol)])].sort();
}

async function renderAssets(rawBalances, ants) {
  const list = $('asset-list');
  if (!list) return;
  const meta = await loadTokenMetadata();
  if (isEvm()) return;
  list.textContent = '';
  tokenRow({ symbol: 'ANET', name: isTestnet() ? 'Test ANET' : 'ANET', sub: `${l1Name()} · spendable`, amount: ants == null ? '—' : fmt(ants / ANTS_PER_ANET, 8) });
  l1Tokens().forEach((symbol) => tokenRow({
    symbol, name: symbol,
    sub: AnetL1.isArchived(CHAIN_ID, symbol) ? 'Archived test token · ANRC-20' : `ANRC-20 · ${l1Name()}`,
    amount: AnetL1.fromUnits(l1Units(symbol), decimalsOf(meta[symbol], symbol)),
  }));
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
  $('send-asset').addEventListener('change', () => (isEvm() ? showEvmAvailable() : showL1SendAsset()));
  $('send-back').addEventListener('click', openDashboard);
  $('send-max').addEventListener('click', async () => {
    if (isEvm()) { $('send-amount').value = await evmMax(); return; }
    const symbol = l1SendSymbol();
    if (symbol !== 'ANET') { $('send-amount').value = AnetL1.fromUnits(l1Units(symbol), decimalsOf((tokenMetaCache || {})[symbol], symbol), false); return; }
    const max = Number($('send-avail').dataset.ants || 0) - anetSendPlan(0).total;
    $('send-amount').value = (Math.max(0, max) / ANTS_PER_ANET).toFixed(8);
  });
  $('send-btn').addEventListener('click', doSend);
  $('sc-ok').addEventListener('click', confirmSend);
  $('sc-cancel').addEventListener('click', () => show('view-send'));
  $('sc-done').addEventListener('click', openDashboard);
  $('nav-trade').addEventListener('click', openTrade);
  $('trade-back').addEventListener('click', openDashboard);
  $('trade-swap').addEventListener('click', openSwap);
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
  if (signing) { $('net-select').value = net; return toast('Wait until the transaction is sent.', 'err'); }
  net = value === '56' || value === '1' || (value === 'anet-test' && showTestnets) ? value : 'anet';
  if (!isEvm()) useL1(net);
  const set = { popupNet: net };
  if (isEvm()) set.evmChainId = Number(net);
  try { await chrome.storage.local.set(set); } catch (_) {}
  openDashboard();
}

// Points the Layer 1 screens at mainnet or the testnet; what was read from the other one is dropped.
function useL1(id) {
  const n = AnetL1.NETWORKS[id] || AnetL1.NETWORKS.anet;
  if (n.api === API_BASE) return;
  API_BASE = n.api; CHAIN_ID = n.chainId; SCAN = n.scan;
  FEE_INFO = null; tokenMetaCache = null; l1Pools = null; l1Assets = {};
}

/* ── Trade: Swap here; the P2P market, the DEX and the chart on their own pages ── */
function openTrade() {
  $('trade-swap').hidden = net === '1';
  $('trade-swap-sub').textContent = isEvm() ? 'In this wallet · BNB Smart Chain' : 'In this wallet · Layer 1 pools';
  toggleTip('tip-trade', false);
  show('view-trade');
}

/* ── Import tokens: ERC-20 / BEP-20 by address, ANRC-20 (Layer 1) by symbol ── */
let importToken = null; // what Import adds, once the chain answered like a token
const importKey = () => (isEvm() ? evmChain().id : CHAIN_ID);
const importNetName = () => (isEvm() ? evmChain().name : l1Name());

async function loadUserTokens() {
  try { userTokens = (await chrome.storage.local.get(AnetUserTokens.KEY))[AnetUserTokens.KEY] || {}; } catch (_) { userTokens = {}; }
}
async function saveUserTokens(store) {
  userTokens = store;
  await chrome.storage.local.set({ [AnetUserTokens.KEY]: store });
}

function openImport() {
  const l1 = !isEvm();
  $('it-title').textContent = `Import tokens · ${importNetName()}`;
  $('it-label').textContent = l1 ? 'Token symbol' : 'Token contract address';
  $('it-address').placeholder = l1 ? 'ABC' : '0x…';
  $('it-address').value = '';
  $('it-tip-btn').dataset.tip = l1 ? 'tip-import-l1' : 'tip-import';
  showImportCheck({});
  renderImported();
  toggleTip('tip-import', false);
  toggleTip('tip-import-l1', false);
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
  if (token) [['Token', token.symbol], ...(token.name ? [['Name', token.name]] : []), ['Decimals', String(token.decimals)], ['Network', importNetName()]].forEach(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    rows.append(dt, dd);
  });
}

// EVM: the contract is read once the address is complete (bytecode, symbol, decimals). Layer 1: the node's token.
async function checkImport() {
  if (!isEvm()) return checkImportL1();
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

async function checkImportL1() {
  const symbol = $('it-address').value.trim().toUpperCase(), api = API_BASE;
  const imported = AnetUserTokens.list(userTokens, CHAIN_ID);
  if (!symbol) return showImportCheck({});
  const pre = AnetUserTokens.checkL1(imported, symbol);
  if (pre.error) return showImportCheck(pre);
  showImportCheck({ busy: true });
  let info;
  try {
    const res = await fetch(`${api}/tokens/anrc20/${encodeURIComponent(symbol)}`);
    info = res.ok ? await res.json() : res.status === 404 ? null : undefined;
  } catch (_) { info = undefined; }
  if ($('it-address').value.trim().toUpperCase() !== symbol || API_BASE !== api || isEvm()) return;
  if (info === undefined) return showImportCheck({ error: `${l1Name()} could not be reached. Try again.` });
  const checked = AnetUserTokens.checkL1(imported, symbol, info);
  showImportCheck(checked);
  if (checked.token && AnetL1.isArchived(CHAIN_ID, symbol)) $('it-info').textContent = 'An archived test token of 2026: it stays on Layer 1 but is not in use.';
}

async function addImport() {
  const token = importToken, key = importKey();
  if (!token) return;
  try { await saveUserTokens(AnetUserTokens.add(userTokens, key, token)); } catch (_) { return showImportCheck({ error: 'The token could not be saved.' }); }
  toast(`${token.symbol} imported`, 'ok');
  openDashboard();
}

function renderImported() {
  const list = $('it-list'), key = importKey(), tokens = AnetUserTokens.list(userTokens, key);
  list.textContent = '';
  list.hidden = !tokens.length;
  tokens.forEach((t) => {
    const btn = document.createElement('button'); btn.className = 'btn link danger'; btn.textContent = 'Remove';
    btn.setAttribute('aria-label', `Remove ${t.symbol}`);
    btn.addEventListener('click', async () => {
      try { await saveUserTokens(AnetUserTokens.remove(userTokens, key, t.address || t.symbol)); } catch (_) {}
      renderImported();
    });
    tokenRow({ symbol: t.symbol, name: t.symbol, sub: t.address ? shortAddr(t.address) : t.name || 'ANRC-20', amount: '' }, list).appendChild(btn);
  });
}

function openReceive() {
  const evm = isEvm();
  $('receive-title').textContent = evm ? `Receive on ${evmChain().name}` : isTestnet() ? 'Receive test ANET' : 'Receive ANET';
  $('receive-note').textContent = evm
    ? 'Your address on BNB Smart Chain and Ethereum (the same on both). Send only assets of these networks to it.'
    : isTestnet()
      ? 'Your address on the A Network testnet. Test ANET has no value: get 10 a day from the faucet at a-network.net/developers/testnet.html.'
      : 'Share this address to receive ANET / ANTS and ANRC-20 tokens on Layer 1.';
  $('receive-addr').textContent = currentAddress();
  if (evm) $('receive-name').hidden = true;
  show('view-receive');
}

// Layer 1 Send: ANET, or an ANRC-20 token the account holds or imported (the fees are paid in ANET either way).
const l1SendSymbol = () => (!$('send-asset').hidden && $('send-asset').value) || 'ANET';

async function openSend() {
  const evm = isEvm();
  $('send-info').textContent = ''; $('send-info').className = 'info';
  $('send-to-lbl').textContent = evm ? 'Recipient (0x…)' : 'Recipient address or .ant name';
  $('send-to').placeholder = evm ? '0x…' : 'ANET… or name.ant';
  $('send-amount-lbl').textContent = 'Amount';
  $('send-fee').hidden = true;
  toggleTip('tip-send-fee', false);
  const sel = $('send-asset');
  sel.textContent = '';
  if (!evm) {
    const tokens = l1Tokens();
    [['ANET', isTestnet() ? 'Test ANET' : 'ANET'], ...tokens.map((s) => [s, s])].forEach(([value, label]) => {
      const o = document.createElement('option'); o.value = value; o.textContent = label; sel.appendChild(o);
    });
    sel.value = 'ANET';
    sel.hidden = !tokens.length; $('send-asset-lbl').hidden = !tokens.length;
    $('send-title').textContent = isTestnet() ? 'Send on Testnet' : 'Send on Layer 1';
    show('view-send');
    loadBalance(W().currentAddress());
    loadTokenMetadata();
    if (!FEE_INFO) FEE_INFO = await AnetNetworkFee.load(API_BASE);
    showL1SendAsset();
    $('send-fee-amt').textContent = anetText(anetSendPlan(0).total);
    $('send-fee').hidden = false;
    return;
  }
  $('send-asset').hidden = false; $('send-asset-lbl').hidden = false;
  const chain = evmChain();
  $('send-title').textContent = `Send on ${chain.name}`;
  [{ symbol: chain.symbol, address: 'native' }, ...chainTokens(chain)].forEach((t) => {
    const o = document.createElement('option'); o.value = t.address; o.textContent = t.symbol; sel.appendChild(o);
  });
  show('view-send');
  showEvmAvailable();
}

// The amount label and "Available" line of the chosen Layer 1 asset.
function showL1SendAsset() {
  const symbol = l1SendSymbol();
  $('send-amount-lbl').textContent = `Amount (${symbol === 'ANET' && isTestnet() ? 'test ANET' : symbol})`;
  $('send-avail').textContent = symbol === 'ANET'
    ? `Available: ${anetText(Number($('send-avail').dataset.ants || 0))}`
    : `Available: ${AnetL1.fromUnits(l1Units(symbol), decimalsOf((tokenMetaCache || {})[symbol], symbol))} ${symbol}`;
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

async function doSend() { return isEvm() ? reviewSendEvm() : l1SendSymbol() === 'ANET' ? reviewSendAnet() : reviewSendToken(l1SendSymbol()); }
async function confirmSend() {
  if (sendPlan && sendPlan.kind === 'evm') return confirmSendEvm();
  return sendPlan && sendPlan.kind === 'token' ? confirmSendToken() : confirmSendAnet();
}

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

// The Layer 1 account (GET /accounts/:address); a wallet Layer 1 has never seen is empty.
async function l1Account(addr) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(addr)}`);
  if (res.status === 404) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Your balance could not be read. Try again.');
  return data;
}

// Spendable ANTS now (AIP-2: unlocked and not committed to queued transfers); a wallet Layer 1 has never seen holds 0.
async function spendableAnts(addr) {
  return AnetVesting.balances(await l1Account(addr)).spendable;
}

// A token balance of the account, read now, as a BigInt.
async function tokenUnitsNow(addr, symbol) {
  const assets = (await l1Account(addr)).asset_balances || {};
  const key = Object.keys(assets).find((s) => s.toUpperCase() === symbol);
  return AnetL1.big(key ? assets[key] : 0);
}

async function broadcastAnet(signed) {
  const res = await fetch(`${API_BASE}/transactions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || 'Transaction rejected');
  return String(data.transaction_id || signed.tx_hash);
}

// Action nonces rise strictly per wallet (the approval window keeps the same counter: approve.js).
async function nextActionNonce(wallet) {
  const key = 'lastActionNonce:' + String(wallet).toUpperCase();
  let last = 0;
  try { last = Number((await chrome.storage.local.get(key))[key]) || 0; } catch (_) {}
  const nonce = Math.max(Date.now(), last + 1);
  try { await chrome.storage.local.set({ [key]: nonce }); } catch (_) {}
  return nonce;
}

// A confirm in progress: the network cannot change until it ends (switchNetwork, Show test networks).
let signing = false;
// The Layer 1 network a plan was reviewed on, kept with the plan and checked again right before every signature.
const l1Here = () => ({ api: API_BASE, chainId: CHAIN_ID });
function sameL1(p) {
  if (p.api !== API_BASE || p.chainId !== CHAIN_ID) throw new Error('The network changed after you reviewed this. Nothing was signed: go back and review it again.');
}

// Signs a Layer 1 action request (lib/anet-l1.js) on the plan's network and posts it; returns its hash.
async function sendL1Action(p, build) {
  const nonce = await nextActionNonce(W().currentAddress());
  sameL1(p);
  const req = build((type, payload) => W().signAction(type, payload, p.chainId, nonce));
  const res = await fetch(p.api + req.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req.body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyL1Error(data.error || data.message || 'Refused by Layer 1'));
  return String(data.action_hash || data.tx_hash || req.body.auth.action_hash || '');
}

// The node's refusal, in words a user can act on.
function friendlyL1Error(message) {
  return /sessions before spending mined|native DEX/i.test(message)
    ? 'The Layer 1 DEX opens to every wallet at block 60,000. Until then only wallets with 1,000 sessions can swap.'
    : message;
}

// The ANET Core Wallet fee (lib/wallet-fee.js) of plan `p` as a transfer of its own, sent once Layer 1 accepted what
// it pays for: `nonce` is the transfer's next nonce when the caller knows it (nonce + 1 after an ANET transfer).
async function payWalletFee(p, subject, what, nonce, el = 'sc-info') {
  if (!p.plan.walletFee) return;
  try {
    const n = nonce != null ? nonce : await nextNonce(W().currentAddress());
    sameL1(p);
    const feeTx = W().signTransfer({
      to: AnetWalletFee.FEE_WALLET, amountAnts: p.plan.walletFee, nonce: n, feeAnts: p.fee, chainId: p.chainId,
      payload: { memo: AnetWalletFee.memo(subject) },
    });
    report(`ANET Core Wallet fee: ${anetText(p.plan.walletFee)}.`, await broadcastAnet(feeTx), el);
  } catch (e) {
    report(`The ANET Core Wallet fee was not sent (${e.message || 'refused'}). Your ${what} is not affected.`, '', el);
  }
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
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const plan = AnetWalletFee.plan(W().currentAddress(), amountAnts, fee);
    const spendable = await spendableAnts(W().currentAddress());
    if (plan.total > spendable) {
      throw new Error(`Not enough spendable ANET. With fees this send needs ${anetText(plan.total)}; you have ${anetText(spendable)}.`);
    }
    sendPlan = { kind: 'anet', ...l1Here(), target, amountAnts, fee, plan };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// An ANRC-20 token: the token transfer (an action with the network fee), then the wallet fee, both paid in ANET.
async function reviewSendToken(symbol) {
  $('send-info').textContent = ''; $('send-info').className = 'info';
  let decimals;
  try { decimals = await signingDecimals(symbol); } catch (e) { return sendError(e.message); }
  const amount = AnetL1.toUnits($('send-amount').value, decimals);
  if (!amount) return sendError(`Enter an amount of ${symbol} (up to ${decimals} decimals).`);
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const target = await resolveRecipient($('send-to').value);
    if (target.to === W().currentAddress()) throw new Error('Send the token to another address.');
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const plan = AnetWalletFee.plan(W().currentAddress(), 0, fee);
    await checkTokenSend(symbol, amount, plan, decimals);
    sendPlan = { kind: 'token', ...l1Here(), target, symbol, decimals, amount, fee, plan };
    showSendConfirm();
  } catch (e) {
    sendError(e.message || 'Send failed');
  } finally { btn.disabled = false; btn.textContent = 'Review'; }
}

// The token and the ANET for the fees, read now.
async function checkTokenSend(symbol, amount, plan, decimals) {
  const addr = W().currentAddress();
  const [units, spendable] = await Promise.all([tokenUnitsNow(addr, symbol), spendableAnts(addr)]);
  if (BigInt(amount) > units) throw new Error(`Not enough ${symbol}: you have ${AnetL1.fromUnits(units, decimals)}.`);
  if (plan.total > spendable) throw new Error(`Not enough spendable ANET for the fees: they need ${anetText(plan.total)}; you have ${anetText(spendable)}.`);
}

function showSendConfirm() {
  const p = sendPlan;
  let rows;
  if (p.kind === 'anet') {
    $('sc-amount').textContent = anetText(p.amountAnts);
    $('sc-to').textContent = `to ${p.target.name || shortAddr(p.target.to)}`;
    rows = [
      ['Network', l1Name()],
      ['To', p.target.name ? `${p.target.name}\n${p.target.to}` : p.target.to],
      ['Amount', anetText(p.amountAnts)],
      ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\n2 transfers` : anetText(p.plan.networkFees)],
      ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
      ['Total', anetText(p.plan.total), 'total'],
    ];
  } else if (p.kind === 'token') {
    const amount = `${AnetL1.fromUnits(p.amount, p.decimals)} ${p.symbol}`;
    $('sc-amount').textContent = amount;
    $('sc-to').textContent = `to ${p.target.name || shortAddr(p.target.to)}`;
    rows = [
      ['Network', l1Name()],
      ['To', p.target.name ? `${p.target.name}\n${p.target.to}` : p.target.to],
      ['Amount', amount],
      ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\ntoken transfer + fee transfer` : anetText(p.plan.networkFees)],
      ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
      ['Fees total', anetText(p.plan.total), 'total'],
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
  $('sc-fee-note').hidden = !((p.kind === 'anet' || p.kind === 'token') && p.plan.walletFee);
  toggleTip('tip-sc-fee', false);
  $('sc-info').textContent = ''; $('sc-info').className = 'info';
  $('sc-buttons').hidden = false;
  $('sc-ok').disabled = false; $('sc-cancel').disabled = false;
  $('sc-done').hidden = true;
  show('view-send-confirm');
}

// One line of a result, with the transaction on AnetScan when there is one (Send's screen unless `el`).
function report(text, hash, el = 'sc-info') {
  const line = document.createElement('p');
  line.textContent = hash ? `${text} ` : text;
  if (hash) {
    const link = document.createElement('a');
    link.href = scan(`tx/${encodeURIComponent(hash)}`); link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${hash.slice(0, 12)}…`;
    line.appendChild(link);
  }
  $(el).appendChild(line);
}

// The transfer, then (nonce + 1) the ANET Core Wallet fee: the fee is signed and sent only once Layer 1 has accepted
// the transfer, so a refused transfer never pays it.
async function confirmSendAnet() {
  const p = sendPlan, info = $('sc-info');
  let sent = '';
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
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
    sameL1(p);
    const signed = W().signTransfer({ to: p.target.to, amountAnts: p.amountAnts, nonce, feeAnts: p.fee, chainId: p.chainId });
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await broadcastAnet(signed);
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Sent ${anetText(p.amountAnts)} to ${p.target.name || shortAddr(p.target.to)}. Pending until the next block.`, sent);
    await payWalletFee(p, sent, 'transfer', nonce + 1);
    toast('Transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  } finally { signing = false; }
  $('sc-done').hidden = false;
}

// The ANRC-20 transfer (signed anrc20_transfer), then the wallet fee once Layer 1 accepted it.
async function confirmSendToken() {
  const p = sendPlan, info = $('sc-info');
  let sent = '';
  $('sc-ok').disabled = true; $('sc-cancel').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    if (p.target.name && (await resolveRecipient(p.target.name)).to !== p.target.to) {
      throw new Error(`${p.target.name} now points to a different wallet. Cancel and review the send again.`);
    }
    await checkTokenSend(p.symbol, p.amount, p.plan, p.decimals);
    FEE_INFO = await AnetNetworkFee.load(p.api);
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await sendL1Action(p, (sign) => AnetL1.tokenTransfer(sign, { to: p.target.to, symbol: p.symbol, amount: p.amount }, FEE_INFO)) || 'sent';
    $('sc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Sent ${AnetL1.fromUnits(p.amount, p.decimals)} ${p.symbol} to ${p.target.name || shortAddr(p.target.to)}. Pending until the next block.`, sent === 'sent' ? '' : sent);
    await payWalletFee(p, `${p.symbol} ${sent}`, 'token transfer');
    toast('Token transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Send failed'; $('sc-ok').disabled = false; $('sc-cancel').disabled = false; return; }
  } finally { signing = false; }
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
    AnetEvmHistory.record(p.chain.id, { hash, title: 'Sent', detail: `${p.amountText} ${p.sym} to ${shortAddr(p.to)}` });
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
  if (!isEvm()) return openL1Swap();
  try { S().guard(Number(net)); } catch (e) { return toast(e.message, 'err'); }
  swapLabels(false);
  ['swap-from', 'swap-to'].forEach((id, i) => {
    const sel = $(id);
    sel.textContent = '';
    S().assets().forEach((a, n) => {
      const o = document.createElement('option'); o.value = String(n); o.textContent = a.symbol; sel.appendChild(o);
    });
    sel.value = String(i); // BNB → wANET
  });
  $('swap-amount').value = '';
  $('swap-info').textContent = '';
  show('view-swap');
  renderSwapQuote();
}

function refreshSwap(e) {
  if (!isEvm() && e && e.target && e.target.id !== 'swap-amount') l1SwapPair(e.target.id);
  clearTimeout(swapTimer); swapTimer = setTimeout(renderSwapQuote, 400);
}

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
  if (!isEvm()) return renderL1Quote();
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
  if (!isEvm()) return l1SwapMax();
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
  if (!isEvm()) return reviewL1Swap();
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
  const p = swapPlan, router = () => `A Network fee router ${shortAddr(S().FEE_ROUTER)}`;
  $('swc-title').textContent = p.needsApproval ? `Approve ${p.from.symbol}` : 'Confirm swap';
  $('swc-step').textContent = p.needsApproval
    ? 'Step 1 of 2: allow the fee router to use exactly this amount. The swap follows.'
    : step2 ? 'Step 2 of 2: the swap.' : '';
  const rows = p.l1 ? l1SwapRows(p) : p.needsApproval
    ? [['Network', 'BNB Smart Chain'], ['Allowance', units(p.amountIn, p.from)], ['Spender', router()], ['Network fee', `≈ ${bnb(p.prep.feeWei)} (max)`]]
    : [['Network', 'BNB Smart Chain'], ['You pay', units(p.amountIn, p.from)], ['You receive', '≈ ' + units(p.q.out, p.to)], ['Minimum received', units(p.q.minOut, p.to)],
      ['Price impact', impactText(p.q.impact)], ['A Network fee 0.875 %', units(p.q.fee, p.from)], ['Contract', router()], ['Network fee', `≈ ${bnb(p.prep.feeWei)} (max)`]];
  const dl = $('swc-rows');
  dl.textContent = '';
  rows.forEach(([k, v, cls]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    if (cls) { dt.className = cls; dd.className = cls; }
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
  if (swapPlan && swapPlan.l1) return confirmL1Swap();
  const p = swapPlan, id = S().CHAIN_ID, info = $('swc-info');
  let sent = false;
  $('swc-ok').disabled = true;
  try {
    S().guard(Number(net));
    if (!p.needsApproval && Date.now() / 1000 > Number(p.until) - 300) throw new Error('This quote is too old. Cancel and review the swap again.');
    p.prep.request.nonce = Number(BigInt(await EVM().rpc(id, 'eth_getTransactionCount', [K().evmAddress(), 'pending'])));
    const hash = await K().broadcast(id, await K().signTransaction(p.prep.request));
    sent = true;
    AnetEvmHistory.record(id, p.needsApproval
      ? { hash, title: 'Approve', detail: `${units(p.amountIn, p.from)} for the A Network fee router` }
      : { hash, title: 'Swap', detail: `${units(p.amountIn, p.from)} → ${p.to.symbol}` });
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

/* ── swap on Layer 1: ANET ⇄ an ANRC-20 token through the native DEX pools (lib/anet-l1.js) ── */
let l1SwapSyms = []; // the swap selects' options: ANET, then each pool's token
const l1Sym = (s) => (s === 'ANET' && isTestnet() ? 'test ANET' : s);
const l1Amt = (units, decimals, symbol) => `${AnetL1.fromUnits(units, decimals)} ${l1Sym(symbol)}`;

async function loadPools() {
  if (l1Pools) return l1Pools;
  const api = API_BASE;
  const res = await fetch(`${api}/dex/pools`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data)) throw new Error('The Layer 1 pools could not be read. Try again.');
  if (api === API_BASE) l1Pools = data;
  return data;
}

// The swap screen's labels and tips: BNB Smart Chain (fee router) or Layer 1 (pools).
function swapLabels(l1) {
  $('swap-title').textContent = l1 ? `Swap on ${isTestnet() ? 'Testnet' : 'Layer 1'}` : 'Swap';
  $('swap-tip-btn').dataset.tip = l1 ? 'tip-swap-l1' : 'tip-swap';
  $('sq-min-tip-btn').dataset.tip = l1 ? 'tip-l1-min' : 'tip-sq-min';
  $('sq-fee-lbl').textContent = l1 ? 'Pool fee' : 'A Network fee 0.875 %';
  $('sq-fee-tip-btn').dataset.tip = l1 ? 'tip-l1-fee' : 'tip-sq-fee';
  $('sq-gas-lbl').textContent = l1 ? 'Fees (ANET)' : 'Network fee (gas)';
  $('sq-gas-tip-btn').dataset.tip = l1 ? 'tip-l1-fees' : 'tip-sq-gas';
  ['tip-swap', 'tip-swap-l1', 'tip-sq-min', 'tip-l1-min', 'tip-sq-fee', 'tip-l1-fee', 'tip-sq-gas', 'tip-l1-fees'].forEach((id) => toggleTip(id, false));
}

async function openL1Swap() {
  swapLabels(true);
  ['swap-from', 'swap-to'].forEach((id) => { $(id).textContent = ''; });
  $('swap-amount').value = '';
  $('swap-quote').hidden = true;
  $('swap-btn').disabled = true;
  $('swap-info').textContent = 'Reading the pools…';
  show('view-swap');
  let pools;
  try {
    [pools] = await Promise.all([loadPools(), loadTokenMetadata(), FEE_INFO ? null : AnetNetworkFee.load(API_BASE).then((i) => { FEE_INFO = i; })]);
  } catch (e) { $('swap-info').textContent = e.message; return; }
  l1SwapSyms = ['ANET', ...pools.map((p) => String(p.token_symbol || '').toUpperCase()).filter(Boolean)];
  ['swap-from', 'swap-to'].forEach((id, i) => {
    const sel = $(id);
    l1SwapSyms.forEach((s, n) => { const o = document.createElement('option'); o.value = String(n); o.textContent = s; sel.appendChild(o); });
    sel.value = String(i && l1SwapSyms.length > 1 ? 1 : 0); // ANET → the first pool's token
  });
  $('swap-info').textContent = pools.length ? '' : `${l1Name()} has no pools yet.`;
  renderSwapQuote();
}

// One side is always ANET: a token picked on one side puts ANET on the other, and ANET picked twice a token.
function l1SwapPair(changed) {
  const sym = (id) => l1SwapSyms[Number($(id).value)] || 'ANET';
  if ((sym('swap-from') === 'ANET') === (sym('swap-to') === 'ANET') && l1SwapSyms.length > 1) {
    $(changed === 'swap-to' ? 'swap-from' : 'swap-to').value = sym(changed) === 'ANET' ? '1' : '0';
  }
}

// `tokenDec`: the token's signing decimals (Review); the display ones otherwise.
function l1SwapOrder(tokenDec) {
  const from = l1SwapSyms[Number($('swap-from').value)] || 'ANET', to = l1SwapSyms[Number($('swap-to').value)] || 'ANET';
  const anetToToken = from === 'ANET', symbol = anetToToken ? to : from;
  if (tokenDec == null) tokenDec = decimalsOf((tokenMetaCache || {})[symbol], symbol);
  const fromDec = anetToToken ? 8 : tokenDec, toDec = anetToToken ? tokenDec : 8;
  return { from, to, symbol, anetToToken, fromDec, toDec, amountIn: AnetL1.toUnits($('swap-amount').value, fromDec) };
}

// POST /dex/swap/quote: what the pool gives now, its fee, the 1 % minimum and the price impact.
async function l1Quote(o) {
  const res = await fetch(`${API_BASE}/dex/swap/quote`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token_symbol: o.symbol, amount_in: o.amountIn, anet_to_token: o.anetToToken }),
  });
  const q = await res.json().catch(() => ({}));
  if (!res.ok || q.amount_out == null) throw new Error(friendlyL1Error(q.error || 'Layer 1 gave no quote for this amount.'));
  return { out: AnetL1.big(q.amount_out), minOut: AnetL1.big(q.min_out_1pct_slippage), fee: AnetL1.big(q.fee_paid), impact: (Number(q.price_impact_bps) || 0) / 100 };
}

const l1SwapPlan = () => AnetWalletFee.plan(W().currentAddress(), 0, AnetNetworkFee.transferFeeAnts(FEE_INFO));

async function renderL1Quote() {
  const seq = ++swapSeq;
  $('swap-btn').disabled = true;
  $('swap-quote').hidden = true;
  if (l1SwapSyms.length < 2) return;
  const o = l1SwapOrder();
  $('swap-avail').textContent = o.anetToToken
    ? `Available: ${anetText(Number($('send-avail').dataset.ants || 0))}`
    : `Available: ${l1Amt(l1Units(o.from), o.fromDec, o.from)}`;
  $('swap-info').textContent = '';
  if (!o.amountIn) return;
  try {
    const q = await l1Quote(o);
    if (seq !== swapSeq) return;
    $('sq-out').textContent = '≈ ' + l1Amt(q.out, o.toDec, o.to);
    $('sq-min').textContent = l1Amt(q.minOut, o.toDec, o.to);
    $('sq-impact').textContent = impactText(q.impact);
    $('sq-impact').className = q.impact > 3 ? 'warn' : '';
    $('sq-fee').textContent = l1Amt(q.fee, o.fromDec, o.from);
    $('sq-gas').textContent = anetText(l1SwapPlan().total);
    $('swap-quote').hidden = false;
    $('swap-btn').disabled = false;
  } catch (e) {
    if (seq === swapSeq) $('swap-info').textContent = e.message || 'No quote';
  }
}

// All of a token; ANET less the swap's fees.
function l1SwapMax() {
  const o = l1SwapOrder();
  $('swap-amount').value = o.anetToToken
    ? (Math.max(0, Number($('send-avail').dataset.ants || 0) - l1SwapPlan().total) / ANTS_PER_ANET).toFixed(8)
    : AnetL1.fromUnits(l1Units(o.from), o.fromDec, false);
  renderSwapQuote();
}

// The DEX must be open to this wallet, and the balances must cover the swap and its fees; then a fresh quote.
async function reviewL1Swap() {
  const btn = $('swap-btn');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const o = l1SwapOrder(await signingDecimals(l1SwapOrder().symbol));
    if (!o.amountIn) throw new Error('Enter an amount.');
    const addr = W().currentAddress();
    const [account, head] = await Promise.all([l1Account(addr), fetch(`${API_BASE}/sync/head`).then((r) => r.json()).catch(() => ({}))]);
    if (head.tip_height != null && !AnetL1.dexOpen(CHAIN_ID, head.tip_height, account.sessions)) {
      throw new Error(`${friendlyL1Error('native DEX')} Layer 1 is at block ${fmt(head.tip_height, 0)}.`);
    }
    FEE_INFO = await AnetNetworkFee.load(API_BASE);
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO), plan = l1SwapPlan();
    const needAnts = plan.total + (o.anetToToken ? Number(o.amountIn) : 0);
    const spendable = AnetVesting.balances(account).spendable;
    if (needAnts > spendable) throw new Error(`Not enough spendable ANET: this swap needs ${anetText(needAnts)} with its fees; you have ${anetText(spendable)}.`);
    if (!o.anetToToken) {
      const assets = account.asset_balances || {}, key = Object.keys(assets).find((s) => s.toUpperCase() === o.symbol);
      const have = AnetL1.big(key ? assets[key] : 0);
      if (BigInt(o.amountIn) > have) throw new Error(`Not enough ${o.symbol}: you have ${AnetL1.fromUnits(have, o.fromDec)}.`);
    }
    swapPlan = Object.assign({ l1: true, q: await l1Quote(o), fee, plan }, o, l1Here());
    showSwapConfirm(false);
  } catch (e) {
    $('swap-info').textContent = e.message;
  } finally { btn.disabled = false; btn.textContent = 'Review swap'; }
}

function l1SwapRows(p) {
  return [
    ['Network', l1Name()],
    ['You pay', l1Amt(p.amountIn, p.fromDec, p.from)],
    ['You receive', '≈ ' + l1Amt(p.q.out, p.toDec, p.to)],
    ['Minimum received', l1Amt(p.q.minOut, p.toDec, p.to)],
    ['Price impact', impactText(p.q.impact)],
    ['Pool fee', l1Amt(p.q.fee, p.fromDec, p.from)],
    ['Network fee', p.plan.walletFee ? `${anetText(p.plan.networkFees)}\nswap + fee transfer` : anetText(p.plan.networkFees)],
    ...(p.plan.walletFee ? [['ANET Core Wallet fee', anetText(p.plan.walletFee)]] : []),
    ['Fees total', anetText(p.plan.total), 'total'],
  ];
}

// The signed dex_swap (refused below the minimum), then the wallet fee once Layer 1 accepted it.
async function confirmL1Swap() {
  const p = swapPlan, info = $('swc-info');
  let sent = '';
  $('swc-ok').disabled = true;
  info.className = 'info'; info.textContent = 'Signing on this device…';
  signing = true;
  try {
    sameL1(p);
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    FEE_INFO = await AnetNetworkFee.load(p.api);
    info.textContent = 'Sending to A Network Layer 1…';
    sent = await sendL1Action(p, (sign) => AnetL1.swap(sign, {
      trader: W().currentAddress(), symbol: p.symbol, amountIn: p.amountIn, anetToToken: p.anetToToken, minOut: p.q.minOut.toString(),
    }, FEE_INFO)) || 'sent';
    $('swc-buttons').hidden = true;
    info.className = 'info ok'; info.textContent = '';
    report(`Swap sent: ${l1Amt(p.amountIn, p.fromDec, p.from)} for at least ${l1Amt(p.q.minOut, p.toDec, p.to)}. Pending until the next block.`, sent === 'sent' ? '' : sent, 'swc-info');
    await payWalletFee(p, `swap ${sent}`, 'swap', null, 'swc-info');
    toast('Swap submitted', 'ok');
  } catch (e) {
    if (!sent) { info.className = 'info err'; info.textContent = e.message || 'Swap failed'; $('swc-ok').disabled = false; return; }
  } finally { signing = false; }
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
  // Test networks: ANET Testnet in the network list (test ANET has no value; the same accounts sign for its chain id).
  $('testnets-toggle').addEventListener('change', async (e) => {
    if (signing) { e.target.checked = showTestnets; return toast('Wait until the transaction is sent.', 'err'); }
    showTestnets = !!e.target.checked;
    $('opt-testnet').hidden = !showTestnets;
    try { await chrome.storage.local.set({ 'acw:testnets': showTestnets }); } catch (_) {}
    if (!showTestnets && isTestnet()) await switchNetwork('anet');
    toast(showTestnets ? 'ANET Testnet is in the network list' : 'Test networks hidden', 'ok');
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
  $('testnets-toggle').checked = showTestnets;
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
    const s = await chrome.storage.local.get(['popupNet', 'evmChainId', 'acw:testnets']);
    showTestnets = !!s['acw:testnets'];
    if (s.popupNet === 'anet-test') net = showTestnets ? 'anet-test' : 'anet';
    else if (s.popupNet && s.popupNet !== 'anet') net = String(Number(s.evmChainId) || s.popupNet);
  } catch (_) {}
  if (isEvm() && !(EVM() && EVM().CHAINS[Number(net)])) net = 'anet';
  if (!isEvm() && !AnetL1.NETWORKS[net]) net = 'anet';
  $('opt-testnet').hidden = !showTestnets;
  useL1(isEvm() ? 'anet' : net);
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
  // keep the mirrored address in sync if a vault already exists
  if (W() && W().hasVault()) chrome.storage.local.set({ walletAddress: W().vaultAddress() });
  await loadNetwork();
  AnetNetworkFee.load(API_BASE).then((info) => { FEE_INFO = info; });
  await loadUserTokens();
  watchSession();
  if (W() && W().onLock) W().onLock(() => route()); // the in-page auto-lock timer
  ['click', 'keydown'].forEach((type) => document.addEventListener(type, () => { if (K()) K().touch(); }));
  route();
});
