# ANET Wallet — browser extension

A non-custodial browser wallet for the **A Network Layer 1** (ANET / ANTS).
It reuses the exact key derivation and signing scheme the L1 verifies
(`assets/js/anet-wallet.js` + the vendored `@noble` crypto), so a wallet created
in the A Network app or this extension (or saved in the website by earlier DEX
versions) is the **same account**. The website itself never asks for a recovery
phrase or private key.

## What it does

- **Create / import** an ANET wallet (seed phrase or private key), encrypted on
  this device with your password (PBKDF2 + AES‑256‑GCM). The key never leaves the
  browser.
- **View balance** — live ANET / ANTS balance (and a USD estimate) from the L1
  explorer API. Once AIP-2 is active (block 48,000) the balance shown is the
  spendable part, with a `Locked: X ANET` line and an (i) note when some ANET is
  still vesting.
- **Send / receive** native ANET (signs locally, broadcasts to `POST /transactions`).
  The recipient may be an ANET address or a `.ant` name: the wallet resolves the name,
  shows the name, resolved address, amount, fee and network for confirmation, re-checks
  the name just before signing, and signs the transfer to the address. Your primary
  `.ant` name is shown on the dashboard and the Receive screen.
- **Network fee** — transfers and approval windows show the fixed network fee
  (`Network fee: 0.00025 ANET (25,000 ANTS)`) once it is active on the L1
  (`GET /network/fee`); before activation the legacy 1,000 ANTS transfer fee applies.
- **Connect to dapps** — injects a standard `window.anet` provider so any website
  can request your address, balance, and signatures, with an approval popup.
- **Sell in MetaMask** — one‑click link to the DEX bridge flow (L1 ANET → wANET
  BEP‑20, 1:1), so your activated L1 coins can be sold on PancakeSwap with
  MetaMask.

> Note: MetaMask cannot hold native ANET (ANET L1 is not EVM). To use MetaMask,
> bridge L1 ANET → wANET first; this extension is the native ANET wallet.

## Install (developer / unpacked)

1. Open `chrome://extensions` (or `edge://extensions`, or Brave equivalent).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this `anet-extension/` folder.
4. Pin **ANET Wallet** and open it to create or import a wallet.

Firefox: use `about:debugging` → **This Firefox** → **Load Temporary Add‑on** and
pick `manifest.json` (MV3 support required).

## For dapp developers

```js
// Detect
if (window.anet) { /* ANET Wallet is installed */ }

// Connect (prompts the user)
const { address } = await window.anet.connect();

// Read
const bal = await window.anet.getBalance();      // { address, ants, anet, assets }
// Once AIP-2 is active (block 48,000), ants/anet are the spendable ANET and
// bal.locked_ants holds the ANTS still vesting (absent before activation).

// Ask the wallet to sign an L1 action (DEX swap, liquidity, etc.). The payload is
// signed exactly as given: on fee routes add "network_fee_ants": 25000 yourself
// once GET /network/fee reports active (and omit it before activation).
// The type is the route name in lowercase snake_case (a-z, 0-9, _; at most 48 characters), as
// the L1 expects it; any other type is refused.
const auth = await window.anet.signAction('dex_swap', { /* payload */ });

// Native transfer (signs + broadcasts, returns the signed tx incl. tx_hash).
// feeAnts is optional: 25000 once the network fee is active, else 1000.
const tx = await window.anet.signTransfer({ to: 'ANET…', amountAnts: 100000000 });
// Optional `nonce` (a whole number, not below the account's next nonce), `payload` (an object that is
// signed with the transfer) and `broadcast: false` (sign only: the signed tx comes back to the page and
// the wallet does not send it). The approval window shows every one of them before the user signs.

window.anet.on('accountsChanged', (accts) => { /* … */ });
```

## Changes in 1.2.4

Security fixes from the December 2026 audit.

- The approval window shows what a transfer request will sign: the recipient, the amount in ANET and
  ANTS, the fee, the **nonce**, the chain, and the **whole payload** as pretty JSON. The button reads
  **Sign & Send**, or **Sign only (not sent)** when the page asked for `broadcast: false`. A nonce the
  page chose that is below the account's next nonce is refused; one ahead of it, or one that cannot be
  checked, is shown as a warning. Malformed values (a recipient that is not an ANET address, an amount
  that is not a positive whole number of ANTS, a nonce that is not a whole number) are refused.
- The signing chain id is pinned to `anet-private-mainnet-1`. If `GET /sync/head` reports another one,
  signing is blocked (before, the window signed whatever chain id the node answered). Send in the
  popup does the same: it asks the node again before it confirms or signs anything, and a node on
  another chain stops it.
