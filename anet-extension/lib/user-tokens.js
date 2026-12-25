/**
 * ANET Core Wallet: tokens the user imports, kept per chain in chrome.storage.local under KEY: any ERC-20 / BEP-20
 * contract on BNB Smart Chain and Ethereum (by address, under the chain id 56 / 1) and any ANRC-20 token of A Network
 * Layer 1 (by symbol, under its chain id). Symbol, name and decimals come from the chain, never from the user.
 */
(function (root) {
  'use strict';

  const KEY = 'acw:tokens';
  const MAX = 50; // per network: every token is one more balance read when the wallet opens

  const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || ''));
  // Shown as text only; a contract may return anything as its symbol.
  const cleanSymbol = (s) => String(s || '').replace(/[^\x21-\x7E]/g, '').slice(0, 12);
  const ANRC20 = /^[A-Z0-9_-]{1,16}$/; // anet-chain docs/ANRC20_SPEC.md §2
  const validEvm = (t) => isAddress(t.address) && cleanSymbol(t.symbol) !== '' && Number.isInteger(t.decimals) && t.decimals >= 0 && t.decimals <= 36;
  const validL1 = (t) => !t.address && ANRC20.test(String(t.symbol)) && Number.isInteger(t.decimals) && t.decimals >= 0 && t.decimals <= 18;
  const valid = (t) => !!t && (validEvm(t) || validL1(t));

  /** The imported tokens of a chain. */
  function list(store, chainId) {
    const tokens = store && Array.isArray(store[chainId]) ? store[chainId] : [];
    return tokens.filter(valid);
  }

  /**
   * Whether `address` can be imported on `chain`: { token } or { error }. Without `info` only the address and the
   * lists are checked; with `info` ({ symbol, decimals } read from the contract) and `code` (eth_getCode), the token.
   */
  function check(chain, imported, address, info, code) {
    const addr = String(address || '').trim();
    if (!isAddress(addr)) return { error: "Enter the token's contract address (0x followed by 40 characters)." };
    const same = [...chain.tokens, ...imported].find((t) => t.address.toLowerCase() === addr.toLowerCase());
    if (same) return { error: `${same.symbol} is already in your list.` };
    if (imported.length >= MAX) return { error: `You can import up to ${MAX} tokens on ${chain.name}.` };
    if (info === undefined) return {};
    if (!code || code === '0x') return { error: `There is no contract at this address on ${chain.name}.` };
    const symbol = cleanSymbol(info && info.symbol);
    const decimals = info ? info.decimals : null;
    if (!symbol || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
      return { error: `This contract does not answer like a token on ${chain.name} (symbol and decimals).` };
    }
    return { token: { address: addr.toLowerCase(), symbol, decimals } };
  }

  /**
   * Whether the ANRC-20 token `symbol` can be imported on a Layer 1 network: { token } or { error }. Without `info`
   * only the symbol and the list are checked; with `info` (GET /tokens/anrc20/:symbol, null when the node has none),
   * the token.
   */
  function checkL1(imported, symbol, info) {
    const s = String(symbol || '').trim().toUpperCase();
    if (!ANRC20.test(s)) return { error: 'Enter the token symbol: 1 to 16 characters, A–Z, 0–9, _ or -.' };
    if (s === 'ANET') return { error: 'ANET is always in your list.' };
    if (imported.some((t) => t.symbol === s)) return { error: `${s} is already in your list.` };
    if (imported.length >= MAX) return { error: `You can import up to ${MAX} tokens on this network.` };
    if (info === undefined) return {};
    const decimals = info ? Number(info.decimals) : NaN;
    if (!info || String(info.symbol || '').toUpperCase() !== s || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      return { error: `There is no ANRC-20 token ${s} on this network.` };
    }
    return { token: { symbol: s, name: String(info.name || '').replace(/[^\x20-\x7E]/g, '').slice(0, 64), decimals } };
  }

  /** A new store with `token` added to the chain's list. */
  function add(store, chainId, token) {
    return { ...(store || {}), [chainId]: [...list(store, chainId), token] };
  }

  /** A new store without the chain's token with this address (EVM) or symbol (ANRC-20). */
  function remove(store, chainId, key) {
    const k = String(key || '').toLowerCase();
    return { ...(store || {}), [chainId]: list(store, chainId).filter((t) => String(t.address || t.symbol).toLowerCase() !== k) };
  }

  root.AnetUserTokens = { KEY, MAX, list, check, checkL1, add, remove };
})(typeof globalThis !== 'undefined' ? globalThis : this);
