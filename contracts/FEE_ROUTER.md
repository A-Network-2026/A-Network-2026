# AnetFeeRouter — deployment record

`src/AnetFeeRouter.sol` takes the DEX interface fee atomically: in one transaction it sends
`feeNumerator / 100,000` of a swap's input to the treasury and swaps the rest on the public PancakeSwap V2
router, paying the output straight to the user. A swap that reverts takes no fee. There is no owner, no
admin, no pause and no setter; the router, treasury and fee are immutable, and the permissionless
`sweep(token)` can only pay stray balances to the treasury. Design notes: `docs/WEBSITE_NOTES.md`
(fee engine); tests: `test/AnetFeeRouter.test.cjs`.

Reviewed internally only (19 December 2026); not yet audited by an independent auditor. It is in the
scope of [`AUDIT_PACKAGE_v6.1.md`](AUDIT_PACKAGE_v6.1.md).

## BNB Smart Chain (56) — in use

| Item | Value |
|---|---|
| Address | [`0x3eb86b47c570773f55476432ac8fdf9ec9cc9774`](https://bscscan.com/address/0x3eb86b47c570773f55476432ac8fdf9ec9cc9774#code) |
| Deployed | 19 December 2026, block 140,321,303 |
| Transaction | [`0xd96648baad3c772556f815b54825479f00357276db04bdbc66ec0ed7af89f553`](https://bscscan.com/tx/0xd96648baad3c772556f815b54825479f00357276db04bdbc66ec0ed7af89f553) |
| Deployer | EVM Reserve Treasury `0x9C7C1058fdc9b710f688ECb7562924D9AE771417`, with `tools/deploy-fee-router.html` in MetaMask |
| `router_` | `0x10ED43C718714eb63d5aA57B78B54704E256024E` (PancakeSwap V2 router) |
| `treasury_` | `0x9C7C1058fdc9b710f688ECb7562924D9AE771417` (EVM Reserve Treasury) |
| `feeNumerator_` | `875` over `FEE_DENOMINATOR` 100,000 = 0.875 % of the input (cap `MAX_FEE_NUMERATOR` 3,000 = 3 %) |
| `WETH()` | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` (WBNB, read from the router at deployment) |
| Compiler | solc `v0.8.20+commit.a1b79de6`, optimizer on, 200 runs, EVM `paris`, single file, MIT |
| Source | Verified on BscScan |
| Runtime code | 5,522 bytes, `keccak256` `0x8eeb66da625b063f8ab470aa17fe3541264c5743c3c40f7e24dcb5bec2ba8e0a`; byte-identical to the compiled artifact once the immutables are masked (metadata hash included) |

`router()`, `WETH()`, `treasury()` and `feeNumerator()` read back as above (checked again on 20 December
2026). The constructor arguments, ABI-encoded, are shown by the deploy page for BscScan verification;
with Hardhat: `npx hardhat verify --network bsc 0x3eb86b47c570773f55476432ac8fdf9ec9cc9774
0x10ED43C718714eb63d5aA57B78B54704E256024E 0x9C7C1058fdc9b710f688ECb7562924D9AE771417 875`.

## Website

- `FEE_ROUTER[56]` in `assets/js/dex-onchain.js` is this address. The page reads `feeNumerator()` and
  `treasury()` from it and uses it only if both equal its own figures (875 and the treasury above, pinned for
  this router in `ROUTER_TREASURY`). A check
  that gets no answer is retried with back-off (3 attempts), and every swap checks again first; while the
  router cannot be verified, BNB Chain swaps are blocked with a message. The page never falls back to a
  separate fee transfer on a network that has a published router.
- The treasury above is immutable; its key holder sweeps the fees to A Network's company revenue treasury
  `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`. A new router deployed with `tools/deploy-fee-router.html` or
  `scripts/deploy-fee-router.js` pays that treasury directly: set `FEE_ROUTER[56]` to it (a router without a
  `ROUTER_TREASURY` entry must pay that treasury).
- Total cost of a BNB Chain swap: the 0.875 % fee, plus PancakeSwap V2's 0.25 % LP fee per hop (about
  1.123 % in all for one hop, about 1.370 % token to token via WBNB), plus price impact and BNB gas.

## Ethereum

No router is deployed (`FEE_ROUTER[1]` is empty): the fee there is a separate transfer, sent only after the
swap has been simulated, before the swap (see `docs/WEBSITE_NOTES.md`).