- The service worker takes a page's origin from the connection (`port.sender`), not from the message
  the page's side sends, and accepts `GET_PENDING`, `APPROVE` and `REJECT` only from the extension's own
  `approve.html`. Request ids are random UUIDs (`crypto.randomUUID()`).
- `accountsChanged` (when you unlock, create, import or remove a wallet in the popup) goes only to the
  sites you connected. Before, any page that had made a request, even `getAddress()` on a site you
  never connected, was sent your address.
- `signAction` accepts only action types of lowercase letters, digits and underscores (1 to 48
  characters, no `|`). The signed message joins its fields with `|`, so a page could shift them with a
  type that carried one. The service worker, the approval window and the wallet library each refuse
  other types; every route the L1 knows already fits.

## Changes in 1.2.3

- AIP-2 (from Layer 1 block 48,000): part of a wallet's ANET can be locked while it
  vests. The popup shows the spendable ANET as the balance, and Send's **Available**
  and **MAX** use it; when some ANET is locked, a `Locked: X ANET` line appears with
  an (i) note: locked ANET moves only by transfer to a wallet with at least 1,000
  sessions and keeps its unlock dates there, can pay network fees, and the next
  unlock date and amount. `getBalance()` reports the spendable amount as `ants` /
  `anet` and adds `locked_ants`. Before block 48,000 nothing changes.

## Changes in 1.2.2

- Importing a recovery phrase with capital letters or extra spaces no longer opens an
  empty wallet by surprise. The address comes from the phrase exactly as typed, so each
  version opens a different wallet; the extension now shows both addresses and lets you
  choose (OK = the standard lowercase, single-spaced form that the A Network app creates).
  Private keys are never changed.

## Changes in 1.2.1

- Approvals survive a service-worker restart. Chrome stops an idle extension worker
  after about 30 seconds; a request approved after that used to be lost (a signed
  transfer was still broadcast, but the site never got the result). The reply now
  reaches the requesting tab, and only while it is still on the site that asked.
- Proper 16/32/48/128 px icons instead of one 1.2 MB image.
- The popup showed every screen at once (create, import, backup, unlock, dashboard,
  send…): views set `display`, which overrode the `hidden` attribute. Hidden views
  now stay hidden.
- Narrower permissions: no host access to `a-network.net` (it was only linked).
- Privacy policy: https://a-network.net/wallet-extension-privacy.html

## Changes in 1.2.0

- Approval window shows `Network fee: 0.00025 ANET (25,000 ANTS)` for signed actions
  whose payload carries `network_fee_ants`, and the fee of every transfer.
- Transfers default to the fixed 25,000 ANTS fee when `GET /network/fee` reports it
  active, else the legacy 1,000 ANTS (an old node answering 404 counts as inactive).
  The fee stays a signed field; a page may still pass `feeAnts` explicitly. The
  popup's Send screen uses the same rule.
- `signAction` signs the payload exactly as the page passed it (pages add
  `network_fee_ants` on fee routes).
- Action nonces are strictly increasing per wallet (`max(now, last + 1)`, persisted
  in extension storage). Transfers requested without a nonce use the account's
  `next_nonce` from the L1, as the L1 requires sequential transfer nonces.

## Files

| File | Role |
|------|------|
| `manifest.json` | MV3 manifest |
| `popup.html/.js/.css` | Wallet UI (create/import/unlock, balance, send/receive) |
| `background.js` | Service worker: routes dapp requests, opens approval windows |
| `content.js` | Injects the provider, relays page ↔ worker |
| `inpage.js` | `window.anet` provider (page context) |
| `approve.html/.js` | Connect / signature approval window (signing happens here) |
| `lib/anet-wallet.js` | ANET key derivation + signing (shared with the site) |
| `lib/network-fee.js` | Reads `GET /network/fee` and formats the fixed network fee |
| `lib/vesting.js` | Spendable and locked ANET of an account (AIP-2) |
| `vendor/anet-crypto.bundle.js` | Vendored `@noble` secp256k1 / sha256 / ripemd160 |

## Security

- Private keys are encrypted at rest and only decrypted in memory to sign.
- The background service worker never sees the key; signing happens in the popup
  or the approval window, which own the encrypted vault.
- Only the **public address** is mirrored into extension storage so the worker
  can answer read requests.
- Update `lib/anet-wallet.js` / `vendor/` by re‑copying from the website whenever
  they change, so the derivation stays in lockstep with the L1.
