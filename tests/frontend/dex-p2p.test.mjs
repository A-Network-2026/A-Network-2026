// assets/js/dex-p2p.js — payments match the backend to the unit, the lock call and the Locked event decode
// exactly as the AnetAtomicSwap ABI encodes them, and the signed htlc_lock carries every field Layer 1 compares.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read, loadEthers } from './harness.mjs';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('assets/js/dex-p2p.js'), ctx, { filename: 'dex-p2p.js' });
const P = ctx.AnetP2P;
const { Interface } = await loadEthers();
const swap = new Interface([
  'function lock(address token, address recipient, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref) returns (bytes32 id)',
  'function getLock(bytes32 id) view returns (address sender, address recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref, uint8 state)',
  'event Locked(bytes32 indexed id, address indexed sender, address indexed recipient, address token, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref)',
]);
const ANET = 100000000n;
const CONTRACT = '0x00000000000000000000000000000000000a70c5';
const USDT = '0x55d398326f99059ff775485246999027b3197955';
const SELLER_EVM = '0x56f4609c00000000000000000000000000002ed0';
const BUYER_EVM = '0x2222222222222222222222222222222222222222';

test('payment: exact token units at the offer price, the same rule as the backend', () => {
  const offer = { price_usd: '10.18', price_wanet: '1.05' };
  assert.equal(P.payment(offer, 'USDT', ANET), 10_180_000_000_000_000_000n);
  assert.equal(P.payment(offer, 'WANET', ANET / 2n), 525_000_000_000_000_000n);
  assert.equal(P.payment({ price_usd: null }, 'USDC', ANET), null);
  assert.equal(P.toUnits('1.123456789', 8), null, 'more decimals than ANET has');
  assert.equal(P.fromUnits(123456789n, 8), '1.23456789');
});

test('withFee: the buyer locks the amount plus the contract\'s 0.25% fee, floored like feeOf', () => {
  assert.equal(P.withFee(10_180_000_000_000_000_000n), 10_205_450_000_000_000_000n);
  assert.equal(P.withFee(399n), 399n);
  assert.equal(P.withFee(400n), 401n);
});

test('lock call, Locked id and getLock match the AnetAtomicSwap ABI', () => {
  const quote = { token: USDT, recipient: SELLER_EVM, amount: '20360000000000000000', ref: `0x${'ab'.repeat(32)}` };
  const hashlock = 'cd'.repeat(32);
  assert.equal(P.lockCall(quote, hashlock, 1_800_000_000), swap.encodeFunctionData('lock', [USDT, SELLER_EVM, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref]));

  const id = `0x${'ef'.repeat(32)}`;
  const log = swap.encodeEventLog('Locked', [id, BUYER_EVM, SELLER_EVM, USDT, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref]);
  const receipt = { logs: [{ address: '0x' + '9'.repeat(40), topics: log.topics }, { address: CONTRACT.toUpperCase().replace('0X', '0x'), topics: log.topics, data: log.data }] };
  assert.equal(P.lockIdOf(receipt, CONTRACT), 'ef'.repeat(32));
  assert.equal(P.lockIdOf({ logs: [] }, CONTRACT), null);

  const result = swap.encodeFunctionResult('getLock', [BUYER_EVM, SELLER_EVM, USDT, quote.amount, `0x${hashlock}`, 1_800_000_000, quote.ref, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(P.decodeLock(result), (k, v) => (typeof v === 'bigint' ? String(v) : v))), {
    sender: BUYER_EVM, recipient: SELLER_EVM, token: USDT, amount: quote.amount, hashlock, timelock: 1_800_000_000, ref: 'ab'.repeat(32), state: 'open',
  });
});

test('htlc_lock: every field Layer 1 compares, expiring 72 blocks out and 12 hours before the BNB Chain timelock', () => {
  const trade = { id: '7', buyer_wallet: 'ANETE53B24FD164529753D5B2CEA1251D616C923', ants: '100000000', hashlock: 'cd'.repeat(32), bsc_timelock: 1_800_000_000, bsc_lock_id: 'ef'.repeat(32) };
  const payload = JSON.parse(JSON.stringify(P.htlcPayload('ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44', trade, 60_000, CONTRACT)));
  assert.deepEqual(payload, {
    route: 'htlc_lock',
    wallet: 'ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44',
    recipient: trade.buyer_wallet,
    amount_ants: '100000000',
    hashlock: 'cd'.repeat(32),
    expiry_height: 60_073,
    deadline: '2027-01-14T20:00:00Z',
    counter: { chain: 'bnb-56', contract: CONTRACT, lock: `0x${'ef'.repeat(32)}`, trade: '7' },
  });
  assert.equal(Date.parse(payload.deadline) / 1000, trade.bsc_timelock - 12 * 3600);
});
