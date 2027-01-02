/**
 * ANET Core Wallet — approval window for EVM requests (the networks of lib/evm-core.js): connect, eth_sendTransaction,
 * personal_sign and eth_signTypedData_v4. It shows what will be signed (ERC-20 transfer / approve decoded
 * with the token's symbol and decimals read on chain, the network fee), signs here with the keyring and
 * sends transactions through the wallet's fixed RPCs. The chain is the one the site was on when it asked.
 */
(function (root) {
  'use strict';

  const $ = (id) => root.document.getElementById(id);
  const E = () => root.AnetEvmCore;
  const K = () => root.AnetKeyring;
  let req = null;
  let reqId = '';
  let expected = '';  // the account the site was given (public mirror)
  let tx = null;      // the transaction as it will be signed (an exact allowance may replace the data)
  let token = null;   // { symbol, decimals } read on chain
  let prep = null;    // nonce, gas and fees read on chain
  let view = null;
  let typed = null;
  let busy = false;
  let done = false;

  const say = (msg, type) => { if (typeof root.toast === 'function') root.toast(msg, type); };
  const checksum = (a) => { try { return root.ethers ? root.ethers.getAddress(a) : a; } catch (_) { return a; } };

  function setRows(rows) {
    const dl = $('ap-rows');
    dl.textContent = '';
    rows.forEach(([k, v]) => {
      const dt = root.document.createElement('dt'); dt.textContent = k;
      const dd = root.document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    });
    dl.hidden = !rows.length;
  }

  // A reason to refuse (red, Approve stays disabled) and/or warnings (amber).
  function setNote(blocked, warnings) {
    const phish = window.AnetPhishing ? window.AnetPhishing.check(req && req.origin) : { level: '' };
    if (phish.level === 'block') blocked = phish.reason;
    else if (phish.level === 'warn') warnings = [phish.reason, ...(warnings || [])];
    const text = [blocked, ...(warnings || [])].filter(Boolean).join('\n\n');
    const note = $('ap-warning');
    note.textContent = text;
    note.hidden = !text;
    note.className = 'note ' + (blocked ? 'bad' : 'warn');
    $('ap-approve').disabled = !!blocked || busy;
  }

  const needsUnlock = () => !K().isUnlocked() && !(req.method === 'eth_requestAccounts' && expected);

  async function render() {
    const chain = E().CHAINS[req.chainId];
    $('ap-origin').textContent = req.origin || '';
    // A test network says so in the header and in the rows: test assets have no value.
    $('ap-chain').textContent = E().networkLabel(chain);
    $('ap-chain').className = chain && chain.testnet ? 'pill test' : 'pill';
    $('ap-chain').hidden = false;
    $('ap-details').textContent = '';
    $('ap-details').hidden = true;
    $('ap-exact').hidden = true;
    $('ap-raw').hidden = true;
    $('ap-unlock').hidden = !needsUnlock();
    if (!chain) {
      $('ap-title').textContent = 'Unsupported network';
      setRows([]);
      return setNote('ANET Core Wallet does not support this network.');
    }
    if (req.method === 'eth_requestAccounts') {
      $('ap-title').textContent = 'Connect to ANET Core Wallet';
      $('ap-desc').textContent = `${req.origin} wants to see your EVM address (the same on every EVM network). It cannot move funds without your approval.`;
      setRows([['Account', expected || 'Shown after unlock'], ['Network', E().networkLabel(chain)]]);
      $('ap-approve').textContent = 'Connect';
      return setNote('');
    }
    if (req.method === 'eth_sendTransaction') return renderTx(chain);
    if (req.method === 'personal_sign') {
      const m = E().describePersonalMessage(req.params.message);
      $('ap-title').textContent = 'Sign message';
      $('ap-desc').textContent = `${req.origin} asks you to sign a message. Signing sends nothing and costs nothing.`;
      setRows([['Network', E().networkLabel(chain)], ['Account', expected]]);
      $('ap-details').textContent = m.text;
      $('ap-details').hidden = false;
      $('ap-approve').textContent = 'Sign';
      return setNote('', m.hex ? ['This message is not readable text. Sign it only if you trust the site.'] : []);
    }
    if (req.method === 'eth_signTypedData_v4') {
      typed = E().describeTypedData(req.params.data, req.chainId);
      $('ap-title').textContent = 'Sign typed data';
      $('ap-desc').textContent = `${req.origin} asks for a signature. It sends nothing, but it can authorize actions.`;
      setRows([['Account', expected], ...typed.rows]);
      $('ap-details').textContent = typed.message || '';
      $('ap-details').hidden = !typed.message;
      $('ap-approve').textContent = 'Sign';
      return setNote(typed.blocked, typed.warnings);
    }
    $('ap-title').textContent = 'Unsupported request';
    setRows([]);
    return setNote('ANET Core Wallet cannot sign this request.');
  }

  async function renderTx(chain) {
    tx = tx || Object.assign({}, req.params.tx);
    $('ap-title').textContent = 'Review transaction';
    $('ap-desc').textContent = `${req.origin} asks you to send a transaction.`;
    $('ap-approve').textContent = 'Confirm';
    setRows([['Network', E().networkLabel(chain)], ['From', tx.from], ['Status', 'Reading the chain…']]);
    $('ap-warning').hidden = true;
    $('ap-approve').disabled = true;
    const call = E().decodeCall(tx);
    if ((call.kind === 'transfer' || call.kind === 'approve') && !token) token = await E().tokenInfo(req.chainId, tx.to).catch(() => null);
    // Who would get the allowance: a contract, or a personal address (a common scam)?
    const spender = call.kind === 'approve' ? call.spender : call.kind === 'approveAll' ? call.operator : null;
    const spenderCode = spender ? await E().rpc(req.chainId, 'eth_getCode', [spender, 'latest']).catch(() => null) : null;
    let blocked = '';
    try { prep = await E().prepareTx(req.chainId, tx); } catch (e) { prep = null; blocked = `Could not read ${chain.name}: ${e.message}`; }
    view = E().describeTx({
      tx, chainId: req.chainId, from: tx.from, token, addr: checksum, spenderCode,
      feeWei: prep && prep.feeWei, balanceWei: prep && prep.balanceWei, estimateError: prep && prep.estimateError,
    });
    if (!blocked && prep && prep.request.gasLimit == null) blocked = 'The network fee cannot be estimated, so this transaction cannot be sent.';
    $('ap-title').textContent = view.title;
    setRows(view.rows);
    $('ap-exact').hidden = !(view.call.kind === 'approve' && token && token.decimals != null);
    if (tx.data && tx.data !== '0x') {
      $('ap-raw').hidden = false;
      $('ap-raw-data').textContent = tx.data;
    }
    setNote(blocked || view.blocked, view.warnings);
  }

  // Replaces an approval's amount (unlimited, say) with the exact one the user typed.
  async function setExact() {
    if (!view || view.call.kind !== 'approve' || !token || token.decimals == null) return;
    let amount;
    try { amount = E().parseUnits($('ap-exact-amt').value, token.decimals); } catch (e) { return say(e.message, 'err'); }
    tx = Object.assign({}, tx, { data: E().encodeApprove(view.call.spender, amount) });
    delete tx.gas; // estimated again for the new data
    await render();
    say(`Allowance set to ${E().formatUnits(amount, token.decimals)} ${token.symbol || ''}`.trim(), 'ok');
  }

  function showSent(hash) {
    const chain = E().CHAINS[req.chainId];
    $('ap-buttons').hidden = true;
    $('ap-unlock').hidden = true;
    $('ap-exact').hidden = true;
    $('ap-result').hidden = false;
    $('ap-result-text').textContent = '✓ Sent';
    const a = $('ap-result-link');
    a.href = E().explorerTx(req.chainId, hash);
    a.textContent = `${hash} · ${chain.explorerName}`;
    $('ap-done').hidden = false;
  }

  async function approve() {
    if (busy) return;
    busy = true;
    const btn = $('ap-approve');
    btn.disabled = true;
    try {
      if (needsUnlock()) {
        const pw = $('ap-pw').value;
        if (!pw) throw new Error('Enter your password');
        try { await K().unlock(pw); } catch (_) { throw new Error('Wrong password'); }
        $('ap-pw').value = '';
        $('ap-unlock').hidden = true;
      }
      // The account the request was made for signs it, checked again right before each signature.
      const sameAccount = () => { if (expected && String(K().evmAddress()).toLowerCase() !== expected.toLowerCase()) throw new Error('The wallet account changed. Reject and ask again from the site.'); };
      const me = K().isUnlocked() ? K().evmAddress() : expected;
      if (expected && me.toLowerCase() !== expected.toLowerCase()) throw new Error('The wallet account changed. Reject and ask again from the site.');
      let result;
      if (req.method === 'eth_requestAccounts') {
        result = [me];
      } else if (req.method === 'eth_sendTransaction') {
        if (me.toLowerCase() !== String(tx.from).toLowerCase()) throw new Error('The transaction is not from this wallet.');
        if (!prep || prep.request.gasLimit == null) throw new Error('This transaction cannot be sent.');
        btn.textContent = 'Sending…';
        const nonce = Number(BigInt(await E().rpc(req.chainId, 'eth_getTransactionCount', [me, 'pending'])));
        const request = Object.assign({}, prep.request, { nonce });
        sameAccount();
        result = await K().broadcast(req.chainId, await K().signTransaction(request));
        if (window.AnetEvmHistory) AnetEvmHistory.record(req.chainId, { hash: result, from: K().evmAddress(), title: 'Site transaction', detail: String(req.origin || '').replace(/^https?:\/\//, '') });
        // Kept for the Approvals screen (live allowance and revoke).
        const granted = E().decodeCall(request);
        if (window.AnetApprovals && (granted.kind === 'approve' || (granted.kind === 'approveAll' && granted.approved))) {
          AnetApprovals.record({ chainId: req.chainId, token: request.to, spender: granted.spender || granted.operator, owner: me, kind: granted.kind === 'approveAll' ? 'all' : 'token', symbol: token && token.symbol, origin: req.origin }).catch(() => {});
        }
        showSent(result);
      } else if (req.method === 'personal_sign') {
        sameAccount();
        result = await K().signMessage(req.params.message);
      } else if (req.method === 'eth_signTypedData_v4') {
        if (!typed || typed.blocked) throw new Error((typed && typed.blocked) || 'Nothing to sign.');
        sameAccount();
        result = await K().signTypedData(typed.data);
      } else {
        throw new Error('Unsupported request.');
      }
      done = true;
      await root.chrome.runtime.sendMessage({ type: 'APPROVE', reqId, result });
      if (req.method !== 'eth_sendTransaction') root.close();
    } catch (e) {
      say(e.message || 'Failed', 'err');
      if (req.method === 'eth_sendTransaction') btn.textContent = 'Confirm';
      btn.disabled = $('ap-warning').className.includes('bad');
    } finally {
      busy = false;
    }
  }

  async function reject() {
    done = true;
    try { await root.chrome.runtime.sendMessage({ type: 'REJECT', reqId }); } catch (_) {}
    root.close();
  }

  async function start(pending, id) {
    req = pending;
    reqId = id;
    expected = pending.account || K().evmAddress() || (await root.chrome.storage.local.get('evmAddress')).evmAddress || '';
    $('ap-approve').addEventListener('click', approve);
    $('ap-reject').addEventListener('click', reject);
    $('ap-done').addEventListener('click', () => root.close());
    $('ap-exact-set').addEventListener('click', setExact);
    $('ap-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') approve(); });
    root.addEventListener('beforeunload', () => {
      if (!done) root.chrome.runtime.sendMessage({ type: 'REJECT', reqId }).catch(() => {});
    });
    await render();
  }

  root.AnetApproveEvm = { start, approve, setExact, state: () => ({ tx, view, typed, prep, token }) };
})(typeof window !== 'undefined' ? window : globalThis);
