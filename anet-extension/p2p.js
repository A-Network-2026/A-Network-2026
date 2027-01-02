/**
 * ANET Core Wallet — the P2P market inside the wallet, in the Android and iOS app only (window.AnetApp, set by
 * anet-wallet-app/web/bridge.js): a phone browser cannot use the DEX page's P2P tab, which needs the extension. The
 * Chrome extension keeps its link to that page. The rules are lib/p2p.js (the DEX page's dex-p2p.js, same checks).
 *  - Offers, quotes and trade references come from api.a-network.net/p2p. The wallet signs in there with its own key
 *    (anet_auth_wallet_proof for the P2P client only) after its confirm screen; the 12-hour token stays in memory.
 *  - Every signature and transaction is shown on the P2P confirm screen and signed here only after Confirm (and the
 *    phone's check when "Confirm sends with biometrics" is on). Nothing is approved automatically.
 *  - Each trade's essentials stay on this device (lib/p2p.js records; the buyer's secret sealed with the wallet's
 *    password-derived key, lib/keyring.js sealText), so Recover claims, collects or refunds from the chains alone.
 *  - Its words are in the user's language (lib/p2p-i18n.js), picked in the P2P screen's header and kept in the wallet's
 *    storage; English stays in the code and is the fallback. Messages stay English until shown, and a safety message
 *    (do or do not approve, the secret, what a confirmation signs) shows its English original under the translation.
 *  - Mainnet or Testnet (the switch under the header, kept in the wallet's storage): the testnet runs the same trades with
 *    test tokens of no value, on anet-testnet-1 and BNB Chain testnet (97), with its own API, sign-in, records and Recover
 *    (lib/p2p.js AnetP2P.testnet); a banner says so on every P2P screen, and Get test tokens asks both faucets.
 * Uses popup.js: $, show, toast, toggleTip, shortAddr, tiny, currentView, ACCOUNT_CHANGED, W, K, EVM, APP, bioConfirmed,
 * nextActionNonce, txLink, openTrade.
 */
