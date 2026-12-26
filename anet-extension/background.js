/**
 * ANET Core Wallet — background service worker
 *
 * Coordinates dapp requests coming from content-script ports (window.anet for the ANET L1, and the EIP-1193
 * provider for the EVM networks of lib/evm-core.js) and opens approval windows for anything sensitive (connect /
 * sign / send). The private keys NEVER touch this worker: signing happens inside the approval window (an
 * extension document that owns the encrypted vault). Only the public addresses are mirrored into
 * chrome.storage.local so the worker can answer reads. It also ends the unlocked session on auto-lock.
 */
'use strict';

importScripts('lib/vesting.js', 'lib/evm-core.js');

const API_BASE = 'https://explorer.a-network.net';
const ANTS_PER_ANET = 100000000;
const DEFAULT_ASSET_DECIMALS = 8;

const ports = new Set();               // active content-script ports
const pending = new Map();             // reqId → { port, pageId, method, params, origin }

/* ── storage helpers ─────────────────────────────────────────────── */
function getLocal(keys) { return chrome.storage.local.get(keys); }
function setLocal(obj) { return chrome.storage.local.set(obj); }

async function connectedSites() { return (await getLocal('connectedSites')).connectedSites || {}; }
// A site keeps the accounts the user connected it for (MetaMask-style) and sees the open account only if it is one of
// them. Sites connected before 1.9.0 (`true`, or no list) stand for Account 1, the only account then (walletMain /
// evmMain, mirrored by lib/keyring.js).
function granted(entry, address, main) {
  if (!entry || !address) return false;
  const list = entry === true || !Array.isArray(entry.accounts) ? [main || address] : entry.accounts;
  return list.some((a) => String(a || '').toLowerCase() === String(address).toLowerCase());
}
function withAccount(entry, address, main) {
  const base = entry && entry !== true ? entry : {};
  const list = Array.isArray(base.accounts) ? base.accounts : entry ? [main || address] : [];
  return Object.assign({}, base, { since: base.since || Date.now(), accounts: [...new Set([...list, address])] });
}
async function addSite(origin, address) {
  const s = await getLocal(['connectedSites', 'walletMain']);
  const sites = s.connectedSites || {};
  sites[origin] = withAccount(sites[origin], address, s.walletMain || '');
  await setLocal({ connectedSites: sites });
}
async function removeSite(origin) {
  const sites = await connectedSites(); delete sites[origin]; await setLocal({ connectedSites: sites });
}
async function walletAddress() { return (await getLocal('walletAddress')).walletAddress || ''; }

// EVM: one connection list and one active chain (any network of lib/evm-core.js) for all sites, as the popup's
// network switcher shows.
const EVM = AnetEvmCore;
async function evmSites() { return (await getLocal('evmSites')).evmSites || {}; }
async function evmAddress() { return (await getLocal('evmAddress')).evmAddress || ''; }
async function evmChainId() {
  const id = Number((await getLocal('evmChainId')).evmChainId);
  return EVM.CHAINS[id] ? id : EVM.DEFAULT_CHAIN;
}
async function addEvmSite(origin, address) {
  const s = await getLocal(['evmSites', 'evmMain']);
  const sites = s.evmSites || {};
  sites[origin] = withAccount(sites[origin], address, s.evmMain || '');
  await setLocal({ evmSites: sites });
}
async function removeEvmSite(origin) {
  const sites = await evmSites(); if (!sites[origin]) return; delete sites[origin]; await setLocal({ evmSites: sites });
}

/* ── dapp request handling ───────────────────────────────────────── */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'anet-page') return;
  ports.add(port);
  port.onMessage.addListener((msg) => handlePageRequest(port, msg));
  port.onDisconnect.addListener(() => ports.delete(port));
});

