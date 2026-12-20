# A Network White Paper: Version 6.2 Changelog

**Published:** 20 December 2026 · **Supersedes:** Version 6.1 (19 December 2026, sealed at Layer 1 block 50,121)
**Document:** <https://a-network.net/whitepaper.html> · Markdown source: [WHITEPAPER_v6.2.md](WHITEPAPER_v6.2.md) · PDF: [WHITEPAPER_v6.2.pdf](WHITEPAPER_v6.2.pdf)
**Layer 1 seal:** pending. The SHA-256 digest of the published page is recorded in a `ProtocolUpdate` record after publication and listed in [whitepaper-seal.json](../whitepaper-seal.json). Version 6.1 stays online byte for byte as [whitepaper-v6.1.html](../whitepaper-v6.1.html) (SHA-256 `d36bd8dda134be9fe452818d58612d81b1b6395bcc98c5cf0a446e146d450b02`).

Version 6.2, Retired Bootstrap Seats and Native Burns, describes AIP-8, which the owner approved on 20 December 2026 and which activates at Layer 1 block 66,000 in ANET Core 0.11.0. From that block the two bootstrap seats' network-fee shares go to the owner's signing wallet, block 66,000 retires both seats once, any wallet can burn its own unlocked ANET, and cumulative issuance, burns included, never exceeds 21,000,000 ANET. AIP-8 is not a soft fork: every node, the phone node in the A Network app included, must run ANET Core 0.11.0 before block 66,000. ANET Core 0.11.0 was released on 20 December 2026, and the standby follower, the producer and the Mac follower run it. Until block 66,000, blocks, balances, fees and vesting rules stay as they are, and AIP-2 (block 48,000), AIP-3 (53,000), AIP-4 (58,000), and AIP-5 and AIP-7 (60,000) keep their heights.

## A. Structure

- No section is added, removed or renumbered: Sections 1 to 34 keep their numbers and every anchor is kept, so links into the paper keep working. New anchors: `#issuance-cap` (Section 9, Burns and the issuance cap), `#aip8` (Section 28, AIP-8: retired bootstrap seats and native burns), `#burns` (Section 30, Burn records from block 66,000) and `#legacy-holders` (Section 30, What AIP-8 can and cannot burn).
- Header: Version 6.2 (supersedes 6.1), published 20 December 2026. Contents: Section 33 is "Version 6.2 Changelog".
- At a glance: new rows Retired bootstrap seats, Native burns and Upgrade to ANET Core 0.11.0; the Network fee row adds the native burn from block 66,000. The Scheduled label also covers ANET Core 0.11.0.
- Section 1: "What Version 6.2 establishes" opens with the retired seats, native burns and the cap, the mandatory upgrade and what AIP-8 cannot burn; "What does not change" names the activation heights and the two seats as the only balances that change.
- The changelog inside the paper lists the changes of Version 6.2 only. The Version 6.1 changelog stays in [CHANGELOG_v6.1.md](CHANGELOG_v6.1.md) and in the archived page.
- Archive: Version 6.1 is added as `whitepaper-v6.1.html`, the exact bytes sealed at block 50,121 (SHA-256 `d36bd8dd…0b02`, as in `whitepaper-seal.json`).
- New roadmap rows: A Network app 1.0.143 (build 216) with the ANET Core 0.11.0 phone node, Built, not live; and the burn of the legacy-era ANET of the owner's signing wallet, Planned. Section 21 states which public follower runs which version.
- The four Version 6.0 charts are used unchanged.

## B. Retired bootstrap seats (AIP-8 R1, R2 and R6; Sections 1, 5, 13, 28, 34)

- The two bootstrap seats compiled into the validator set (AIP-3) are legacy addresses: no signature recovers to them, so their coins can never be spent, and from block 58,000 (AIP-4) no wallet migration can empty them. Until 21 organic validators exist they earn a share of every network fee.
- R1: from block 66,000 each seat's fee share is paid to the owner's signing wallet `ANET467DB4EEB1513402D5ACA10A3177FD669CAA`, the wallet of the info@a-network.net account; a part paid with coins still vesting keeps its unlock dates. The seats stay in the validator list (`miners`) and keep their sealed session counts.
- R2: block 66,000 starts with one `SeatRetired` record per seat, which every node rebuilds from its own state and requires attribute for attribute; no other block may contain one.
  - `ANETE53B24FD164529753D5B2CEA1251D616C923`, the legacy address of the owner's own key, is burned whole, its 1,000 ANTS still vesting included.
  - `ANET0F4BD255A4B665F4E702DA3508AB2C0FCA44`, the legacy address of another member's key, which the owner holds no authorization to burn, is moved whole to that member's signing wallet `ANET6944C13C29BAD50748B19D83E7B79CB06CC1`; coins still vesting, if any, keep their unlock dates.
  - After block 50,162 the seats held 26,000 ANTS (1,000 still vesting) and 27,000 ANTS. The amounts retired are what they hold after block 65,999. ANET sent to a retired seat afterwards can never be spent.
  - Each record spends only what the seat held after block 65,999, as every follower replays it, so an activation credit still pending for a seat when block 66,000 is sealed stays in the seat and the block always seals. A code review before the release found that such a credit would otherwise have made the producer refuse block 66,000; 0.11.0 fixes it.
