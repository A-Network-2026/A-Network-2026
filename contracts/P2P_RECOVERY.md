# P2P recovery: claim or refund without A Network

Every P2P trade on A Network is an atomic swap between two blockchains. The funds are never held by A Network: they
wait in the AnetAtomicSwap contract on BNB Chain and in an AIP-5 lock on Layer 1. This guide shows how to claim or
refund them **yourself**, with no A Network website, API, keeper or account, as long as the two blockchains run.

Tested end to end on the public testnets on 28 December 2026 with exactly the commands below (rmp-site
`engineering/testnet-e2e/independent-*.json`): a buyer claimed on Layer 1 with one unsigned request, a third
party paid the seller on BNB Chain with the published secret, and after the time limits a third party refunded both
locks. These are internal tests by A Network, not an independent security audit.

## 1. Verified addresses

| What | Value |
|---|---|
| Swap contract (BNB Smart Chain, chain id 56) | [`0x674b4843193178e9b449aebdddd86b43eab763a5`](https://bscscan.com/address/0x674b4843193178e9b449aebdddd86b43eab763a5#writeContract): source verified on BscScan; no owner, admin, pause or upgrade |
| Payment tokens | USDT `0x55d398326f99059fF775485246999027B3197955`, USDC `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d`, wANET `0x791055A7d52AA392eaE8De04250497f33807E46A` |
| Layer 1 node that takes claims and refunds | `https://explorer.a-network.net` (the block producer: Layer 1 itself) |
| Layer 1 nodes that only read | `https://follower.a-network.net` (A Network's external follower, on Fly.io: outside Render), `https://anet-private-mainnet.onrender.com` (its standby, on Render); each verifies every block itself. Or [your own node](https://a-network.net/node/) |
| Recovery script | [`contracts/scripts/p2p-recover.mjs`](scripts/p2p-recover.mjs) (Node 18+, ethers 6) |

Check an address on BscScan before you sign anything. A Network never asks for your recovery phrase or private key,
and never sends you a "recovery" link.

## 2. What you need

- **Buyer:** the secret file the DEX page saved (`anet-p2p-secret-xxxxxxxx.json`). It holds `secret`, `hashlock`,
  `bsc_lock_id` (your payment's lock id), `timelock` and `wallet` (your Layer 1 wallet). Without the secret nobody can
  claim the ANET (L1), so the trade can only unwind: your payment comes back after its time limit.
- **Seller:** the Layer 1 lock id (ANET Core Wallet activity, or `GET /htlc?wallet=ANET…` on any node) and the
  payment's lock id on BNB Chain (the `Locked` event with your payout address as `recipient`).
- **BNB Chain gas:** any wallet with a little BNB can send a claim or a refund. The contract pays only the lock's
  recipient (claim) or sender (refund), never the wallet that sends the transaction.

## 3. What to do

| Situation | Who | Action | When |
|---|---|---|---|
| The seller never locked ANET (L1) | Buyer (or anyone) | BNB Chain `refund(id)` | From the payment's timelock (72 hours after you paid) |
| The seller locked ANET (L1) for you | Buyer | Layer 1 claim with your secret | Before the Layer 1 lock's deadline and expiry |
| The buyer claimed on Layer 1 | Seller (or anyone) | BNB Chain `claim(id, secret)` with the secret Layer 1 shows | Before the payment's timelock |
| The buyer never claimed | Seller (or anyone) | Layer 1 refund | From the Layer 1 lock's expiry height |

### Refund a payment on BNB Chain (BscScan)

1. Open the [contract's Write Contract tab](https://bscscan.com/address/0x674b4843193178e9b449aebdddd86b43eab763a5#writeContract) and press **Connect to Web3**.
2. In **refund**, enter the lock id as `0x` followed by 64 hex characters (`bsc_lock_id` in the secret file).
3. Press **Write** and confirm. Before the timelock the contract refuses it (`not expired`) and nothing is spent
   but the gas estimate; after it, the amount **and** the 0.25% fee go back to the buyer.

Check first: in **Read Contract**, `getLock(id)` shows `state` (1 open, 2 claimed, 3 refunded) and `timelock` (Unix time).

### Claim the ANET (L1) on Layer 1 (buyer)

Only claim a lock that pays **your** wallet the ANET (L1) you paid for, under **your** hash, while its deadline is
ahead. Check it on two nodes first; both must show the same sealed lock:

```bash
curl https://explorer.a-network.net/htlc/LAYER1_LOCK_ID
curl https://follower.a-network.net/htlc/LAYER1_LOCK_ID
```

`recipient` must be your wallet, `amount_ants` what you bought, `hashlock` the one in your secret file, `status`
`open`, `pending` false, and `deadline` still ahead. Then:

```bash
curl -X POST https://explorer.a-network.net/htlc/claim \
  -H 'content-type: application/json' \
  -d '{"id":"LAYER1_LOCK_ID","preimage":"SECRET_FROM_YOUR_FILE"}'
```

The claim is unsigned and free. Layer 1 refuses it from the lock's deadline; then the trade unwinds instead.

### Get paid on BNB Chain (seller)

Once the buyer's claim is sealed, any node shows the secret as `preimage`:

```bash
curl https://follower.a-network.net/htlc/LAYER1_LOCK_ID
```

On the contract's Write Contract tab, call **claim** with the payment's lock id and `0x` + that preimage, before the
payment's timelock. The payment goes to your payout address. A wrong secret is refused before anything is spent.

### Refund ANET (L1) on Layer 1 (seller)

From the lock's `expiry_height` (compare with `GET /health`, `latest_block_height` + 1):

```bash
curl -X POST https://explorer.a-network.net/htlc/refund \
  -H 'content-type: application/json' -d '{"id":"LAYER1_LOCK_ID"}'
```

Unsigned and free; it pays only the lock's sender.

### Script (any level, one command each)

```bash
mkdir p2p-recover && cd p2p-recover && npm install ethers@6
# save contracts/scripts/p2p-recover.mjs here, then:
node p2p-recover.mjs status BNB_LOCK_ID
P2P_KEY=0xANY_KEY_WITH_BNB node p2p-recover.mjs refund BNB_LOCK_ID
P2P_KEY=0xANY_KEY_WITH_BNB node p2p-recover.mjs claim BNB_LOCK_ID SECRET
node p2p-recover.mjs l1-status LAYER1_LOCK_ID
node p2p-recover.mjs l1-claim LAYER1_LOCK_ID SECRET
node p2p-recover.mjs l1-refund LAYER1_LOCK_ID
```

Each BNB Chain call is simulated first, so a refused call costs nothing. Settings: `BSC_RPC` (default
`https://bsc-rpc.publicnode.com`; any BNB Chain RPC works), `SWAP`, `CHAIN_ID`, `L1_NODE`.

## 4. Limits

- **Layer 1 writes go to its block producer**, operated by A Network. Followers only read (AIP-5 §2.6). If the
  producer is down, Layer 1 claims and refunds wait until it is back, and a Layer 1 refund needs the expiry height,
  which only blocks reach. The producer's timing rules (claim deadline, no late sealing) are its policy, not
  consensus: followers do not check them.
- **Sellers: claim before the timelock.** Once the buyer's claim is sealed, its secret is on every Layer 1 node.
  Claim on BNB Chain before the payment's timelock (at least 12 hours later); after it the buyer can refund, and the
  seller is left unpaid.
- **Token issuers keep their powers.** USDC on BNB Chain is an upgradeable contract its issuer controls; an issuer
  restriction on an address or on the contract could block a claim or a refund. wANET has no owner.
- **A claim counts once sealed.** From ANET Core 0.12.2 a node shows a claim's secret only once its block is sealed;
  until then the claim can still be dropped by a producer restart, and is then sent again if its deadline is ahead.
- **BNB Chain is independent of A Network**: any RPC, BscScan or wallet can send these calls at any time.
- **Time limits are firm.** Claim before the deadline (Layer 1) or the timelock (BNB Chain); after them only the
  refunds remain.