// The page's origin as the browser reports it for the connection. The `origin` field in the message
// body comes from the page's side of the port and is never trusted.
function senderOrigin(port) {
  const sender = port.sender || {};
  if (sender.origin && sender.origin !== 'null') return sender.origin;
  try { return new URL(sender.url).origin; } catch (_) { return ''; }
}

async function handlePageRequest(port, msg) {
  const { id, method, params } = msg || {};
  const origin = senderOrigin(port);
  port._origin = origin;
  const reply = (result, error) => { try { port.postMessage({ type: 'response', id, result, error }); } catch (_) {} };

  if (msg && msg.ns === 'evm') return handleEvmRequest(port, origin, id, method, msg.params);
  try {
    if (!origin) throw new Error('Unknown page origin.');
    // One read of the open account and of the site's grant: the account checked is the one answered, read and
    // bound to an approval (another account may be opened at any moment).
    const s = await getLocal(['connectedSites', 'walletAddress', 'walletMain']);
    const addr = s.walletAddress || '';
    const connected = granted((s.connectedSites || {})[origin], addr, s.walletMain || '');
    switch (method) {
      case 'getAddress':
        return reply(connected ? addr : null);
      case 'getBalance': {
        if (!connected) throw new Error('Not connected. Call anet.connect() first.');
        return reply(await fetchBalance(addr));
      }
      case 'disconnect': {
        await removeSite(origin);
        broadcast(origin, 'disconnect', null);
        return reply({ ok: true });
      }
      case 'connect': {
        if (!addr) throw new Error('No ANET wallet set up. Open the ANET Core Wallet extension to create one.');
        if (connected) return reply({ address: addr });
        return openApproval(port, id, 'connect', { origin }, origin, { account: addr });
      }
      case 'signAction':
      case 'signTransfer': {
        if (!connected) throw new Error('Not connected. Call anet.connect() first.');
        if (method === 'signAction' && !validActionType((params || {}).actionType)) throw new Error('Invalid action type.');
        return openApproval(port, id, method, params || {}, origin, { account: addr });
      }
      default:
        throw new Error('Unsupported method: ' + method);
    }
  } catch (e) {
    reply(undefined, e.message || String(e));
  }
}

