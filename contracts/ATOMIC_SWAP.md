# AnetAtomicSwap — BNB Chain side of the P2P ANET atomic swap

`src/AnetAtomicSwap.sol` is a hashed-timelock contract (HTLC) for exactly three BEP-20 tokens,
fixed at deployment. A buyer pays in it for Layer 1 ANET sold by any wallet that holds unlocked ANET
(White Paper v6.0, AIP-7; ANET still vesting goes only to buyers with 1,000 sessions); the
Layer 1 side (AIP-5, built separately) locks the ANET to the buyer under the **same sha256
hashlock**. By design either both sides settle or both are refunded, provided each side acts before its time
limit and the Layer 1 block producer follows AIP-5. Version 2 charges a fixed **0.25 % fee**,
paid by the buyer on top of the price and kept only when a trade completes (see Fee).

| Token | BNB Chain address | Decimals |
|---|---|---|
| USDT (BSC-USD) | `0x55d398326f99059fF775485246999027B3197955` | 18 |
| USDC (Binance-Peg) | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` | 18 |
| wANET | `0x791055A7d52AA392eaE8De04250497f33807E46A` | 18 |

**Version 2 (with the fee), in use.** Deployed on BNB Smart Chain (56) on 19 December 2026 at
[`0x674b4843193178e9b449aebdddd86b43eab763a5`](https://bscscan.com/address/0x674b4843193178e9b449aebdddd86b43eab763a5#code)
(block 140,319,987, transaction
[`0x0e280678…d197`](https://bscscan.com/tx/0x0e2806785cd9120b331a2b1f1d0466c38e6b9499ae73aa9b2947f5c1ef8ad197)),
from the EVM Reserve Treasury with the deploy page; treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`,
fee 25 basis points (0.25 %). The source is verified on BscScan, the runtime code is byte-identical to
the compiled artifact (immutables: the three tokens, the treasury and the fee), and `USDT`, `USDC`,
`WANET`, `TREASURY`, `FEE_BPS` read back as above. The website's P2P tab pays only into this address,
and trading opens at Layer 1 block 60,000 (AIP-5).

