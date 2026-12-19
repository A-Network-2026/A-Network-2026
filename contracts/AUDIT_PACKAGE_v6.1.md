# A Network v6.1 — Audit Package: P2P atomic swap and DEX fee router

**This is a package prepared FOR an independent external audit. No external audit has taken place yet.**
So far the code has had an **internal review only** (19 December 2026); its findings and their fixes are
listed in §9. Nothing in this document is an audit opinion.

Prepared 20 December 2026. Separate from [`AUDIT_PACKAGE.md`](AUDIT_PACKAGE.md) (AnetBridgeVault and
AnetSwap, frozen at `15a1920`), which this package does not change. Report vulnerabilities as described
in [`SECURITY.md`](../SECURITY.md).

---

## 1. Scope

| # | Component | What it does | Audit scope |
|---|---|---|---|
| 1 | `AnetAtomicSwap` v2 (Solidity) | BNB Chain side of the P2P swap: a hashed-timelock contract for USDT, USDC and wANET with a 0.25 % fee paid by the buyer on top | **In scope (primary)** |
| 2 | `AnetFeeRouter` (Solidity) | The DEX interface fee (0.875 %) taken atomically with a PancakeSwap V2 swap | **In scope (primary)** |
| 3 | P2P keeper (Node.js) | Moves trade states from what both chains show; claims, refunds and sweeps fees on BNB Chain; refunds expired Layer 1 locks | **In scope** |
| 4 | P2P API routes (Node.js, Fastify) | Offers, quotes, trade registration, the seller's Layer 1 lock registration | **In scope** |
| 5 | Website P2P flow (browser JS) | Buyer: secret, quote checks, lock, claim. Seller: offer, accept (Layer 1 lock), collect | **In scope** |
| 6 | Website DEX flow (browser JS) | Quotes, fee router verification, atomic swaps through `AnetFeeRouter` | **In scope** |
| 7 | Layer 1 AIP-5 rules (Rust) | `htlc_lock`, `htlc_claim`, `htlc_refund`, escrow, deadline policy, the `/htlc` RPC | **In scope** (AIP-5 code paths only) |

Out of scope: the other contracts in `contracts/src` (bridge vault, AnetSwap, portals, governor, wANET),
AnetAtomicSwap v1 (`0xe3a4…d3e5`, superseded and never used), the mobile app, the bridge relayer, the rest
of the backend and the website, Layer 1 consensus outside AIP-5, third-party contracts (PancakeSwap,
USDT, USDC) and infrastructure (Render, GitHub Pages, RPC providers).

### 1.1 Pinned commits

| Repository | Commit | Notes |
|---|---|---|
| A-Network-2026 (`github.com/A-Network-2026/A-Network-2026`) | `8671aa30d72ef90e024cbd4ed91c70a974347ac6` | Branch `local-p2p-hardening`, committed locally on 20 December 2026; to be pushed to `main` (fast-forward keeps the hashes). The next commit only adds this package and documentation. Contract sources are unchanged since `5c53b403bfd14e2db23bbce0537542f9b3344fb7` (AnetAtomicSwap v2) and `59d81806f919bebf19f3b22ca93243a7981e7054` (AnetFeeRouter). |
| rmp-site (`github.com/A-Network-2026/rmp-site`) | `616dc7f3512181f61476d88c672ca81495acd843` | Branch `local-p2p-hardening`, committed locally on 20 December 2026; to be merged and deployed. |
| anet-chain (`github.com/A-Network-2026/anet-chain`) | `4f2663041f2fed89a468e119755f56f6b0dca40d` | Tag `v0.10.1` (ANET Core 0.10.1, the release the Layer 1 producer runs). |

Any later commit is out of scope unless re-scoped in writing.

### 1.2 Files (sha256 of each file at the pinned commit: `git show <commit>:<path> | shasum -a 256`)

**A-Network-2026 @ `8671aa30`**