- R6, a producer policy: from block 66,000 the producer credits no new activation to a retired seat. Its key cannot sign, so the coins would strand; the seat's row in the mining ledger stays pending and nothing is minted for it. Followers do not check this policy.
- Ownership evidence: the re-sweep memos `migration:resweep:<legacy address>` at blocks 4,768 (`ANET0F4B…CA44` to `ANET6944…6CC1`) and 4,770 (`ANETE53B…C923` to `ANET467D…9CAA`), the NFT Identity claim signed by `ANET6944…6CC1` and sealed at block 44,702, and the operator's derivation of both seats from the recovery phrases stored for the two accounts (20 December 2026). No phrase or key is published.
- Section 28: the rule that no AIP may change the cap, the issuance schedule or existing balances now names AIP-8's one-time retirement of the two seats as the one exception the owner approved, and so does the principle of continuity in Section 2 (upgrades keep balances). The validator seats table adds a Bootstrap seats row, and Section 5 adds block 66,000 to the heights at which followers check more.

## C. Native burns and the issuance cap (AIP-8 R3 and R5; Sections 8, 9, 17, 19, 20, 25, 28)

- From block 66,000 any wallet can burn its own unlocked ANET with a signed `native_burn` request (`POST /native/burn`, payload `{"route": "native_burn", "wallet", "amount_ants", "network_fee_ants": 25000}`) that pays the 25,000 ANTS network fee. It is sealed as `AnetBurned` with its `NetworkFee` record. Coins still vesting cannot be burned, a burn is permanent, and a burn is never an export, so no wANET (BNB Chain) is released for it. Before block 66,000 the route answers "AIP-8 (native burns) is not active yet".
- The cap applies to cumulative issuance, the outstanding supply plus everything ever burned, which no burn lowers. From block 66,000 every follower rejects a block that would raise it above 21,000,000 ANET; a producer running ANET Core 0.11.0 applies the same limit to activation at every height. So a burn never makes room for new issuance.
- The emission schedule, the halving, eligibility at 1,000 sessions, the Genesis Unlock, vesting and the one-way bridge do not change.
- Related updates: the supply categories (remaining unissued is the maximum minus cumulative issuance; burned includes native burns and the burned seat), what followers check on activation (Section 8), the locked-coin table (a native burn is refused for coins still vesting), what a wallet with no sessions can do, and the list of signed actions that pay the network fee.

## D. Supply reports (Sections 9, 13, 30, 34)

- `GET /supply` adds `issued_ants` (cumulative issuance), `burned_by_kind`, `burn_records`, `seat_moved_ants` and `remaining_basis`; existing fields are unchanged and `reconciles` still checks issued minus burned against outstanding. From ANET Core 0.11.0 the producer serves it too, from a follower ledger over its own blocks.
- `GET /burns?limit=&offset=` on every node lists every sealed burn record, newest first (exports, activation clawbacks, native burns, the burned seat), and the moved seat, which is listed but not counted as burned; its total equals `burned_ants`.
- The explorer, AnetScan, shows a supply and burns section and the burn and seat-retirement records in its block and wallet views. The Tokenomics page lists the burn records.
- Block 66,000 rehearsed on the state after block 50,162: `burned_ants` 0 → 0.00026 ANET, `seat_moved_ants` 0 → 0.00027 ANET, outstanding 258.85770678 → 258.85744678 ANET, locked 6.96749963 → 6.96748963 ANET; cumulative issuance (258.85770678 ANET) and the remaining unissued supply (20,999,741.14229322 ANET) unchanged; `reconciles` true. The real amounts are larger by the fee shares the seats earn until block 65,999.

## E. What AIP-8 cannot burn, and the owner's plan (Sections 1, 25, 28, 30, 31, 32)

