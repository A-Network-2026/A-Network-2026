/**
 * ANET Core Wallet — token approvals granted through this wallet (security center). Each approval it signs is kept
 * on this device (chain, token, spender, owner; never a key); the Approvals screen reads the live allowance from the
 * chain and can revoke it (approve(spender, 0), or setApprovalForAll(operator, false) for a collection). Approvals
 * made elsewhere with the same address are not known here: the network's explorer lists those.
 */
(function (root) {
  'use strict';

  const KEY = 'acw:approvals';
  const MAX = 200;
  const SEL = { allowance: '0xdd62ed3e', isApprovedForAll: '0xe985e9c5', approve: '0x095ea7b3', setApprovalForAll: '0xa22cb465' };
  const word = (hex) => String(hex).replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const local = () => root.chrome.storage.local;
  const key = (a) => [a.chainId, a.token, a.spender, a.owner].map((x) => String(x).toLowerCase()).join(':');

  async function all() {
    const list = (await local().get(KEY))[KEY];
    return Array.isArray(list) ? list : [];
  }

  /** The approvals of `owner`, newest first. */
  async function list(owner) {
    return (await all()).filter((a) => same(a.owner, owner)).sort((x, y) => y.at - x.at);
  }

  /** Keeps an approval this wallet signed (`kind`: 'token' or 'all'); one entry per chain, token, spender and owner. */
  async function record({ chainId, token, spender, owner, kind = 'token', symbol = '', origin = '' }, now = Date.now()) {
    const entry = { chainId: Number(chainId), token: String(token), spender: String(spender), owner: String(owner), kind: kind === 'all' ? 'all' : 'token', symbol: String(symbol || '').slice(0, 16), origin: String(origin || '').slice(0, 120), at: now };
    const rest = (await all()).filter((a) => key(a) !== key(entry));
    await local().set({ [KEY]: [entry, ...rest].slice(0, MAX) });
    return entry;
  }

  async function forget(a) {
    await local().set({ [KEY]: (await all()).filter((x) => key(x) !== key(a)) });
  }

  /** The live allowance (a BigInt; for a collection 1n when approved, 0n when not), read with eth_call. */
  async function live(rpc, a) {
    const data = a.kind === 'all' ? SEL.isApprovedForAll + word(a.owner) + word(a.spender) : SEL.allowance + word(a.owner) + word(a.spender);
    const out = await rpc(a.chainId, 'eth_call', [{ to: a.token, data }, 'latest']);
    return BigInt(out && out !== '0x' ? out : '0x0');
  }

  /** The transaction that revokes it. */
  function revokeTx(a) {
    const data = a.kind === 'all' ? SEL.setApprovalForAll + word(a.spender) + word('0') : SEL.approve + word(a.spender) + word('0');
    return { to: a.token, value: '0x0', data };
  }

  root.AnetApprovals = { KEY, list, record, forget, live, revokeTx };
})(typeof globalThis !== 'undefined' ? globalThis : this);