| File | Lines | SHA-256 | Role |
|---|---:|---|---|
| `contracts/src/AnetAtomicSwap.sol` | 347 | `7beadf0efa544c744c31a7362eca55c087793399c4e70254a4726af1c8ef984a` | In scope (contract 1) |
| `contracts/src/AnetFeeRouter.sol` | 310 | `8fcddbb9852902751f21894157b8a5c7813e123e1a72523ef279b9c598a44d20` | In scope (contract 2) |
| `assets/js/dex-p2p.js` | 869 | `fb13dee1f743ca1a2adb929f8cb755e1a71c2515964385ac2888c734713dbddc` | In scope (website P2P) |
| `assets/js/dex-onchain.js` | 1870 | `97b9068f727a40c8cbf948d7a6156f8a4b24c879e2ab5da3869f328adfb32b21` | In scope (website DEX, fee engine) |
| `dex.html` | 1203 | `c81e04171391d2ba4979915fa358f9fed0454d44274c360c297c9f787d16b756` | In scope (the page; (i) tips state the costs) |
| `tools/deploy-atomic-swap.html` | 301 | `7571133c5efa98d5a48d587193f0111bb494ac79ee3c1f52ee4c93c9c4d9a86a` | In scope (deploy page used for contract 1) |
| `tools/deploy-fee-router.html` | 241 | `da225da93642535ee5c5b74d1d7317ad83c2070e5a6a4e8134b4bc524086b5b0` | In scope (deploy page used for contract 2) |
| `assets/js/dex.js` | 4831 | `95c0a7e926ff70b4363f569af6404404da4759d05e2d66df8cb2865ab385b505` | Supporting: `anetSignAction`, `apiFetch`, `ensureAnetSigner` used by the P2P flow |
| `assets/js/anet-rpc.js` | 259 | `af1f6f4835a2d0723976dc22eb7ad60d45747d77e5b9b497af3cac9e543b1d76` | Supporting: read-only RPC failover used by both flows |
| `contracts/hardhat.config.cjs` | 106 | `3029d24414c003f13a439d1f09dafab45f2cfc19e30d24c36ea8d54a7b606187` | Build configuration |
| `contracts/package.json` | 49 | `f24f8a264a4fef535aa2378121d57c1f9e6ac7a17d46abc0f28b55ec50b2bb75` | Build configuration |
| `contracts/package-lock.json` | 8383 | `e247b9e8d4181357f2f78f99336779a8d80f9c45562496a25cdf90a43a23852d` | Build configuration (Hardhat 2.30.0) |
| `contracts/test/AnetAtomicSwap.test.cjs` | 593 | `fc708c18bb3decacb37161ccc4ce66132e24ec32d1472e0295b6c0acb2d4912d` | Tests (reference) |
| `contracts/test/AnetFeeRouter.test.cjs` | 307 | `1e56564785c3c5bc5e8291e0c7e6e2bc425de7b61a7866436c75d74d664ce909` | Tests (reference) |
| `contracts/src/MockAtomicSwapTokens.sol` | 116 | `a0f9d4260b3e820063af9a6bd77c5016f1b2df5ff2b167f002ca88acf028386f` | Test-only mocks, never deployed |
| `contracts/src/MockV2Router.sol` | 204 | `7faf1c866dafa46d8170c286fa2adcfcacb9663e6491ba22aa23755c2cc43e39` | Test-only mock, never deployed |
| `tests/frontend/dex-p2p.test.mjs` | 295 | `188a8a9a92be96ec02a2f9e2b7b2fdd7adb88277119d479a6033168ecc38a3e6` | Tests (reference) |
| `tests/frontend/dex-onchain.test.mjs` | 357 | `6757aa30fb56f0a20268cad0ed3bb5218232f4bf051e37bc6dd02dc868278e6a` | Tests (reference) |
| `tests/frontend/harness.mjs` | 194 | `9a18c578baf50c21bdb9c36c0ffb13ae077c106701d93b6449b2c0ac06e2b89c` | Test harness (reference) |

**rmp-site @ `616dc7f3`**

