/**
 * ANET Core Wallet: the keyring of the extension pages (popup and approval window). Keys never reach the
 * service worker or a web page.
 *
 * ANET keeps the 1.2.x key and keystore exactly: lib/anet-wallet.js derives the address and signs, and
 * localStorage 'anet:web:keystore:v1' holds the key encrypted with the password (PBKDF2-SHA256, 310,000
 * rounds, then AES-256-GCM). Added in 1.3.0, next to it and never in place of it:
 *  - 'anet:web:phrase:v1': the BIP-39 recovery phrase, when the wallet was created or imported from one,
 *    encrypted with the same password-derived key (the keystore's salt) and a fresh IV;
 *  - the EVM account: m/44'/60'/0'/0/0 of that phrase (as in other wallets), else the very key of the
 *    ANET address (a wallet imported from a private key, or made by 1.2.x);
 *  - an unlocked session until auto-lock: the password-derived key in chrome.storage.session (memory only,
 *    extension pages only). The worker removes it when the time is up.
 * Added in 1.9.0, also next to it: 'anet:web:accounts:v1', more accounts (MetaMask-style). The wallet above is
 * Account 1. "Add account" derives the next key of its phrase (m/44'/60'/0'/0/1, /2, …), which signs on ANET and the
 * EVM networks alike, so the phrase restores it; "Import account" keeps another phrase or key, sealed like the phrase
 * above. Names are not secret. One account is active: the session opens it, sites see it.
 */
