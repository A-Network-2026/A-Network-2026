// tools/deploy-atomic-swap.html — the owner's MetaMask deploy page for AnetAtomicSwap. It must send
// exactly one contract creation (embedded bytecode + abi.encode of the three tokens, no `to`, no value),
// only on BNB Smart Chain (fixed tokens) or BNB Smart Chain Testnet (typed-in test tokens), show the
// network, the constructor arguments and the resulting address, and load nothing from the network.
// That the embedded bytecode is the compiled contract is checked in contracts/test/AnetAtomicSwap.test.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadEthers } from './harness.mjs';

const html = read('tools/deploy-atomic-swap.html');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const contractJson = html.match(/<script type="application\/json" id="contract">([\s\S]*?)<\/script>/)[1];
const contract = JSON.parse(contractJson);
const NAMES = ['USDT', 'USDC', 'WANET'];
const MAINNET = {
  USDT: '0x55d398326f99059fF775485246999027B3197955',
  USDC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  WANET: '0x791055A7d52AA392eaE8De04250497f33807E46A',
};
const ACCOUNT = '0x' + 'ab'.repeat(20);
const CREATED = '0x' + 'cd'.repeat(20);
const TX = '0x' + '11'.repeat(32);

class Node {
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

function fakeDocument() {
  const byId = {};
  for (const [, tag, before, id, after] of html.matchAll(/<(\w+)([^>]*?)\sid="([^"]+)"([^>]*)>/g)) {
    const node = new Node(tag, before + after);
    node.id = id;
    node.text = (html.match(new RegExp(`id="${id}"[^>]*>([^<]*)</${tag}>`)) || ['', ''])[1];
    byId[id] = node;
  }
  byId.contract.text = contractJson;
  return {
    el: (id) => byId[id],
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => new Node(tag),
    createTextNode: (text) => ({ textContent: text }),
  };
}

/** EIP-1193 stand-in: answers like MetaMask, and the "deployed" contract returns its constructor args. */
function fakeWallet({ chainId = '0x38', send, switchable = false } = {}) {
  const wallet = {
    chainId, listeners: {}, calls: [], sent: [],
    on(event, fn) { this.listeners[event] = fn; },
    async request({ method, params }) {
      this.calls.push(method);
      if (method === 'eth_requestAccounts') return [ACCOUNT];
      if (method === 'eth_chainId') return this.chainId;
      if (method === 'wallet_switchEthereumChain' && switchable) {
        this.chainId = params[0].chainId;
        return null;
      }
      if (method === 'eth_sendTransaction') {
        if (send) return send(params[0]);
        this.sent.push(params[0]);
        return TX;
      }
      if (method === 'eth_getTransactionReceipt') return { status: '0x1', contractAddress: CREATED };
      if (method === 'eth_call') {
        const words = this.sent.at(-1).data.slice(-192).match(/.{64}/g);
        return '0x' + words[NAMES.findIndex((n) => contract.selectors[n] === params[0].data)];
      }
      throw new Error(`unexpected ${method}`);
    },
  };
  return wallet;
}

function load(wallet, { dom = true } = {}) {
  const doc = dom ? fakeDocument() : undefined;
  const ctx = { console, setTimeout, document: doc, ethereum: wallet };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(script, ctx, { filename: 'deploy-atomic-swap.html' });
  return { doc, api: ctx.AnetAtomicSwapDeploy };
}

const args = (doc) => NAMES.map((n) => doc.el('arg-' + n).value);

test('BNB Smart Chain: fixed tokens, one contract creation encoded exactly like ethers, then the address', async () => {
  const { ethers } = await loadEthers();
  const wallet = fakeWallet({ chainId: '0x38' });
  const { doc } = load(wallet);
  assert.equal(doc.el('network').textContent, 'Not connected.');
  assert.equal(doc.el('deploy').disabled, true);
  assert.match(doc.el('build').textContent, /^AnetAtomicSwap \(src\/AnetAtomicSwap\.sol\), solc v0\.8\.20\+commit\.a1b79de6, optimizer 200 runs, EVM paris, \d+ bytes/);

  await doc.el('connect').click();
  assert.equal(doc.el('network').textContent, `BNB Smart Chain, chainId 56. Account ${ACCOUNT}`);
  assert.deepEqual(args(doc), NAMES.map((n) => MAINNET[n]));
  assert.ok(NAMES.every((n) => doc.el('arg-' + n).readOnly), 'mainnet arguments cannot be edited');
  const tokens = NAMES.map((n) => MAINNET[n]);
  assert.equal('0x' + doc.el('args-encoded').textContent, ethers.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'address'], tokens));
  assert.equal(doc.el('deploy').disabled, false);

  await doc.el('deploy').click();
  const factory = new ethers.ContractFactory(['constructor(address usdt_, address usdc_, address wanet_)'], contract.bytecode);
  assert.equal(wallet.sent.length, 1);
  assert.deepEqual(Object.keys(wallet.sent[0]).sort(), ['data', 'from'], 'no `to`, no `value`, nothing else');
  assert.equal(wallet.sent[0].from, ACCOUNT);
  assert.equal(wallet.sent[0].data, (await factory.getDeployTransaction(...tokens)).data);
  assert.equal(doc.el('result').textContent, CREATED);
  assert.equal(doc.el('result').children[0].href, `https://bscscan.com/address/${CREATED}`);
  assert.match(doc.el('status').textContent, /USDT\(\), USDC\(\) and WANET\(\) read back from the new contract match/);
  assert.equal(doc.el('status').className, 'wrap ok');
  assert.equal(doc.el('deploy').disabled, true, 'one deployment per page load');
  assert.deepEqual(wallet.calls.filter((m) => m === 'eth_sendTransaction'), ['eth_sendTransaction']);
});

