> Published copy of `anet-chain/docs/AMENDMENT_v4.9_NETWORK_FEE_AND_NFT_IDENTITY.md` at node release 0.4.0 (commit `2fad4e2`), included with whitepaper v4.9 because the node repository is not public yet.

# Protocol amendment v4.9 — fixed network fee and native NFT Identity records

Node release: **0.4.0** · Chain: `anet-private-mainnet-1` · Activation: block height
**`44,650`** (`src/fee.rs`, `AMENDMENTS`). Blocks below that height are validated with
the earlier rules, so the whole history stays valid.

Approved by the owner on 2026-12-02 as a logged feature-freeze exception (`FREEZE.md`). Supply,
issuance, the halving schedule, the 1,000-session threshold, vesting, the one-way bridge and all
balances are unchanged.

## 1. Fixed network fee

| Item | Rule |
|---|---|
| Amount | exactly **25,000 ANTS (0.00025 ANET)** per operation, integer ANTS |
| Native transfers (`POST /transactions`) | the signed `fee_ants` must equal 25,000 (was: at least 1,000) |
| Signed actions on fee routes | the signed `auth.payload` must contain `"network_fee_ants": 25000`; before activation the key must be absent |
| Fee routes | `dex_wrap`, `dex_unwrap`, `dex_create_pool`, `dex_add_liquidity`, `dex_remove_liquidity`, `dex_swap`, `bridge_burn`, `portal_lock`, `anrc20_create`, `anrc20_mint`, `anrc20_transfer`, `ant_register`, `ant_transfer`, `ant_set_resolver`, `ant_set_primary`, `ant_list`, `ant_cancel`, `ant_buy`, `ant_bid`, `ant_settle` |
| Exempt (no fee) | mining sessions and session activation, authentication and wallet connection, read-only requests, app telemetry, wallet migration, validator heartbeats and TPoW proofs, NFT Identity issuance and badge updates, system-generated protocol events, rejected or failed operations |
| Payer | the wallet that signed the operation |
| Record | one `NetworkFee` event per paid action: `payer`, `route`, `nonce`, `action_hash`, `fee_ants` |
| Distribution | `total_fees_ants` = transfer fees + `NetworkFee` amounts; split equally over `block.miners`, remainder to the existing fee reserve (unchanged mechanism, no new treasury) |
| Bridge exports | the legacy 1,000 ANTS validator fee is replaced by the network fee (never both) |
| AMM fees | DEX liquidity-provider fees (`fee_bps`) are separate and unchanged |

Charging is atomic: the producer debits the fee under the state lock before the operation runs and
restores it if the operation fails, so a rejected operation pays nothing. The fee must be covered
by the payer's spendable balance (balance minus queued transfers). The fee stays inside Layer 1, so
the swap-out vesting check is computed exactly as before, on the swap-out amount only.

Every node enforces, for every block at or above the activation height:

- every signed transfer pays exactly 25,000 ANTS;
- every `NetworkFee` record is 25,000 ANTS, names a valid payer and a fee route, and no action is
  charged twice;
- every sealed ANRC-20 or `.ant` operation was signed with `network_fee_ants = 25000` and has a
  matching `NetworkFee` record (same signer, route and nonce), so its fee cannot be bypassed;
- `total_fees_ants` counts the records, and native supply is conserved (a fee moves ANET, never
  creates it).

Below the activation height a `NetworkFee` record is rejected.

Wallets read `GET /network/fee` (`active`, `fixed_fee_ants`, `activation_height`,
`next_block_height`, `fee_routes`) and show the fee before signing. The SDK (`sdk/typescript` 0.3.0)
does this automatically. A 404 means the node predates 0.4.0, so the legacy rules apply.

## 2. Native NFT Identity records

| Item | Rule |
|---|---|
| Event | `NftIdentity`: `identity_id`, `owner`, `metadata_hash`, `artwork_hash`, `standard` = `anet-nft-identity-v1`, `auth` (the owner's claim) |
| Identity id | `ANID-` + first 20 uppercase hex characters of `sha256("anet-nft-identity-v1|" + OWNER)`, so one id per wallet |
| Owner claim | `action-v1` signature, action type `nft_identity_claim`, payload exactly `{route, identity_id, owner, metadata_hash, artwork_hash}` signed by `owner` |
| Issuance | The A Network backend queues a claim in `nft_identity_issuance` (status `ready`) only after verifying the one-time 20 PI service payment. The producer seals queued claims on its Web2 sync, which is the same trust boundary as session activation. |
| Properties | non-transferable (no transfer operation exists), one per wallet, moves no ANET, pays no network fee |
| Reads | `GET /identity/nft/id/:identity_id`, `GET /identity/nft/owner/:wallet` on the producer and on every follower (served from the follower's own verified records) |

Every node re-verifies each record: the claim signature on this chain, the exact payload, the id
derivation and uniqueness (one record per wallet and per id). Records below the activation height
are rejected. Metadata and artwork are published off-chain by the backend and bound by their hashes.
The producer pages through the whole queue, and a claim it cannot accept is reported as `rejected`
by `GET /identity/nft/id/:identity_id`, so the backend moves that payment to support review instead
of leaving it waiting.

## 3. Compatibility and upgrade

- Historical blocks are unchanged and still valid. The whole production history was replayed under
  0.4.0 before release (`sync::tests::verify_downloaded_history`).
- A 0.3.x follower rejects the first block containing a `NetworkFee` record, because its
  `total_fees_ants` check does not count action fees. Every follower must run **0.4.0 before the
  activation height**. The producer and the hosted followers are upgraded together.
- Clients: ANET Wallet extension 1.2.0, the A Network app 1.0.128 (193), the website DEX and `.ant`
  pages, and SDK 0.3.0 include the fee when `/network/fee` reports `active`. Older clients receive a
  clear rejection after activation and must update.