**Version 1 (no fee), superseded and never used.** Deployed on BNB Smart Chain (56) on 19 December
2026 at
[`0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5`](https://bscscan.com/address/0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5#code)
(block 140,305,941, transaction
[`0x19d367ce…44e0`](https://bscscan.com/tx/0x19d367ce7589d7890907f736c38a4a03136c1378b43d5ce29a4372b8037e44e0)),
from the EVM Reserve Treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` with the deploy page, and
verified on BscScan. It was never used and is superseded by version 2: do not use it.

**Public testnet rehearsal (28 December 2026).** The same source, deployed on BNB Smart Chain Testnet (97) at
[`0x0313fD9A10Eb3ACCF835dBE2c432e131E4a8251C`](https://testnet.bscscan.com/address/0x0313fD9A10Eb3ACCF835dBE2c432e131E4a8251C)
with mock tokens (tUSDT `0xd87C0838a0bC87290FA1568687c3c657327d5575`, tUSDC
`0x322A1eb1daD1c1f41859941794F12C5253Df2037`, tANET `0xad5779b97BAEA8D8998aAc4d1d633d9d64020485`),
treasury `0x9C7C…1417`, fee 25, traded against AIP-5 locks on Layer 1 testnet `anet-testnet-1`. Runner and
evidence: rmp-site `backend/scripts/p2p-testnet-e2e.js` and `engineering/testnet-e2e/`. Passed: a complete
trade (exact amounts, 0.25 % accrued); a wrong secret, a replayed signed lock, second claims and a refund
after a claim refused on both chains; expired locks refunded by a third party on both chains (amount and fee back to the buyer); the production keeper through a crash, both chains down, BNB Chain's
configured node down (it now sends through the fallback nodes) and two instances at once; a Layer 1 lock of
the wrong amount ignored; vesting ANET (AIP-2) refused for a wallet with fewer than 1,000 sessions.

**Automated analysis (28 December 2026).** Slither 0.11.4, 100 detectors, solc 0.8.20 with 200 optimizer runs: no
high or medium findings. The 12 informational results are by design: the exact-amount check that refuses
fee-on-transfer tokens (strict equality), the timelock comparisons every hash time-lock needs (block timestamp),
the SafeERC20 low-level call and its return-data assembly, the upper-case names of the immutables, and three known
`^0.8.20` compiler bugs that do not apply here (no `verbatim`, no via-IR or custom optimizer sequence, `.selector`
read only from a plain parameter). An automated tool is not an independent review.

Reviewed internally only (19 December 2026); **not yet audited by an independent auditor**, and not part
of the `AUDIT_PACKAGE.md` scope (frozen at `15a1920`). The package prepared for an external audit of
this contract, AnetFeeRouter and the off-chain P2P code is [`AUDIT_PACKAGE_v6.1.md`](AUDIT_PACKAGE_v6.1.md);
the router's deployment record is [`FEE_ROUTER.md`](FEE_ROUTER.md).

## Flow

As the website (`assets/js/dex-p2p.js`), the P2P API (rmp-site `backend/routes/p2p.js`) and the keeper
(rmp-site `backend/services/p2pKeeper.js`) implement it. Trading opens at Layer 1 block 60,000 (AIP-5).

1. **Buyer** (the page) draws a secret `S` = 32 random bytes (`crypto.getRandomValues`, never reused) and
   computes `H = sha256(S)`. `S` stays in the browser (and the backup file it downloads).
2. **Buyer** asks the API for a quote and checks it against what the page knows itself: the pinned
   contract and its three tokens, the public offer's payout address, the price rule (`payment()`), the
   buyer's own wallet and the `ref` built from it. The payment is at least **1 USDT, 1 USDC or 0.1 wANET**
   (the API refuses smaller trades). The page approves `amount + feeOf(amount)` (checked against the
   contract's `feeOf`), then calls `lock(token, seller, amount, H, T, ref)` with **`T` = now + 72 h**
   (later only if the quote's `min_timelock` + 10 minutes is later; the page refuses any `T` beyond
   now + 73 h). It saves the wallet, ANET (L1) amount, recipient and lock id with `S`, then registers the
   lock. The API registers a lock only if it is open, matches the quote exactly and has
   **now + 60 h ≤ `T` ≤ now + 73 h**.
3. **Seller** (the page) reads `getLock(id)` from the pinned contract and checks: `state == 1` (Open), the
   recipient, the token of the trade's asset, the amount and `hashlock == H`, and that **`T` − now ≥ 36 h**
   (the accept window), all from the chain, not the API. The seller then signs the Layer 1 `htlc_lock`
   for the buyer under `H` with `expiry_height` = tip + 1 + **72 blocks** and `deadline` = **`T` − 12 h**
   (from the on-chain `T`), and pays the 0.00025 ANET network fee. Signing can take minutes, so right
   before the lock is posted the page fetches the trade again and stops if it is no longer `paid` or the
   window has closed.
4. **Buyer** (the page) claims on Layer 1, revealing `S`, only for a lock that is sealed (not pending),
   open, pays the wallet and ANET (L1) amount it saved when it paid, under `H`, for the lock id it saved,
   before its expiry height and at least 10 minutes before its deadline.
5. **Keeper** (A Network's, or anyone) takes `S` from the Layer 1 claim and calls `claim(id, S)` here
   while `now < T`: the seller is paid the full `amount`, and the fee is added to `feesAccrued[token]`. The
   `Claimed(id, preimage)` event publishes `S` on BNB Chain as well. The seller's page can send the same
   claim itself, with `S` read from the API or straight from Layer 1 (`GET /htlc/{id}`), checked against
   `H`.
6. If the seller does not lock within the accept window, the keeper cancels the trade; from `T` on,
   anyone calls `refund(id)` and the buyer is paid back **`amount` + fee**. Until `T` the keeper keeps
   looking up the seller's Layer 1 locks for `H`, in any status: a lock that landed as the trade was
   cancelled revives it while `T` − now ≥ 12 h (so does the API's `/l1-lock`), and a Layer 1 claim moves
   it to claimed and pays the seller here. An unclaimed Layer 1 lock is refunded to the seller from its
   expiry height (the keeper sends that unsigned refund).
7. Anyone, at any time, calls `sweepFees(token)`: the accrued fees in that token go to the treasury.

## Fee

- **0.25 %** (`FEE_BPS` 25 over `BPS_DENOMINATOR` 10,000) of the lock's `amount`, paid by the **buyer on
  top**: the seller receives the full listed `amount`. `feeOf(amount)` = `amount * FEE_BPS / 10_000`,
  rounded down (below 400 base units it is 0).
- Charged **only on a successful claim**. A refund returns `amount + fee`: refunds are fee-free.
- `claim` does not pay the fee out; it adds it to `feesAccrued[token]`. **Anyone** can call
  `sweepFees(token)`, which sends that token's accrued fees to `TREASURY`, the EVM Reserve Treasury
  `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, and emits `FeesSwept(token, amount)`. So a token that
  refuses transfers to the treasury (an issuer blacklist) can delay the sweep, never a seller's claim.
- `TREASURY` and `FEE_BPS` are immutable constructor arguments; `FEE_BPS` can never exceed
  `MAX_FEE_BPS` = 100 (1 %). To change either, deploy a new contract.
- Per token, the contract holds at least the open locks' `amount + fee` plus `feesAccrued` (unless
  the token itself misbehaves, see Risks).

## Timing and confirmations (as implemented)

| Parameter | Value | Where |
|---|---|---|
| Buyer's timelock `T` | now + 72 h; never more than now + 73 h | `dex-p2p.js` `BSC_LOCK_S`, `MAX_LOCK_S`, `quoteTimelock` |
| Registered `T` | now + 60 h ≤ `T` ≤ now + 73 h at registration | `routes/p2p.js` `PAY_WINDOW_S`, `MAX_LOCK_S` |
| Smallest trade | 1 USDT, 1 USDC or 0.1 wANET | `routes/p2p.js` `MIN_PAYMENT_UNITS` |
| Accept window | the seller locks only while `T` − now ≥ 36 h; the keeper cancels a paid trade without a lock after that | `ACCEPT_WINDOW_S` (page, API, keeper) |
| Late lock | revives a cancelled trade while `T` − now ≥ 12 h and the BNB Chain lock is open | `/trades/:id/l1-lock`, keeper `step` |
| Layer 1 lock | `expiry_height` = tip + 1 + 72 blocks (consensus allows 12 to 2,016); `deadline` = `T` − 12 h | `htlcPayload`; anet-chain `src/htlc.rs` |
| Buyer's claim | sealed lock only, before its expiry height and 10 minutes before its deadline | `claimable` |
| BNB Chain claim | the keeper claims from the first sweep after the Layer 1 claim (every 60 s), while `now < T` | keeper `step` |

- **Why 12 hours.** The producer refuses a Layer 1 claim at or after the deadline the seller signed
  (`htlc::check_deadline`, producer policy, not a consensus rule), so `S` cannot appear later than `T` − 12 h
  and the keeper (or the seller) has at least 12 hours to claim here before the buyer could refund.
- **Layer 1 blocks are not a clock.** They come only when there is work (mainnet seals about 270 a day;
  AIP-3 records pauses of 7.8 and 10.7 days). The deadline, not the expiry height, protects the seller
  when Layer 1 is slow; an expiry height that comes after `T` only delays the seller's Layer 1 refund.
- **Confirmations.** BNB Chain: the page waits for each transaction's receipt (status 1, one block); the
  API, the keeper and both pages read `getLock` at the `latest` block, with no further confirmation depth.
  Layer 1 (a single producer): the buyer reveals `S` only for a lock sealed in a block (`pending` false);
  the keeper and the seller's page use a claim's `S` as soon as Layer 1 reports it (also while pending),
  after checking `sha256(S) == H`; the keeper refunds a Layer 1 lock only once sealed and expired.
- The contract itself only enforces `now + 1 h ≤ T ≤ now + 30 days`; every other rule above is enforced
  by the pages, the API and the keeper. Claims are accepted strictly before `T`, refunds from `T` on, so the
  two never overlap.

## Keeper

A keeper is any process that settles locks; it needs no permission and no trust.

- **What it may do.** `claim(id, S)`, `refund(id)` and `sweepFees(token)` take no caller check and can only
  pay the lock's recipient, the lock's sender or `TREASURY`. On Layer 1 the refund of an expired lock is
  unsigned and fee-free. A keeper cannot redirect funds, sign for a trader or change any rule; the worst
  it can do is not act, which the traders cover themselves (the website offers the claim and the refund).
- **A Network's keeper** (rmp-site `backend/services/p2pKeeper.js`, every 60 seconds) checks every live
  trade on every sweep, 200 at a time: locked and claimed trades first, then the nearest `T`. It moves
  the API's trade states (paid → locked → claimed → done, paid → cancelled → refunded, and a cancelled
  trade back to locked or claimed after a late lock) from what the two chains show, matching the
  seller's Layer 1 locks by hashlock in any status; claims here for the seller, refunds expired locks on
  both chains, and calls `sweepFees` once a token has at least 10 accrued. Until `T` a cancelled trade
  needs no BNB Chain call; the keeper only watches Layer 1 for its hash. It logs a warning when a Layer 1
  claim reaches its trade more than 5 minutes after the lock was last seen open.
- **Its key** pays BNB gas only: `P2P_KEEPER_KEY`, or derived from the server secret (HKDF-SHA256,
  keeper-only label), so no key is copied anywhere. Its address is published in `GET /p2p/offers`
  (`trading.keeper`) and funded with a little BNB from the treasury. Lease columns stop two server
  instances from sending the same transaction. Reads and sends go to the configured BNB Chain node, then
  to the fallback nodes, so one node's outage does not hold a claim back.
- Anyone else can run a keeper: watch Layer 1 for AIP-5 claims, compute `sha256(S)`, find the open locks
  here with that hashlock (`Locked` events, then `getLock(id)`: Open and `now < T`) and call
  `claim(id, S)`. A front-runner only settles a lock sooner. The contract pays no reward.
- Log topics: `Locked` `0xf9b754496073b383de747c0af2dc6f65322f6aa6f55c39282298a74e52a94552`
  (indexed `id`, `sender`, `recipient`), `Claimed` `0x38d6042dbdae8e73a7f6afbabd3fbe0873f9f5ed3cd71294591c3908c2e65fee`,
  `Refunded` `0xfe509803c09416b28ff3d8f690c8b0c61462a892c46d5430c8fb20abe472daf0`,
  `FeesSwept` `0xb6c81b526e1bd55a3845d8caa6fe0c1ce87b3c9e534eec43f43b3c1849d4e2e8` (indexed `token`).

## Security properties

| Property | Mechanism |
|---|---|
| Funds go only to the recipient (claim), the sender (refund) or, for accrued fees only, the treasury | Those are the only three transfers out: `claim` pays `amount`, `refund` pays `amount + fee`, `sweepFees` pays `feesAccrued[token]` to the immutable `TREASURY` |
| The treasury can never block a claim | `claim` only adds the fee to `feesAccrued`; only `sweepFees` transfers to the treasury |
| Fee only on completed trades, at most 1 % | Immutable `FEE_BPS` ≤ `MAX_FEE_BPS` (100); kept on `claim`, returned by `refund` |
| A lock settles once, and never both ways | `state` Open → Claimed or Refunded (final), set before the transfer |
| Claim and refund never overlap | claim needs `now < T`, refund `now ≥ T` |
| Only USDT, USDC, wANET | Immutable allowlist, checked in `lock`; constructor refuses zero, duplicate or code-less tokens |
| Exact amounts | `lock` requires the contract's balance to grow by exactly `amount + feeOf(amount)` (fee-on-transfer refused) |
| Same hash as Layer 1 | `sha256(abi.encodePacked(bytes32 preimage)) == hashlock`; fixed vector `S = 0x01…20` → `H = 0xae216c2e…b7a612c9` tested against Node's `crypto` |
| Re-entrancy | `nonReentrant` on `lock`, `claim`, `refund`, `sweepFees`, plus checks-effects-interactions |
| No privileged surface | No owner, admin, pause, upgrade, rescue or setter; fee and treasury are immutable; BNB is refused (nothing payable, no `receive`) |
| Unique, deterministic ids | `keccak256(chainid, contract, sender, recipient, token, amount, hashlock, timelock, ref, nonce)`, stored once |
| Permissionless settlement | `claim`, `refund` and `sweepFees` take no caller check; what matters is the preimage, the clock or the accrued fees |

## ABI

```
constructor(address usdt_, address usdc_, address wanet_, address treasury_, uint256 feeBps_)
lock(address token, address recipient, uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref) returns (bytes32 id)
claim(bytes32 id, bytes32 preimage)
refund(bytes32 id)
sweepFees(address token)
getLock(bytes32 id) view returns (address sender, address recipient, address token, uint256 amount,
                                  bytes32 hashlock, uint256 timelock, bytes32 ref, uint8 state)  // 0 None, 1 Open, 2 Claimed, 3 Refunded
isAllowedToken(address) view returns (bool)      allowedTokens() view returns (address[3])
USDT() USDC() WANET() TREASURY() view returns (address)
nonce() MIN_TIMELOCK() MAX_TIMELOCK() FEE_BPS() MAX_FEE_BPS() BPS_DENOMINATOR() view returns (uint256)
feeOf(uint256 amount) view returns (uint256)     feesAccrued(address token) view returns (uint256)
event Locked(bytes32 indexed id, address indexed sender, address indexed recipient, address token,
             uint256 amount, bytes32 hashlock, uint256 timelock, bytes32 ref)
event Claimed(bytes32 indexed id, bytes32 preimage)
event Refunded(bytes32 indexed id)
event FeesSwept(address indexed token, uint256 amount)
```

`lock`, `claim`, `refund`, `getLock`, the lock id and the `Locked` / `Claimed` / `Refunded` events are
the same as in version 1.

5,493 bytes deployed (6,631 bytes of creation code). Measured on the Hardhat network with `MockERC20`
tokens: deployment 1.28 M gas, `lock` 173–208 k, `claim` 63–97 k, `refund` 47 k, `sweepFees` 60 k (the
higher figures when a balance, `nonce` or `feesAccrued` goes from zero to non-zero).

## Deploy (owner)

No key is needed on any machine but the owner's wallet.

1. In a reviewed checkout: `cd contracts && npm ci && npx hardhat test` — this also proves the page
   below embeds exactly the compiled contract.
2. From the repository root: `python3 -m http.server 8000 --bind 127.0.0.1`, then open
   `http://127.0.0.1:8000/tools/deploy-atomic-swap.html` in the browser with MetaMask (MetaMask does
   not inject into `file://` pages). The page loads nothing from the network.
3. Rehearse: switch MetaMask to BNB Smart Chain Testnet (97), enter three test BEP-20 addresses
   (the treasury and the fee stay fixed), **Connect wallet**, **Deploy**.
4. Mainnet: switch MetaMask to BNB Smart Chain (56). The page shows the network and the five fixed
   arguments (the three tokens, the treasury and the fee, 25); **Deploy**, check that MetaMask shows a
   contract deployment with no value, confirm. The page shows the new address and reads `USDT()`,
   `USDC()`, `WANET()`, `TREASURY()` and `FEE_BPS()` back from it; all five must match.
5. Verify on BscScan (below), then publish the address.

With a key in `contracts/.env` (`DEPLOYER_PRIVATE_KEY_BSC` / `_BSC_TESTNET`, see `deploy.env.example`),
`npm run deploy:atomicswap:bsc-testnet` and `npm run deploy:atomicswap:bsc` do the same;
`npx hardhat run scripts/deploy-atomic-swap.js` is a local dry run. On testnet the script takes an
optional `ATOMIC_SWAP_TREASURY` (default: the company revenue treasury); on mainnet treasury and fee are fixed.
A new deployment pays A Network's company revenue treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`
(`TREASURY` in the script and the page); version 2 above keeps its immutable treasury, whose key holder
sweeps the fees on to the company revenue treasury.
After changing the contract, `npm run build:deploy-pages` refreshes the page's bytecode.

## Verify on BscScan

- **Hardhat** (needs `BSCSCAN_API_KEY`, an Etherscan API V2 key, in `contracts/.env`; works for a
  page deployment too):
  `npx hardhat verify --network bsc <address> 0x55d398326f99059fF775485246999027B3197955 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d 0x791055A7d52AA392eaE8De04250497f33807E46A 0x9C7C1058fdc9b710f688ECb7562924D9AE771417 25`
- **By hand**: Verify and Publish → Solidity (Single file), compiler `v0.8.20+commit.a1b79de6`,
  license MIT, optimization **Yes, 200 runs**, EVM version **paris** (Hardhat's setting, not the
  compiler default), source `contracts/src/AnetAtomicSwap.sol` (self-contained), constructor
  arguments ABI-encoded: the five arguments as the deploy page shows them under "ABI-encoded, for
  BscScan verification" (or Solidity (Standard-Json-Input) with `input` from
  `contracts/artifacts/build-info/*.json`).
