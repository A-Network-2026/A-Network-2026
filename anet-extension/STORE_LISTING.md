# ANET Core Wallet — Chrome Web Store listing

**Live:** 1.11.0, item `iphcabiclimmobjehlknfoommoiokbon`, publisher "A Network LLC" (contact info@a-network.net
verified), published – public (verified 2 January 2027: the public page shows Version 1.11.0, updated 2 January 2027;
1.3.0 was the first, 22 December 2026):
https://chromewebstore.google.com/detail/anet-core-wallet/iphcabiclimmobjehlknfoommoiokbon

**In review: 1.12.0**, submitted on 2 January 2027 (04:10 UTC); 1.11.0 stays live until then. All Networks, the new
home (every enabled network's assets in one list under the total of verified prices; test networks apart, never
counted), Manage assets (search, hide, pin, sort, hide zero balances; pin or turn off networks), balances kept for 90
seconds and read in one request per EVM network, Testnet named on every confirm and approval screen, and Get test tokens
on both test networks. **No permission or host change.** Its store description was updated with it (the "Many networks
in one place" bullet below); the public page shows the 1.9.0 description until Google approves.

**Published: 1.11.0**, submitted on 2 January 2027 (00:01 UTC) with "publish automatically after review", published the
same day. Since 1.10.0: the wallet signs for the public testnet `anet-testnet-1` when a site names it (the website's
P2P Testnet), and KyberSwap swap fees go to the company treasury `0x4F7219FB43289DFB58CEe363DED15CeD19670A91`.
Package identical to A-Network-2026 `52be83c` (76 files); permissions unchanged.

**Published: 1.10.0**, submitted on 28 December 2026 (16:47 UTC), published on 29 December 2026. Since 1.9.0: Phase 2
Stage A security fixes (recovery phrase checked against BIP-39 with an explicit legacy option; readable action
approvals with the exact fee; KyberSwap calldata decoded and checked; warnings for look-alike sites and recipients,
unlimited approvals and approvals to plain wallets) and Stage B features (US dollar values and charts from A Network's
market API, swap amounts in dollars and quote expiry, token approvals with live allowance and revoke, portfolio across
accounts and networks, privacy mode, ANET in open swaps). **Permission change:** one new host,
`https://api.a-network.net/market/*` (prices and history; ANET (L1) is never priced); the host justification names it
("USD prices and charts (asset symbol only)", 997 of 1,000 characters). Package: `anet-core-wallet-1.10.0.zip` (sha256
`5c1624e0…`), built like 1.9.0. Store description unchanged from 1.9.0.

**Published: 1.9.0**, submitted on 26 December 2026 with "publish automatically after review". It carries 1.4.0 to
1.8.0, which were never published: Swap and Buy ANET, the ANET Core Wallet fee, tokens and ANRC-20, Swap on Layer 1
and on 9 EVM networks, 11 EVM networks with their history, the ANET testnet faucet, the menu, accounts and token
logos. Package: `anet-core-wallet-1.9.0.zip` (the contents of `anet-extension/` without `store/`, `README.md` and
this file). Images: `store/` (24-bit PNG, no alpha, 1280×800 screenshots and `promo-440x280`); store icon
`icons/icon-128.png`. Permissions and hosts are the same as in 1.8.0.

**1.8.0 was rejected** on 26 December 2026: violation "Yellow Argon" (Spam and Placement in the Store, "excessive
keywords in the item's description"), for the list of network names. The rule for every listing text since then:
say what the wallet does, and never list networks, tokens, explorers or other brands one after another.

## Store listing

**Name** (from the manifest): ANET Core Wallet

**Short description** (from the manifest, 98 of 132 characters):
Self-custody wallet for A Network Layer 1 and 11 EVM networks. Keys stay encrypted on your device.

**Category:** Tools · **Language:** English

**Homepage:** https://a-network.net/wallet/ · **Support:** https://a-network.net/wallet/support.html

**Full description** (bullets are "•"). Submitted with 1.12.0 on 2 January 2027, except two sentences corrected the same
day that are not in the dashboard yet: test tokens (the "Test networks" bullet) and the A Network app's wallet fee (the
last sentence of "Fees shown before you send"). Paste this text into the dashboard with the next submission.

ANET Core Wallet is A Network's own self-custody wallet for ANET Layer 1 and 11 EVM networks.

• Your keys stay on your device. Create a wallet (a 12-word recovery phrase) or import a recovery phrase or private key. They are encrypted with your password (PBKDF2-SHA256 and AES-256-GCM) and never leave this browser. Auto-lock ends an unlocked session after the time you choose.
• Accounts. Add accounts from your recovery phrase or import other wallets by phrase or private key, name them, and switch in one tap. A site sees only the accounts you connected it with.
• One phrase, standard addresses. Your ANET address is the one the A Network app shows for the same phrase; your EVM address is the standard one (m/44'/60'/0'/0/0) that other wallets show for it, the same on every EVM network.
• Many networks in one place. The wallet opens on All Networks: every network's assets in one list, under the total of verified prices. Pick a network in the header to see it alone, show test networks in Settings (never counted in the total), and manage your assets: search, hide, pin, sort and hide zero balances. See ANET (spendable and locked), each network's coin and its main tokens; send and receive on every network; send ANET to a .ant name; import any token by its contract address, or ANRC-20 tokens on Layer 1 by their symbol.
• Swap in the wallet. On ANET Layer 1 through its native pools; on most EVM networks through the KyberSwap aggregator, and on BNB Smart Chain through A Network's fee router on PancakeSwap V2. On the EVM networks a 0.875 % A Network fee is taken inside the swap and shown before you confirm, with the minimum you will receive. Token approvals are for the exact amount, never unlimited.
• Your full history. Activity shows your past transactions on each network, each linked to that network's block explorer. Only your public address is sent to read it.
• Trade in one place. Swap here, the A Network DEX P2P market for ANET, the DEX and the wANET chart.
• Test networks. Get test tokens claims free test coins and tokens (no value): on the ANET testnet once a year, and on BNB Smart Chain's testnet once a day.
• Clear and familiar. A home screen with Trade, Swap, Send and Receive, your tokens with their logos, a menu with Networks, Settings and support, and a guided setup that hides your recovery phrase until you reveal it and checks three of its words.
• Fees shown before you send. Every send opens a confirm screen with the network, the recipient, the amount, the network fee and the total. On ANET Layer 1, ANET Core Wallet charges a wallet fee of 0.00025 ANET (25,000 ANTS) per send, token send and swap, paid to A Network as a second transfer right after yours, with its own Layer 1 network fee; it is sent only after Layer 1 accepts your transaction. Sends in the A Network app (version 1.0.145 and later) pay the same fee.
• See what you sign. Every connection, signature and transaction opens the wallet's own approval window: the network, the account, the recipient, the amount, token approvals decoded with the token's symbol and decimals, and the network fee. Unlimited token approvals are flagged, and you can set an exact amount. Signatures meant for another chain are refused.
• Built for the A Network DEX, and standard everywhere else. Web apps find the wallet through EIP-6963 (and window.ethereum when no other wallet uses it); ANET apps use window.anet. You decide which sites connect, and can disconnect them at any time.
• Light and dark, short and clear, with the details behind (i) tips.

No analytics, no tracking, no ads. Privacy policy: https://a-network.net/privacy.html (extension details: https://a-network.net/wallet-extension-privacy.html).

## Privacy practices

**Single purpose:**
A self-custody crypto wallet for A Network Layer 1, BNB Smart Chain, Ethereum and other EVM networks: it keeps the
user's encrypted keys, shows balances and history, sends and swaps funds, and signs requests from web apps after the
user approves them.

**Permission justifications:**

| Permission / host | Why it is needed |
|---|---|
| `storage` | Saves the encrypted wallet, the public addresses, the connected websites, the chosen network and settings in the browser; session storage holds the unlocked session (memory only) until auto-lock. |
| `alarms` | Auto-lock: ends the unlocked session at the time the user set, even when no wallet window is open. |
| `https://explorer.a-network.net/*` | The A Network Layer 1 API: ANET balance, .ant names, the next transaction number, the network fee and chain id, and sending the transfers the user approves. |
| `https://bsc-dataseed.binance.org/*`, `https://bsc-rpc.publicnode.com/*`, `https://bsc-dataseed1.defibit.io/*`, `https://bsc-dataseed1.ninicoin.io/*`, `https://1rpc.io/*` | Fixed public BNB Smart Chain RPC endpoints (1rpc.io also serves Ethereum), tried in order: balances, token details, swap quotes, fee and nonce for a transaction, read requests of connected web apps, and sending the transactions the user approves. |
| `https://ethereum-rpc.publicnode.com/*`, `https://eth.drpc.org/*`, `https://eth-mainnet.public.blastapi.io/*`, `https://eth.meowrpc.com/*` | The same for Ethereum. |
| `https://testnet.a-network.net/*` | The ANET testnet's Layer 1 API, used only when the user shows the testnet. |
| `https://rpc.a-network.net/*` | A Network's RPC relay, first for every EVM network: balances, token details, fees, nonces, sending the transactions the user approves, and the account's transaction history (only the public address is sent). The public endpoints above answer when it does not. |
| `https://api.a-network.net/faucet/*` | The A Network testnet faucet: Get test tokens sends 1 test ANET and 1,000 TUSDT (test tokens, no value) to the address the user enters, once a year. |
| `https://api.a-network.net/market/*` | US dollar prices and charts from A Network's market API (since 1.10.0); only an asset symbol is sent, and ANET (L1) is never priced. |
| `https://aggregator-api.kyberswap.com/*` | Swap quotes and the swap transaction from KyberSwap on the networks it serves; the token addresses, the amount and the wallet's public address are sent. |
| Content scripts on `https://*/*` and `http://localhost/*` | Add the wallet interfaces (window.anet, and the EIP-1193 provider announced with EIP-6963) so web apps can ask to connect. A site gets an address only after the user approves; every signature and transaction needs approval in the wallet's window. The scripts do not read or change page content. |

**Remote code:** No. All code is in the package (ethers 6.17.0 is vendored, MIT); no eval, no remote
scripts.

**Data usage** (what leaves the device):

- Financial and payment information: **Yes.** The user's public wallet addresses (to read balances and
  history on A Network Layer 1 and the EVM networks, through A Network's RPC relay first) and the transactions
  the user approves (sent to those networks, where they are public); when the user swaps, the public address,
  tokens and amount go to KyberSwap; the faucets receive the ANET or EVM address the user claims for (the BNB Smart
  Chain testnet faucet, api.a-network.net/p2p-testnet/faucet, from 1.12.0); the price API receives asset symbols only.
  Nothing else.
- Location: **Yes**, declared for transparency: like any web server, explorer.a-network.net sees the IP
  address of each request (the extension privacy policy says so); it is used only to run and secure the
  service.
- Personally identifiable information, health, authentication information, personal communications,
  web history, user activity, website content: **No.** Passwords, private keys and recovery phrases never
  leave the device; the list of connected websites stays in the browser.

Certify: not sold to third parties; not used or transferred for purposes unrelated to the single purpose;
not used to determine creditworthiness or for lending.

**Privacy policy URL:** https://a-network.net/wallet-extension-privacy.html (the extension's own policy;
it links to the main policy). The host-permission justification was shortened to the dashboard's 1,000
characters, and the reviewer instructions below to its 500.

## Distribution

Visibility: Public. Regions: all. Price: free.

## Test instructions for the reviewer

No account or funds are needed. Open the extension, choose **Create**, enter any password (8+ characters)
and continue past the recovery phrase. The wallet opens on All Networks (1.12.0); pick a network in the
header's selector to see it alone; the account button adds, imports, renames and switches accounts. Then open https://a-network.net/dex.html, click **Connect BNB / ETH** → **Connect ANET Core
Wallet** and approve **Connect** in the wallet window (**Connect extension** does the same for Layer 1). Every
signature or transaction request opens the same window (Reject cancels it). Settings → Lock ends the
session; the next request asks for the password.