| File | Lines | SHA-256 | Role |
|---|---:|---|---|
| `backend/routes/p2p.js` | 518 | `d01d57b6909a0b42cf94caab031e2e38fe11b59aff18ce1a9413b0d05e32f398` | In scope (P2P API) |
| `backend/services/p2pKeeper.js` | 259 | `6d6cebcaa8ae095ac08ce4d79b9a47c1aee6c4fe8e00499f6d0e97fb8f48ab17` | In scope (keeper) |
| `backend/services/p2pChains.js` | 157 | `17a9a4cbac58264e5f86313a545f2565c26ae15cea9894b7e7a01fd509eb0233` | In scope (Layer 1 and BNB Chain clients, keeper key) |
| `backend/routes/anetAuth.js` | 1156 | `942c10e0cf056c96422cc9ba2933bf42e5be8911c94793f31c42db43a5181971` | Supporting: `requireAnetAuth` (bearer sessions) |
| `backend/utils/accountWallet.js` | 580 | `767c27404b5ecc95d213c3c1f910cb4334140b87bdbf0ead1d9f2676d6de0f28` | Supporting: an account's Layer 1 wallet |
| `backend/server.js` | 403 | `41e3289727d9466fc55c637f168633398d4b7d244638085a62b49aad01e052a4` | Supporting: mounts `/p2p`, starts the keeper |
| `backend/.env.example` | 159 | `a0b452803b83820c937d80dccac010c1f3f7480c0c5af7993bd2956a52a6bab5` | Configuration: `P2P_SWAP_CONTRACT`, `P2P_KEEPER_KEY`, `BSC_RPC_URL`, `P2P_L1_URL` |
| `backend/routes/p2p.test.js` | 518 | `794d83824da68ac71380365564286460be66f5c6583c744b30b5aaf6302e0e55` | Tests (reference) |

**anet-chain @ `4f266304` (v0.10.1)**

| File | Lines | SHA-256 | Role |
|---|---:|---|---|
| `src/htlc.rs` | 1080 | `8bd5b5d957cb3946e30717e1a5be79c5105e4dc14e0fc342ac77daff04d864b1` | In scope: AIP-5 rules, records, deadline policy, lists |
| `src/state.rs` | 7713 | `8584a8a5373b6a7c1eae30622b4e26092f3fc588c16670704fb54393dd6eeb31` | In scope: `htlc_lock`, `htlc_claim`, `htlc_refund`, `htlc_settle`, `lock_view` only |
| `src/rpc.rs` | 10359 | `9af284065466e2f56d1ac4e664cf3e008dbcb79682fa873d73ff014acb588061` | In scope: `POST /htlc/lock`, `/htlc/claim`, `/htlc/refund`, `GET /htlc`, `GET /htlc/:id` only |
| `src/fee.rs` | 387 | `ca2eeaa857b337470c24d9be92d6ac29c55f3cd15409310f10ba59b3d3cc6ca0` | Supporting: the 25,000-ANTS network fee of `htlc_lock` |
| `src/vesting.rs` | 2055 | `e81bf85ef856fa2982fcea749c69949af0174e50f3f82a5b316758821309d3a6` | Supporting: AIP-2 unlock times through the escrow |
| `docs/aips/aip-5.md` | 225 | `297cd581422bcbca5589a08b0373f7eea0a800699a0d1c51168486542174f95f` | Specification |

Further reading: [`ATOMIC_SWAP.md`](ATOMIC_SWAP.md) (flow, timing and confirmations as implemented,
keeper, risks), [`FEE_ROUTER.md`](FEE_ROUTER.md) (deployment record), `docs/WEBSITE_NOTES.md` (fee engine).

---

## 2. Build and compiler settings

| Setting | Value | Source |
|---|---|---|
| Compiler | solc `0.8.20+commit.a1b79de6` | `hardhat.config.cjs` `solidity.version` |
| Optimizer | enabled, 200 runs | `hardhat.config.cjs` `solidity.settings.optimizer` |
| EVM version | `paris` | Not set in `hardhat.config.cjs`; Hardhat 2.30.0 sets `paris` for solc ≥ 0.8.20 when none is given (`hardhat/internal/core/config/config-resolution.js`, `resolveCompiler`). Confirmed in the build-info input of both contracts (`"evmVersion": "paris"`) and by `npx hardhat compile` ("evm target: paris"). |
| viaIR | off | default |
| Libraries / imports | none: each contract is one self-contained file (vendored minimal SafeERC20 and ReentrancyGuard) | sources |
| License | MIT | SPDX headers |

