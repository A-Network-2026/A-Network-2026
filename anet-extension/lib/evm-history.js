/**
 * ANET Core Wallet — the EVM transactions of the wallet. This wallet's own (Send, Swap, approvals and site requests)
 * are kept on this device in chrome.storage.local under KEY; the network's are read from A Network's RPC relay
 * (the Ankr Advanced API on the networks it indexes) with the public address only. Activity merges both.
 */
(function (root) {
  'use strict';

  const KEY = 'acw:evm-history';
  const MAX = 50; // per network, newest first
  const isHash = (h) => /^0x[0-9a-fA-F]{64}$/.test(String(h || ''));

  // The networks the Ankr Advanced API indexes, by its names (ankr.com/docs/advanced-api); the others have this
  // device's list only.
  const ANKR = {
    1: 'eth', 56: 'bsc', 8453: 'base', 42161: 'arbitrum', 10: 'optimism', 137: 'polygon', 59144: 'linea', 43114: 'avalanche',
    11155111: 'eth_sepolia', 84532: 'base_sepolia', 11155420: 'optimism_sepolia', 80002: 'polygon_amoy', 43113: 'avalanche_fuji',
  };
  const MULTICHAIN = 'https://rpc.a-network.net/rpc/multichain';
  const PAGE = 50;
  const PENDING_MS = 30 * 60000; // after that, an entry the network never listed shows its date

  /**
   * The chain's entries, newest first; with `owner`, only that account's (an entry from before 1.9.0 has no `from`:
   * Account 1, `main`, sent it).
   */
  function list(store, chainId, owner, main) {
    const me = String(owner || '').toLowerCase(), first = String(main || '').toLowerCase();
    return (store && Array.isArray(store[chainId]) ? store[chainId] : []).filter((e) => e && isHash(e.hash)
      && (!me || (e.from ? e.from === me : !first || me === first)));
  }

  /** A new store with `entry` ({ hash, title, detail, at, from }) first in the chain's list. */
  function add(store, chainId, entry) {
    if (!entry || !isHash(entry.hash)) return store || {};
    const e = { hash: entry.hash.toLowerCase(), title: String(entry.title || 'Transaction').slice(0, 40), detail: String(entry.detail || '').slice(0, 80), at: Number(entry.at) || Date.now() };
    if (/^0x[0-9a-fA-F]{40}$/.test(String(entry.from || ''))) e.from = entry.from.toLowerCase();
    return Object.assign({}, store, { [chainId]: [e, ...list(store, chainId).filter((x) => x.hash !== e.hash)].slice(0, MAX) });
  }

  /** Adds `entry` in chrome.storage.local; never throws: the transaction is sent either way. */
  async function record(chainId, entry) {
    try {
      const store = (await chrome.storage.local.get(KEY))[KEY] || {};
      await chrome.storage.local.set({ [KEY]: add(store, chainId, entry) });
    } catch (_) {}
  }

  const indexed = (chainId) => !!ANKR[chainId];

  async function ankr(method, params, fetchImpl) {
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) };
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(15000);
    const res = await (fetchImpl || root.fetch)(MULTICHAIN, init);
    const data = await res.json();
    if (!res.ok || !data || data.error || !data.result) throw new Error((data && data.error && data.error.message) || `HTTP ${res.status}`);
    return data.result;
  }

  /**
   * The account's last transactions on `chain` as Activity rows ({ hash, at, out, title, detail, amount, failed }):
   * coins in or out and anything it sent, and transfers of `tokens` only (the wallet's list: look-alike and spam
   * tokens never show). Null when Ankr does not index the network.
   */
  async function remote(chain, address, tokens, fetchImpl) {
    if (!indexed(chain.id)) return null;
    const E = root.AnetEvmCore, me = String(address).toLowerCase();
    const q = { blockchain: ANKR[chain.id], address, pageSize: PAGE, descOrder: true };
    const [a, b] = await Promise.all([ankr('ankr_getTransactionsByAddress', q, fetchImpl), ankr('ankr_getTokenTransfers', q, fetchImpl)]);
    const party = (out, from, to) => `${out ? 'To' : 'From'} ${String(out ? to : from).slice(0, 6)}…${String(out ? to : from).slice(-4)}`;
    const rows = new Map();
    (a.transactions || []).forEach((t) => {
      if (!isHash(t.hash)) return;
      const out = String(t.from).toLowerCase() === me, value = BigInt(/^0x[0-9a-f]+$/i.test(t.value) ? t.value : '0x0');
      const failed = t.status === '0x0', call = !!t.input && t.input !== '0x';
      if (!out && !(String(t.to).toLowerCase() === me && value > 0n && !failed)) return; // coins that did arrive
      rows.set(t.hash.toLowerCase(), {
        hash: t.hash.toLowerCase(), at: Number(t.timestamp) * 1000, out, failed,
        title: out ? (call ? 'Contract call' : 'Sent') : 'Received', detail: t.to ? party(out, t.from, t.to) : 'New contract',
        amount: value > 0n && !failed ? `${out ? '−' : '+'}${E.formatUnits(value, 18, 6)} ${chain.symbol}` : '',
      });
    });
    const known = (addr) => tokens.find((t) => String(t.address).toLowerCase() === String(addr).toLowerCase());
    // Token rows replace the transaction's own row; what came in is applied last, so a swap (the account's own
    // transaction that sent something and brought a token) shows what it brought.
    const moves = (b.transfers || []).map((m) => ({ m, token: known(m.contractAddress), out: String(m.fromAddress).toLowerCase() === me }))
      .filter(({ m, token, out }) => token && isHash(m.transactionHash) && (out || String(m.toAddress).toLowerCase() === me))
      .sort((x, y) => Number(y.out) - Number(x.out));
    moves.forEach(({ m, token, out }) => {
      let raw;
      try { raw = /^\d+$/.test(String(m.valueRawInteger)) ? BigInt(m.valueRawInteger) : E.parseUnits(String(m.value), token.decimals); } catch (_) { return; }
      if (raw <= 0n) return; // zero-value transfers are address poisoning
      const hash = m.transactionHash.toLowerCase(), was = rows.get(hash), swap = !out && !!was && was.out && !!was.amount;
      rows.set(hash, {
        hash, at: Number(m.timestamp) * 1000, out, title: swap ? 'Swap' : out ? 'Sent' : 'Received',
        detail: swap ? `${was.amount.slice(1)} → ${token.symbol}` : party(out, m.fromAddress, m.toAddress),
        amount: `${out ? '−' : '+'}${E.formatUnits(raw, token.decimals, 6)} ${token.symbol}`,
      });
    });
    return [...rows.values()];
  }

  /**
   * This device's entries and the network's rows (null: none), one per hash, newest first. A recent entry the
   * network does not list yet, newer than all it lists, is pending and comes first; one it lists keeps its title.
   */
  function merge(local, rows, now = Date.now()) {
    const mine = new Map(local.map((e) => [e.hash, e]));
    const newest = (rows || []).reduce((t, r) => Math.max(t, r.at || 0), 0);
    const seen = new Set((rows || []).map((r) => r.hash));
    const out = (rows || []).map((r) => (mine.has(r.hash) ? Object.assign({}, r, { title: mine.get(r.hash).title, detail: mine.get(r.hash).detail }) : r));
    local.filter((e) => !seen.has(e.hash)).forEach((e) => out.push(Object.assign({ out: true, amount: '' }, e, {
      pending: !!rows && e.at > newest && now - e.at < PENDING_MS,
    })));
    return out.sort((x, y) => Number(!!y.pending) - Number(!!x.pending) || y.at - x.at);
  }

  root.AnetEvmHistory = { KEY, MAX, ANKR, MULTICHAIN, list, add, record, indexed, remote, merge };
})(typeof globalThis !== 'undefined' ? globalThis : this);
