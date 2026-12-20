/**
 * ANET Core Wallet — popup logic
 * ANET L1 reuses window.AnetWallet (same key derivation + signing the L1 verifies); BNB Smart Chain and
 * Ethereum use the keyring's EVM account (lib/keyring.js) and the fixed RPCs (lib/evm-core.js).
 * The keys stay encrypted in this extension's storage and are only decrypted in memory here to sign;
 * they are never sent anywhere.
 */
'use strict';

const API_BASE = 'https://explorer.a-network.net';
const ANET_TOKEN = '0x791055A7d52AA392eaE8De04250497f33807E46A'; // for USD price
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;
// Pinned: this wallet signs only for the A Network mainnet. The chain id the node reports is checked against it, never adopted.
const CHAIN_ID = 'anet-private-mainnet-1';
let backupKeyHex = ''; // the secret on the backup screen (recovery phrase or private key)
let tokenMetaCache = null;
let FEE_INFO = null; // GET /network/fee; null → legacy rules
let net = 'anet'; // the popup's network: 'anet' | '56' (BNB Smart Chain) | '1' (Ethereum)

const $ = (id) => document.getElementById(id);
const W = () => window.AnetWallet;
const K = () => window.AnetKeyring;
const EVM = () => window.AnetEvmCore;
const isEvm = () => net !== 'anet';
const evmChain = () => EVM().CHAINS[Number(net)];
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

/* ── onboarding ──────────────────────────────────────────────────── */
function initOnboarding() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
      $('pane-create').hidden = tab.dataset.tab !== 'create';
      $('pane-import').hidden = tab.dataset.tab !== 'import';
    });
  });

  // A new wallet is a 12-word BIP-39 phrase: ANET from the phrase as in the A Network app, EVM from m/44'/60'/0'/0/0.
  $('create-btn').addEventListener('click', async () => {
    const pw = $('create-pw').value, pw2 = $('create-pw2').value;
    if (pw.length < 8) return toast('Password must be at least 8 characters', 'err');
    if (pw !== pw2) return toast('Passwords do not match', 'err');
    const btn = $('create-btn'); btn.disabled = true;
    try {
      const phrase = await K().create(pw);
      $('create-pw').value = ''; $('create-pw2').value = '';
      showBackup('phrase', phrase, true);
    } catch (e) { toast(e.message || 'Create failed', 'err'); } finally { btn.disabled = false; }
  });

  $('import-btn').addEventListener('click', async () => {
    let secret = $('import-secret').value.trim();
    const pw = $('import-pw').value;
    if (!secret) return toast('Enter your seed phrase or key', 'err');
    if (pw.length < 8) return toast('Password must be at least 8 characters', 'err');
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
      $('import-secret').value = ''; $('import-pw').value = '';
      toast('Wallet imported', 'ok');
      openDashboard();
    } catch (e) { toast(e.message || 'Import failed', 'err'); }
  });

  $('backup-ack').addEventListener('change', (e) => { $('backup-done-btn').disabled = !e.target.checked; });
  $('copy-key-btn').addEventListener('click', () => { navigator.clipboard.writeText(backupKeyHex); toast('Copied. Clear your clipboard after saving it.', 'ok'); });
  $('backup-done-btn').addEventListener('click', () => { backupKeyHex = ''; $('backup-key').textContent = ''; openDashboard(); });
  document.querySelectorAll('[data-tip]').forEach((b) => b.addEventListener('click', () => toggleTip(b.dataset.tip, $(b.dataset.tip).hidden)));
}

// The backup screen: a phrase as numbered words, a key as text. `fresh` (just created) needs the checkbox.
function showBackup(kind, secret, fresh) {
  backupKeyHex = secret;
  $('backup-title').textContent = kind === 'phrase' ? 'Your recovery phrase' : 'Your private key';
  $('backup-text').textContent = kind === 'phrase'
    ? 'Write the words down in order and keep them offline. Anyone with them controls your funds.'
    : 'This wallet has no recovery phrase. Keep this key offline: anyone with it controls your funds.';
  const box = $('backup-key');
  box.textContent = '';
  box.className = kind === 'phrase' ? 'key-box words' : 'key-box';
  if (kind === 'phrase') {
    String(secret).split(/\s+/).forEach((w, i) => {
      const cell = document.createElement('span');
      const n = document.createElement('b'); n.textContent = String(i + 1);
      cell.append(n, document.createTextNode(w));
      box.appendChild(cell);
    });
  } else box.textContent = secret;
  $('backup-ack').checked = !fresh; $('backup-done-btn').disabled = fresh;
  show('view-backup');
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
  $('asset-list').hidden = true;
  $('evm-tip-btn').hidden = !isEvm();
  $('evm-tip-text').textContent = K() && K().evmSource() === 'phrase' ? TIP_PHRASE : TIP_KEY;
  toggleTip('evm-tip', false);
  $('names-link').hidden = isEvm();
}