- Then check Read Contract: `USDT`, `USDC`, `WANET` are the three addresses above, `TREASURY`
  `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, `FEE_BPS` 25, `MAX_FEE_BPS` 100, `MIN_TIMELOCK` 3600,
  `MAX_TIMELOCK` 2592000. If verification fails, do not use the contract.

## Risks

- **Layer 1 timing.** Layer 1 expiry is a block height against a timestamp here. The time bound is the
  deadline the seller signs (`T` − 12 h), which the single producer applies as policy, not as a consensus
  rule: a producer that ignored it could accept a claim the seller can no longer match here before `T`.
- **Preimage size.** AIP-5 accepts only 32-byte preimages, hashed with sha256 exactly as here (rule R2);
  otherwise a buyer could claim on Layer 1 with a preimage this contract cannot take, and refund here.
- **Free option.** Until the Layer 1 expiry the buyer may choose not to complete; the seller's ANET is
  locked meanwhile. Keep Layer 1 windows short.
- **Tokens.** USDC on BNB Chain is an upgradeable proxy and BSC-USD has an owner; if an issuer
  blocks transfers, claims and refunds revert until it stops, and a later transfer fee would leave
  the last lock in that token short. An issuer blocking only the treasury delays `sweepFees`, never a
  claim or a refund. wANET's owner is renounced.
- **No recovery.** Tokens sent to the contract other than through `lock` stay there forever
  (`sweepFees` pays only the accounted fees).
- **Finality.** The pages, the API and the keeper read BNB Chain at the `latest` block, with no extra
  confirmation depth, and the buyer reveals `S` only for a Layer 1 lock sealed by the single producer. A
  BNB Chain reorganisation that dropped a buyer's lock after the seller's Layer 1 lock would leave the
  seller exposed; BNB Chain's fast finality makes that unlikely, and the seller accepts long after the
  lock was mined, but reading at a finalized block is not implemented.
