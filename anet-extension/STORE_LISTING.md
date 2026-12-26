# ANET Core Wallet — Chrome Web Store listing

**Live:** 1.3.0, item `iphcabiclimmobjehlknfoommoiokbon`, publisher "A Network LLC" (contact info@a-network.net
verified), approved and published on 22 December 2026:
https://chromewebstore.google.com/detail/anet-core-wallet/iphcabiclimmobjehlknfoommoiokbon

**In review: 1.5.0**, submitted on 26 December 2026 with "publish automatically after review" (status Pending
review): the package below, the 1.5.0 description and screenshots, and the host-permission justification without
`api.dexscreener.com`. Package: `anet-core-wallet-1.5.0.zip` (the contents of `anet-extension/` without `store/`,
`README.md` and this file). 1.4.0 was never submitted; 1.5.0 includes its Swap and Buy ANET, adds the new home and
setup, the send confirm screen and the ANET Core Wallet fee, and removes the `api.dexscreener.com` host permission.
Images (`store/`, 24-bit PNG, no alpha): `screenshot-1-home`, `-2-fees`, `-3-setup`, `-4-approval` (1280×800, real
1.5.0 screens: a fresh wallet; the confirm screen with an example amount; Activity from a public Layer 1 account; the
words of the throwaway phrase blurred) and `promo-440x280`. They replace the 1.3.0 screenshots, which showed a US dollar
value the wallet no longer shows. Store icon: `icons/icon-128.png`.

**Next: 1.7.0** (in this repository, with 1.6.0; the Chrome Web Store takes one submission at a time, so it goes in
after 1.5.0 is approved): Import tokens (ERC-20 / BEP-20 and ANRC-20), ANRC-20 Send, Swap on Layer 1, Trade, Activity
links on every network and the ANET testnet. For it, add these items to the full description after "Swap on BNB Smart
Chain":

- Swap on A Network Layer 1. Swap ANET for ANRC-20 tokens through Layer 1's own pools, with every fee shown first.
- Tokens. Import and send ANRC-20 tokens on Layer 1 by their symbol, and any ERC-20 / BEP-20 token on BNB Smart Chain
  and Ethereum by its contract address.
- Activity. Every transaction opens on AnetScan, BscScan or Etherscan.
- Test networks. Show the ANET testnet in Settings to build and test with free test ANET.

**Then: 1.9.0** (in this repository): accounts (add, import, rename, switch, remove; sites see only the accounts
they were connected for) and token logos everywhere. Add to the full description:

- Accounts. Add accounts from your recovery phrase or import other wallets by phrase or private key, name them, and
  switch in one tap. A site sees only the accounts you connected it with.

**Then: 1.8.0** (in this repository): more EVM networks, full history, Swap on them, the testnet faucet and the menu.
Short description (manifest, 129 of 132 characters): "Self-custody wallet for A Network: ANET Layer 1, BNB Smart
Chain, Ethereum, Base and more EVM networks. Keys stay on your device." Add to the full description:

- More networks. Base, Arbitrum, OP Mainnet, Polygon, Linea, Avalanche, zkSync Era, Monad and Sei next to BNB Smart
  Chain and Ethereum, with one address for all, and their test networks when you show them.
- Your full history. Activity shows your past transactions on each network, each linked to its explorer. Only your
  public address is sent to read it.