async function loadEvmBalance() {
  const chain = evmChain(), id = chain.id, addr = K().evmAddress();
  $('bal-lbl').textContent = chain.symbol;
  $('bal-anet').textContent = '…';
  $('bal-ants').textContent = chain.name;
  $('bal-usd').textContent = '';
  $('dash-name').hidden = true;
  showLocked({ locked: 0, next: null });
  const list = $('asset-list');
  list.textContent = '';
  list.hidden = !chain.tokens.length;
  try {
    const wei = BigInt(await EVM().rpc(id, 'eth_getBalance', [addr, 'latest']));
    if (Number(net) !== id) return;
    $('bal-anet').textContent = EVM().formatUnits(wei, 18, 5);
  } catch (_) {
    if (Number(net) !== id) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = `${chain.name}: balance unavailable`;
  }
  chain.tokens.forEach((t) => {
    const amt = document.createElement('span'); amt.textContent = '…';
    const row = document.createElement('div'); row.className = 'asset-row';
    const sym = document.createElement('b'); sym.textContent = t.symbol;
    row.append(sym, amt); list.appendChild(row);
    EVM().tokenBalance(id, t.address, addr)
      .then((v) => { amt.textContent = EVM().formatUnits(v, t.decimals, 4); })
      .catch(() => { amt.textContent = '—'; });
  });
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
    loadUsd(anet);
    $('send-avail').textContent = `Available: ${fmt(anet, 4)} ANET`;
    $('send-avail').dataset.anet = String(anet);
    await renderAssets(data.asset_balances || {});
  } catch (e) {
    if (isEvm()) return;
    $('bal-anet').textContent = '—';
    $('bal-ants').textContent = 'balance unavailable';
    showLocked({ locked: 0, next: null });
    await renderAssets({});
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

async function renderAssets(rawBalances) {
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

  list.hidden = entries.length === 0;
  list.textContent = '';
  entries.forEach((asset) => {
    const row = document.createElement('div');
    row.className = 'asset-row';
    const sym = document.createElement('b');
    sym.textContent = asset.symbol;
    const amt = document.createElement('span');
    amt.textContent = formatAssetUnits(asset.units, asset.decimals);
    row.append(sym, amt);
    list.appendChild(row);
  });
}

async function loadUsd(anet) {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${ANET_TOKEN}`);
    const data = await res.json();
    const pair = (data.pairs || []).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
    const price = pair ? parseFloat(pair.priceUsd) : null;
    if (price && !isEvm()) $('bal-usd').textContent = '≈ $' + fmt(anet * price, 2) + ' USD';
  } catch (_) {}
}

function initDashboard() {
  $('copy-addr-btn').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('refresh-btn').addEventListener('click', openDashboard);
  $('locked-tip-btn').addEventListener('click', () => toggleLockedTip($('locked-tip').hidden));
  $('lock-btn').addEventListener('click', doLock);
  $('net-select').addEventListener('change', (e) => switchNetwork(e.target.value));
  $('nav-receive').addEventListener('click', openReceive);
  $('receive-back').addEventListener('click', openDashboard);
  $('receive-copy').addEventListener('click', () => { navigator.clipboard.writeText(currentAddress()); toast('Address copied', 'ok'); });
  $('nav-send').addEventListener('click', openSend);
  $('send-asset').addEventListener('change', showEvmAvailable);
  $('send-back').addEventListener('click', openDashboard);
  $('send-max').addEventListener('click', async () => {
    if (isEvm()) { $('send-amount').value = await evmMax(); return; }
    const avail = parseFloat($('send-avail').dataset.anet || '0');
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO) / ANTS_PER_ANET;
    $('send-amount').value = Math.max(0, avail - fee).toFixed(8);
  });
  $('send-btn').addEventListener('click', doSend);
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

function openSend() {
  const evm = isEvm();
  $('send-info').textContent = '';
  $('send-asset').hidden = !evm; $('send-asset-lbl').hidden = !evm;
  $('send-to-lbl').textContent = evm ? 'Recipient (0x…)' : 'Recipient address or .ant name';
  $('send-to').placeholder = evm ? '0x…' : 'ANET… or name.ant';
  $('send-amount-lbl').textContent = 'Amount';
  if (!evm) {
    $('send-title').textContent = 'Send ANET';
    $('send-amount-lbl').textContent = 'Amount (ANET)';
    show('view-send');
    loadBalance(W().currentAddress());
    return;
  }
  const chain = evmChain();
  $('send-title').textContent = `Send on ${chain.name}`;
  const sel = $('send-asset');
  sel.textContent = '';
  [{ symbol: chain.symbol, address: 'native' }, ...chain.tokens].forEach((t) => {
    const o = document.createElement('option'); o.value = t.address; o.textContent = t.symbol; sel.appendChild(o);
  });
  show('view-send');
  showEvmAvailable();
}

function sendToken() { return evmChain().tokens.find((t) => t.address === $('send-asset').value) || null; }

async function showEvmAvailable() {
  const chain = evmChain(), token = sendToken();
  $('send-avail').textContent = 'Available: …';
  try {
    const v = await evmAvailable(chain, token);
    $('send-avail').textContent = `Available: ${EVM().formatUnits(v, token ? token.decimals : 18, 6)} ${token ? token.symbol : chain.symbol}`;
  } catch (_) { $('send-avail').textContent = 'Balance unavailable'; }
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

async function doSend() { return isEvm() ? doSendEvm() : doSendAnet(); }

async function doSendEvm() {
  const chain = evmChain(), token = sendToken(), from = K().evmAddress();
  const to = $('send-to').value.trim();
  if (!EVM().isAddress(to)) return toast('Enter a valid 0x address', 'err');
  let amount;
  try { amount = EVM().parseUnits($('send-amount').value, token ? token.decimals : 18); } catch (e) { return toast(e.message, 'err'); }
  if (amount <= 0n) return toast('Enter an amount', 'err');
  const tx = token
    ? { from, to: token.address, value: '0x0', data: EVM().encodeTransfer(to, amount) }
    : { from, to, value: EVM().toHex(amount), data: '0x' };
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  $('send-info').textContent = '';
  try {
    const prep = await EVM().prepareTx(chain.id, tx);
    if (prep.request.gasLimit == null) throw new Error(`This transfer would fail: ${prep.estimateError}`);
    const sym = token ? token.symbol : chain.symbol;
    const summary = [
      `To: ${to}`,
      `Amount: ${EVM().formatUnits(amount, token ? token.decimals : 18, 8)} ${sym}`,
      `Network fee: ≈ ${EVM().formatUnits(prep.feeWei, 18, 8)} ${chain.symbol} (max)`,
      `Network: ${chain.name}`,
    ].join('\n');
    if (!confirm(`Send this transaction?\n\n${summary}`)) { $('send-info').textContent = 'Cancelled.'; return; }
    btn.textContent = 'Signing…';
    prep.request.nonce = Number(BigInt(await EVM().rpc(chain.id, 'eth_getTransactionCount', [from, 'pending'])));
    const hash = await K().broadcast(chain.id, await K().signTransaction(prep.request));
    const link = document.createElement('a');
    link.href = EVM().explorerTx(chain.id, hash); link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${hash.slice(0, 18)}… on ${chain.explorerName}`;
    $('send-info').textContent = '✓ Sent. ';
    $('send-info').appendChild(link);
    toast('Transaction sent', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
    setTimeout(showEvmAvailable, 3000);
  } catch (e) {
    toast(e.message || 'Send failed', 'err');
  } finally { btn.disabled = false; btn.textContent = 'Review & Send'; }
}

async function doSendAnet() {
  const amt = parseFloat($('send-amount').value);
  if (!(amt > 0)) return toast('Enter an amount', 'err');
  const amountAnts = Math.round(amt * ANTS_PER_ANET);
  const btn = $('send-btn'); btn.disabled = true; btn.textContent = 'Checking…';
  $('send-info').textContent = '';
  try {
    const mismatch = await chainError();
    if (mismatch) throw new Error(mismatch);
    const target = await resolveRecipient($('send-to').value);
    FEE_INFO = await AnetNetworkFee.load();
    const fee = AnetNetworkFee.transferFeeAnts(FEE_INFO);
    const summary = [
      target.name ? `To: ${target.name}\nResolves to: ${target.to}` : `To: ${target.to}`,
      `Amount: ${(amountAnts / ANTS_PER_ANET).toFixed(8)} ANET (${amountAnts} ANTS)`,
      `Network fee: ${AnetNetworkFee.describe(fee)}`,
      `Network: A Network Layer 1 (${CHAIN_ID})`,
    ].join('\n');
    if (!confirm(`Send this transfer?\n\n${summary}`)) { $('send-info').textContent = 'Cancelled.'; return; }
    if (target.name && (await resolveRecipient(target.name)).to !== target.to) {
      throw new Error(`${target.name} now points to a different wallet. Review the transfer again.`);
    }
    btn.textContent = 'Signing…';
    $('send-info').textContent = 'Signing transfer locally…';
    const nonce = await nextNonce(W().currentAddress());
    const signed = W().signTransfer({ to: target.to, amountAnts, nonce, feeAnts: fee, chainId: CHAIN_ID });
    $('send-info').textContent = 'Broadcasting to A Network L1…';
    const res = await fetch(`${API_BASE}/transactions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || 'Transaction rejected');
    const id = String(data.transaction_id || signed.tx_hash);
    const link = document.createElement('a');
    link.href = `${API_BASE}/explorer/accounts/${encodeURIComponent(target.to)}`;
    link.target = '_blank'; link.rel = 'noopener';
    link.textContent = `${id.slice(0, 16)}…`;
    $('send-info').textContent = `✓ Submitted to ${target.name || target.to}. Pending until the next block. Tx `;
    $('send-info').appendChild(link);
    toast('Transfer submitted', 'ok');
    $('send-to').value = ''; $('send-amount').value = '';
    setTimeout(() => loadBalance(W().currentAddress()), 1500);
  } catch (e) {
    $('send-info').textContent = '';
    toast(e.message || 'Send failed', 'err');
  } finally { btn.disabled = false; btn.textContent = 'Review & Send'; }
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
  watchSession();
  if (W() && W().onLock) W().onLock(() => route()); // the in-page auto-lock timer
  ['click', 'keydown'].forEach((type) => document.addEventListener(type, () => { if (K()) K().touch(); }));
  route();
});