(function () {
  'use strict';

  const ROOT = window.AnetP2P;
  let P = ROOT; // the chosen network's rules: mainnet, or ROOT.testnet
  const testnet = () => P.NETWORK === 'testnet';
  const store = () => window.localStorage;
  const nowS = () => Math.floor(Date.now() / 1000);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const anet = (ants, shown = 8) => P.fromUnits(ants, 8, shown);
  const tokens = (units, asset, shown = 6) => `${P.fromUnits(units, 18, shown)} ${P.LABEL[asset] || asset}`;
  const bnb = (wei) => `${EVM().formatUnits(wei, 18, 8)} ${testnet() ? 'tBNB' : 'BNB'}`;
  const assetOf = (token) => Object.keys(P.TOKENS).find((a) => P.TOKENS[a] === String(token).toLowerCase()) || '';
  const when = (s) => new Date(s * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const contract = () => `AnetAtomicSwap\n${tiny(P.SWAP_CONTRACT)}`;
  const yours = (address) => `${shortAddr(String(address))}\n${T('yours')}`;
  const keepOpen = () => Promise.resolve(K().touch()).catch(() => {}); // a trade in progress keeps the wallet open
  const wallet = () => W().currentAddress();

  /* ── Language (lib/p2p-i18n.js): English until another is picked ── */

  const I18N = window.AnetP2PI18n || null;
  let tr = null; // the chosen language's translator; null: English
  const fill = (s, params) => String(s).replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (m, name) => (params && params[name] != null ? String(params[name]) : m));
  /** Text in the chosen language: English `s` (a template with `params`, or a message already filled in). */
  const T = (s, params) => (tr ? tr.text(s, params) : fill(s, params));
  /** An amount and its symbol, or an address, kept left to right and whole in Arabic and Urdu. */
  const ltr = (s) => (tr && tr.rtl ? `\u2066${s}\u2069` : s);
  /** Puts message `s` in `node`, translated; a safety message keeps its English original under it. */
  function put(node, s, params) {
    const p = tr ? tr.parts(s, params) : { text: fill(s, params), safe: false };
    node.textContent = p.text;
    if (p.safe) {
      const en = document.createElement('small');
      en.className = 'p2p-en';
      en.setAttribute('lang', 'en');
      en.setAttribute('dir', 'ltr');
      en.textContent = p.english;
      node.appendChild(en);
    }
    return node;
  }

  const ui = {
    tab: 'buy', wallet: '', offers: [], offersOk: false, trading: null, height: 0, me: null, trades: [], spendable: null,
    buying: null, busy: false, back: 'p2p',
    session: null, // { wallet, token, expires }: memory only, gone when the wallet locks
    sessions: {}, // the other network's session, while this one is chosen
    l1Secrets: {}, // seller: trade id → the secret the buyer's claim published on Layer 1
    retried: new Set(), // registrations retried in this session
  };

  /* ── Network: the P2P API (reads here, writes through the app), Layer 1 mainnet, BNB Chain ── */

  async function p2pFetch(path, body, token) {
    const headers = { accept: 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(P.P2P_API + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error_description || data.message || data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  }

  // The P2P API's error codes in plain words.
  const API_ERRORS = Object.freeze({
    invalid_token: 'Your P2P sign-in ended. Sign in again.',
    invalid_signature: 'The sign-in signature was refused. Try again.',
    payload_mismatch: 'The sign-in did not match. Try again.',
    challenge_expired: 'The sign-in expired. Try again.',
    invalid_payout_address: 'This BNB Chain address cannot receive payments.',
    insufficient_unlocked: 'Not enough spendable ANET (L1).',
    insufficient_balance: 'Not enough ANET (L1).',
    temporarily_unavailable: 'P2P is busy. Try again in a minute.',
    p2p_closed: 'The P2P market opens at Layer 1 block 60,000.',
    p2p_suspended: 'New P2P trades are paused. Started trades still settle.',
  });
  function plainError(err) {
    if (!err || typeof err !== 'object') return new Error(String(err || 'That did not work. Try again.'));
    const code = err.body ? err.body.error : '';
    if (err.status === 401) err.message = API_ERRORS.invalid_token;
    else if (API_ERRORS[code]) err.message = API_ERRORS[code];
    else if (err.status === 503) err.message = API_ERRORS.temporarily_unavailable;
    else if (!err.status) err.message = 'The P2P service is not answering. Started trades can be finished in Recover.';
    return err;
  }

  function session() {
    const s = ui.session;
    return s && s.wallet === wallet() && s.expires > Date.now() + 5000 ? s : null;
  }
  async function api(path, body) {
    const s = session();
    if (!s) throw new Error('Sign in to the P2P market first.');
    try {
      return await p2pFetch(path, body, s.token);
    } catch (err) {
      if (err.status === 401) ui.session = null;
      throw plainError(err);
    }
  }

  async function l1Get(path, base = P.L1) {
    const res = await fetch(base + path, { headers: { accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Layer 1 is not answering. Try again in a minute.');
    return res.json();
  }
  // Reads that may come from a follower when the producer is down.
  async function l1Read(path) {
    let last = null;
    for (const base of [P.L1, ...P.L1_FOLLOWERS]) {
      try { return await l1Get(path, base); } catch (err) { last = err; }
    }
    throw last;
  }
  // Layer 1 takes requests only at the producer (through the app, like every Layer 1 POST of the wallet).
  async function l1Post(path, body) {
    const res = await fetch(P.L1 + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || 'Refused by Layer 1');
    return data;
  }
  // The wallet signs only for the pinned mainnet: a node that reports another chain stops it.
  async function checkChain() {
    const head = await l1Get('/sync/head').catch(() => null);
    if (head && head.chain_id && String(head.chain_id) !== P.CHAIN_ID) {
      throw new Error(`The node reports chain "${String(head.chain_id).slice(0, 60)}", but this wallet only signs for ${P.CHAIN_ID}. Nothing was signed.`);
    }
  }
  const tipHeight = async () => Number(((await l1Read('/health')) || {}).latest_block_height) || 0;
  function sameAccount(address) {
    if (wallet() !== address) throw new Error(ACCOUNT_CHANGED);
  }

  const bscCall = (to, data) => EVM().rpc(P.BSC, 'eth_call', [{ to, data }, 'latest']);
  const TEST_FEE_WEI = 2n * 10n ** 14n; // 0.0002 tBNB: an approval and a lock at BNB Chain testnet's price
  async function getLock(id) {
    return P.decodeLock(await bscCall(P.SWAP_CONTRACT, P.calls.getLock(id)));
  }

  /** A BNB Chain transaction of this wallet's account, prepared (gas and fee from the chain) but not signed. */
  async function prepareBsc(to, data) {
    const from = K().evmAddress();
    let prep = null;
    for (let i = 0; i < 3; i++) { // the node that estimates may not show a just-confirmed approval yet
      prep = await EVM().prepareTx(P.BSC, { from, to, value: '0x0', data });
      if (prep.request.gasLimit != null) break;
      await sleep(3000);
    }
    if (prep.request.gasLimit == null) throw new Error(`This would fail on BNB Chain: ${prep.estimateError}`);
    if (prep.feeWei > prep.balanceWei) throw new Error(`Not enough BNB for the network fee: about ${bnb(prep.feeWei)} is needed.`);
    return { from, prep };
  }
  async function sendBsc({ from, prep }, entry) {
    if (String(K().evmAddress()).toLowerCase() !== String(from).toLowerCase()) throw new Error(ACCOUNT_CHANGED);
    prep.request.nonce = Number(BigInt(await EVM().rpc(P.BSC, 'eth_getTransactionCount', [from, 'pending'])));
    const hash = await K().broadcast(P.BSC, await K().signTransaction(prep.request));
    Promise.resolve(AnetEvmHistory.record(P.BSC, { hash, from, ...entry })).catch(() => {});
    return hash;
  }
  async function receiptOf(hash) {
    for (let i = 0; i < 100; i++) {
      const receipt = await EVM().rpc(P.BSC, 'eth_getTransactionReceipt', [hash]).catch(() => null);
      if (receipt) {
        if (receipt.status !== '0x1') throw new Error('The transaction failed on BNB Chain.');
        return receipt;
      }
      keepOpen();
      await sleep(3000);
    }
    throw new Error('BNB Chain has not confirmed it yet. Check Activity, then open Recover.');
  }

  /* ── Records (lib/p2p.js) and the sealed secret ── */

  const recordOf = (hashlock) => P.loadRecords(store()).trades[hashlock] || null;
  const save = (hashlock, fields, overwrite) => P.saveRecord(store(), hashlock, fields, overwrite);
  async function openSecret(rec) {
    if (!rec || !rec.secret) throw new Error('This wallet does not have the secret. Import it in Recover.');
    let secret = '';
    try { secret = await K().openText(rec.secret); } catch (_) {
      throw new Error(K().isUnlocked() ? 'The saved secret does not open with this wallet. Import the secret file in Recover.' : 'Wallet is locked. Unlock it and try again.');
    }
    if (!/^[0-9a-f]{64}$/.test(secret) || (await P.sha256Hex(secret)) !== rec.hashlock) throw new Error('The saved secret does not open this trade.');
    return secret;
  }

  // What the API lists is kept on this device too, so Recover knows this wallet's payments and Layer 1 locks (a trade
  // paid elsewhere has no secret here: Recover can refund it, or claim once its secret is imported).
  function keepTrades(trades) {
    for (const t of trades) {
      if (!/^[0-9a-f]{64}$/.test(String(t.hashlock)) || !/^[0-9a-f]{64}$/.test(String(t.bsc_lock_id))) continue;
      const buyer = t.role === 'buyer';
      if (!buyer && !t.l1_lock_id && !recordOf(t.hashlock)) continue; // a seller has nothing to recover before locking
      save(t.hashlock, {
        role: t.role, wallet: buyer ? t.buyer_wallet : t.seller_wallet, counterparty: buyer ? t.seller_wallet : t.buyer_wallet,
        trade_id: t.id, offer_id: t.offer_id, ants: t.ants, asset: t.asset, amount: t.token_amount, token: P.TOKENS[t.asset],
        recipient: t.payout_address, bsc_lock_id: t.bsc_lock_id, timelock: t.bsc_timelock, l1_lock_id: t.l1_lock_id,
        l1_expiry_height: t.l1_expiry_height, status: t.status, contract: P.SWAP_CONTRACT,
      });
    }
  }

  /* ── The confirm screen: what is signed or sent, in the wallet's usual rows, before it is ── */

  let answer = null;
  function fillRows(dl, rows) {
    dl.textContent = '';
    rows.forEach(([k, v, cls]) => {
      const dt = document.createElement('dt'); dt.textContent = T(k);
      const dd = document.createElement('dd'); dd.textContent = v;
      if (cls) { dt.className = cls; dd.className = cls; }
      dl.append(dt, dd);
    });
  }
  /**
   * Shows the step and resolves true on Confirm (after the phone's check when that is on), false on Cancel. `title`
   * comes translated; the note, the warning, the row names and the button in English.
   */
  function confirmStep({ title, note, rows, warn, button = 'Confirm' }) {
    if (answer) answer(false);
    $('pc-title').textContent = title;
    put($('pc-note'), note || '');
    $('pc-note').hidden = !note;
    fillRows($('pc-rows'), rows);
    put($('pc-warn'), warn || '');
    $('pc-warn').hidden = !warn;
    $('pc-info').textContent = '';
    $('pc-info').className = 'info';
    $('pc-ok').textContent = T(button);
    $('pc-ok').disabled = false;
    $('pc-cancel').disabled = false;
    $('pc-buttons').hidden = false;
    $('pc-done').hidden = true;
    show('view-p2p-confirm');
    return new Promise((resolve) => { answer = resolve; });
  }
  /** The screen of a one-tap step: its title, then its progress and result (say, finish); no rows, no buttons. */
  function progressView(title) {
    if (answer) answer(false);
    $('pc-title').textContent = title;
    $('pc-note').hidden = true;
    fillRows($('pc-rows'), []);
    $('pc-warn').hidden = true;
    $('pc-info').textContent = '';
    $('pc-info').className = 'info';
    $('pc-buttons').hidden = true;
    $('pc-done').hidden = true;
    show('view-p2p-confirm');
  }
  async function confirmed() {
    if (!answer) return;
    $('pc-ok').disabled = true;
    $('pc-cancel').disabled = true;
    if (!(await bioConfirmed())) {
      $('pc-ok').disabled = false;
      $('pc-cancel').disabled = false;
      toast(T('Not confirmed. Nothing was signed.'), 'err');
      return;
    }
    const resolve = answer;
    answer = null;
    resolve(true);
  }
  function cancelled() {
    const resolve = answer;
    answer = null;
    if (resolve) resolve(false);
  }

  // Progress and results: on the confirm screen once one was shown, else under the form (`el`).
  let infoEl = 'pc-info';
  const onConfirm = () => currentView === 'view-p2p-confirm';
  // A transaction's link (popup.js), its words in the language.
  function link(hash) {
    const a = txLink(P.BSC, hash);
    const chain = EVM().CHAINS && EVM().CHAINS[P.BSC];
    if (tr && tr.lang !== 'en' && chain) a.textContent = T('{hash} on {explorer}', { hash: `${hash.slice(0, 18)}…`, explorer: chain.explorerName });
    return a;
  }
  function say(text, hash) {
    const info = $(onConfirm() ? 'pc-info' : infoEl);
    info.className = 'info';
    put(info, text);
    if (hash) { info.append(' '); info.appendChild(link(hash)); }
  }
  function line(text, hash) {
    const p = put(document.createElement('p'), text);
    if (hash) { p.append(' '); p.appendChild(link(hash)); }
    $('pc-info').appendChild(p);
  }
  function finish(text, hash) {
    $('pc-buttons').hidden = true;
    $('pc-done').hidden = false;
    const info = $('pc-info');
    info.className = 'info ok';
    info.textContent = '';
    line(text, hash);
  }
  function fail(message) {
    if (onConfirm()) {
      const info = $('pc-info');
      info.className = 'info err';
      put(info, message);
      $('pc-buttons').hidden = true;
      $('pc-done').hidden = false;
    } else {
      const info = $(infoEl);
      info.className = 'info err';
      put(info, message);
    }
  }
  // Back to where the step started (P2P or Recover), unless the wallet locked meanwhile.
  function back() {
    if (!W().isUnlocked()) return;
    if (ui.back === 'recover') openRecover(); else openP2P(ui.tab);
  }

  /** Runs one user action; errors show where the user is. `el`: the info line under the form. */
  async function run(el, flow) {
    if (ui.busy) return;
    ui.busy = true;
    infoEl = el;
    const info = $(el);
    info.textContent = '';
    info.className = 'info';
    try {
      await flow();
    } catch (err) {
      fail((err && err.message) || 'That did not work. Try again.');
    } finally {
      ui.busy = false;
    }
  }

  /* ── Sign in: the wallet's key proves the address to the P2P API ── */

  async function signIn() {
    if (session()) return true;
    const address = wallet();
    let challenge;
    try { challenge = await p2pFetch('/wallet/challenge'); } catch (err) { throw plainError(err); }
    const code = challenge && challenge.payload && challenge.payload.challenge;
    if (!challenge || challenge.action_type !== 'anet_auth_wallet_proof' || typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) {
      throw new Error('Sign-in is unavailable right now. Try again later.');
    }
    // Signed for the P2P client only, whatever the server sent: such a proof opens no A Network account.
    const payload = { route: 'anet_auth_wallet_proof', challenge: code, client_id: 'a-network-p2p' };
    const ok = await confirmStep({
      title: T('Sign in to the P2P market'),
      note: 'Proves this wallet is yours to api.a-network.net. Nothing moves.',
      rows: [['Account', yours(address)], ['BNB Chain', yours(K().evmAddress())], ['Moves funds', T('No')], ['Session', T('12 hours')]],
      button: 'Sign in',
    });
    if (!ok) return false;
    say('Signing on this device…');
    const nonce = await nextActionNonce(address);
    sameAccount(address);
    const auth = W().signAction('anet_auth_wallet_proof', payload, P.CHAIN_ID, nonce);
    let s;
    try { s = await p2pFetch('/wallet/session', { auth }); } catch (err) { throw plainError(err); }
    if (!s || typeof s.token !== 'string' || !s.token || String(s.wallet || '').toUpperCase() !== address) {
      throw new Error('The P2P service signed in another wallet. Nothing was saved.');
    }
    const expires = Math.min(Date.parse(s.expires_at) || Infinity, Date.now() + 12 * 3600 * 1000);
    ui.session = { wallet: address, token: s.token, expires };
    return true;
  }

  /* ── Loading ── */

  // Live only while the API's trading object names this network, its pinned contract and (when it lists them) its pinned
  // tokens; mainnet's names no network.
  const live = () => Boolean(ui.trading && ui.trading.open && !ui.trading.suspended)
    && String(ui.trading.swap_contract).toLowerCase() === P.SWAP_CONTRACT && String(ui.trading.network || 'mainnet') === P.NETWORK
    && P.ASSETS.every((a) => !ui.trading.tokens || !ui.trading.tokens[a] || String(ui.trading.tokens[a]).toLowerCase() === P.TOKENS[a])
    && ui.height + 1 >= P.AIP5_HEIGHT;

  async function loadMarket() {
    const rules = P;
    const [offers, height] = await Promise.allSettled([p2pFetch('/offers'), tipHeight()]);
    if (rules !== P) return; // the network changed meanwhile
    ui.offersOk = offers.status === 'fulfilled';
    if (ui.offersOk) {
      ui.offers = Array.isArray(offers.value.offers) ? offers.value.offers : [];
      ui.trading = offers.value.trading || null;
    }
    if (height.status === 'fulfilled' && height.value) ui.height = height.value;
    renderState();
    renderOffers();
  }

  async function loadMine() {
    if (!session()) { ui.me = null; ui.trades = []; renderMine(); return; }
    const address = wallet();
    const rules = P;
    $('p2p-trades-info').textContent = '';
    try {
      const [me, mine] = await Promise.all([api('/me'), api('/trades/mine')]);
      if (wallet() !== address || rules !== P) return;
      ui.me = me;
      ui.trades = Array.isArray(mine.trades) ? mine.trades : [];
      keepTrades(ui.trades);
      await Promise.all([readL1Secrets(), retryRegistrations()]);
    } catch (err) {
      const info = $('p2p-trades-info');
      info.className = 'info err';
      put(info, err.message);
    }
    renderMine();
  }

  // Seller: the secret of a locked trade whose Layer 1 lock the buyer claimed, from Layer 1 itself (a follower when
  // the producer is down), so Collect works before the API shows the claim.
  async function l1Secret(lockId, hashlock) {
    for (const base of [P.L1, ...P.L1_FOLLOWERS]) {
      const secret = await P.revealedSecret(await l1Get(`/htlc/${encodeURIComponent(lockId)}`, base).catch(() => null), hashlock);
      if (secret) return secret;
    }
    return null;
  }
  async function readL1Secrets() {
    const waiting = ui.trades.filter((t) => t.role === 'seller' && t.status === 'locked' && t.l1_lock_id && nowS() < t.bsc_timelock && !ui.l1Secrets[t.id]);
    await Promise.all(waiting.map(async (t) => {
      const secret = await l1Secret(t.l1_lock_id, t.hashlock);
      if (secret) ui.l1Secrets[t.id] = secret;
    }));
  }

  // A payment locked here whose registration did not go through (the app closed, the API was down) is registered
  // again; a seller's Layer 1 lock too. Neither signs anything.
  async function retryRegistrations() {
    const recs = P.recordsOf(store(), wallet());
    for (const r of recs) {
      if (ui.retried.has(r.hashlock)) continue;
      if (r.role === 'buyer' && r.bsc_lock_id && !r.trade_id && !r.register_error && nowS() < Number(r.timelock) - P.ACCEPT_WINDOW_S) {
        ui.retried.add(r.hashlock);
        try {
          const { trade } = await api('/trades', { offer_id: r.offer_id, ants: r.ants, asset: r.asset, bsc_lock_id: r.bsc_lock_id });
          if (trade) save(r.hashlock, { trade_id: trade.id, status: trade.status });
        } catch (err) {
          const code = err.body && err.body.error;
          if (err.status >= 400 && err.status < 500 && code !== 'lock_not_final') save(r.hashlock, { register_error: code || String(err.status) });
        }
      }
      const t = ui.trades.find((x) => x.hashlock === r.hashlock);
      if (r.role === 'seller' && r.l1_lock_id && t && t.status === 'paid') {
        ui.retried.add(r.hashlock);
        await api(`/trades/${encodeURIComponent(t.id)}/l1-lock`, { l1_lock_id: r.l1_lock_id }).catch(() => {});
      }
    }
  }

  // Wallet sessions sell spendable (unlocked) ANET (L1) only: read from Layer 1, not from the API.
  async function loadSpendable() {
    const address = wallet();
    const rules = P;
    const account = await l1Read(`/accounts/${encodeURIComponent(address)}`).catch(() => null);
    if (wallet() !== address || rules !== P) return;
    ui.spendable = account ? AnetVesting.balances(account).spendable : null;
    renderSell();
  }

  async function refresh() {
    await Promise.allSettled([loadMarket(), loadMine(), loadSpendable(), showTestBalances()]);
  }

  /* ── Rendering (text only: nothing from the API is read as HTML) ── */

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function empty(list, text) {
    list.textContent = '';
    list.appendChild(put(el('p', 'empty'), text));
  }

  function renderState() {
    const pill = $('p2p-state');
    const [text, tone] = live() ? ['Live', 'green'] : ui.trading && ui.trading.open && ui.trading.suspended ? ['Paused', 'amber']
      : !ui.offersOk ? ['Offline', 'red'] : testnet() ? ['Not open yet', 'amber'] : ['Opens at block 60,000', 'amber'];
    pill.textContent = T(text);
    pill.className = `pill ${tone}`;
    $('p2p-height').textContent = ui.height ? T('Layer 1 is at block {height}.', { height: ui.height.toLocaleString('en-US') }) : '';
  }

  function priceText(o) {
    const parts = [];
    if (o.price_usd != null) parts.push(`$${Number(o.price_usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`);
    if (o.price_wanet != null && (o.assets || []).includes('WANET')) parts.push(`${o.price_wanet} wANET`);
    return parts.join(' · ');
  }

  function renderOffers() {
    const list = $('p2p-offers');
    if (!ui.offersOk && !ui.offers.length) return empty(list, 'Offers are unavailable right now.');
    if (!ui.offers.length) return empty(list, 'No open offers yet.');
    list.textContent = '';
    const count = (n) => Number(n).toLocaleString('en-US');
    ui.offers.forEach((o) => {
      const assets = (o.assets || []).filter((a) => P.ASSETS.includes(a)); // an older offer listing USDC sells for USDT or wANET only
      const row = el('div', 'p2p-offer');
      // The seller: a mark from the wallet's last two characters, its address and its record from the API (completed
      // trades only when the API could count them).
      const seller = String(o.seller_wallet || '');
      const mark = el('span', `p2p-avatar h${(parseInt(seller.slice(-6), 16) || 0) % 8}`, seller.slice(-2));
      mark.setAttribute('aria-hidden', 'true');
      const who = el('span', 'p2p-o-who');
      const record = [o.trades == null ? '' : T('Trades done: {count}', { count: count(o.trades) }), T('Sessions: {count}', { count: count(o.sessions || 0) })];
      who.append(el('b', '', shortAddr(seller)), el('small', '', record.filter(Boolean).join(' · ')));
      const top = el('div', 'p2p-o-seller');
      top.append(mark, who);
      const lines = el('div', 'p2p-o-lines');
      lines.append(
        el('span', '', `${T('Available')} ${ltr(`${anet(o.amount_ants, 4)} ANET`)}`),
        el('small', '', `${T('Limit')} ${T('{min} to {max} ANET', { min: anet(o.min_ants, 4), max: anet(o.amount_ants, 4) })}`),
      );
      row.append(top, el('b', 'p2p-o-price', T('{price} per ANET', { price: priceText(o) })), lines, el('span', 'p2p-o-pay', ltr(assets.map((a) => P.LABEL[a]).join(' · '))));
      if (o.seller_wallet === wallet()) {
        row.appendChild(el('span', 'pill', T('Yours')));
      } else {
        const buy = el('button', 'btn small p2p-o-buy', T('Buy'));
        buy.type = 'button';
        buy.disabled = !live() || !assets.length;
        buy.addEventListener('click', () => startBuy(o));
        row.appendChild(buy);
      }
      list.appendChild(row);
    });
  }

  function startBuy(o) {
    ui.buying = o;
    const pick = $('p2p-buy-asset');
    pick.textContent = '';
    (o.assets || []).filter((a) => P.ASSETS.includes(a)).forEach((a) => { const opt = el('option', '', P.LABEL[a]); opt.value = a; pick.appendChild(opt); });
    $('p2p-buy-amount').value = anet(o.min_ants).replace(/,/g, '');
    renderBuyHead();
    $('p2p-buy-info').textContent = '';
    $('p2p-offers').hidden = true;
    $('p2p-buy').hidden = false;
    renderTotal();
  }
  // The offer being bought: its seller and its range.
  function renderBuyHead() {
    const o = ui.buying;
    if (!o) return;
    $('p2p-buy-title').textContent = T('Buy from {seller}', { seller: shortAddr(o.seller_wallet) });
    $('p2p-buy-range').textContent = T('{min} to {max} ANET', { min: anet(o.min_ants, 4), max: anet(o.amount_ants, 4) });
  }
  function closeBuy() {
    ui.buying = null;
    $('p2p-buy').hidden = true;
    $('p2p-offers').hidden = false;
  }
  function renderTotal() {
    const o = ui.buying;
    if (!o) return;
    const ants = P.toUnits($('p2p-buy-amount').value, 8);
    const asset = $('p2p-buy-asset').value;
    const units = ants ? P.payment(o, asset, ants) : null;
    const inRange = Boolean(ants && ants >= BigInt(o.min_ants) && ants <= BigInt(o.amount_ants));
    $('p2p-buy-total').textContent = units == null ? '—' : tokens(P.withFee(units), asset);
    $('p2p-buy-range').className = `fine${ants && !inRange ? ' err' : ''}`;
    $('p2p-buy-btn').disabled = !inRange || !live() || ui.busy;
  }

  function renderMine() {
    const signedIn = Boolean(session());
    $('p2p-signin').hidden = signedIn || ui.tab === 'buy';
    $('p2p-trades').hidden = !signedIn;
    renderSell();
    renderTrades();
  }

  function renderSell() {
    const me = ui.me;
    const evm = K().evmAddress();
    $('p2p-sell-to').textContent = evm ? shortAddr(evm.toLowerCase()) : '—';
    $('p2p-sell-to').title = evm || '';
    $('p2p-sell-have').textContent = ui.spendable == null ? '' : T('Spendable: {amount} ANET', { amount: anet(ui.spendable, 4) });
    $('p2p-sell-price-lbl').textContent = T($('p2p-sell-asset').value === 'WANET' ? 'Price (wANET per ANET)' : 'Price (USD per ANET)');
    const offer = me && me.offer;
    $('p2p-sell-offer').hidden = !offer;
    $('p2p-sell-offer').textContent = offer ? T('Your offer: {amount} ANET left', { amount: anet(offer.amount_ants, 4) }) : '';
    $('p2p-sell-close').hidden = !offer;
    $('p2p-sell-btn').textContent = T(offer ? 'Update' : 'Publish');
    $('p2p-sell-btn').disabled = Boolean(me && !me.can_sell);
    if (me && !me.can_sell && !$('p2p-sell-info').textContent) {
      $('p2p-sell-info').className = 'info';
      put($('p2p-sell-info'), 'No spendable ANET (L1) to sell.');
    }
  }

  function tradeRow(title, sub, pill, step, onAct) {
    const row = el('div', 'p2p-trade');
    const top = el('div', 'p2p-trade-top');
    top.append(el('b', '', title));
    if (pill) top.append(el('span', `pill ${pill[1] || ''}`, T(pill[0])));
    row.append(top, el('small', '', sub));
    if (step.text) {
      const next = el('div', `p2p-next${step.warn ? ' warn' : ''}`);
      // lib/p2p.js says it in English; a date (`at`) ends the text ("Refund from" …).
      next.append(step.at ? put(el('span'), `${step.text} {date}`, { date: when(step.at) }) : put(el('span'), step.text));
      if (step.action) {
        const btn = el('button', `btn small${step.action === 'backup' ? ' ghost' : ' primary'}`, T(step.button));
        btn.type = 'button';
        btn.addEventListener('click', onAct);
        next.append(btn);
      }
      row.append(next);
    }
    return row;
  }

  function renderTrades() {
    const list = $('p2p-trades');
    if (!session()) { list.textContent = ''; return; }
    if (!ui.trades.length) return empty(list, 'No trades yet.');
    list.textContent = '';
    ui.trades.forEach((t) => {
      const buyer = t.role === 'buyer';
      const rec = recordOf(t.hashlock);
      const step = P.nextStep(t, { own: K().evmAddress(), hasSecret: Boolean(rec && rec.secret), l1Secret: ui.l1Secrets[t.id], now: nowS() });
      const pill = (P.STATUS[t.status] || {})[t.role] || [t.status, ''];
      const sub = `${ltr(tokens(t.token_amount, t.asset, 4))} · ${T(buyer ? 'from {wallet}' : 'to {wallet}', { wallet: shortAddr(buyer ? t.seller_wallet : t.buyer_wallet) })}`;
      list.appendChild(tradeRow(T(buyer ? 'Buy {amount} ANET' : 'Sell {amount} ANET', { amount: anet(t.ants, 4) }), sub, pill, step, () => act(step.action, t, 'p2p')));
    });
  }

  function setTab(tab) {
    ui.tab = tab;
    for (const name of ['buy', 'sell', 'trades']) {
      const on = name === tab;
      $(`p2p-tab-${name}`).className = `tab${on ? ' active' : ''}`;
      $(`p2p-tab-${name}`).setAttribute('aria-selected', String(on));
      $(`p2p-pane-${name}`).hidden = !on;
    }
    $('p2p-sell-info').textContent = '';
    renderMine();
  }

  async function openP2P(tab) {
    if (ui.wallet !== wallet()) Object.assign(ui, { wallet: wallet(), me: null, trades: [], spendable: null, l1Secrets: {}, buying: null });
    ui.back = 'p2p';
    show('view-p2p');
    setTab(tab || ui.tab);
    if (!ui.buying) closeBuy();
    renderState();
    renderOffers();
    await refresh();
  }

  /* ── Buyer: lock the payment on BNB Chain ── */

  async function buy() {
    const o = ui.buying;
    if (!o) return;
    const ants = P.toUnits($('p2p-buy-amount').value, 8);
    const asset = $('p2p-buy-asset').value;
    if (!ants || ants < BigInt(o.min_ants) || ants > BigInt(o.amount_ants)) throw new Error(`Enter ${anet(o.min_ants, 4)} to ${anet(o.amount_ants, 4)} ANET.`);
    if (!live()) throw new Error('The P2P market is not open yet.');
    if (!(await signIn())) return back();
    const address = wallet(), from = K().evmAddress();
    say('Checking the offer…');
    const { quote } = await api('/quote', { offer_id: o.id, ants: String(ants), asset });
    P.quoteTimelock(quote, o, asset, ants, address, nowS());
    const amount = BigInt(quote.amount);
    const total = P.withFee(amount);
    const fee = BigInt(await bscCall(P.SWAP_CONTRACT, P.calls.feeOf(amount)));
    if (amount + fee !== total) throw new Error('The swap contract\'s fee differs from the published 0.25%. Nothing was sent.');
    if (testnet()) await ensureTestFunds(quote.token, total, from);
    const balance = BigInt(await bscCall(quote.token, P.calls.balanceOf(from)));
    if (balance < total) throw new Error(`This wallet has ${tokens(balance, asset, 4)} on BNB Chain; the payment with its 0.25% fee is ${tokens(total, asset)}.`);
    const allowance = BigInt(await bscCall(quote.token, P.calls.allowance(from, P.SWAP_CONTRACT)));
    const approval = allowance < total;
    // One tap: the buy form showed the seller's price and the total. Vesting ANET (L1), which stays locked until its
    // dates, is confirmed once more with the payment's details; any other purchase goes straight on, after the
    // phone's own check when that is on.
    if (quote.vesting) {
      const ok = await confirmStep({
        title: T('Lock payment'),
        note: 'Held for the seller until you claim the ANET (L1); if the seller does not lock it, Refund returns it.',
        rows: [
          ['You get', `${anet(ants)} ANET (L1)`], ['You pay', tokens(total, asset)], ['P2P fee', `${tokens(total - amount, asset)}\n0.25 %`],
          ['Seller', shortAddr(o.seller_wallet)], ['Paid to', shortAddr(quote.recipient)], ['Contract', contract()],
        ],
        warn: 'Part of this ANET (L1) is still vesting (AIP-2): it stays locked in your wallet until its unlock dates, which the seller\'s lock shows.',
        button: 'Lock payment',
      });
      if (!ok) return back();
    } else {
      progressView(T('Buy {amount} ANET', { amount: anet(ants, 4) }));
      if (!(await bioConfirmed())) throw new Error('Not confirmed. Nothing was signed.');
    }
    if (approval) {
      const tx = await prepareBsc(quote.token, P.calls.approve(P.SWAP_CONTRACT, total));
      say('Signing on this device…');
      const hash = await sendBsc(tx, { title: 'Approve', detail: `${tokens(total, asset)} for the P2P swap contract` });
      if (window.AnetApprovals) AnetApprovals.record({ chainId: P.BSC, token: quote.token, spender: P.SWAP_CONTRACT, owner: from, symbol: P.LABEL[asset], origin: 'ANET Core Wallet P2P' }).catch(() => {});
      say('Waiting for BNB Chain…', hash);
      await receiptOf(hash);
    }
    const { secret, hashlock } = await P.newSecret();
    const reviewed = nowS();
    const timelock = P.quoteTimelock(quote, o, asset, ants, address, reviewed);
    const tx = await prepareBsc(P.SWAP_CONTRACT, P.lockCall(quote, hashlock, timelock));
    if (nowS() - reviewed > 600) throw new Error('This quote is too old. Nothing was sent: review the purchase again.');
    say('Signing on this device…');
    // Saved before the transaction, so the secret survives a closed app; the claim is checked against this record.
    save(hashlock, {
      role: 'buyer', wallet: address, secret: await K().sealText(secret), offer_id: String(o.id), ants: String(ants), asset, amount: quote.amount,
      token: quote.token, recipient: quote.recipient, ref: quote.ref, contract: P.SWAP_CONTRACT, timelock, from, counterparty: o.seller_wallet, created_at: Date.now(),
    });
    const hash = await sendBsc(tx, { title: 'P2P payment', detail: `${tokens(total, asset)} locked for ${anet(ants, 4)} ANET (L1)` });
    save(hashlock, { bsc_tx: hash });
    ui.buying = null;
    say('Waiting for BNB Chain…', hash);
    const lockId = P.lockIdOf(await receiptOf(hash), P.SWAP_CONTRACT);
    if (!lockId) throw new Error('The payment is locked, but its id was not found. Open Recover.');
    save(hashlock, { bsc_lock_id: lockId });
    say('Registering the trade…');
    try {
      const { trade } = await registerTrade({ offer_id: o.id, ants: String(ants), asset, bsc_lock_id: lockId });
      if (trade) save(hashlock, { trade_id: trade.id, status: trade.status });
      finish('Payment locked. Save your secret in My trades; Claim once the seller has locked the ANET (L1).', hash);
    } catch (err) {
      finish(`Payment locked, not registered yet (${err.message}). The wallet tries again in My trades; otherwise Refund from ${when(timelock)} in Recover.`, hash);
    }
  }

  // A payment registers once its BNB Chain block is final (usually seconds); until then the API answers lock_not_final.
  async function registerTrade(body) {
    for (let i = 1; ; i++) {
      try {
        return await api('/trades', body);
      } catch (err) {
        const code = err.body && err.body.error;
        if (!(code === 'lock_not_final' || code === 'bnb_chain_inconsistent') || i >= 40) throw err;
        say('Waiting for BNB Chain to finalize your payment…');
        keepOpen();
        await sleep(3000);
      }
    }
  }

  /* ── Seller: publish an offer, lock ANET (L1) for a buyer who paid ── */

  async function publish() {
    const amount = P.toUnits($('p2p-sell-amount').value, 8);
    const asset = $('p2p-sell-asset').value;
    const price = $('p2p-sell-price').value.trim();
    // Same decimals as payment(): 6 for a USD price, 8 for a wANET price.
    const priced = P.ASSETS.includes(asset) && P.toUnits(price, asset === 'WANET' ? 8 : 6);
    if (!amount) throw new Error('Enter the ANET (L1) to sell.');
    if (!priced) throw new Error('Enter your price.');
    if (!(await signIn())) return back();
    const address = wallet();
    const payout = String(K().evmAddress()).toLowerCase(); // shown, never typed: this wallet's own BNB Chain address
    const spendable = BigInt(AnetVesting.balances((await l1Read(`/accounts/${encodeURIComponent(address)}`)) || {}).spendable);
    if (amount + P.NETWORK_FEE_ANTS > spendable) throw new Error(`You have ${anet(spendable, 4)} ANET (L1) spendable; the lock also pays 0.00025 ANET.`);
    const min = 100000000n > amount ? amount : 100000000n; // 1 ANET (L1) per trade, or the whole offer when smaller
    const update = Boolean(ui.me && ui.me.offer);
    const ok = await confirmStep({
      title: T(update ? 'Update offer' : 'Publish offer'),
      note: 'Buyers see it in Buy. You lock ANET (L1) only for a buyer who has paid.',
      rows: [
        ['You sell', `${anet(amount)} ANET (L1)`], ['Price', T('{price} per ANET', { price: asset === 'WANET' ? `${price} wANET` : `$${price}` })],
        ['Paid in', `${P.LABEL[asset]}\nBNB Chain`], ['Paid to', yours(payout)], ['Per trade', T('from {amount} ANET', { amount: anet(min, 4) })],
        ['Fees', `0.00075 ANET\n${T('per trade')}`],
      ],
      button: update ? 'Update' : 'Publish',
    });
    if (!ok) return back();
    say('Publishing…');
    sameAccount(address);
    await api('/offers', {
      amount_ants: String(amount), min_ants: String(min), price_usd: asset === 'USDT' ? price : null, price_wanet: asset === 'WANET' ? price : null,
      assets: [asset], payout_address: payout,
    });
    finish('Your offer is live.');
  }

  async function closeOffer() {
    const offer = ui.me && ui.me.offer;
    if (!offer) return;
    const ok = await confirmStep({
      title: T('Close offer'), rows: [['Offer', T('{amount} ANET left', { amount: anet(offer.amount_ants, 4) })], ['Trades started', T('still settle')]], button: 'Close offer',
    });
    if (!ok) return back();
    say('Closing…');
    await api('/offers/close', {});
    finish('Your offer is closed.');
  }

  async function accept(t) {
    const address = wallet();
    const own = K().evmAddress();
    // The buyer's lock as BNB Chain shows it: its token and timelock, not the API's copy, set the Layer 1 lock, and it
    // must pay this wallet's own BNB Chain address (P.acceptCheck). Otherwise nothing is signed.
    const lock = await getLock(t.bsc_lock_id);
    const timelock = P.acceptCheck(t, lock, own, nowS());
    await checkChain();
    const [health, account, info] = await Promise.all([l1Get('/health'), l1Get(`/accounts/${encodeURIComponent(address)}`), AnetNetworkFee.load(P.L1)]);
    const height = Number(health && health.latest_block_height);
    if (!(height > 0)) throw new Error('Layer 1 is not answering. Try again in a minute.');
    const payload = P.htlcPayload(address, { ...t, bsc_timelock: timelock }, height, P.SWAP_CONTRACT);
    const signedPayload = AnetL1.withFee(payload, info);
    const lockFee = BigInt(signedPayload.network_fee_ants || 0);
    // The ANET Core Wallet fee follows an accepted lock when spendable ANET (L1) covers it (the DEX page's rule).
    const feeDue = P.walletFeeDue(AnetVesting.balances(account || {}).spendable, t.ants);
    const fees = lockFee + (feeDue ? P.WALLET_FEE_ANTS + P.NETWORK_FEE_ANTS : 0n);
    const ok = await confirmStep({
      title: T('Lock ANET for the buyer'),
      note: 'The buyer claims it with the swap secret, which then pays you on BNB Chain. If not claimed, it comes back to you.',
      rows: [
        ['You lock', `${anet(t.ants)} ANET (L1)`], ['Buyer', shortAddr(t.buyer_wallet)], ['You get', tokens(t.token_amount, t.asset)],
        ['Paid to', yours(own.toLowerCase())], ['Claim by', T('block {block}', { block: payload.expiry_height.toLocaleString('en-US') })],
        ['Refund', T('from block {block}', { block: payload.expiry_height.toLocaleString('en-US') })],
        ['Network fee', feeDue ? `${anet(lockFee + P.NETWORK_FEE_ANTS)} ANET\n${T('2 transfers')}` : `${anet(lockFee)} ANET`],
        ...(feeDue ? [['Wallet fee', `${anet(P.WALLET_FEE_ANTS)} ANET`]] : []),
        ['Total', `${anet(BigInt(t.ants) + fees)} ANET`, 'total'],
      ],
      button: 'Lock',
    });
    if (!ok) return back();
    say('Checking the trade…');
    // Confirming can take minutes: lock only if the trade still waits for this lock and the window is still open.
    const fresh = ((await api('/trades/mine')).trades || []).find((x) => x.id === t.id);
    if (!fresh || fresh.status !== 'paid' || timelock - nowS() < P.ACCEPT_WINDOW_S) {
      throw new Error('This trade no longer takes your lock: it was cancelled or too little time is left on the buyer\'s lock. Nothing was locked.');
    }
    say('Signing on this device…');
    const nonce = await nextActionNonce(address);
    sameAccount(address);
    const signed = W().signAction('htlc_lock', signedPayload, P.CHAIN_ID, nonce);
    const { route, ...body } = payload;
    say('Sending to Layer 1…');
    const view = await l1Post('/htlc/lock', { ...body, auth: signed });
    const l1LockId = String((view && view.id) || signed.action_hash);
    save(t.hashlock, {
      role: 'seller', wallet: address, counterparty: t.buyer_wallet, trade_id: t.id, offer_id: t.offer_id, ants: t.ants, asset: t.asset,
      amount: t.token_amount, token: P.TOKENS[t.asset], recipient: own.toLowerCase(), bsc_lock_id: t.bsc_lock_id, timelock,
      l1_lock_id: l1LockId, l1_expiry_height: payload.expiry_height, contract: P.SWAP_CONTRACT, status: 'locked',
    });
    const notes = [];
    // The lock stands whatever happens to the fee, which is sent only now that Layer 1 accepted the lock.
    if (feeDue) notes.push(await payFee(address, t.id));
    await api(`/trades/${encodeURIComponent(t.id)}/l1-lock`, { l1_lock_id: l1LockId })
      .catch((err) => notes.push(`Not registered with the P2P service yet (${err.message}); the wallet tries again in My trades.`));
    finish(`Locked ${anet(t.ants, 4)} ANET (L1) for the buyer. Pending until the next block.`);
    notes.forEach((text) => line(text));
  }

  async function payFee(address, tradeId) {
    try {
      const activity = await l1Get(`/accounts/${encodeURIComponent(address)}/activity?limit=1`);
      const nonce = activity && activity.next_nonce;
      if (!Number.isSafeInteger(nonce)) throw new Error('your next Layer 1 transaction number could not be read');
      sameAccount(address);
      const tx = W().signTransfer({
        to: P.WALLET_FEE_ADDRESS, amountAnts: Number(P.WALLET_FEE_ANTS), feeAnts: Number(P.NETWORK_FEE_ANTS), nonce, chainId: P.CHAIN_ID,
        payload: { memo: AnetWalletFee.memo(`P2P trade ${String(tradeId).slice(0, 100)}`) },
      });
      await l1Post('/transactions', tx);
      return `ANET Core Wallet fee: ${anet(P.WALLET_FEE_ANTS)} ANET.`;
    } catch (err) {
      return `The ANET Core Wallet fee was not sent (${err.message}). Your lock is not affected.`;
    }
  }

  /* ── Both sides: claim, collect, refund (from My trades, or from a saved record in Recover) ── */

  // The Layer 1 lock of a saved trade: by its id, else found by its hash among the wallet's locks.
  async function findL1Lock(rec) {
    if (rec.l1_lock_id) return l1Read(`/htlc/${encodeURIComponent(rec.l1_lock_id)}`);
    const list = await l1Read(`/htlc?wallet=${encodeURIComponent(rec.wallet)}`);
    const lock = ((list && list.locks) || []).find((l) => l.hashlock === rec.hashlock
      && (rec.role === 'buyer' ? l.recipient === rec.wallet : l.sender === rec.wallet));
    if (lock && lock.id) save(rec.hashlock, { l1_lock_id: lock.id });
    return lock || null;
  }

  async function claim(t) {
    const rec = recordOf(t.hashlock);
    if (!rec || !rec.secret) throw new Error('This wallet does not have the secret. Import it in Recover.');
    const id = t.l1_lock_id || rec.l1_lock_id || ((await findL1Lock(rec)) || {}).id;
    if (!id) throw new Error('The seller has not locked the ANET (L1) yet.');
    const path = `/htlc/${encodeURIComponent(id)}`;
    const [htlc, health, theirs] = await Promise.all([l1Get(path), l1Get('/health'), Promise.all(P.L1_FOLLOWERS.map((base) => l1Get(path, base).catch(() => null)))]);
    const height = Number(health && health.latest_block_height);
    // The secret goes out only for a sealed lock paying this wallet exactly what it paid for, that an independent node
    // also shows the same: otherwise it waits (a few minutes at most while a follower catches up).
    if (!P.claimable(rec, t, htlc, height, Date.now()) || !P.followersAgree(htlc, theirs)) {
      throw new Error('The seller\'s lock is not sealed on Layer 1 yet. Try again in a minute.');
    }
    const unlocks = Array.isArray(htlc.unlocks) ? htlc.unlocks : [];
    const dates = unlocks.map((u) => `${anet(u.ants, 4)} ANET on ${new Date(Number(u.unlock_ms)).toISOString().slice(0, 10)}`).join(', ');
    const ok = await confirmStep({
      title: T('Claim ANET'),
      note: 'Reveals your secret on Layer 1; with it the seller is paid on BNB Chain.',
      rows: [['You get', `${anet(htlc.amount_ants)} ANET (L1)`], ['From', shortAddr(htlc.sender)], ['To', yours(htlc.recipient)], ['Network fee', T('None')]],
      warn: unlocks.length ? `Still vesting, it keeps its unlock dates: ${dates}.` : '',
      button: 'Claim',
    });
    if (!ok) return back();
    P.claimable(rec, t, htlc, height, Date.now()); // the deadline, again after the time spent on the confirm screen
    say('Sending to Layer 1…');
    await l1Post('/htlc/claim', { id, preimage: await openSecret(rec) });
    save(rec.hashlock, { l1_lock_id: id, claimed_at: Date.now() });
    finish(`Claimed ${anet(htlc.amount_ants, 4)} ANET (L1). It arrives with the next block.`);
  }

  async function collect(t) {
    const secret = (await P.revealedSecret({ status: 'claimed', preimage: t.preimage }, t.hashlock)) || ui.l1Secrets[t.id]
      || (t.l1_lock_id ? await l1Secret(t.l1_lock_id, t.hashlock) : null);
    if (!secret) throw new Error('The buyer has not claimed the ANET (L1) yet.');
    const lock = await getLock(t.bsc_lock_id);
    if (!lock || lock.state !== 'open') throw new Error(lock && lock.state === 'claimed' ? 'This payment was already collected.' : 'The buyer\'s payment is not open on BNB Chain.');
    if (nowS() >= lock.timelock) throw new Error('Too late to collect: the payment refunds to the buyer.');
    const asset = assetOf(lock.token);
    const tx = await prepareBsc(P.SWAP_CONTRACT, P.calls.claim(t.bsc_lock_id, secret));
    const ok = await confirmStep({
      title: T('Collect payment'),
      note: 'Sends the secret the buyer published to the swap contract, which pays the trade\'s address.',
      rows: [['You get', tokens(lock.amount, asset)], ['Paid to', shortAddr(lock.recipient)], ['Contract', contract()], ['Network fee', `≈ ${bnb(tx.prep.feeWei)} (max)`]],
      button: 'Collect',
    });
    if (!ok) return back();
    say('Signing on this device…');
    const hash = await sendBsc(tx, { title: 'P2P collect', detail: tokens(lock.amount, asset) });
    say('Waiting for BNB Chain…', hash);
    await receiptOf(hash);
    finish('Payment collected.', hash);
  }

  async function refund(t) {
    const lock = await getLock(t.bsc_lock_id);
    if (!lock || lock.state !== 'open') throw new Error('This payment is not open on BNB Chain: it was claimed or refunded.');
    if (nowS() < lock.timelock) throw new Error(`Refund from ${when(lock.timelock)}.`);
    const asset = assetOf(lock.token);
    const tx = await prepareBsc(P.SWAP_CONTRACT, P.calls.refund(t.bsc_lock_id));
    const ok = await confirmStep({
      title: T('Refund payment'),
      note: 'The swap contract returns the payment with its fee to the address that paid.',
      rows: [['You get back', tokens(P.withFee(lock.amount), asset)], ['To', shortAddr(lock.sender)], ['Contract', contract()], ['Network fee', `≈ ${bnb(tx.prep.feeWei)} (max)`]],
      button: 'Refund',
    });
    if (!ok) return back();
    say('Signing on this device…');
    const hash = await sendBsc(tx, { title: 'P2P refund', detail: tokens(P.withFee(lock.amount), asset) });
    say('Waiting for BNB Chain…', hash);
    await receiptOf(hash);
    finish('Payment refunded.', hash);
  }

  // Seller: an expired Layer 1 lock nobody claimed returns to its sender (POST /htlc/refund, unsigned and free).
  async function refundL1(rec) {
    const htlc = await findL1Lock(rec);
    if (!htlc || htlc.status !== 'open' || htlc.pending) throw new Error('This Layer 1 lock is not open.');
    if (htlc.sender !== wallet()) throw new Error('This Layer 1 lock was not made by this wallet.');
    const height = await tipHeight();
    if (height + 1 < Number(htlc.expiry_height)) throw new Error(`Refund from block ${Number(htlc.expiry_height).toLocaleString('en-US')}.`);
    const ok = await confirmStep({
      title: T('Refund ANET'),
      note: 'Nobody claimed this lock before its expiry block: Layer 1 returns it to you.',
      rows: [['You get back', `${anet(htlc.amount_ants)} ANET (L1)`], ['To', yours(htlc.sender)], ['Network fee', T('None')]],
      button: 'Refund',
    });
    if (!ok) return back();
    say('Sending to Layer 1…');
    await l1Post('/htlc/refund', { id: htlc.id });
    finish('Refund sent. The ANET (L1) returns with the next block.');
  }

  async function backup(hashlock) {
    const rec = recordOf(hashlock);
    const text = JSON.stringify(P.secretFile(rec, await openSecret(rec)), null, 2);
    $('p2p-secret-box').textContent = text;
    $('p2p-secret-box').className = 'key-box blurred';
    $('p2p-secret-reveal').hidden = false;
    $('p2p-secret-copy').disabled = true;
    $('p2p-secret-copy').onclick = () => { navigator.clipboard.writeText(text); toast(T('Secret copied'), 'ok'); };
    toggleTip('tip-p2p-secret', false);
    show('view-p2p-secret');
  }

  function act(action, t, from) {
    ui.back = from;
    const flows = { accept, claim, collect, refund, backup: (x) => backup(x.hashlock) };
    if (!flows[action]) return;
    run(from === 'recover' ? 'p2p-recover-info' : 'p2p-trades-info', () => flows[action](t));
  }

  /* ── Recover: the saved trades, read from the chains alone ── */

  async function openRecover() {
    ui.back = 'recover';
    show('view-p2p-recover');
    $('p2p-recover-info').textContent = '';
    const list = $('p2p-recover-list');
    const recs = P.recordsOf(store(), wallet());
    if (!recs.length) return empty(list, 'No trades saved in this wallet yet.');
    empty(list, 'Reading the chains…');
    const height = await tipHeight().catch(() => 0);
    const rows = await Promise.all(recs.map(async (rec) => {
      if (!rec.bsc_lock_id && rec.bsc_tx) { // the app closed before the payment's receipt
        const receipt = await EVM().rpc(P.BSC, 'eth_getTransactionReceipt', [rec.bsc_tx]).catch(() => null);
        const id = receipt && receipt.status === '0x1' ? P.lockIdOf(receipt, P.SWAP_CONTRACT) : null;
        if (id) rec = save(rec.hashlock, { bsc_lock_id: id });
      }
      const [bsc, l1] = await Promise.all([
        rec.bsc_lock_id ? getLock(rec.bsc_lock_id).catch(() => null) : null,
        findL1Lock(rec).catch(() => null),
      ]);
      const l1Secret = rec.role === 'seller' && l1 ? await P.revealedSecret(l1, rec.hashlock) : null;
      const step = height ? P.recoveryStep(rec, { l1, bsc, height, nowMs: Date.now(), hasSecret: Boolean(rec.secret), l1Secret }) : { text: 'Layer 1 is not answering. Try again in a minute.' };
      const t = { ...P.recordTrade(rec), l1_lock_id: (l1 && l1.id) || rec.l1_lock_id || null, preimage: l1Secret };
      const buyer = rec.role === 'buyer';
      const sub = `${ltr(rec.amount ? tokens(rec.amount, rec.asset, 4) : P.LABEL[rec.asset] || '')} · ${T(buyer ? 'from {wallet}' : 'to {wallet}', { wallet: shortAddr(rec.counterparty || '') })}`;
      const title = T(buyer ? 'Buy {amount} ANET' : 'Sell {amount} ANET', { amount: anet(rec.ants || 0, 4) });
      return tradeRow(title, sub, null, step, () => (step.action === 'refund-l1'
        ? (ui.back = 'recover', run('p2p-recover-info', () => refundL1(rec)))
        : act(step.action, t, 'recover')));
    }));
    list.textContent = '';
    rows.forEach((row) => list.appendChild(row));
  }

  async function importSecret() {
    const file = await P.readSecretFile($('p2p-import-text').value);
    const address = wallet();
    if (file.wallet && String(file.wallet).toUpperCase() !== address) throw new Error('This secret is for another wallet. Switch to that account, then import it.');
    const { kind, secret, network, ...fields } = file;
    // The file holds what its wallet saved when it paid: that replaces what the P2P API listed here. A testnet file
    // goes to the testnet's records, and Recover shows that network.
    const paid = ['secret', 'offer_id', 'ants', 'asset', 'amount', 'token', 'recipient', 'ref', 'contract', 'timelock', 'from', 'bsc_lock_id'];
    const rules = ROOT.of(network === 'testnet' ? 'testnet' : 'mainnet');
    rules.saveRecord(store(), file.hashlock, { ...fields, role: 'buyer', wallet: address, secret: await K().sealText(secret) }, paid);
    $('p2p-import-text').value = '';
    $('p2p-import').hidden = true;
    toast(T('Secret imported'), 'ok');
    if (rules !== P) useNetwork(rules.NETWORK, true);
    await openRecover();
  }

  /* ── Network: Mainnet or Testnet, kept in the wallet's storage ── */

  /**
   * Points the P2P screens at `network`'s rules (and keeps that choice when `remember`); nothing of the other network is
   * shown, and its session waits in memory.
   */
  function useNetwork(network, remember = false) {
    const next = ROOT.of(network);
    if (remember) {
      try { store().setItem(ROOT.NETWORK_KEY, next.NETWORK); } catch (_) { /* not remembered */ }
    }
    if (next !== P) {
      ui.sessions[P.NETWORK] = ui.session;
      P = next;
      ui.session = ui.sessions[P.NETWORK] || null;
      Object.assign(ui, { offers: [], offersOk: false, trading: null, height: 0, me: null, trades: [], spendable: null, buying: null, l1Secrets: {}, retried: new Set() });
    }
    for (const id of ['mainnet', 'testnet']) {
      $(`p2p-net-${id}`).className = `tab${P.NETWORK === id ? ' active' : ''}`;
      $(`p2p-net-${id}`).setAttribute('aria-pressed', String(P.NETWORK === id));
    }
    // The banner on every P2P screen while the testnet is chosen.
    $('p2p-test-bal').hidden = true;
    for (const id of ['p2p-testnet', 'pc-testnet', 'p2p-recover-testnet']) $(id).hidden = !testnet();
    $('p2p-sell-asset').textContent = '';
    P.ASSETS.forEach((a) => { const opt = el('option', '', P.LABEL[a]); opt.value = a; $('p2p-sell-asset').appendChild(opt); });
    $('p2p-sell-asset').value = P.ASSETS[0];
  }
  async function setNetwork(network) {
    if (ui.busy || !['mainnet', 'testnet'].includes(network) || network === P.NETWORK) return;
    switchNetwork(network, true);
    await openP2P(ui.tab);
  }
  function switchNetwork(network, remember) {
    useNetwork(network, remember);
    for (const id of ['p2p-faucet-info', 'p2p-signin-info', 'p2p-buy-info', 'p2p-sell-info', 'p2p-trades-info']) { $(id).textContent = ''; $(id).className = 'info'; }
  }
  /** The network chosen in the P2P screen (the wallet's storage): mainnet unless it says testnet. */
  function savedNetwork() {
    try { return store().getItem(ROOT.NETWORK_KEY) === 'testnet' ? 'testnet' : 'mainnet'; } catch (_) { return 'mainnet'; }
  }
  /** Opens P2P on `network` (ANET Testnet's Trade: the Testnet) without changing the choice saved in the P2P screen. */
  async function openOn(network) {
    if (ui.busy) return;
    if (network !== P.NETWORK) switchNetwork(network, false);
    await openP2P('buy');
  }

  /** 'sent', 'limit' (already given: Layer 1's once a year per wallet, BNB Chain's once a day) or 'down'. */
  async function askFaucet(url, body) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) return 'sent';
      const data = await res.json().catch(() => ({}));
      return res.status === 429 || /limit|cap|already/.test(String(data.error || '')) ? 'limit' : 'down';
    } catch (_) {
      return 'down';
    }
  }
  /** Testnet: a buyer short of `need` of `token` or of tBNB for fees gets its test tokens first (once a day), then goes on. */
  async function ensureTestFunds(token, need, from) {
    const enough = async () => {
      const [units, wei] = await Promise.all([bscCall(token, P.calls.balanceOf(from)), EVM().rpc(P.BSC, 'eth_getBalance', [from, 'latest'])]);
      return BigInt(units) >= need && BigInt(wei) >= TEST_FEE_WEI;
    };
    if (await enough()) return;
    say('Sending test tokens…');
    const got = await askFaucet(P.FAUCET_BSC, { evm_address: String(from).toLowerCase() });
    if (got === 'down') throw new Error('The faucet is not available right now. Try again later.');
    for (let i = 0; i < 30; i++) {
      keepOpen();
      await sleep(3000);
      if (await enough()) { showTestBalances().catch(() => {}); return; }
    }
    throw new Error(got === 'limit' ? 'You already got test tokens. Try again tomorrow.' : 'Test tokens sent. They arrive shortly.');
  }

  /** Testnet: this wallet's tUSDT, twANET and tBNB on BNB Chain testnet, under the Get test tokens button. */
  async function showTestBalances() {
    if (!testnet()) return;
    const rules = P, from = K().evmAddress();
    const big = (call) => call.then((hex) => BigInt(hex)).catch(() => null);
    const [usdt, wanet, wei] = await Promise.all([big(bscCall(P.TOKENS.USDT, P.calls.balanceOf(from))),
      big(bscCall(P.TOKENS.WANET, P.calls.balanceOf(from))), big(EVM().rpc(P.BSC, 'eth_getBalance', [from, 'latest']))]);
    if (rules !== P) return;
    const shown = [[usdt, (v) => tokens(v, 'USDT', 2)], [wanet, (v) => tokens(v, 'WANET', 2)], [wei, bnb]].filter(([v]) => v != null).map(([v, f]) => f(v));
    $('p2p-test-bal').textContent = shown.join(' · ');
    $('p2p-test-bal').hidden = !shown.length;
  }
  /** Testnet: test ANET (L1) for this wallet's address, 1,000 tUSDT, 100 twANET and a little tBNB for its BNB Chain address. */
  async function getTestTokens() {
    if (!testnet()) return;
    const rules = P;
    say('Sending test tokens…');
    const got = await Promise.all([askFaucet(rules.FAUCET_L1, { address: wallet() }), askFaucet(rules.FAUCET_BSC, { evm_address: String(K().evmAddress()).toLowerCase() })]);
    if (rules !== P) return;
    if (!got.includes('sent') && !got.includes('limit')) throw new Error('The faucet is not available right now. Try again later.');
    const info = $('p2p-faucet-info');
    info.className = got.includes('sent') ? 'info ok' : 'info';
    put(info, got.includes('sent') ? 'Test tokens sent. They arrive shortly.' : 'You already got test tokens. Try again tomorrow.');
    if (got.includes('sent')) setTimeout(() => showTestBalances().catch(() => {}), 12000);
  }

  /* ── Language: the picker in the P2P screen's header ── */

  /** The P2P screens in `code` (English when its words are not here), right to left for Arabic and Urdu. */
  function useLanguage(code) {
    if (!I18N) return;
    tr = I18N.translator(code);
    const pick = $('p2p-lang');
    if (!pick.options || !pick.options.length) {
      I18N.LANGS.forEach((l) => { const opt = el('option', '', l.name); opt.value = l.code; opt.setAttribute('lang', l.code); pick.appendChild(opt); });
    }
    pick.value = tr.lang;
    document.querySelectorAll('.view.p2p').forEach((view) => { I18N.apply(view, tr); I18N.setLang(view, tr); });
  }
  /** The saved choice (the wallet's storage), else the phone's language when it is offered, else English. */
  function startLanguage() {
    if (!I18N) return;
    let saved = null;
    try { saved = store().getItem(I18N.KEY); } catch (_) { /* nothing saved */ }
    const nav = window.navigator || {};
    useLanguage(I18N.pick(saved, nav.languages && nav.languages.length ? Array.from(nav.languages) : [nav.language]));
  }
  function changeLanguage(code) {
    if (!I18N || !I18N.has(code) || (tr && tr.lang === code)) return;
    useLanguage(code);
    try { store().setItem(I18N.KEY, tr.lang); } catch (_) { /* not remembered */ }
    renderState();
    renderOffers();
    renderBuyHead();
    renderMine();
  }

  /* ── Wiring: the app only ── */

  function init() {
    if (!APP() || !P) return; // the Chrome extension keeps its link to the DEX page
    startLanguage();
    useNetwork(savedNetwork());
    ['mainnet', 'testnet'].forEach((network) => $(`p2p-net-${network}`).addEventListener('click', () => setNetwork(network)));
    $('p2p-faucet').addEventListener('click', () => run('p2p-faucet-info', getTestTokens));
    if (I18N) $('p2p-lang').addEventListener('change', () => changeLanguage($('p2p-lang').value));
    else $('p2p-lang-box').hidden = true;
    $('trade-p2p').hidden = false;
    $('trade-p2p-web').hidden = true;
    $('tip-trade-where').textContent = 'Swap and the P2P market run in this wallet. The DEX and the chart open in your browser.';
    $('trade-p2p').addEventListener('click', () => openOn(savedNetwork()));
    $('p2p-back').addEventListener('click', () => (p2pPractice() ? openDashboard() : openTrade()));
    $('p2p-refresh').addEventListener('click', refresh);
    ['buy', 'sell', 'trades'].forEach((tab) => $(`p2p-tab-${tab}`).addEventListener('click', () => { setTab(tab); if (tab !== 'buy') loadMine(); }));
    $('p2p-signin-btn').addEventListener('click', () => run('p2p-signin-info', async () => {
      ui.back = 'p2p';
      if (await signIn()) await openP2P(ui.tab); else back();
    }));
    $('p2p-buy-close').addEventListener('click', closeBuy);
    $('p2p-buy-amount').addEventListener('input', renderTotal);
    $('p2p-buy-asset').addEventListener('change', renderTotal);
    $('p2p-buy-btn').addEventListener('click', () => { ui.back = 'p2p'; run('p2p-buy-info', buy); });
    $('p2p-sell-asset').addEventListener('change', renderSell);
    $('p2p-sell-btn').addEventListener('click', () => { ui.back = 'p2p'; run('p2p-sell-info', publish); });
    $('p2p-sell-close').addEventListener('click', () => { ui.back = 'p2p'; run('p2p-sell-info', closeOffer); });
    $('p2p-recover-btn').addEventListener('click', openRecover);
    $('p2p-recover-back').addEventListener('click', () => openP2P('trades'));
    $('p2p-import-open').addEventListener('click', () => { $('p2p-import').hidden = !$('p2p-import').hidden; });
    $('p2p-import-btn').addEventListener('click', () => run('p2p-recover-info', importSecret));
    $('p2p-secret-back').addEventListener('click', back);
    $('p2p-secret-reveal').addEventListener('click', () => {
      $('p2p-secret-box').className = 'key-box';
      $('p2p-secret-reveal').hidden = true;
      $('p2p-secret-copy').disabled = false;
    });
    $('pc-ok').addEventListener('click', confirmed);
    $('pc-cancel').addEventListener('click', cancelled);
    $('pc-done').addEventListener('click', back);
    // Locking ends the P2P sign-in and any step waiting for Confirm.
    if (W().onLock) W().onLock(() => {
      ui.session = null;
      ui.sessions = {};
      ui.me = null;
      ui.trades = [];
      cancelled();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
  window.AnetP2PScreen = {
    open: openP2P, openRecover, refresh, signIn: () => run('p2p-signin-info', signIn), act, state: ui, language: changeLanguage, network: setNetwork,
    // From ANET Testnet's Trade: straight to the P2P market on its Testnet.
    practice: () => openOn('testnet'),
    testTokens: () => run('p2p-faucet-info', getTestTokens),
  };
})();
