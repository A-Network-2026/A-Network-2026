# AnetAtomicSwap — BNB Chain side of the P2P ANET atomic swap

`src/AnetAtomicSwap.sol` is a hashed-timelock contract (HTLC) for exactly three BEP-20 tokens,
fixed at deployment. A buyer pays in it for Layer 1 ANET sold by a wallet with 1,000 sessions; the
Layer 1 side (AIP-5, built separately) locks the ANET to the buyer under the **same sha256
hashlock**. Either both sides settle, or both are refunded. Version 2 charges a fixed **0.25 % fee**,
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

Not yet audited and not part of the `AUDIT_PACKAGE.md` scope (frozen at `15a1920`).

## Flow

1. **Buyer** draws a secret `S` = 32 random bytes from a CSPRNG (never reused) and computes
   `H = sha256(S)`.
2. **Buyer** approves the token for `amount + feeOf(amount)`, then calls
   `lock(token, seller, amount, H, T, ref)` with `T` = now + 48 h; the contract pulls
   `amount + feeOf(amount)`. The lock id is in the `Locked` event (and the return value), which, like
   `getLock`, shows `amount`: what the seller receives.
3. **Seller** reads `getLock(id)` at a *finalized* BNB Chain block and checks: `state == 1` (Open),
   `recipient` = own address, token and amount as agreed, `hashlock == H`, and `T` far enough out
   (next section). Only then does the seller lock the ANET on Layer 1 to the buyer under `H`.
4. **Buyer** checks the Layer 1 lock (amount, recipient, `H`, expiry, final) and claims it,
   revealing `S` — early, never near its expiry.
5. **Keeper** (anyone) takes `S` from the Layer 1 claim and calls `claim(id, S)` here: the seller is
   paid the full `amount`, and the fee is added to `feesAccrued[token]`. The `Claimed(id, preimage)`
   event publishes `S` on BNB Chain as well.
6. If the seller never locks, or anything else stalls: from `T` on, anyone calls `refund(id)` and
   the buyer is paid back `amount + fee`; the seller refunds the Layer 1 lock after its expiry height.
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

## Timeout guidance

**`T` must be at least 36 hours later than the Layer 1 lock's expected expiry.** The buyer can
claim on Layer 1, revealing `S`, until the very last Layer 1 block before expiry; the margin is the
time the keeper then still has to claim here before the buyer could refund. It also absorbs a Layer 1
expiry that comes later than estimated, BNB Chain congestion and keeper downtime.

- With `T` = lock time + 48 h, the seller's Layer 1 lock must be expected to expire within
  `T − 36 h − now`, i.e. at most about 12 h after the buyer's lock, less whatever time the seller
  took. A late seller gets a shorter Layer 1 window, or must not lock at all.
- Layer 1 expiry is a **block height**, and Layer 1 blocks are not a clock: they come only when
  there is work (mainnet seals about 270 a day; AIP-3 records pauses of 7.8 and 10.7 days). Estimate
  the expiry pessimistically, and do not start a swap while the Layer 1 tip is stale. If Layer 1
  stalls past `T`, a dishonest buyer can refund here and still claim the ANET afterwards — see Risks.
- The contract enforces `now + 1 h ≤ T ≤ now + 30 days`; the 36 h rule is for the UI and the seller
  to enforce. Claims are accepted strictly before `T`, refunds from `T` on, so the two never overlap.

## Keeper

A keeper is any process that settles locks; it needs no permission and no trust.

- Watch Layer 1 for AIP-5 claims. For each revealed `S`, compute `sha256(S)`, find the open locks
  here with that hashlock (`Locked` events, then `getLock(id)`: Open and `now < T`) and call
  `claim(id, S)`. The tokens can only go to each lock's recipient; a front-runner only settles it
  sooner. Claim at once: the margin is for emergencies, not for waiting.
- Optionally call `refund(id)` for expired open locks, so buyers are repaid without needing BNB.
- The keeper pays its own BNB gas; the contract pays no reward (the fee goes only to the treasury).
  The seller's app should run one, and A Network can run a public one; anyone may. Any keeper may
  also call `sweepFees(token)` now and then.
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
optional `ATOMIC_SWAP_TREASURY` (default: the treasury above); on mainnet treasury and fee are fixed.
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

- **Layer 1 timing.** Height-based Layer 1 expiry against a timestamp here: if Layer 1 stops sealing
  blocks for longer than the margin, the buyer can refund here at `T` and claim the ANET later. AIP-5
  should also bound its locks by block time (claim only while height *and* time are before expiry).
- **Preimage size.** AIP-5 must accept only 32-byte preimages, hashed with sha256 exactly as here.
  Otherwise a buyer could claim on Layer 1 with a preimage this contract cannot take, and refund here.
- **Free option.** Until the Layer 1 expiry the buyer may choose not to complete; the seller's ANET is
  locked meanwhile. Keep Layer 1 windows short.
- **Tokens.** USDC on BNB Chain is an upgradeable proxy and BSC-USD has an owner; if an issuer
  blocks transfers, claims and refunds revert until it stops, and a later transfer fee would leave
  the last lock in that token short. An issuer blocking only the treasury delays `sweepFees`, never a
  claim or a refund. wANET's owner is renounced.
- **No recovery.** Tokens sent to the contract other than through `lock` stay there forever
  (`sweepFees` pays only the accounted fees).
- **Finality.** Sellers check the lock at a finalized BNB Chain block; buyers check the Layer 1 lock is
  final before revealing `S`.
