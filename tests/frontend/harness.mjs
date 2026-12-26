// Loads the browser modules (anet-ui.js, anet-rpc.js, dex-terminal.js, dex-onchain.js and the vendored
// Solana bundle) into a Node `vm` sandbox with minimal DOM/network stubs so
// their pure functions can be unit-tested with `node --test`; deployPage() does the same for the MetaMask
// deploy pages under tools/.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
export { ROOT };

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}

/**
 * @param {object} opts
 * @param {boolean} [opts.ui]      load the shared page behaviour anet-ui.js (default true)
 * @param {boolean} [opts.solana]  load the vendored @solana/web3.js bundle (default true)
 * @param {boolean} [opts.rpc]     load the shared failover RPC client anet-rpc.js (default true)
 * @param {boolean} [opts.dex]     load dex-terminal.js / dex-onchain.js (default true; they fetch prices on boot)
 * @param {Function} [opts.fetch]  fetch stub; defaults to "network disabled"
 * @param {Function} [opts.beforeOnchain]  called with the sandbox after dex-terminal.js, before dex-onchain.js boots
 */
export function loadModules(opts = {}) {
  const fetchImpl = opts.fetch || (async () => { throw new Error('network disabled in tests'); });
  const ctx = {
    console,
    TextEncoder, TextDecoder, Uint8Array, URL, URLSearchParams,
    setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    crypto: globalThis.crypto,
    AbortController: globalThis.AbortController,
    navigator: {},
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    fetch: fetchImpl,
    localStorage: memoryStorage(),
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    ResizeObserver: undefined,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: {
      readyState: 'complete',
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      documentElement: {},
    },
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; ctx.top = ctx;
  ctx.addEventListener = () => {};
  ctx.dispatchEvent = () => true;
  ctx.devicePixelRatio = 1;
  vm.createContext(ctx);
  // anet-ui.js loads first on the pages (AnetUI.balances is used by dex.js, dex-bridge.js and the other page scripts).
  if (opts.ui !== false) vm.runInContext(read('assets/js/anet-ui.js'), ctx, { filename: 'anet-ui.js' });
  if (opts.solana !== false) vm.runInContext(read('assets/js/vendor/anet-solana.bundle.js'), ctx, { filename: 'anet-solana.bundle.js' });
  if (opts.rpc !== false) vm.runInContext(read('assets/js/anet-rpc.js'), ctx, { filename: 'anet-rpc.js' });
  if (opts.wallet) {
    vm.runInContext(read('assets/js/vendor/anet-crypto.bundle.js'), ctx, { filename: 'anet-crypto.bundle.js' });
    vm.runInContext(read('assets/js/anet-wallet.js'), ctx, { filename: 'anet-wallet.js' });
  }
  if (opts.dex !== false) {
    vm.runInContext(read('assets/js/dex-terminal.js'), ctx, { filename: 'dex-terminal.js' });
    if (opts.beforeOnchain) opts.beforeOnchain(ctx);
    vm.runInContext(read('assets/js/dex-onchain.js'), ctx, { filename: 'dex-onchain.js' });
  }
  if (opts.bridge !== false && opts.dex !== false) vm.runInContext(read('assets/js/dex-bridge.js'), ctx, { filename: 'dex-bridge.js' });
  if (opts.reserves) vm.runInContext(read('assets/js/reserves.js'), ctx, { filename: 'reserves.js' });
  return ctx;
}

/** ethers v6 from the contracts workspace (reference ABI encoder for the tests). */
export async function loadEthers() {
  const { createRequire } = await import('node:module');
  const req = createRequire(path.join(ROOT, 'contracts', 'package.json'));
  return req('ethers');
}

export function feeRouterAbi() {
  const rel = 'contracts/artifacts/src/AnetFeeRouter.sol/AnetFeeRouter.json';
  if (!fs.existsSync(path.join(ROOT, rel))) {
    throw new Error(`${rel} not found — run "cd contracts && npm ci && npx hardhat compile" first (artifacts are git-ignored).`);
  }
  const art = JSON.parse(read(rel));
  return art.abi;
}

/* ── tools/deploy-*.html: the MetaMask deploy pages ─────────────────────────── */

class FakeNode {
  constructor(tag, attrs = '') {
    this.tagName = tag.toUpperCase();
    this.className = (attrs.match(/\sclass="([^"]*)"/) || [])[1] || '';
    this.readOnly = /\sreadonly\b/.test(attrs);
    this.disabled = /\sdisabled\b/.test(attrs);
    this.value = '';
    this.placeholder = '';
    this.children = [];
    this.text = '';
    this.handlers = {};
  }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this.text; }
  set textContent(v) { this.children = []; this.text = String(v); }
  replaceChildren(...nodes) { this.children = nodes; this.text = ''; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  async fire(type) { for (const fn of this.handlers[type] || []) await fn(); }
  click() { return this.fire('click'); }
  type(value) { this.value = value; return this.fire('input'); }
}

export const DEPLOYER = '0x' + 'ab'.repeat(20);
export const CREATED = '0x' + 'cd'.repeat(20);
const DEPLOY_TX = '0x' + '11'.repeat(32);

/**
 * A permissive fake DOM for page scripts: getElementById makes any id'd element on first use; nodes keep their
 * children, attributes and listeners. node.fire(type, event) runs the listeners; find(root, text) returns the first
 * node under `root` whose textContent is `text`.
 */
export function fakeDom() {
  const byId = new Map();
  const node = (tag = 'div') => ({
    tagName: String(tag).toUpperCase(), value: '', hidden: false, disabled: false, checked: false, className: '', href: '', src: '',
    title: '', textContent: '', dataset: {}, attrs: {}, children: [], handlers: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
    append(...kids) { this.children.push(...kids); },
    appendChild(kid) { this.children.push(kid); return kid; },
    replaceChildren(...kids) { this.children = kids; },
    removeChild(kid) { this.children = this.children.filter((c) => c !== kid); },
    get firstChild() { return this.children[0] || null; },
    querySelector: () => node('button'),
    querySelectorAll: () => [],
    closest: () => null,
    focus() {}, reset() {}, showModal() { this.open = true; }, close() { this.open = false; },
    fire(type, event = {}) {
      return Promise.all((this.handlers[type] || []).map((fn) => fn({ preventDefault() {}, currentTarget: this, target: this, ...event })));
    },
  });
  const el = (id) => {
    if (!byId.has(id)) byId.set(id, node());
    return byId.get(id);
  };
  const find = (root, text) => {
    if (root.textContent === text) return root;
    for (const kid of root.children || []) {
      const hit = kid && typeof kid === 'object' ? find(kid, text) : null;
      if (hit) return hit;
    }
    return null;
  };
  return { document: { getElementById: el, createElement: node, querySelectorAll: () => [], addEventListener() {} }, el, find };
}

// Lets every pending promise and setImmediate callback of a page run.
export async function settle() {
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
}

/**
 * A deploy page: its HTML, inline script and embedded contract JSON, plus
 * - fakeWallet(opts): an EIP-1193 stand-in that answers like MetaMask; the "deployed" contract's getters
 *   (contract.selectors, in constructor order) return its constructor arguments, or what
 *   opts.readBack(getter, word) makes of them;
 * - load(wallet, { dom }): runs the script against a fake DOM made of the page's id'd elements → { doc, ctx }.
 */
export function deployPage(rel) {
  const html = read(rel);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const contractJson = html.match(/<script type="application\/json" id="contract">([\s\S]*?)<\/script>/)[1];
  const contract = JSON.parse(contractJson);
  const getters = Object.keys(contract.selectors);

  function fakeDocument() {
    const byId = {};
    for (const [, tag, before, id, after] of html.matchAll(/<(\w+)([^>]*?)\sid="([^"]+)"([^>]*)>/g)) {
      const node = new FakeNode(tag, before + after);
      node.id = id;
      node.text = (html.match(new RegExp(`id="${id}"[^>]*>([^<]*)</${tag}>`)) || ['', ''])[1];
      byId[id] = node;
    }
    byId.contract.text = contractJson;
    return {
      el: (id) => byId[id],
      getElementById: (id) => byId[id] || null,
      createElement: (tag) => new FakeNode(tag),
      createTextNode: (text) => ({ textContent: text }),
    };
  }

  function fakeWallet({ chainId = '0x38', send, switchable = false, readBack } = {}) {
    return {
      chainId, listeners: {}, calls: [], sent: [],
      on(event, fn) { this.listeners[event] = fn; },
      async request({ method, params }) {
        this.calls.push(method);
        if (method === 'eth_requestAccounts') return [DEPLOYER];
        if (method === 'eth_chainId') return this.chainId;
        if (method === 'wallet_switchEthereumChain' && switchable) {
          this.chainId = params[0].chainId;
          return null;
        }
        if (method === 'eth_sendTransaction') {
          if (send) return send(params[0]);
          this.sent.push(params[0]);
          return DEPLOY_TX;
        }
        if (method === 'eth_getTransactionReceipt') return { status: '0x1', contractAddress: CREATED };
        if (method === 'eth_call') {
          const words = this.sent.at(-1).data.slice(-64 * getters.length).match(/.{64}/g);
          const i = getters.findIndex((n) => contract.selectors[n] === params[0].data);
          return readBack ? readBack(getters[i], '0x' + words[i]) : '0x' + words[i];
        }
        throw new Error(`unexpected ${method}`);
      },
    };
  }

  function load(wallet, { dom = true } = {}) {
    const doc = dom ? fakeDocument() : undefined;
    const ctx = { console, setTimeout, document: doc, ethereum: wallet };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(script, ctx, { filename: path.basename(rel) });
    return { doc, ctx };
  }

  return { html, script, contract, fakeWallet, load };
}