/* ── EVM (EIP-1193) requests ─────────────────────────────────────── */
// Reads go to the fixed RPCs of the active chain (A Network's relay first); accounts and signatures need a connected site, and every
// signature or transaction opens the approval window. Errors carry EIP-1193 codes.
async function handleEvmRequest(port, origin, id, method, rawParams) {
  const reply = (result, error) => { try { port.postMessage({ type: 'response', id, result, error }); } catch (_) {} };
  try {
    if (!origin) throw EVM.rpcError(EVM.ERR.unauthorized, 'Unknown page origin.');
    const params = Array.isArray(rawParams) ? rawParams : [];
    const chainId = await evmChainId();
    const s = await getLocal(['evmAddress', 'evmSites', 'evmMain']); // one read: see the Layer 1 requests above
    const account = s.evmAddress || '';
    const connected = granted((s.evmSites || {})[origin], account, s.evmMain || '');
    const requireConnected = () => {
      if (!connected) throw EVM.rpcError(EVM.ERR.unauthorized, 'Not connected. Request accounts first (eth_requestAccounts).');
    };
    const requireAccount = (address) => {
      if (String(address || '').toLowerCase() !== account.toLowerCase()) throw EVM.rpcError(EVM.ERR.unauthorized, 'The request is not for the connected account.');
    };
    switch (method) {
      case 'eth_chainId': return reply(EVM.toHex(chainId));
      case 'net_version': return reply(String(chainId));
      case 'eth_accounts': return reply(connected ? [account] : []);
      case 'eth_requestAccounts':
        if (connected) return reply([account]);
        if (!(await walletAddress())) throw EVM.rpcError(EVM.ERR.unauthorized, 'No wallet set up. Open ANET Core Wallet to create one.');
        return openApproval(port, id, method, {}, origin, { ns: 'evm', chainId, account });
      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain': {
        requireConnected();
        const target = EVM.parseChainId(params[0] && params[0].chainId);
        if (!EVM.CHAINS[target]) {
          throw EVM.rpcError(method === 'wallet_switchEthereumChain' ? EVM.ERR.unknownChain : EVM.ERR.unsupported,
            `ANET Core Wallet does not support chain ${String(params[0] && params[0].chainId).slice(0, 20)}.`);
        }
        if (target !== chainId) await setLocal({ evmChainId: target }); // onChanged tells the connected sites
        return reply(null);
      }
      case 'wallet_revokePermissions':
        await removeEvmSite(origin);
        return reply(null);
      case 'eth_sendTransaction': {
        requireConnected();
        const tx = EVM.checkTx(params[0], account, chainId);
        return openApproval(port, id, method, { tx }, origin, { ns: 'evm', chainId, account });
      }
      case 'personal_sign': {
        requireConnected();
        let [message, address] = params;
        if (EVM.isAddress(message) && !EVM.isAddress(address)) [message, address] = [address, message]; // reversed by some sites
        requireAccount(address);
        if (typeof message !== 'string') throw EVM.rpcError(EVM.ERR.params, 'The message must be a string.');
        return openApproval(port, id, method, { message }, origin, { ns: 'evm', chainId, account });
      }
      case 'eth_signTypedData_v4': {
        requireConnected();
        requireAccount(params[0]);
        const view = EVM.describeTypedData(params[1], chainId);
        if (view.blocked) throw EVM.rpcError(view.wrongChain ? EVM.ERR.chain : EVM.ERR.params, view.blocked);
        return openApproval(port, id, method, { data: JSON.stringify(view.data) }, origin, { ns: 'evm', chainId, account });
      }
      default:
        return reply(await EVM.rpc(chainId, method, EVM.checkRead(method, params), fetch));
    }
  } catch (e) {
    const error = { code: Number.isInteger(e.code) ? e.code : EVM.ERR.internal, message: e.message || String(e) };
    if (e.data !== undefined) error.data = e.data;
    reply(undefined, error);
  }
}

// The signed message joins its fields with '|', so an action type is a lowercase snake_case name and
// never carries one. The same rule as AnetWallet.isValidActionType (lib/anet-wallet.js), which the
// worker cannot load: it never touches a key.
function validActionType(type) { return typeof type === 'string' && /^[a-z0-9_]{1,48}$/.test(type); }

