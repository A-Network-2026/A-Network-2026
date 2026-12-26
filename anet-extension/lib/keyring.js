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
 */
(function (root) {
  'use strict';

  const KEYSTORE_KEY = 'anet:web:keystore:v1';
  const PHRASE_KEY = 'anet:web:phrase:v1';
  const SESSION_KEY = 'acw:session';
  const EVM_PATH = "m/44'/60'/0'/0/0";
  const DEFAULT_AUTOLOCK_MIN = 15;

  const N = () => root.AnetNoble;
  const W = () => root.AnetWallet;
  const E = () => root.ethers;
  const storage = () => (root.chrome && root.chrome.storage) || null;

  let evm = null;       // ethers Wallet / HDNodeWallet while unlocked
  let source = '';      // 'phrase' | 'key'
  let lastTouch = 0;

  function loadJson(key) {
    try { const raw = root.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
  }
  const wipe = (b) => { try { if (b && b.fill) b.fill(0); } catch (_) {} };
  const isHexKey = (s) => /^(0x)?[0-9a-fA-F]{64}$/.test(String(s || '').trim());
  const standardPhrase = (p) => String(p || '').trim().toLowerCase().replace(/\s+/g, ' ');

  function isMnemonic(text) {
    try { return !isHexKey(text) && E().Mnemonic.isValidMnemonic(standardPhrase(text)); } catch (_) { return false; }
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

  // Decrypts with the password-derived key and loads both accounts into this page's memory.
  async function openVault(bits) {
    const ks = loadJson(KEYSTORE_KEY);
    if (!ks) throw new Error('No wallet on this device.');
    const priv = await open(bits, ks.cipherparams.iv, ks.ciphertext);
    let phrase = '';
    try {
      if (priv.length !== 32) throw new Error('Decrypted key has an invalid length.');
      const ph = loadJson(PHRASE_KEY);
      if (ph && String(ph.address).toUpperCase() === String(ks.address).toUpperCase()) {
        const bytes = await open(bits, ph.iv, ph.ciphertext);
        phrase = new TextDecoder().decode(bytes);
        wipe(bytes);
      }
      // ANET: the 1.2.x import of a 64-hex key, so address and signatures are unchanged.
      await W().importSecret({ secret: N().bytesToHex(priv), persist: false });
      evm = evmAccount(phrase, priv);
      source = phrase ? 'phrase' : 'key';
    } finally { wipe(priv); }
    W().setAutoLockMs((await autoLockMin()) * 60000);
    await mirror();
  }

  /** Public addresses for the worker (which answers sites with them) and the popup's locked screens. */
  async function mirror() {
    const s = storage();
    if (!s || !evm || !W().isUnlocked()) return;
    const next = { walletAddress: W().currentAddress(), evmAddress: evm.address, evmSource: source };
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
    if (W() && W().isUnlocked()) W().lock();
  }

  const api = {
    EVM_PATH,
    isMnemonic,
    standardPhrase,
    isUnlocked: () => !!(evm && W() && W().isUnlocked()),
    evmAddress: () => (evm ? evm.address : ''),
    evmSource: () => source,
    autoLockMin,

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
     * for the EVM account.
     */
    async importSecret(secret, password) {
      const trimmed = String(secret == null ? '' : secret).trim();
      const address = await W().importSecret({ secret: trimmed, persist: true, password });
      const ks = loadJson(KEYSTORE_KEY);
      const bits = await vaultBits(password, ks);
      try {
        root.localStorage.removeItem(PHRASE_KEY);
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
      try { root.localStorage.removeItem(PHRASE_KEY); } catch (_) {}
      W().forget();
      await api.lock();
      const s = storage();
      if (s) await s.local.set({ walletAddress: '', evmAddress: '', evmSource: '' });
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
  };

  if (W() && W().onLock) W().onLock(() => { evm = null; source = ''; });
  root.AnetKeyring = api;
})(typeof window !== 'undefined' ? window : globalThis);