- AIP-8 burns only what the owner's own key controls. The 251.89021715 ANET of legacy-era issuance stays in the fixed history and keeps counting against the cap; a burn needs the signature of the wallet that holds the coins, so the coins of it held under keys the owner does not hold cannot be burned by the protocol.
- A new table in Section 30 shows who held the legacy-era coins at block 50,134: `ANETB7D2…C508` 137.27231652 ANET in its wallet and 103.58788776 ANET in the ANET–wANET (L1) pool, whose liquidity units it holds in full (about 240.86 ANET, 93.0% of the outstanding supply); the 10 ANET operator reserve of the ANET–USDC bootstrap pool, whose liquidity units belong to `ANET8933…0AC0`; 1.00000000 ANET backing wANET (L1), 0.76012103 of it held as wANET (L1) by the owner's signing wallet; the owner's signing wallet 0.01960231 ANET; `ANETCCDA…640B` 0.00985056 ANET; the two seats; `ANET6944…6CC1` and the fee reserve. The owner's key controls less than 1 ANET of these coins.
- The 102.30797006 ANET credited to the seat `ANETE53B…C923` before the checkpoint went at the checkpoint to the owner's signing wallet, which at block 44,541 swapped 102.20568208 ANET into the ANET–wANET (L1) pool for 0.76011337 wANET (L1); those coins are pool reserves today. The owner holds no key for `ANETB7D2…C508`, `ANET8933…0AC0` or `ANETCCDA…640B`; of all the holders in the table, the owner holds only the key of `ANET467D…9CAA`, whose legacy address is the seat `ANETE53B…C923`.
- Owner commitment (Planned, not done): after block 66,000 the owner will unwrap the 0.76012103 wANET (L1) held by `ANET467D…9CAA`, which releases the escrowed native ANET one for one and issues nothing, and will burn that wallet's legacy-era ANET (0.01960231 ANET at block 50,134 plus the ANET the unwrap releases) with signed native burns. Each burn is sealed as an `AnetBurned` record, pays the network fee and appears in `GET /burns` and on AnetScan. It is a commitment of the owner, not a rule of AIP-8 (Sections 1, 28, 30 and 32).
- Section 31 adds the risks Holder concentration and Burns.
- Section 25: unwrapping wANET (L1) releases the escrowed native ANET one for one, issues nothing and is not a bridge; any wallet may unwrap from block 60,000 (AIP-7). It is unrelated to the one-way bridge with BNB Chain.

## F. Mandatory upgrade (Sections 3, 5, 13, 28, 31, 32)

- AIP-8 is not a soft fork. Every node must run ANET Core 0.11.0 before block 66,000. A node on 0.10.x follows the chain to block 65,999, rejects block 66,000 and stops there, still serving the chain it verified, until it is upgraded.
- ANET Core 0.11.0 was released on 20 December 2026 (tag `v0.11.0`, commit `f2a8962`; the GitHub release, published at 01:41 UTC, has `SHA256SUMS`, a software bill of materials and SLSA build provenance). That day the standby follower moved to it at about 01:41 UTC and the producer at about 01:50 UTC; block 50,180, the first block of the 0.11.0 producer, was accepted by every follower. The Mac follower runs 0.11.0; the Windows follower and every other node must upgrade before block 66,000.
- The phone node needs A Network app 1.0.143 (build 216), which is built with the ANET Core 0.11.0 phone node. Its store submission is pending, so the roadmap lists it as Built, not live.
- Block 66,000 is expected around early February 2027, at about 14 to 16 blocks an hour; the block height, not the date, is what counts.
- Section 13 adds the 0.11.0 release with its date and status (Live on the producer; AIP-8 scheduled for block 66,000), and Section 3 notes that phones need app 1.0.143; the roadmap adds AIP-8 as Scheduled and the app as Built, not live; the risk of upgrades names AIP-8 and the nodes already upgraded.

## G. Corrections of record

1. Versions 6.0 and 6.1 described the legacy-era bridge credits (block positions 169, 1,809, 1,813 and 1,816) as credits for purchases. Of their 241.89019714 ANET, 241.87930965 ANET was credited one for one for wANET (BNB Chain) deposited to the old AnetSwap bridge, after its 1% fee, 0.01084749 ANET was bought with 11 USDC and 0.00004 ANET is fees; they include 102.30797006 ANET credited to a founder-operated validator wallet. This is the wording the Tokenomics page already uses (Sections 9, 18, 19, 25 and 30).
2. Version 6.1 said that one account's legacy-address funds still had to be migrated before block 58,000. A census of every funded Layer 1 address at block 50,133 found that the only legacy addresses holding coins are the two bootstrap seats, which AIP-8 retires at block 66,000 (Sections 15 and 32).

## H. What did not change

The 21,000,000 ANET (L1) maximum native supply; zero native premine and zero native founder allocation; issuance only through mining activation; the emission and halving schedule; six-hour sessions; the 1,000-session rule; the Genesis Unlock; the vesting schedule; the 25,000 ANTS network fee; the one-way bridge; the separation of ANET from wANET; the fixed wANET supply; the activation heights 48,000, 53,000, 58,000 and 60,000; the badge prices; the voting rules; every existing balance except the two bootstrap seats retired at block 66,000. No supply is created by bridging, by fees or by unwrapping, and burns make no room for new issuance.

## I. Sources of the new facts

