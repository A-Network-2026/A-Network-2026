#!/usr/bin/env node
// P2P recovery without A Network's website, API or keeper (contracts/P2P_RECOVERY.md). Needs Node 18+ and ethers 6:
//   mkdir p2p-recover && cd p2p-recover && npm install ethers@6 && (save this file here)
//
//   node p2p-recover.mjs status <bnb-lock-id>                     a payment lock on BNB Chain (no key needed)
//   P2P_KEY=0x… node p2p-recover.mjs refund <bnb-lock-id>          after its timelock: pays only the buyer, fee included
//   P2P_KEY=0x… node p2p-recover.mjs claim <bnb-lock-id> <secret>  before its timelock: pays only the seller
//   node p2p-recover.mjs l1-status <layer1-lock-id>               a Layer 1 lock (and its secret once claimed)
//   node p2p-recover.mjs l1-claim <layer1-lock-id> <secret>       unsigned, free: pays only the lock's recipient
//   node p2p-recover.mjs l1-refund <layer1-lock-id>               unsigned, free, from its expiry height: pays only the sender
//
// P2P_KEY is any funded BNB Chain key that pays the gas; it never receives the funds, so a fresh wallet works.
// Settings (environment): BSC_RPC (default https://bsc-rpc.publicnode.com), SWAP (default AnetAtomicSwap v2
// 0x674b4843193178e9b449aebdddd86b43eab763a5), CHAIN_ID (56), L1_NODE (default https://explorer.a-network.net).
import { Contract, JsonRpcProvider, Wallet } from 'ethers';

const BSC_RPC = process.env.BSC_RPC || 'https://bsc-rpc.publicnode.com';
const SWAP = process.env.SWAP || '0x674b4843193178e9b449aebdddd86b43eab763a5';
const CHAIN_ID = Number(process.env.CHAIN_ID || 56);
const L1_NODE = (process.env.L1_NODE || 'https://explorer.a-network.net').replace(/\/+$/, '');
const ABI = [
  'function getLock(bytes32 id) view returns (address sender, address recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref, uint8 state)',
  'function claim(bytes32 id, bytes32 preimage)',
  'function refund(bytes32 id)',
];
const STATES = ['none', 'open', 'claimed', 'refunded'];

const hex32 = (value, what) => {
  const text = String(value || '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(text)) throw new Error(`${what} must be 64 hex characters`);
  return text;
};
const provider = () => new JsonRpcProvider(BSC_RPC, CHAIN_ID, { staticNetwork: true });
const swap = (runner) => new Contract(SWAP, ABI, runner);

async function bscStatus(id) {
  const l = await swap(provider()).getLock(`0x${id}`);
  const out = { lock: id, state: STATES[Number(l.state)] || 'none', sender: l.sender, recipient: l.recipient, token: l.token,
    amount: l.amount.toString(), hashlock: l.hashlock, timelock: Number(l.timelock), timelock_utc: new Date(Number(l.timelock) * 1000).toISOString() };
  out.now_utc = new Date().toISOString();
  return out;
}

async function bscSend(method, args) {
  if (!process.env.P2P_KEY) throw new Error('Set P2P_KEY to a BNB Chain key with a little BNB for gas (it receives nothing).');
  const wallet = new Wallet(process.env.P2P_KEY, provider());
  const contract = swap(wallet);
  await contract[method].staticCall(...args); // refused here, with the contract's reason, before any gas is spent
  const tx = await contract[method](...args);
  const receipt = await tx.wait();
  return { tx: tx.hash, block: receipt.blockNumber, status: receipt.status === 1 ? 'success' : 'failed' };
}

async function l1(path, body) {
  const res = await fetch(L1_NODE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Layer 1 answered ${res.status}: ${json.error || JSON.stringify(json)}`);
  return json;
}

const [command, a, b] = process.argv.slice(2);
const run = {
  status: () => bscStatus(hex32(a, 'the lock id')),
  refund: () => bscSend('refund', [`0x${hex32(a, 'the lock id')}`]),
  claim: () => bscSend('claim', [`0x${hex32(a, 'the lock id')}`, `0x${hex32(b, 'the secret')}`]),
  'l1-status': () => l1(`/htlc/${hex32(a, 'the lock id')}`),
  'l1-claim': () => l1('/htlc/claim', { id: hex32(a, 'the lock id'), preimage: hex32(b, 'the secret') }),
  'l1-refund': () => l1('/htlc/refund', { id: hex32(a, 'the lock id') }),
}[command];
if (!run) {
  console.error('usage: node p2p-recover.mjs status|refund|claim|l1-status|l1-claim|l1-refund <lock id> [secret]');
  process.exit(2);
}
run().then((out) => console.log(JSON.stringify(out, null, 2))).catch((err) => {
  console.error(`Refused: ${err.shortMessage || err.reason || err.message || err.code || String(err) || 'no reason given (check the RPC)'}`);
  process.exit(1);
});