async function fetchBalance(address) {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(address)}`);
  const data = await res.json().catch(() => ({}));
  // AIP-2: `ants` is what the wallet can spend now; `locked_ants` (only once AIP-2 is active) is still vesting.
  const { spendable: ants, locked } = AnetVesting.balances(data);
  const assets = await buildAssetBalanceView(data.asset_balances || {});
  const balance = { address, ants, anet: ants / ANTS_PER_ANET, assets };
  if (typeof data.locked_ants === 'number') balance.locked_ants = locked;
  return balance;
}

async function tokenMetadataBySymbol() {
  try {
    const res = await fetch(`${API_BASE}/tokens/anrc20`);
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows)
      ? rows.reduce((acc, token) => {
          const symbol = String(token.symbol || '').toUpperCase();
          if (symbol) acc[symbol] = token;
          return acc;
        }, {})
      : {};
  } catch (_) {
    return {};
  }
}

async function buildAssetBalanceView(rawBalances) {
  const meta = await tokenMetadataBySymbol();
  const assets = {};
  Object.entries(rawBalances || {}).forEach(([symbolRaw, unitsRaw]) => {
    const symbol = String(symbolRaw || '').toUpperCase();
    const units = Number(unitsRaw || 0);
    if (!symbol || !Number.isFinite(units) || units <= 0) return;
    const decimals = Number(meta[symbol]?.decimals ?? (symbol === 'WANET' ? 8 : DEFAULT_ASSET_DECIMALS));
    assets[symbol] = {
      units,
      decimals,
      amount: units / Math.pow(10, decimals),
    };
  });
  return assets;
}

/* ── approval windows ────────────────────────────────────────────── */
// `extra` is { ns: 'evm', chainId } for EVM requests: the chain is fixed when the site asks.
async function openApproval(port, pageId, method, params, origin, extra) {
  const reqId = crypto.randomUUID();
  const route = { tabId: port.sender && port.sender.tab ? port.sender.tab.id : null, frameId: (port.sender && port.sender.frameId) || 0, pageId };
  // `extra.account`: the account the request was made for (the one its permission check saw). The approval window
  // signs or connects with it only, so a site never gets a signature from, or a grant of, another account.
  const request = { method, params, origin, route, ...(extra || {}) };
  pending.set(reqId, { port, pageId, ...request });
  // persist so the approval document and a restarted worker can still answer it
  await chrome.storage.session.set({ ['pending_' + reqId]: request });
  chrome.windows.create({
    url: chrome.runtime.getURL(`approve.html?req=${encodeURIComponent(reqId)}`),
    type: 'popup', width: 420, height: 640, focused: true,
  });
}

// Chrome stops an idle worker after ~30 s, dropping `pending` and its ports while the
// approval window is still open; the stored route reaches the requesting tab instead.
async function pendingRequest(reqId) {
  if (pending.has(reqId)) return pending.get(reqId);
  const stored = (await chrome.storage.session.get('pending_' + reqId))['pending_' + reqId];
  return stored && stored.route ? { ...stored, pageId: stored.route.pageId } : null;
}

function replyTo(p, body) {
  const message = { type: 'response', id: p.pageId, origin: p.origin, ...body };
  if (p.port) { try { p.port.postMessage(message); return; } catch (_) {} }
  if (p.route && p.route.tabId != null) {
    chrome.tabs.sendMessage(p.route.tabId, message, { frameId: p.route.frameId }).catch(() => {});
  }
}

// Only the approval window may read or answer a request. A content script lives inside the web page
// and also reaches this listener, so the sender's URL has to be the extension's own approve.html.
const APPROVE_PAGE = chrome.runtime.getURL('approve.html');
const APPROVAL_MESSAGES = ['GET_PENDING', 'APPROVE', 'REJECT'];
function fromApprovalWindow(sender) {
  const url = String((sender && sender.url) || '');
  return url === APPROVE_PAGE || url.startsWith(APPROVE_PAGE + '?') || url.startsWith(APPROVE_PAGE + '#');
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) return;
    if (APPROVAL_MESSAGES.includes(msg.type) && !fromApprovalWindow(sender)) {
      return sendResponse({ ok: false, error: 'Not allowed.' });
    }
    if (msg.type === 'GET_PENDING') {
      const stored = (await chrome.storage.session.get('pending_' + msg.reqId))['pending_' + msg.reqId];
      const p = pending.get(msg.reqId);
      return sendResponse(stored || (p ? { method: p.method, params: p.params, origin: p.origin, ns: p.ns, chainId: p.chainId, account: p.account } : null));
    }
    if (msg.type === 'APPROVE') {
      const p = await pendingRequest(msg.reqId);
      if (p) {
        // A connection grants the account the window showed, the one the request was made for, never one opened since.
        if (p.method === 'connect') {
          const addr = p.account || await walletAddress();
          await addSite(p.origin, addr);
          replyTo(p, { result: { address: addr } });
          broadcast(p.origin, 'connect', { address: addr });
        } else if (p.ns === 'evm' && p.method === 'eth_requestAccounts') {
          const addr = p.account || await evmAddress();
          if (!addr) {
            replyTo(p, { error: { code: EVM.ERR.unauthorized, message: 'Unlock ANET Core Wallet and try again.' } });
          } else {
            await addEvmSite(p.origin, addr);
            replyTo(p, { result: [addr] });
            broadcast(p.origin, 'connect', { chainId: EVM.toHex(await evmChainId()) }, 'evm');
            broadcast(p.origin, 'accountsChanged', [addr], 'evm');
          }
        } else {
          replyTo(p, { result: msg.result });
        }
        await cleanup(msg.reqId);
      }
      return sendResponse({ ok: true });
    }
    if (msg.type === 'REJECT') {
      const p = await pendingRequest(msg.reqId);
      if (p) {
        replyTo(p, { error: p.ns === 'evm' ? { code: EVM.ERR.rejected, message: 'User rejected the request.' } : 'User rejected the request' });
        await cleanup(msg.reqId);
      }
      return sendResponse({ ok: true });
    }
    if (msg.type === 'WALLET_CHANGED') {
      // popup unlocked/created/imported/forgot/switched accounts — tell the sites the user approved: the open account
      // where they were connected for it, else no account. A page that only made a request (and was never connected)
      // learns nothing, not even the address.
      const s = await getLocal(['walletAddress', 'walletMain', 'connectedSites', 'evmAddress', 'evmMain', 'evmSites']);
      const addr = s.walletAddress || '', sites = s.connectedSites || {};
      ports.forEach((pt) => { if (pt._origin && sites[pt._origin]) broadcastPort(pt, 'accountsChanged', granted(sites[pt._origin], addr, s.walletMain) ? [addr] : []); });
      const evmAddr = s.evmAddress || '', evm = s.evmSites || {};
      ports.forEach((pt) => { if (pt._origin && evm[pt._origin]) broadcastPort(pt, 'accountsChanged', granted(evm[pt._origin], evmAddr, s.evmMain) ? [evmAddr] : [], 'evm'); });
      return sendResponse({ ok: true });
    }
  })();
  return true; // async sendResponse
});

function cleanup(reqId) {
  pending.delete(reqId);
  return chrome.storage.session.remove('pending_' + reqId);
}

function broadcast(origin, event, payload, ns) {
  ports.forEach((pt) => { if (pt._origin === origin) broadcastPort(pt, event, payload, ns); });
}
function broadcastPort(pt, event, payload, ns) {
  try { pt.postMessage(ns ? { type: 'event', ns, event, payload } : { type: 'event', event, payload }); } catch (_) {}
}

/* ── EVM events and auto-lock ────────────────────────────────────── */
// Whoever changes the chain or a connection (a site, the popup), the connected sites hear it here.
const SESSION_KEY = 'acw:session';
if (chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.evmChainId) {
      const id = Number(changes.evmChainId.newValue);
      if (!EVM.CHAINS[id]) return;
      const sites = await evmSites();
      ports.forEach((pt) => { if (pt._origin && sites[pt._origin]) broadcastPort(pt, 'chainChanged', EVM.toHex(id), 'evm'); });
    }
    if (area === 'local' && changes.evmSites) {
      const before = changes.evmSites.oldValue || {};
      const after = changes.evmSites.newValue || {};
      Object.keys(before).filter((o) => !after[o]).forEach((o) => broadcast(o, 'accountsChanged', [], 'evm'));
    }
    if (area === 'session' && changes[SESSION_KEY]) scheduleAutoLock(changes[SESSION_KEY].newValue);
  });
}

// The unlocked session (lib/keyring.js) ends at its `until`; activity in the wallet moves it later.
function scheduleAutoLock(session) {
  if (!chrome.alarms) return;
  if (!session) { chrome.alarms.clear('autolock'); return; }
  chrome.alarms.create('autolock', { when: Math.max(Date.now() + 1000, Number(session.until) || 0) });
}
if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== 'autolock') return;
    const session = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY];
    if (session && session.until > Date.now()) return scheduleAutoLock(session);
    await chrome.storage.session.remove(SESSION_KEY);
  });
}
