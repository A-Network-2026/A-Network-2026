// tools/deploy-fee-router.html — the owner's MetaMask deploy page for AnetFeeRouter. It must send exactly one
// contract creation (embedded bytecode + abi.encode of the fixed router, treasury and fee, no `to`, no value),
// only on BNB Smart Chain, read the three values back from the new contract, and load nothing from the network.
// That the embedded bytecode is the compiled contract is checked in contracts/test/AnetFeeRouter.test.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEthers, loadModules, deployPage, DEPLOYER, CREATED } from './harness.mjs';

const { html, script, contract, fakeWallet, load: loadPage } = deployPage('tools/deploy-fee-router.html');
const ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E'; // PancakeSwap V2
const TREASURY = '0x4F7219FB43289DFB58CEe363DED15CeD19670A91'; // A Network company revenue treasury

function load(wallet, opts) {
  const { doc, ctx } = loadPage(wallet, opts);
  return { doc, api: ctx.AnetFeeRouterDeploy };
}

test('BNB Smart Chain: one contract creation with the fixed arguments encoded exactly like ethers, then a matching read-back', async () => {
  const { ethers } = await loadEthers();
  const wallet = fakeWallet({ chainId: '0x38' });
  const { doc } = load(wallet);
  assert.equal(doc.el('network').textContent, 'Not connected.');
  assert.equal(doc.el('deploy').disabled, true);
  assert.match(doc.el('build').textContent, /^AnetFeeRouter \(src\/AnetFeeRouter\.sol\), solc v0\.8\.20\+commit\.a1b79de6, optimizer 200 runs, EVM paris, \d+ bytes/);
  assert.deepEqual(['router', 'treasury', 'feeNumerator'].map((n) => doc.el('arg-' + n).value), [ROUTER, TREASURY, '875']);
  const encoded = ethers.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'uint256'], [ROUTER, TREASURY, 875]);
  assert.equal('0x' + doc.el('args-encoded').textContent, encoded);

  await doc.el('connect').click();
  assert.equal(doc.el('network').textContent, `BNB Smart Chain, chainId 56. Account ${DEPLOYER}`);
  assert.equal(doc.el('deploy').disabled, false);

  await doc.el('deploy').click();
  const factory = new ethers.ContractFactory(
    ['constructor(address router_, address treasury_, uint256 feeNumerator_)'], contract.bytecode);
  assert.equal(wallet.sent.length, 1);
  assert.deepEqual(Object.keys(wallet.sent[0]).sort(), ['data', 'from'], 'no `to`, no `value`, nothing else');
  assert.equal(wallet.sent[0].from, DEPLOYER);
  assert.equal(wallet.sent[0].data, (await factory.getDeployTransaction(ROUTER, TREASURY, 875)).data);
  assert.equal(doc.el('result').textContent, CREATED);
  assert.equal(doc.el('result').children[0].href, `https://bscscan.com/address/${CREATED}`);
  assert.match(doc.el('status').textContent, /router\(\), treasury\(\) and feeNumerator\(\) read back from the new contract match/);
  assert.equal(doc.el('status').className, 'wrap ok');
  assert.equal(doc.el('deploy').disabled, true, 'one deployment per page load');
});

test('a read-back that differs from the constructor arguments is reported, not passed', async () => {
  const wrong = '0x' + (876).toString(16).padStart(64, '0');
  const wallet = fakeWallet({ readBack: (getter, word) => (getter === 'feeNumerator' ? wrong : word) });
  const { doc } = load(wallet);
  await doc.el('connect').click();
  await doc.el('deploy').click();
  assert.equal(doc.el('result').textContent, CREATED);
  assert.match(doc.el('status').textContent, /^Deployed, but the read-back does not match the constructor arguments: .* Do not use it\.$/);
  assert.ok(doc.el('status').textContent.includes(wrong));
  assert.equal(doc.el('status').className, 'wrap err');
});

test('other networks: connect asks to switch; an unsupported or changed network sends nothing', async () => {
  const switching = fakeWallet({ chainId: '0x1', switchable: true });
  const page = load(switching);
  await page.doc.el('connect').click();
  assert.ok(switching.calls.includes('wallet_switchEthereumChain'));
  assert.equal(page.doc.el('network').textContent, `BNB Smart Chain, chainId 56. Account ${DEPLOYER}`);

  const wallet = fakeWallet({ chainId: '0x61' });
  const { doc } = load(wallet);
  await doc.el('connect').click();
  assert.match(doc.el('network').textContent, /^Unsupported network \(chainId 97\)/);
  assert.equal(doc.el('deploy').disabled, true);

  wallet.chainId = '0x38';
  wallet.listeners.chainChanged('0x38');
  assert.equal(doc.el('deploy').disabled, false);
  wallet.chainId = '0x1'; // switched without the page noticing yet
  await doc.el('deploy').click();
  assert.match(doc.el('status').textContent, /The wallet network changed/);
  assert.match(doc.el('network').textContent, /^Unsupported network \(chainId 1\)/);
  assert.equal(doc.el('deploy').disabled, true);
  assert.equal(wallet.sent.length, 0);
});

test('the fixed arguments are the ones the website requires of the router at boot', () => {
  const { api } = load(undefined, { dom: false });
  const dex = loadModules().AnetDexOnchain;
  assert.equal(api.BSC_ARGS.router, dex.EVM_DEX[56].router);
  assert.equal(api.BSC_ARGS.treasury, dex.FEE.evmTreasury);
  assert.equal(BigInt(api.BSC_ARGS.feeNumerator), dex.FEE.numerator);
});

test('the page loads nothing from the network', () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /connect-src|script-src [^;]*(https?:|'self')/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[\s>]|<img[\s>]|<iframe[\s>]|\bfetch\(|XMLHttpRequest|WebSocket|EventSource/);
  assert.deepEqual([...new Set(script.match(/https?:\/\/[\w.-]+/g))].sort(), ['http://localhost', 'https://bscscan.com']);
});