| Fact | Value | Source |
|---|---|---|
| AIP-8 approval and height | Approved by the owner on 20 December 2026; block 66,000 | anet-chain `docs/aips/aip-8.md` (status), `FREEZE.md` row of 20 December 2026, `ACTIVATIONS` in `src/burn.rs` (ANET Core 0.11.0) |
| Payout wallet and seat dispositions | `ANET467DB4EEB1513402D5ACA10A3177FD669CAA`; `ANETE53B…C923` burned; `ANET0F4B…CA44` moved to `ANET6944C13C29BAD50748B19D83E7B79CB06CC1` | `PAYOUTS` and `RETIREMENTS` in `src/burn.rs`; AIP-8 §2.1 and §2.7 |
| Seat balances | 26,000 ANTS (1,000 still vesting: 500 unlock on 9 December 2027, 500 on 8 March 2028) and 27,000 ANTS after block 50,162 | AIP-8 §1.1; follower `GET /accounts/<address>` |
| Ownership evidence | Re-sweeps at blocks 4,768 and 4,770; signature sealed at block 44,702; the operator's derivations of 20 December 2026 | AIP-8 §1.2; the blocks at `explorer.a-network.net/blocks/height/<height>` |
| Native burn route, records and errors | `POST /native/burn`, `native_burn`, `AnetBurned`, `SeatRetired` | AIP-8 §2.2 to §2.4; anet-chain `docs/API.md` |
| Supply reports | `GET /supply` fields, `GET /burns` | anet-chain `docs/API.md`, "Supply and burn reports (0.11.0)"; AIP-8 §2.6 |
| Block 66,000 rehearsal | Burned 26,000 ANTS, moved 27,000 ANTS, issuance and `remaining_ants` unchanged | AIP-8 §5 and §6 (`burn::tests::rehearse_aip8_on_downloaded_history`, full replay of 50,170 blocks) |
| Release | Tag `v0.11.0` (commit `f2a8962`), GitHub release published 20 December 2026, 01:41 UTC, with `SHA256SUMS`, SBOM and SLSA provenance | anet-chain releases; `FREEZE.md` row "Release 0.11.0" of 20 December 2026 |
| Deployment | Standby about 01:41 UTC and producer about 01:50 UTC on 20 December 2026; block 50,180, the first block of the 0.11.0 producer, accepted by every follower; Mac follower on 0.11.0, Windows follower on 0.10.0 | anet-chain `FREEZE.md` row "Deployed 0.11.0" of 20 December 2026 |
| R6 and the block 66,000 review fix | No new activation credit to a retired seat from block 66,000; a credit pending for a seat when block 66,000 is sealed stays in the seat and the block seals | AIP-8 §2.5 (R2, R6) and §9; anet-chain commit `ea09fbd`, test `the_aip8_block_seals_with_a_web2_credit_pending_for_a_seat` |
| Burn records on the Tokenomics page | Listed from `GET /burns` | Website commit `cb22ace` (`assets/js/tokenomics.js`, `tokenomics/index.html`) |
| App with the 0.11.0 phone node | A Network app 1.0.143 (build 216); store submission pending | anet-mobile-app commit `924e4f9`: `my_app/pubspec.yaml` 1.0.143+216, `my_app/codemagic.yaml` `ANET_NODE_VERSION` v0.11.0 |
| Compatibility | A 0.10.x node stops at block 65,999 | AIP-8 §3; devnet `scripts/devnet/aip8-test.sh`, 90 of 90 checks, with the deployed 0.10.0 binary as the old follower |
| Block rate | About 14 to 16 blocks an hour (blocks 47,865 to 50,162) | AIP-8 §4 |
| Holders of the legacy-era issuance | Figures at block 50,134 | A follower's `GET /supply`, `GET /accounts/<address>`, `/dex/pools` and `/tokens/anrc20/WANET`, reproduced to the ANTS by a replay of every block (internal accounting audit of 20 December 2026) |
| Keys held by the owner; the owner's plan | No key for `ANETB7D2…C508`, `ANET8933…0AC0` or `ANETCCDA…640B`; unwrap and burn after block 66,000 | Owner's statement and decision of 20 December 2026 |
| Swap of the founder-linked credit | 102.20568208 ANET into the ANET–wANET (L1) pool for 0.76011337 wANET (L1) | Block 44,541 |
| Census of funded addresses | The only legacy addresses that hold coins are the two bootstrap seats | Every address in every block up to block 50,133, checked with `GET /accounts/<address>`; the re-sweep memos at blocks 4,768 to 4,770 name the legacy addresses |
| Unwrap from any wallet | From block 60,000 | anet-chain `docs/aips/aip-7.md` R2 |

Figures at a block are fixed in the paper. Live figures are on <https://a-network.net/tokenomics/> and <https://a-network.net/reserves.html>.