test('BNB Smart Chain Testnet rehearsal: the three test tokens are typed in and checked', async () => {
  const wallet = fakeWallet({ chainId: '0x61' });
  const { doc } = load(wallet);
  await doc.el('connect').click();
  assert.match(doc.el('network').textContent, /^BNB Smart Chain Testnet \(rehearsal\), chainId 97\./);
  assert.deepEqual(args(doc), ['', '', ''], 'the mainnet tokens do not exist on testnet');
  assert.ok(NAMES.every((n) => !doc.el('arg-' + n).readOnly));
  assert.equal(doc.el('deploy').disabled, true);

  const [a, b, c] = ['0x' + '01'.repeat(20), '0x' + '02'.repeat(20), '0x' + '03'.repeat(20)];
  await doc.el('arg-USDT').type(a);
  await doc.el('arg-USDC').type(a);
  await doc.el('arg-WANET').type(c);
  assert.equal(doc.el('deploy').disabled, true, 'duplicate token');
  assert.equal(doc.el('args-encoded').textContent, '—');
  await doc.el('arg-USDC').type('0x1234');
  assert.equal(doc.el('deploy').disabled, true, 'not an address');
  await doc.el('arg-USDC').type(` ${b} `);
  assert.equal(doc.el('deploy').disabled, false);

  await doc.el('deploy').click();
  assert.equal(wallet.sent[0].data, contract.bytecode + [a, b, c].map((x) => x.slice(2).padStart(64, '0')).join(''));
  assert.equal(doc.el('result').textContent, CREATED);
  assert.equal(doc.el('result').children[0].href, `https://testnet.bscscan.com/address/${CREATED}`);
});

test('connect asks a wallet on another network to switch to BNB Smart Chain', async () => {
  const wallet = fakeWallet({ chainId: '0x1', switchable: true });
  const { doc } = load(wallet);
  await doc.el('connect').click();
  assert.ok(wallet.calls.includes('wallet_switchEthereumChain'));
  assert.equal(doc.el('network').textContent, `BNB Smart Chain, chainId 56. Account ${ACCOUNT}`);
  assert.equal(doc.el('deploy').disabled, false);
});

test('other networks, a network switch before sending and a wallet rejection send nothing', async () => {
  const wallet = fakeWallet({ chainId: '0x1' });
  const { doc } = load(wallet);
  await doc.el('connect').click();
  assert.match(doc.el('network').textContent, /^Unsupported network \(chainId 1\)/);
  assert.equal(doc.el('deploy').disabled, true);

  wallet.chainId = '0x38';
  wallet.listeners.chainChanged('0x38');
  assert.equal(doc.el('deploy').disabled, false);
  wallet.chainId = '0x61'; // switched without the page noticing yet
  await doc.el('deploy').click();
  assert.match(doc.el('status').textContent, /The wallet network changed/);
  assert.equal(wallet.sent.length, 0);

  const rejecting = fakeWallet({ send: () => { throw Object.assign(new Error('User denied'), { code: 4001 }); } });
  const page = load(rejecting);
  await page.doc.el('connect').click();
  await page.doc.el('deploy').click();
  assert.equal(page.doc.el('status').textContent, 'Rejected in the wallet.');
  assert.equal(page.doc.el('result').textContent, 'Not deployed yet.');
  assert.equal(page.doc.el('deploy').disabled, false, 'can try again');

  const none = load(undefined);
  await none.doc.el('connect').click();
  assert.match(none.doc.el('status').textContent, /^No wallet found/);
});

test('helpers: argument checks and chains', () => {
  const { api } = load(undefined, { dom: false });
  const ok = ['0x' + '01'.repeat(20), '0x' + '02'.repeat(20), '0x' + '03'.repeat(20)];
  assert.equal(api.checkTokens(ok), '');
  assert.equal(api.checkTokens(ok.slice(0, 2)), 'Three token addresses are required.');
  assert.equal(api.checkTokens([ok[0], '0x' + '0'.repeat(40), ok[2]]), 'USDC: the zero address.');
  assert.equal(api.checkTokens([ok[0], ok[1], ok[0].toUpperCase().replace('0X', '0x')]), 'The three tokens must be different.');
  assert.equal(api.checkTokens(['0x12', ok[1], ok[2]]), 'USDT: not an address.');
  assert.deepEqual(JSON.parse(JSON.stringify(api.BSC_TOKENS)), MAINNET);
  assert.equal(api.chainOf('0x38').fixed, true);
  assert.equal(api.chainOf('0x61').fixed, false);
  assert.equal(api.chainOf(56).id, 56);
  assert.equal(api.chainOf('0x1').unsupported, true);
});

test('the page loads nothing from the network', () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /connect-src|script-src [^;]*(https?:|'self')/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[\s>]|<img[\s>]|<iframe[\s>]|\bfetch\(|XMLHttpRequest|WebSocket|EventSource/);
  // Links go to the two explorers only; localhost appears in the "no wallet" hint.
  assert.deepEqual([...new Set(script.match(/https?:\/\/[\w.-]+/g))].sort(), ['http://localhost', 'https://bscscan.com', 'https://testnet.bscscan.com']);
});