(function (root) {
  'use strict';

  const KEYSTORE_KEY = 'anet:web:keystore:v1';
  const PHRASE_KEY = 'anet:web:phrase:v1';
  const ACCOUNTS_KEY = 'anet:web:accounts:v1';
  const SESSION_KEY = 'acw:session';
  const EVM_PATH = "m/44'/60'/0'/0/0";
  const DEFAULT_AUTOLOCK_MIN = 15;
  const MAX_ACCOUNTS = 20;
  const MAX_NAME = 24;

  const N = () => root.AnetNoble;
  const W = () => root.AnetWallet;
  const E = () => root.ethers;
  const storage = () => (root.chrome && root.chrome.storage) || null;

  let evm = null;       // ethers Wallet / HDNodeWallet while unlocked
  let source = '';      // 'phrase' | 'key' | 'derived'
  let current = '';     // the open account's id ('main' for Account 1)
  let lastTouch = 0;

  function loadJson(key) {
    try { const raw = root.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
  }
  const wipe = (b) => { try { if (b && b.fill) b.fill(0); } catch (_) {} };
  const isHexKey = (s) => /^(0x)?[0-9a-fA-F]{64}$/.test(String(s || '').trim());
  const standardPhrase = (p) => String(p || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const sameAddr = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();
  const derive = (phrase, index) => E().HDNodeWallet.fromPhrase(standardPhrase(phrase), undefined, `m/44'/60'/0'/0/${index}`);
  const cleanName = (name) => String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

  // { v, active, mainName, mainEvm, list: [{ id, kind: 'derived', index | kind: 'imported', key, phrase?, name, address, evm }] }
  function loadAccounts() {
    const rec = loadJson(ACCOUNTS_KEY);
    return rec && rec.v === 1 && Array.isArray(rec.list) ? rec : { v: 1, active: 'main', mainName: '', mainEvm: '', list: [] };
  }
  const saveAccounts = (rec) => root.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(rec));
  // Every change to the record: load, change and save with no await in between, so two extension pages (one process,
  // one thread) never overwrite each other's change. `change` may throw: nothing is saved then.
  function patchAccounts(change) {
    const rec = loadAccounts(), before = JSON.stringify(rec);
    const out = change(rec);
    if (JSON.stringify(rec) !== before) saveAccounts(rec);
    return out;
  }
  function nextName(rec) {
    const taken = new Set([rec.mainName || 'Account 1', ...rec.list.map((a) => a.name)]);
    let n = rec.list.length + 2;
    while (taken.has(`Account ${n}`)) n++;
    return `Account ${n}`;
  }
  const mainPhraseRecord = (ks) => { const ph = loadJson(PHRASE_KEY); return ph && ks && sameAddr(ph.address, ks.address) ? ph : null; };

  function isMnemonic(text) {
    try { return !isHexKey(text) && E().Mnemonic.isValidMnemonic(standardPhrase(text)); } catch (_) { return false; }
  }

  // What was typed: a private key (64 hex), a BIP-39 phrase (English words with a valid checksum, in any letter case or
  // spacing), or neither ('invalid', with the reason; the words themselves are never echoed).
  function inspectSecret(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return { kind: 'empty', words: 0, problem: 'Enter a recovery phrase or a private key.' };
    if (isHexKey(t)) return { kind: 'key', words: 0, problem: '' };
    const words = standardPhrase(t).split(' ');
    if (isMnemonic(t)) return { kind: 'phrase', words: words.length, problem: '' };
    let bad = -1;
    try { const list = E().wordlists.en; bad = words.findIndex((w) => list.getWordIndex(w) < 0); } catch (_) {}
    const problem = bad >= 0 ? `Word ${bad + 1} is not a recovery phrase word. Check its spelling.`
      : ![12, 15, 18, 21, 24].includes(words.length) ? `A recovery phrase has 12, 15, 18, 21 or 24 words, not ${words.length}.`
        : 'These words do not form a valid recovery phrase. Check each word and its order.';
    return { kind: 'invalid', words: words.length, problem };
  }

  // Imports take a private key or a BIP-39 phrase. Any other text (a phrase from the A Network app before it used
  // BIP-39) only with { legacy: true }: its ANET key is still SHA-256 of the text, exactly as before.
  function checkImport(secret, opts) {
    const r = inspectSecret(secret);
    if (r.kind === 'key' || r.kind === 'phrase' || (r.kind === 'invalid' && opts && opts.legacy === true)) return;
    throw new Error(r.problem);
  }

  async function autoLockMin() {
    try {
      const v = Number((await storage().local.get('autoLockMin')).autoLockMin);
      return v > 0 ? v : DEFAULT_AUTOLOCK_MIN;
    } catch (_) { return DEFAULT_AUTOLOCK_MIN; }
  }

  /* The keystore's AES-256-GCM key: what lib/anet-wallet.js derives from the password, as raw bits. */
  async function vaultBits(password, ks) {
    const subtle = root.crypto.subtle;
    const base = await subtle.importKey('raw', N().utf8ToBytes(String(password)), { name: 'PBKDF2' }, false, ['deriveBits']);
    const salt = N().hexToBytes(ks.kdfparams.salt);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ks.kdfparams.iterations || 310000, hash: 'SHA-256' }, base, 256));
  }
  const aes = (bits, usage) => root.crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, [usage]);
  async function open(bits, ivHex, ctHex) {
    try {
      return new Uint8Array(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: N().hexToBytes(ivHex) }, await aes(bits, 'decrypt'), N().hexToBytes(ctHex)));
    } catch (_) { throw new Error('Incorrect password.'); }
  }
  async function seal(bits, bytes) {
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(bits, 'encrypt'), bytes));
    return { iv: N().bytesToHex(iv), ciphertext: N().bytesToHex(ct) };
  }

  /** The EVM account of a wallet: the phrase's m/44'/60'/0'/0/0, else the same secp256k1 key as ANET. */
  function evmAccount(phrase, priv) {
    if (phrase) return E().HDNodeWallet.fromPhrase(standardPhrase(phrase), undefined, EVM_PATH);
    return new (E().Wallet)('0x' + N().bytesToHex(priv));
  }

  // Decrypts with the password-derived key and loads the active account into this page's memory: Account 1 (the
  // keystore), a key derived from its phrase, or an imported one. An account that does not open as recorded (wrong
  // address, damaged record) is never used: Account 1 opens instead.
  async function openVault(bits) {
    const ks = loadJson(KEYSTORE_KEY);
    if (!ks) throw new Error('No wallet on this device.');
    const priv = await open(bits, ks.cipherparams.iv, ks.ciphertext);
    let phrase = '';
    try {
      if (priv.length !== 32) throw new Error('Decrypted key has an invalid length.');
      const ph = mainPhraseRecord(ks);
      if (ph) {
        const bytes = await open(bits, ph.iv, ph.ciphertext);
        phrase = new TextDecoder().decode(bytes);
        wipe(bytes);
      }
      const rec = loadAccounts();
      const acct = rec.list.find((a) => a.id === rec.active);
      let opened = false;
      if (acct) {
        try { opened = await openAccount(bits, acct, phrase); } catch (_) { opened = false; }
      }
      if (!opened) {
        // ANET: the 1.2.x import of a 64-hex key, so address and signatures are unchanged.
        await W().importSecret({ secret: N().bytesToHex(priv), persist: false });
        evm = evmAccount(phrase, priv);
        source = phrase ? 'phrase' : 'key';
        current = 'main';
        const mainEvm = evm.address;
        patchAccounts((r) => {
          if (r.active !== 'main' && (!acct || r.active === acct.id)) r.active = 'main'; // what did not open is not opened again
          r.mainEvm = mainEvm;
        });
      }
    } finally { wipe(priv); }
    W().setAutoLockMs((await autoLockMin()) * 60000);
    await mirror();
  }

  // An added account: true once its ANET key and EVM account are loaded and match the record.
  async function openAccount(bits, acct, mainPhrase) {
    if (acct.kind === 'derived') {
      if (!mainPhrase) return false;
      const hd = derive(mainPhrase, acct.index);
      if (!sameAddr(hd.address, acct.evm) || !sameAddr(await W().importSecret({ secret: hd.privateKey.slice(2), persist: false }), acct.address)) return false;
      evm = hd; source = 'derived'; current = acct.id;
      return true;
    }
    if (acct.kind !== 'imported' || !acct.key) return false;
    const key = await open(bits, acct.key.iv, acct.key.ciphertext);
    try {
      let own = '';
      if (acct.phrase) { const b = await open(bits, acct.phrase.iv, acct.phrase.ciphertext); own = new TextDecoder().decode(b); wipe(b); }
      if (key.length !== 32) return false;
      const account = evmAccount(own, key);
      if (!sameAddr(account.address, acct.evm) || !sameAddr(await W().importSecret({ secret: N().bytesToHex(key), persist: false }), acct.address)) return false;
      evm = account; source = own ? 'phrase' : 'key'; current = acct.id;
      return true;
    } finally { wipe(key); }
  }

  // The session's password-derived key: adding, importing and switching accounts happen in an unlocked wallet.
  async function sessionBits() {
    const s = storage();
    const rec = s && s.session ? (await s.session.get(SESSION_KEY))[SESSION_KEY] : null;
    if (!api.isUnlocked() || !rec || !(rec.until > Date.now())) throw new Error('Wallet is locked. Unlock it and try again.');
    return N().hexToBytes(rec.key);
  }

  /** Public addresses for the worker (which answers sites with them) and the popup's locked screens. */
  async function mirror() {
    const s = storage();
    if (!s || !evm || !W().isUnlocked()) return;
    const ks = loadJson(KEYSTORE_KEY) || {}, rec = loadAccounts();
    const next = {
      walletAddress: W().currentAddress(), evmAddress: evm.address, evmSource: source,
      walletMain: String(ks.address || '').toUpperCase(), evmMain: rec.mainEvm || '', // Account 1: what sites connected before 1.9.0 saw
    };
    const now = await s.local.get(Object.keys(next));
    if (Object.keys(next).every((k) => now[k] === next[k])) return;
    await s.local.set(next);
    try { await root.chrome.runtime.sendMessage({ type: 'WALLET_CHANGED' }); } catch (_) {}
  }

  async function saveSession(bits) {
    const s = storage();
    if (!s || !s.session) return;
    const until = Date.now() + (await autoLockMin()) * 60000;
    await s.session.set({ [SESSION_KEY]: { key: N().bytesToHex(bits), until } });
    lastTouch = Date.now();
  }

  function lockHere() {
    evm = null;
    source = '';
    current = '';
    if (W() && W().isUnlocked()) W().lock();
  }

  const api = {
    EVM_PATH,
    MAX_ACCOUNTS,
    MAX_NAME,
    isMnemonic,
    inspectSecret,
    standardPhrase,
    isUnlocked: () => !!(evm && W() && W().isUnlocked()),
    evmAddress: () => (evm ? evm.address : ''),
    evmSource: () => source,
    autoLockMin,

    /**
     * The accounts on this device, Account 1 first: { id, kind: 'main' | 'derived' | 'imported', index, name, address,
     * evm, active }. No unlock needed (no secret in it); evm is '' for Account 1 until it was opened once.
     */
    accounts() {
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks) return [];
      const rec = loadAccounts();
      const active = api.isUnlocked() && current ? current : rec.list.some((a) => a.id === rec.active) ? rec.active : 'main';
      return [{ id: 'main', kind: 'main', index: 0, name: rec.mainName || 'Account 1', address: String(ks.address).toUpperCase(), evm: rec.mainEvm || '', phrase: !!mainPhraseRecord(ks) },
        ...rec.list.map((a) => ({ id: a.id, kind: a.kind, index: a.kind === 'derived' ? a.index : null, name: a.name, address: a.address, evm: a.evm, phrase: !!a.phrase }))]
        .map((a) => Object.assign(a, { active: a.id === active }));
    },
    activeAccount: () => api.accounts().find((a) => a.active) || null,
    /** The active account's ANET address, also while locked ('' without a wallet). */
    activeAddress: () => { const a = api.activeAccount(); return a ? a.address : ''; },
    /** Add account needs Account 1's recovery phrase (a wallet imported from a key has none). */
    canAddAccount: () => !!mainPhraseRecord(loadJson(KEYSTORE_KEY)),

    /** Opens another account in this unlocked wallet; sites hear the change (mirror). */
    async switchTo(id) {
      if (id !== 'main' && !loadAccounts().list.some((a) => a.id === id)) throw new Error('No such account.');
      if (api.isUnlocked() && current === id) return;
      const bits = await sessionBits();
      try {
        patchAccounts((r) => {
          if (id !== 'main' && !r.list.some((a) => a.id === id)) throw new Error('No such account.');
          r.active = id;
        });
        await openVault(bits);
      } finally { wipe(bits); }
      if (current !== id) throw new Error('That account could not be opened, so Account 1 is open.');
    },

    /** The next account of Account 1's recovery phrase (the lowest free index from 1), opened. Returns its ANET address. */
    async addAccount(name) {
      const ks = loadJson(KEYSTORE_KEY), ph = mainPhraseRecord(ks);
      if (!ph) throw new Error('This wallet has no recovery phrase to add accounts from. Import an account instead.');
      if (loadAccounts().list.length + 1 >= MAX_ACCOUNTS) throw new Error(`A wallet holds up to ${MAX_ACCOUNTS} accounts.`);
      const bits = await sessionBits();
      try {
        const bytes = await open(bits, ph.iv, ph.ciphertext);
        const phrase = new TextDecoder().decode(bytes);
        wipe(bytes);
        // The lowest index not in use whose address is not in the wallet yet (it may have been imported by its key).
        const address = patchAccounts((r) => {
          if (r.list.length + 1 >= MAX_ACCOUNTS) throw new Error(`A wallet holds up to ${MAX_ACCOUNTS} accounts.`);
          const used = new Set(r.list.filter((a) => a.kind === 'derived').map((a) => a.index));
          const taken = (addr) => sameAddr(addr, ks.address) || r.list.some((a) => sameAddr(a.address, addr));
          for (let index = 1; index < 1000; index++) {
            if (used.has(index)) continue;
            const hd = derive(phrase, index);
            const addr = W().addressFromSecret(hd.privateKey.slice(2));
            if (taken(addr)) continue;
            r.list.push({ id: `d${index}`, kind: 'derived', index, name: cleanName(name) || nextName(r), address: addr, evm: hd.address, createdAt: Date.now() });
            r.active = `d${index}`;
            return addr;
          }
          throw new Error('No free account on this recovery phrase.');
        });
        await openVault(bits);
        return address;
      } finally { wipe(bits); }
    },

    /**
     * Imports another wallet's recovery phrase or private key as an account (ANET and EVM by the same rules as Account
     * 1), sealed with the session's password-derived key, and opens it. Returns its ANET address.
     */
    async importAccount(secret, name, opts) {
      const trimmed = String(secret == null ? '' : secret).trim();
      if (!trimmed) throw new Error('Enter a recovery phrase or a private key.');
      checkImport(trimmed, opts);
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks) throw new Error('No wallet on this device.');
      const full = (r) => r.list.length + 1 >= MAX_ACCOUNTS;
      const known = (r, addr) => sameAddr(addr, ks.address) || r.list.some((a) => sameAddr(a.address, addr));
      if (full(loadAccounts())) throw new Error(`A wallet holds up to ${MAX_ACCOUNTS} accounts.`);
      const key = W().keyFromSecret(trimmed);
      try {
        const address = W().addressFromSecret(N().bytesToHex(key));
        if (known(loadAccounts(), address)) throw new Error('This account is already in the wallet.');
        const bits = await sessionBits();
        try {
          const own = isMnemonic(trimmed) ? trimmed : '';
          const entry = {
            id: `i${N().bytesToHex(root.crypto.getRandomValues(new Uint8Array(6)))}`, kind: 'imported', name: cleanName(name),
            address, evm: evmAccount(own, key).address, key: await seal(bits, key), createdAt: Date.now(),
          };
          if (own) entry.phrase = await seal(bits, N().utf8ToBytes(own));
          patchAccounts((r) => { // checked again here: another page may have added an account meanwhile
            if (full(r)) throw new Error(`A wallet holds up to ${MAX_ACCOUNTS} accounts.`);
            if (known(r, address)) throw new Error('This account is already in the wallet.');
            entry.name = entry.name || nextName(r);
            r.list.push(entry);
            r.active = entry.id;
          });
          await openVault(bits);
          return address;
        } finally { wipe(bits); }
      } finally { wipe(key); }
    },

    /** Names stay on this device: 1 to 24 characters. Returns the name kept. */
    renameAccount(id, name) {
      const n = cleanName(name);
      if (!n) throw new Error('Enter a name.');
      patchAccounts((r) => {
        if (id === 'main') { r.mainName = n; return; }
        const a = r.list.find((x) => x.id === id);
        if (!a) throw new Error('No such account.');
        a.name = n;
      });
      return n;
    },

    /** Removes an added account from this device (Account 1 is the wallet: Remove wallet removes it). */
    async removeAccount(id) {
      if (id === 'main') throw new Error('Account 1 is the wallet itself. Remove the wallet in Settings instead.');
      const wasOpen = patchAccounts((r) => {
        const at = r.list.findIndex((a) => a.id === id);
        if (at < 0) throw new Error('No such account.');
        r.list.splice(at, 1);
        const open = current === id || r.active === id;
        if (open) r.active = 'main';
        return open;
      });
      if (wasOpen && api.isUnlocked()) {
        const bits = await sessionBits();
        try { await openVault(bits); } finally { wipe(bits); }
      }
    },

    /** An account's backup: its recovery phrase when it has one, else its private key. Needs the password. */
    async revealAccount(id, password) {
      if (!id || id === 'main') return api.reveal(password);
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks) throw new Error('No saved wallet on this device.');
      const acct = loadAccounts().list.find((a) => a.id === id);
      if (!acct) throw new Error('No such account.');
      const bits = await vaultBits(password, ks);
      try {
        wipe(await open(bits, ks.cipherparams.iv, ks.ciphertext)); // throws on a wrong password
        if (acct.kind === 'derived') {
          const ph = mainPhraseRecord(ks);
          if (!ph) throw new Error('This wallet has no recovery phrase.');
          const bytes = await open(bits, ph.iv, ph.ciphertext);
          const phrase = new TextDecoder().decode(bytes);
          wipe(bytes);
          return { kind: 'key', secret: derive(phrase, acct.index).privateKey.slice(2) };
        }
        if (acct.phrase) {
          const bytes = await open(bits, acct.phrase.iv, acct.phrase.ciphertext);
          const phrase = new TextDecoder().decode(bytes);
          wipe(bytes);
          return { kind: 'phrase', secret: phrase };
        }
        const key = await open(bits, acct.key.iv, acct.key.ciphertext);
        const hex = N().bytesToHex(key);
        wipe(key);
        return { kind: 'key', secret: hex };
      } finally { wipe(bits); }
    },

    /** Re-opens the session of another extension page (until auto-lock). False when there is none. */
    async resume() {
      const s = storage();
      if (!s || !s.session || !loadJson(KEYSTORE_KEY)) return false;
      const rec = (await s.session.get(SESSION_KEY))[SESSION_KEY];
      if (!rec || !(rec.until > Date.now())) { if (rec) await s.session.remove(SESSION_KEY); return false; }
      const bits = N().hexToBytes(rec.key);
      try { await openVault(bits); } catch (_) { await s.session.remove(SESSION_KEY); return false; } finally { wipe(bits); }
      return true;
    },

    async unlock(password) {
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks) throw new Error('No saved wallet on this device. Import one first.');
      const bits = await vaultBits(password, ks);
      try {
        await openVault(bits);
        await saveSession(bits);
      } finally { wipe(bits); }
      return W().currentAddress();
    },

    /** Activity keeps the session open (written at most every 20 s, or now when `force`). */
    async touch(force) {
      if (!api.isUnlocked()) return;
      W().touch();
      const s = storage();
      if (!s || !s.session || (!force && Date.now() - lastTouch < 20000)) return;
      lastTouch = Date.now();
      const rec = (await s.session.get(SESSION_KEY))[SESSION_KEY];
      if (rec) await s.session.set({ [SESSION_KEY]: { key: rec.key, until: Date.now() + (await autoLockMin()) * 60000 } });
    },

    async lock() {
      const s = storage();
      if (s && s.session) await s.session.remove(SESSION_KEY);
      lockHere();
    },
    lockHere,

    /**
     * Saves a wallet from a recovery phrase or a private key. ANET: exactly the 1.2.x import (the keystore
     * holds the key; a phrase gives SHA-256 of its text). A valid BIP-39 phrase is also kept, encrypted,
     * for the EVM account. Text that is not BIP-39 needs { legacy: true }.
     */
    async importSecret(secret, password, opts) {
      const trimmed = String(secret == null ? '' : secret).trim();
      checkImport(trimmed, opts);
      const address = await W().importSecret({ secret: trimmed, persist: true, password });
      const ks = loadJson(KEYSTORE_KEY);
      const bits = await vaultBits(password, ks);
      try {
        root.localStorage.removeItem(PHRASE_KEY);
        root.localStorage.removeItem(ACCOUNTS_KEY); // accounts were sealed for the keystore just replaced
        if (isMnemonic(trimmed)) {
          const sealed = await seal(bits, N().utf8ToBytes(trimmed));
          root.localStorage.setItem(PHRASE_KEY, JSON.stringify({ v: 1, type: 'anet-web-phrase', address: ks.address, cipher: 'AES-GCM', ...sealed, createdAt: Date.now() }));
        }
        await openVault(bits);
        await saveSession(bits);
      } finally { wipe(bits); }
      return address;
    },

    /** A new wallet: a 12-word BIP-39 phrase (128 bits from crypto.getRandomValues). Returns the phrase once. */
    async create(password) {
      if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters.');
      const phrase = E().Mnemonic.fromEntropy(E().randomBytes(16)).phrase;
      await api.importSecret(phrase, password);
      return phrase;
    },

    /** The backup secret: the phrase when the wallet has one, else the private key. Needs the password. */
    async reveal(password) {
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks) throw new Error('No saved wallet on this device.');
      const bits = await vaultBits(password, ks);
      try {
        const ph = loadJson(PHRASE_KEY);
        if (ph && String(ph.address).toUpperCase() === String(ks.address).toUpperCase()) {
          const bytes = await open(bits, ph.iv, ph.ciphertext);
          const phrase = new TextDecoder().decode(bytes);
          wipe(bytes);
          return { kind: 'phrase', secret: phrase };
        }
        const priv = await open(bits, ks.cipherparams.iv, ks.ciphertext);
        const hex = N().bytesToHex(priv);
        wipe(priv);
        return { kind: 'key', secret: hex };
      } finally { wipe(bits); }
    },

    async forget() {
      try { root.localStorage.removeItem(PHRASE_KEY); root.localStorage.removeItem(ACCOUNTS_KEY); } catch (_) {}
      W().forget();
      await api.lock();
      const s = storage();
      if (s) await s.local.set({ walletAddress: '', evmAddress: '', evmSource: '', walletMain: '', evmMain: '' });
      try { await root.chrome.runtime.sendMessage({ type: 'WALLET_CHANGED' }); } catch (_) {}
    },

    /* EVM signing: only while unlocked, only for the networks of lib/evm-core.js. */
    signer() {
      if (!api.isUnlocked()) throw new Error('Wallet is locked. Unlock it to sign.');
      W().touch();
      return evm;
    },
    async signTransaction(request) {
      if (!root.AnetEvmCore.CHAINS[request.chainId]) throw new Error('Unsupported chain.');
      return api.signer().signTransaction(request);
    },
    async signMessage(message) {
      const msg = root.AnetEvmCore.isData(message) && message !== '0x' ? E().getBytes(message) : String(message);
      return api.signer().signMessage(msg);
    },
    /** Sends a signed transaction through the network's fixed RPCs (A Network's relay first); returns its hash. */
    async broadcast(chainId, raw) {
      const hash = E().Transaction.from(raw).hash;
      try {
        const got = await root.AnetEvmCore.rpc(chainId, 'eth_sendRawTransaction', [raw]);
        return got || hash;
      } catch (e) {
        if (/already known|known transaction|already exists/i.test(e.message || '')) return hash;
        throw e;
      }
    },
    async signTypedData(data) {
      const types = Object.assign({}, data.types);
      delete types.EIP712Domain;
      return api.signer().signTypedData(data.domain, types, data.message);
    },
    /**
     * Seals `text` with the unlocked session's password-derived key (AES-256-GCM, a fresh IV), as the recovery phrase is
     * sealed: the P2P buyer's secrets (p2p.js). Only an unlocked wallet seals or opens.
     */
    async sealText(text) {
      const bits = await sessionBits();
      try { return await seal(bits, new TextEncoder().encode(String(text))); } finally { wipe(bits); }
    },
    async openText(sealed) {
      if (!sealed || typeof sealed.iv !== 'string' || typeof sealed.ciphertext !== 'string') throw new Error('Nothing sealed here.');
      const bits = await sessionBits();
      try {
        const bytes = await open(bits, sealed.iv, sealed.ciphertext);
        try { return new TextDecoder().decode(bytes); } finally { wipe(bytes); }
      } finally { wipe(bits); }
    },
  };

  if (W() && W().onLock) W().onLock(() => { evm = null; source = ''; current = ''; });
  // Another extension page removed the account open here, or the wallet: its key leaves this page too (locked).
  if (root.addEventListener) {
    root.addEventListener('storage', (e) => {
      if (!current || (e.key !== null && e.key !== ACCOUNTS_KEY && e.key !== KEYSTORE_KEY)) return;
      const ks = loadJson(KEYSTORE_KEY);
      if (!ks || (current !== 'main' && !loadAccounts().list.some((a) => a.id === current))) lockHere();
    });
  }
  root.AnetKeyring = api;
})(typeof window !== 'undefined' ? window : globalThis);