```bash
git clone https://github.com/A-Network-2026/A-Network-2026.git && cd A-Network-2026
git checkout 8671aa30d72ef90e024cbd4ed91c70a974347ac6
cd contracts && npm ci && npx hardhat compile
```

---

## 3. Deployments (BNB Smart Chain, chain id 56)

| | AnetAtomicSwap v2 | AnetFeeRouter |
|---|---|---|
| Address | [`0x674b4843193178e9b449aebdddd86b43eab763a5`](https://bscscan.com/address/0x674b4843193178e9b449aebdddd86b43eab763a5#code) | [`0x3eb86b47c570773f55476432ac8fdf9ec9cc9774`](https://bscscan.com/address/0x3eb86b47c570773f55476432ac8fdf9ec9cc9774#code) |
| Transaction | `0x0e2806785cd9120b331a2b1f1d0466c38e6b9499ae73aa9b2947f5c1ef8ad197` | `0xd96648baad3c772556f815b54825479f00357276db04bdbc66ec0ed7af89f553` |
| Block | 140,319,987 (19 December 2026) | 140,321,303 (19 December 2026) |
| Deployer | EVM Reserve Treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` (MetaMask, `tools/deploy-atomic-swap.html`) | EVM Reserve Treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` (MetaMask, `tools/deploy-fee-router.html`) |
| Constructor arguments | `usdt_` `0x55d398326f99059fF775485246999027B3197955`, `usdc_` `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d`, `wanet_` `0x791055A7d52AA392eaE8De04250497f33807E46A`, `treasury_` `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, `feeBps_` `25` | `router_` `0x10ED43C718714eb63d5aA57B78B54704E256024E` (PancakeSwap V2), `treasury_` `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, `feeNumerator_` `875`; `WETH()` = WBNB `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| Runtime code | 5,493 bytes, keccak256 `0xb2e3406e58676b485ce2adc07991a8a2cfd392424fc5ae65ca8bd0f276cc91cf` | 5,522 bytes, keccak256 `0x8eeb66da625b063f8ab470aa17fe3541264c5743c3c40f7e24dcb5bec2ba8e0a` |
| Verification | BscScan verified. `eth_getCode` equals the artifact compiled at the pinned commit once the immutable slots are masked (metadata hash included), checked 20 December 2026 | Same |
| State on 20 December 2026 | `nonce()` 0: no lock yet. Trading opens at Layer 1 block 60,000 | in use by the website (`FEE_ROUTER[56]`) |

Related addresses: the A Network keeper's gas account `0x6e4429608626ed21d84bf968e530e235a379a780`
(published in `GET https://api.a-network.net/p2p/offers` as `trading.keeper`; about 0.003 BNB); AnetAtomicSwap
v1 `0xe3a4898d6a0e92e9f3c1017ed8874e565340d3e5` (block 140,305,941, never used, out of scope).

---

## 4. System overview

```
 Buyer's browser                      P2P API (rmp-site)                 Seller's browser + ANET Wallet
 ───────────────                      ──────────────────                 ──────────────────────────────
 secret S, H = sha256(S)
 POST /p2p/quote  ───────────────────▶ offer, price, ref, min_timelock
 checks quote vs public offer,
 pinned contract/tokens, payment()
 BNB Chain: approve, lock(T = now+72h) ─▶ AnetAtomicSwap (amount + 0.25 %)
 POST /p2p/trades ───────────────────▶ registers if lock matches,
                                       60 h ≤ T − now ≤ 73 h, ≥ minimum     getLock from chain (token, T)
                                                                           sign htlc_lock(H, 72 blocks,
                                                                             deadline T − 12 h); re-read
                                                                             trade; POST /htlc/lock (Layer 1)
                                     POST /p2p/trades/:id/l1-lock ◀──────── (revives a cancelled trade
                                                                             while T − now ≥ 12 h)
 Layer 1: claim (reveals S) only for the sealed lock paying the saved wallet and amount
                                       keeper (60 s): Layer 1 claim → claim(id, S) on BNB Chain → seller paid
 refund(id) from T if the seller never locks (amount + fee back)          collect from Layer 1's S if the API lags
```

API trade states: `paid` → `locked` → `claimed` → `done`; `paid` → `cancelled` → `refunded`; `locked` →
`cancelled` (Layer 1 lock refunded); `paid`/`cancelled` → `claimed` (Layer 1 claim seen); `cancelled` →
`locked` (late seller lock with ≥ 12 h left). States are bookkeeping: every transfer is on-chain.

DEX: the page quotes PancakeSwap V2, verifies `AnetFeeRouter.feeNumerator()` (875) and `treasury()`, and
sends one transaction to the router (fee to the treasury, the rest swapped to the user). If the router
cannot be verified (3 attempts with back-off, again before every swap), BNB Chain swaps are blocked;
the two-step "fee transfer, then swap" flow remains only on Ethereum, which has no router.

---

## 5. Trust assumptions

1. **Single Layer 1 producer.** ANET Core has one block producer; followers re-run the AIP-5 consensus
   rules (R1–R6) on every sealed block, but the producer orders and includes operations and can delay or
   censor a claim, a lock or a refund.
2. **The deadline is producer policy, not consensus.** The producer refuses a claim at or after the
   deadline the seller signed (`htlc::check_deadline`); followers never read a clock. The seller's 12-hour
   margin before `T` relies on an honest producer.
3. **The P2P API** (rmp-site) keeps offers and trade references and is the keeper's database. It never
   holds funds or user keys. The website checks every fund-relevant field itself (§6.3), but relies on the
   API for availability, the offer list, trade status, the buyer wallet and amount of the seller's Layer 1
   lock, and identity (ANET Auth sessions, the account's Layer 1 wallet).
4. **The keeper** is trusted for liveness only: its calls are permissionless and can pay only a lock's
   recipient, its sender or the treasury. Its key is `P2P_KEEPER_KEY` or HKDF-SHA256 of the server secret.
   If it is down, traders settle from the website.
5. **RPC providers.** The website reads BNB Chain through A Network's relay and public nodes and Layer 1
   through `explorer.a-network.net`; the API and keeper use `BSC_RPC_URL` and `P2P_L1_URL`. Reads are at
   `latest`.
6. **Token issuers and PancakeSwap.** USDC on BNB Chain is an upgradeable proxy and BSC-USD has an owner;
   either can freeze transfers. AnetFeeRouter trusts the PancakeSwap V2 router it was deployed with.
7. **Website delivery and wallets.** The pinned constants (contract, tokens, fee, router, treasury) are as
   trustworthy as the code a-network.net serves. Users sign with MetaMask (BNB Chain) and the ANET Wallet
   extension (Layer 1).

---

## 6. Invariants

### 6.1 AnetAtomicSwap

- **Balance.** For each allowed token `t`:
  `t.balanceOf(contract) = Σ over open locks in t of (amount + feeOf(amount)) + feesAccrued[t]`
  (plus any tokens sent to it directly, which nobody can withdraw), unless the token misbehaves.
- **Fee.** `feeOf(a) = a × 25 / 10,000` rounded down: exactly 25 bps (0.25 %), 0 below 400 base units.
  `lock` pulls exactly `a + feeOf(a)` (balance-difference check; fee-on-transfer refused); `claim` pays the
  recipient exactly `a` and adds `feeOf(a)` to `feesAccrued`; `refund` pays the sender `a + feeOf(a)`;
  `sweepFees(t)` pays `TREASURY` exactly `feesAccrued[t]` and zeroes it. `FEE_BPS ≤ MAX_FEE_BPS` (100).
- **States.** None → Open → Claimed or Refunded, both final, set before the transfer. `claim` only while
  `now < timelock` with `sha256(preimage) == hashlock`; `refund` only from `timelock` on.
- **No privileged surface.** No owner, admin, pause, upgrade, setter or rescue; tokens, treasury and fee are
  immutable; nothing is payable.

### 6.2 AnetFeeRouter

- **Fee.** On the amount that actually arrived, `fee = received × 875 / 100,000` rounded down (875 per
  100,000 = 0.875 %), `swapAmount = received − fee > 0`; `feeNumerator ≤ MAX_FEE_NUMERATOR` (3,000).
- **Atomicity.** Fee to `treasury` and swap (output straight to `msg.sender`) happen in one transaction; a
  failed swap reverts everything, fee included.
- **No custody.** No balance is kept between transactions; `sweep` pays stray balances to `treasury` only.
  Router, WETH, treasury and fee are immutable; there is no owner.

### 6.3 Off-chain (website, API, keeper) and Layer 1

- The website sends BNB Chain transactions only to the pinned AnetAtomicSwap, its three tokens and the
  verified AnetFeeRouter (plus PancakeSwap on chains without a router).
- A buyer's lock has `T ≤ now + 73 h`; the API registers it only if `now + 60 h ≤ T ≤ now + 73 h`, it
  matches the quote exactly and pays at least 1 USDT, 1 USDC or 0.1 wANET.
- The seller's Layer 1 lock has `deadline = T − 12 h` with `T` read from the chain, is signed only while
  `T − now ≥ 36 h` and is posted only while the trade is still `paid`.
- The buyer reveals `S` only for a sealed Layer 1 lock paying the wallet and amount saved at payment, for
  the saved BNB Chain lock, before its expiry height and at least 10 minutes before its deadline.
- The keeper makes only permissionless calls, claims on BNB Chain only with `S` such that
  `sha256(S) == H`, and visits every live trade on every sweep (locked and claimed first).
- AIP-5: the escrow holds exactly the open locks (R4); a claim is valid only below the expiry height with
  a 32-byte preimage whose sha256 is the hashlock (R2); a refund only from the expiry height (R3).

---

## 7. Threat model

Assets: the buyer's payment (USDT, USDC, wANET) and its fee, the seller's ANET (L1), accrued fees, swap
inputs and outputs on the DEX, the keeper's gas.

| Actor / threat | Mitigation | Where |
|---|---|---|
| Buyer claims on Layer 1 too late for the seller to claim on BNB Chain, then refunds | Deadline `T − 12 h` (producer), keeper claims every 60 s, seller can collect from the page; claim and refund windows never overlap | `htlc.rs`, `p2pKeeper.js`, `dex-p2p.js` |
| Buyer uses a secret the contract cannot take | Layer 1 accepts only 32-byte preimages (R2); the contract takes `bytes32` | `htlc.rs`, contract |
| Seller locks the wrong amount or recipient on Layer 1 | The buyer's page refuses to reveal `S` | `claimable` |
| Seller never locks | The buyer refunds from `T`, fee included | contract |
| Malicious or compromised API: another contract, token, recipient, amount, ref or a long timelock | Pinned contract and tokens, quote checked against the public offer and `payment()`, timelock capped at 73 h | `quoteTimelock` |
| API shows a wrong trade to the buyer at claim time | Checks against the record saved at payment | `claimable` |
| API shows a wrong lock to the seller | Lock, token and timelock read from the chain | `acceptTimelock` |
| Keeper starved by many trades, or late | All live trades every sweep, priorities, minimum trade value, 73 h cap; the seller page collects from Layer 1's `S`; lag warning | `p2pKeeper.js`, `p2p.js`, `dex-p2p.js` |
| Accept and cancel race | Trade re-read right before the Layer 1 lock is posted; late locks revive the trade (≥ 12 h left); the keeper watches cancelled trades on Layer 1 until `T` and pays the seller after a claim | `dex-p2p.js`, `p2p.js`, `p2pKeeper.js` |
| Front-running `claim` / `refund` | Funds can only go to the lock's recipient or sender | contract |
| Re-entrancy, fee-on-transfer tokens, issuer blacklists | `nonReentrant`, balance-difference checks, fees only accrued on claim | contracts |
| Fake or misconfigured fee router, lying RPC | Router used only after `feeNumerator()` and `treasury()` match; blocked otherwise, never a silent two-step fee | `dex-onchain.js` |
| DEX sandwich / price moves | User slippage bound (`minOut`), 20-minute deadline, re-quote before sending | `dex-onchain.js` |
| Layer 1 producer stall or censorship | Trust assumption; the deadline caps late claims; refunds by height | §5 |
| Two backend instances | Lease columns: one BNB Chain transaction per trade per 10 minutes | `p2pKeeper.js` |

---

## 8. Known limitations

1. The 12-hour seller margin depends on the producer applying the deadline (policy, not consensus).
2. No finality depth: BNB Chain is read at `latest`; a reorganisation that dropped a buyer's lock after the
   seller locked on Layer 1 would expose the seller (unlikely with BNB Chain's fast finality, and the
   seller accepts long after the lock is mined). The keeper and the seller's page also act on a Layer 1
   claim while it is still pending on the producer (after checking `sha256(S) == H`).
3. Liveness: if the keeper and the seller are both offline for the 12 hours after a Layer 1 claim, the
   buyer can refund at `T`.
4. The secret lives in the buyer's browser storage and backup file until the claim; if it leaks before the
   seller's lock, the seller could claim the payment without locking. Script injection on the site would
   expose it.
5. The seller's Layer 1 lock uses the API's buyer wallet and ANET amount (the BNB Chain `ref` is not
   compared); a lying API makes that trade fail safe (the buyer's page will not claim; the ANET returns at
   expiry).
6. The accept re-check reads `GET /p2p/trades/mine`, which returns a seller's 50 most recent trades; an
   older trade cannot be accepted from the page (it fails safe).
7. The minimum trade value is fixed in token units (1 USDT, 1 USDC, 0.1 wANET), not in US dollars.
8. A buyer device clock more than about an hour ahead of the server makes the API refuse the lock
   (`lock_too_long`); the payment then refunds from `T`.
9. The claim-lag warning is kept in each server instance's memory and restarts empty.
10. Ethereum has no fee router; the two-step fee flow (simulated swap, fee transfer, swap) remains there.
11. The contracts cannot be upgraded or paused; a fix means a new deployment.

---

## 9. Internal review (19 December 2026) and fixes

The contracts were found sound and are unchanged. Findings in the off-chain code, all fixed:

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Keeper processed only the 200 oldest live trades; only the keeper recorded claims; no timelock cap or minimum trade | rmp-site `36fcf699`: every live trade in pages, locked and claimed first, then by timelock; cancelled trades need no BNB Chain call before `T`; registered `T` ≤ now + 73 h; minimum trade; claim-lag warning. A-Network-2026 `acd17fb1`: the seller collects with `S` read from Layer 1 |
| 2 | Medium | Accept/cancel race: open-only Layer 1 lookup, cancelled trades never re-checked, `/l1-lock` refused them, the page posted regardless | rmp-site `36fcf699`: locks matched by hashlock in any status, cancelled trades watched until `T`, revival by `/l1-lock` and the keeper (≥ 12 h left), claims pay the seller. A-Network-2026 `acd17fb1`: the trade is re-read before the Layer 1 lock is posted |
| 3 | Medium | The website trusted API data (contract, token, recipient, amount, timelock, claim checks) | A-Network-2026 `acd17fb1` |
| 4 | Low | Fee router verified once; on RPC failure swaps fell back to the two-step fee | A-Network-2026 `b44b14c2` |
| 5 | — | Documentation and this package | A-Network-2026 (this commit), rmp-site `616dc7f3` (`.env.example`) |
| 6 | — | Cost transparency on the DEX page | A-Network-2026 `8671aa30` |

---

## 10. Running the tests

| Suite | Command | Result at the pinned commits |
|---|---|---|
| Contracts (Hardhat) | `cd contracts && npm ci && npx hardhat test` (the end-to-end bridge test also needs `cd bridge-relayer && npm ci`) | 162 passing, of which 34 AnetAtomicSwap and 19 AnetFeeRouter |
| Website | from the repository root, after `cd contracts && npm ci && npx hardhat compile`: `node --test tests/frontend/*.test.mjs tests/scripts/*.test.mjs` | 194 passing (`dex-p2p` 12, `dex-onchain` 20) |
| P2P API and keeper | rmp-site: `cd backend && npm ci && node --test routes/p2p.test.js`; everything: `npm test` | 14 passing; full suite 225 passing, 1 skipped |
| Layer 1 (AIP-5) | anet-chain: `cargo test htlc` | not run for this package |

The website and backend tests stub the chains: they check the pages' and the keeper's decisions, not live
networks. The contract tests run on the Hardhat network with mock tokens and a mock V2 router.