- Swap on more networks. Ethereum, Arbitrum, OP Mainnet, Polygon, Base, Linea, Avalanche and Monad through KyberSwap,
  with a 0.875 % A Network fee (the same as MetaMask's), shown before you confirm. Token approvals stay exact.
- Test ANET in the wallet. On the ANET testnet, Get test ANET sends 1 test ANET to an address once a year.

New host permissions to justify (the dashboard's host-permission field):

| Host | Why it is needed |
|---|---|
| `https://rpc.a-network.net/*` | A Network's RPC relay, first for every EVM network: balances, token details, fees, nonces, sending the transactions the user approves, and the account's transaction history (only the public address is sent). |
| `https://api.a-network.net/faucet/*` | The A Network testnet faucet: Get test ANET sends 1 test ANET (no value) to the address the user enters, once a year. |
| `https://aggregator-api.kyberswap.com/*` | Swap quotes and the swap transaction from KyberSwap on the networks it serves; the token addresses, the amount and the wallet's public address are sent. |

Data usage for 1.8.0: the public EVM address also goes to A Network's RPC relay (history) and, when the user swaps,
to KyberSwap (as the swap's sender and recipient); the faucet receives the address the user claims for. The privacy
policy (wallet-extension-privacy.html) should say so before 1.8.0 is submitted.

## Store listing

**Name** (from the manifest): ANET Core Wallet

**Short description** (from the manifest, 114 of 132 characters):
Self-custody wallet for A Network: ANET Layer 1, BNB Smart Chain and Ethereum. Keys stay encrypted on your device.

**Category:** Tools · **Language:** English

**Homepage:** https://a-network.net/wallet/ · **Support:** https://a-network.net/wallet/support.html

**Full description** (for the 1.5.0 submission; the live 1.3.0 text is the same without the Swap, Buy ANET
and fee items and with "BNB, ETH and wANET"):

ANET Core Wallet is A Network's own self-custody wallet for ANET Layer 1, BNB Smart Chain and Ethereum.

- Your keys stay on your device. Create a wallet (a 12-word recovery phrase) or import a recovery
  phrase or private key. They are encrypted with your password (PBKDF2-SHA256 and AES-256-GCM) and never
  leave this browser. Auto-lock ends an unlocked session after the time you choose.
- One phrase, standard addresses. Your ANET address is the one the A Network app shows for the same
  phrase; your BNB Smart Chain and Ethereum address is the standard one (m/44'/60'/0'/0/0) that other
  wallets show for it.
- Three networks in one place. Switch between ANET L1, BNB Smart Chain and Ethereum. See ANET (spendable
  and locked), BNB, ETH, wANET, USDT and USDC; send and receive on each network; send ANET to a .ant name.
- Swap on BNB Smart Chain. Swap BNB, wANET, USDT and USDC from the wallet, on PancakeSwap V2, with the price
  read from the chain, a minimum you will receive and a confirm screen before anything is signed. Swaps on
  BNB Smart Chain go through A Network's fee router and include a 0.875 % A Network fee, shown before you
  confirm. Token approvals are for the exact amount, never unlimited.
- Buy ANET. A shortcut on the ANET view opens the A Network DEX P2P market, where miners sell mined ANET for
  USDT, USDC or wANET (BNB Chain) in atomic swaps.
- Clear and familiar. A home screen with Buy, Swap, Send and Receive, your tokens with their official logos and
  your ANET activity, and a guided setup that hides your recovery phrase until you reveal it and checks three of
  its words.
- Fees shown before you send. Every send opens a confirm screen with the network, the recipient, the amount,
  the network fee and the total. On ANET Layer 1, ANET Core Wallet charges a wallet fee of 0.00025 ANET
  (25,000 ANTS) per send, paid to A Network as a second transfer right after yours, with its own Layer 1
  network fee; it is sent only after Layer 1 accepts your transfer. Sends in the A Network app have no wallet
  fee.
- See what you sign. Every connection, signature and transaction opens the wallet's own approval window:
  the network, the account, the recipient, the amount, token approvals decoded with the token's symbol and
  decimals, and the network fee. Unlimited token approvals are flagged, and you can set an exact amount.
  Signatures meant for another chain are refused.
- Built for the A Network DEX, and standard everywhere else. Web apps find the wallet through EIP-6963
  (and window.ethereum when no other wallet uses it); ANET apps use window.anet. You decide which sites
  connect, and can disconnect them at any time.
- Light and dark, short and clear, with the details behind (i) tips.

No analytics, no tracking, no ads. Privacy policy: https://a-network.net/privacy.html
(extension details: https://a-network.net/wallet-extension-privacy.html).

## Privacy practices

**Single purpose:**
A self-custody crypto wallet for A Network Layer 1, BNB Smart Chain and Ethereum: it keeps the user's
encrypted keys, shows balances, sends funds and signs requests from web apps after the user approves them.

**Permission justifications:**

| Permission / host | Why it is needed |
|---|---|
| `storage` | Saves the encrypted wallet, the public addresses, the connected websites, the chosen network and settings in the browser; session storage holds the unlocked session (memory only) until auto-lock. |
| `alarms` | Auto-lock: ends the unlocked session at the time the user set, even when no wallet window is open. |
| `https://explorer.a-network.net/*` | The A Network Layer 1 API: ANET balance, .ant names, the next transaction number, the network fee and chain id, and sending the transfers the user approves. |
| `https://bsc-dataseed.binance.org/*`, `https://bsc-rpc.publicnode.com/*`, `https://bsc-dataseed1.defibit.io/*`, `https://bsc-dataseed1.ninicoin.io/*`, `https://1rpc.io/*` | Fixed public BNB Smart Chain RPC endpoints (1rpc.io also serves Ethereum), tried in order: balances, token details, swap quotes, fee and nonce for a transaction, read requests of connected web apps, and sending the transactions the user approves. |
| `https://ethereum-rpc.publicnode.com/*`, `https://eth.drpc.org/*`, `https://eth-mainnet.public.blastapi.io/*`, `https://eth.meowrpc.com/*` | The same for Ethereum. |
| Content scripts on `https://*/*` and `http://localhost/*` | Add the wallet interfaces (window.anet, and the EIP-1193 provider announced with EIP-6963) so web apps can ask to connect. A site gets an address only after the user approves; every signature and transaction needs approval in the wallet's window. The scripts do not read or change page content. |

**Remote code:** No. All code is in the package (ethers 6.17.0 is vendored, MIT); no eval, no remote
scripts.

**Data usage** (what leaves the device):

- Financial and payment information: **Yes.** The user's public wallet addresses (to read balances on
  A Network Layer 1, BNB Smart Chain and Ethereum) and the transactions the user approves (sent to those
  networks, where they are public). Nothing else.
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
and continue past the recovery phrase. Switch networks in the header (ANET L1 / BNB Smart Chain /
Ethereum). Then open https://a-network.net/dex.html, click **Connect BNB / ETH** → **Connect ANET Core
Wallet** and approve **Connect** in the wallet window (**Connect extension** does the same for Layer 1). Every
signature or transaction request opens the same window (Reject cancels it). Settings → Lock ends the
session; the next request asks for the password.
