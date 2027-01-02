/**
 * The P2P market in the user's language: one dictionary for the DEX page's P2P tab (assets/js/dex-p2p.js and its tips in
 * dex.html, which load it from here) and the ANET Core Wallet app's P2P screens (p2p.js and popup.html;
 * anet-wallet-app/tool/sync_web.mjs copies it into the app with popup.html's other scripts).
 *  - English (EN) is the source and the fallback. Each other language is lib/p2p-i18n-<code>.js, which calls
 *    AnetP2PI18n.add(code, { key: text }) with EN's keys; the DEX page loads only the chosen one, the app has them all.
 *  - The pages ask for English: text('Buy from {seller}', { seller }). A message that is already English (an error)
 *    is found as it is or by its template, whose {placeholders} it fills. Anything else stays English.
 *  - Never translated: amounts, addresses, hashes, token symbols, ANET (L1), contract names and numbers. In Arabic and
 *    Urdu (right to left) they stay left to right and whole: each is isolated (<bdi dir="ltr">, or U+2066…U+2069).
 *  - Safety messages (SAFE: do or do not approve, the secret file, what a confirmation signs) show the English
 *    original under the translation.
 * Values are template literals only to spare quote escaping: they hold no ${}.
 */
(function (root) {
  'use strict';

  const LANGS = Object.freeze([
    { code: 'en', name: 'English' },
    { code: 'fil', name: 'Filipino' },
    { code: 'hi', name: 'हिन्दी' },
    { code: 'ur', name: 'اردو', dir: 'rtl', sep: '، ' },
    { code: 'bn', name: 'বাংলা' },
    { code: 'id', name: 'Bahasa Indonesia' },
    { code: 'ms', name: 'Bahasa Melayu' },
    { code: 'vi', name: 'Tiếng Việt' },
    { code: 'th', name: 'ไทย' },
    { code: 'zh-Hans', name: '简体中文', sep: '、' },
    { code: 'ko', name: '한국어' },
    { code: 'ja', name: '日本語', sep: '、' },
    { code: 'ar', name: 'العربية', dir: 'rtl', sep: '، ' },
    { code: 'tr', name: 'Türkçe' },
    { code: 'ru', name: 'Русский' },
    { code: 'es', name: 'Español' },
    { code: 'pt', name: 'Português' },
    { code: 'fr', name: 'Français' },
    { code: 'sw', name: 'Kiswahili' },
    { code: 'pcm', name: 'Naijá (Pidgin)' },
  ].map(Object.freeze));
  const KEY = 'anet:p2p:lang'; // the choice: localStorage on the DEX page, the wallet's storage in the app

  const EN = Object.freeze({
    /* ── Both: the market's state ── */
    live: `Live`,
    opensBlock: `Opens at block 60,000`,
    language: `Language`,
    otherLangs: `Other languages`,
    langFailed: `This language could not be loaded. Try again.`,

    /* ── Both: the testnet, to practise on (2 Jan 2027) ── */
    mainnet: `Mainnet`,
    testnet: `Testnet`,
    aboutTestnet: `About the testnet`,
    testnetBanner: `Testnet: practice only, tokens have no value`,
    getTestTokens: `Get test tokens`,
    tipNet1: `Try P2P with test tokens of no value: test ANET (L1) on the A Network testnet, tUSDT and tBNB on BNB Chain testnet. Every step is the same as on mainnet.`,
    tipNet2: `Get test tokens: test ANET (L1) once a year per wallet, tUSDT and a little tBNB for fees once a day.`,
    tipNet3: `Testnet offers, trades and records stay apart from mainnet. Your choice is remembered.`,
    ftSending: `Sending test tokens…`,
    ftSent: `Test tokens sent. They arrive shortly.`,
    ftLimit: `You already got test tokens. Try again tomorrow.`,
    ftDown: `The faucet is not available right now. Try again later.`,
    errUpdateWallet: `Update ANET Core Wallet to use the testnet.`,

    /* ── Both: trades, as each side sees them ── */
    stWaitSeller: `Waiting for seller`,
    stBuyerPaid: `Buyer paid`,
    stReady: `Ready to claim`,
    stWaitBuyer: `Waiting for buyer`,
    stReceived: `Received`,
    stPaying: `Paying you`,
    stCompleted: `Completed`,
    stCancelled: `Cancelled`,
    stRefunded: `Refunded`,
    payoutOther: `This trade pays another address. Do not approve it.`,
    nxClaim: `Claim your ANET (L1)`,
    nxPayBack: `Get your payment back`,
    nxRefundFrom: `Refund from {date}`,
    nxTooLate: `Too late to accept`,
    nxCollect: `Collect your payment`,
    saveSecret: `Save secret`,
    claim: `Claim`,
    refund: `Refund`,
    accept: `Accept`,
    collect: `Collect`,
    buy: `Buy`,
    sell: `Sell`,
    myTrades: `My trades`,
    close: `Close`,
    publish: `Publish`,
    update: `Update`,
    importSecret: `Import secret`,
    lockPayment: `Lock payment`,
    youPay: `You pay`,
    payWith: `Pay with`,
    paidIn: `Paid in`,
    paidTo: `Paid to`,
    p2pFee: `P2P fee`,
    refresh: `Refresh`,
    aboutP2p: `About P2P`,
    aboutTrades: `About your trades`,
    buyFrom: `Buy from {seller}`,
    noOffers: `No open offers yet.`,
    offersDown: `Offers are unavailable right now.`,
    yoursPill: `Yours`,
    noTrades: `No trades yet.`,
    fromWallet: `from {wallet}`,
    toWallet: `to {wallet}`,
    noSpendable: `No spendable ANET (L1) to sell.`,
    checkingOffer: `Checking the offer…`,
    registering: `Registering the trade…`,
    finalizing: `Waiting for BNB Chain to finalize your payment…`,
    publishing: `Publishing…`,
    offerLive: `Your offer is live.`,
    offerClosed: `Your offer is closed.`,
    enterAmount: `Enter the ANET (L1) to sell.`,
    enterPrice: `Enter your price.`,
    secretImported: `Secret imported`,

    /* ── Both: errors ── */
    errL1Down: `Layer 1 is not answering. Try again in a minute.`,
    errRetry: `That did not work. Try again.`,
    errMismatchSignin: `The sign-in did not match. Try again.`,
    errSigninExpired: `The sign-in expired. Try again.`,
    errUnlocked: `Not enough spendable ANET (L1).`,
    errBalance: `Not enough ANET (L1).`,
    errBusy: `P2P is busy. Try again in a minute.`,
    errOtherWallet: `The P2P service signed in another wallet. Nothing was saved.`,
    errNotSecretFile: `This is not a P2P secret file.`,
    errSecretDamaged: `This secret file is damaged.`,
    errTxFailed: `The transaction failed on BNB Chain.`,
    errFeeDiffers: `The swap contract's fee differs from the published 0.25%. Nothing was sent.`,
    errNoLonger: `This trade no longer takes your lock: it was cancelled or too little time is left on the buyer's lock. Nothing was locked.`,
    errNotClaimedYet: `The buyer has not claimed the ANET (L1) yet.`,
    errQuoteField: `The quote's {field} does not match the offer. Nothing was sent.`,
    fSwapContract: `swap contract`,
    fOfferId: `offer id`,
    fAsset: `asset`,
    fAnts: `ants`,
    fToken: `token`,
    fRecipient: `recipient`,
    fAmount: `amount`,
    fBuyerWallet: `buyer wallet`,
    fRef: `ref`,
    errQuoteLong: `The quote asks for a lock longer than 73 hours. Nothing was sent.`,
    errLockMismatchWeb: `The Layer 1 lock does not match the trade this browser paid for.`,
    errLockMismatchApp: `The Layer 1 lock does not match the trade this wallet paid for.`,
    errLockExpired: `The Layer 1 lock has expired; your payment refunds after its timelock.`,
    errLockDeadline: `The Layer 1 lock is too close to its deadline to claim safely; your payment refunds after its timelock.`,
    errBuyerLock: `The buyer's BNB Chain lock is not open or does not match.`,
    errTooLittle: `Too little time is left on the buyer's lock; it refunds to the buyer.`,
    errNodesDisagree: `Layer 1 nodes disagree about this lock. Nothing was sent; try again later.`,

    /* ── DEX page: the tab ── */
    headSub: `ANET (L1) for USDT or wANET.`,
    guide: `Guide`,
    notOpenYet: `Not open yet`,
    newPaused: `New trades paused`,
    opensReview: `Opens after its readiness review`,
    opensBlockReview: `Opens at block 60,000 after review`,
    openingBlock: `Opening at block 60,000`,
    estimated: `Estimated {date}`,
    etaDetail: `{blocks} blocks to go × {minutes} minutes, the average block time of the last {window} blocks.`,
    aboutEta: `About the estimated date`,
    yourWallet: `Your wallet`,
    buyOrSell: `Buy or sell`,
    offers: `Offers`,
    swapSettles: `How the swap settles`,
    refreshOffers: `Refresh offers`,
    loadingOffers: `Loading offers…`,
    loadingP2p: `Loading P2P…`,
    aboutFee: `About the P2P fee`,
    sellTitle: `Sell ANET (L1)`,
    aboutSelling: `About selling`,
    usdPer: `USD per ANET`,
    wanetPer: `wANET per ANET`,
    wanetNow: `wANET now`,
    aboutPrice: `About the reference price`,
    aboutPayoutAccount: `About the payout account`,
    closeMyOffer: `Close my offer`,
    offerSubWeb: `{amount} ANET (L1) · min {min}`,
    range: `{min} to {max}`,
    fromBsc: `From {account} · BNB Chain`,
    connectCore: `Connect ANET Core Wallet`,
    installCore: `Install ANET Core Wallet`,
    aboutCore: `About ANET Core Wallet`,
    or: `or`,
    continueAccount: `Continue with A Network`,
    noWalletYet: `No ANET wallet yet`,
    spendableWeb: `{amount} spendable`,
    connect: `Connect`,
    disconnect: `Disconnect`,
    connectFirst: `Connect your wallet first`,
    connectBnb: `Connect BNB Chain`,
    linkPortal: `Link one in the Member Portal`,
    createWallet: `Create your ANET wallet in the A Network app first.`,
    nothingToSell: `No ANET (L1) to sell yet.`,
    linkPayoutHtml: `Link a payout wallet in the <a href="/portal.html">Member Portal</a>.`,
    yourOfferWeb: `Your offer: {amount} ANET (L1) left`,
    nxKeepFile: `Keep your secret file`,
    nxImportFile: `Import your secret file`,
    nxApproveLock: `Approve the lock in your wallet`,
    tradeBuyWeb: `Buy {amount} ANET (L1)`,
    tradeSellWeb: `Sell {amount} ANET (L1)`,
    errRequest: `Request failed ({status})`,
    errSignatureCore: `ANET Core Wallet’s signature was refused. Try again.`,
    errPayoutAccount: `This BNB Chain account cannot receive payments.`,
    errWalletSession: `Your wallet session ended. Connect ANET Core Wallet again.`,
    errAccountSession: `Your A Network session ended. Continue with A Network again.`,
    errConnectCore: `Connect ANET Core Wallet first.`,
    errInstall: `Install ANET Core Wallet, then reload this page.`,
    approveCore: `Approve in ANET Core Wallet…`,
    errNoWalletShared: `ANET Core Wallet shared no wallet.`,
    errSigninDown: `Wallet sign-in is unavailable right now. Try again later.`,
    approveSignin: `Approve the sign-in in ANET Core Wallet…`,
    errSessionStorage: `This browser blocks session storage for this site.`,
    errSigninNotYet: `Wallet sign-in is not available yet. Continue with A Network instead.`,
    errNotConnected: `ANET Core Wallet did not connect.`,
    errSwitchWallet: `Switch ANET Core Wallet to {wallet}, then try again.`,
    errDexWallet: `Connect ANET Core Wallet as your DEX wallet, then try again.`,
    walletChanged: `ANET Core Wallet changed wallets. Connect again to trade.`,
    errBscWallet: `Connect ANET Core Wallet (or another BNB Chain wallet) to use BNB Chain.`,
    errTxPendingWeb: `BNB Chain has not confirmed the transaction yet. Check your wallet, then refresh.`,
    errBscConnect: `BNB Chain did not connect.`,
    errLoadAccount: `Could not load your P2P account.`,
    errWalletLoad: `Your ANET wallet did not load. Refresh the page and try again.`,
    cfVestingPay: `Part of this ANET (L1) is still vesting (AIP-2). It stays locked in your wallet until its unlock dates, which the seller's Layer 1 lock will show. Pay for it?`,
    notPaid: `Not paid.`,
    errBalanceWeb: `This wallet has {balance}; the payment with its 0.25% fee is {total}.`,
    approveAmount: `Approve {amount} in your wallet…`,
    lockInWallet: `Lock the payment in your wallet…`,
    errLockIdWeb: `The payment is locked, but its id was not found. Refresh this page.`,
    lockedKeepFile: `Payment locked. Keep the secret file.`,
    errNotLocked: `The payment was not locked.`,
    errHaveSpendable: `You have {amount} ANET (L1) spendable.`,
    errConnectBsc: `Connect your BNB Chain account first.`,
    errLinkPayout: `Link a payout wallet first.`,
    errNotPublished: `The offer was not published.`,
    errNotClosed: `The offer was not closed.`,
    feeNotSentWeb: `ANET (L1) locked. The ANET Core Wallet fee was not sent: {error}`,
    errNoSecretWeb: `This browser does not have the secret. Import your secret file.`,
    errVestingAuto: `This lock holds ANET (L1) still vesting ({dates}). Open the trade and press Claim to accept it.`,
    cfVestingClaim: `This ANET (L1) is still vesting and keeps its unlock dates: {dates}. Claim it?`,
    unlockWeb: `{amount} on {date}`,
    claimedWeb: `Claimed {amount} ANET (L1)`,
    lockedForBuyer: `ANET (L1) locked for the buyer`,
    claimedShort: `ANET (L1) claimed`,
    notClaimed: `Not claimed. Try again in a minute if the seller's lock is not sealed yet.`,
    collectedWeb: `Payment collected`,
    refundedWeb: `Payment refunded`,

    /* ── DEX page: the tips in dex.html ── */
    tipP2p1: `Any wallet sells its ANET (L1) at its own price, for USDT or wANET (BNB Chain). USDC is not offered: its BNB Chain contract can be upgraded by its issuer. No mining sessions are needed to sell ANET (L1) you hold.`,
    tipP2p2: `Every trade is an atomic swap, designed so that either both sides are paid or both get their funds back if each acts in time. Nobody holds the funds in between, A Network included; Layer 1's block producer is run by A Network.`,
    tipP2p3: `The seller signs each sale in ANET Core Wallet; the A Network app does not sign trades (White Paper v6.1). Every step is recorded on Layer 1 and BNB Chain.`,
    tipP2p4: `Mined ANET (L1) that is still vesting (AIP-2) can only go to buyers whose wallet has 1,000 sessions, and it keeps its unlock dates. Unlocked ANET (L1) can go to any buyer.`,
    tipP2p5: `The readiness review passed on 30 December 2026, after trades on the public testnet (28 December 2026) and final operational checks: trading opens by itself at Layer 1 block 60,000 (AIP-5). No written legal opinion was obtained; the owner decided on 29 December 2026 not to require one. It has no independent security review. Until then, practise on the P2P Testnet with free test tokens.`,
    tipP2p6: `If new trades are ever paused, trades already started still settle and refund as usual, here or <a href="p2p/recover/">without A Network</a>.`,
    linkFacts: `Facts and risks`,
    linkGuide: `P2P guide`,
    linkWhitePaper: `White Paper, Section 22`,
    tipEtaTitle: `Estimated opening date`,
    tipEta1: `P2P opens by itself at Layer 1 block 60,000, when AIP-5 activates in every node; its readiness review passed on 30 December 2026. The block opens it, not a date.`,
    tipEta2: `The date is an estimate from the chain: the blocks to go times the recent average block time, read again each time this page loads.`,
    tipEta3: `Layer 1 seals a block only when there is work, so the pace changes and the date moves. Pauses of 7.8 and 10.7 days have happened.`,
    tipPriceTitle: `Reference price`,
    tipPrice: `The live price of wANET (BNB Chain) in the PancakeSwap ANET/WBNB pool, for comparison only. wANET is a separate asset: its price is not the price of native ANET (L1), which has no verified market price until trades complete here. Sellers set their own price; each offer shows how far it is from this price. BscScan, PancakeSwap and wallets show wANET (BNB Chain) under its contract symbol, ANET.`,
    tipSwap1: `You lock the payment on BNB Chain for 72 hours under a secret that only this browser knows. Save the secret file it gives you.`,
    tipSwap2: `The seller has 36 hours to lock your ANET (L1) under the same secret's hash.`,
    tipSwap3: `This page claims your ANET (L1) with the secret (keep it open, or come back within about 7 hours of the seller's lock). Claiming publishes the secret.`,
    tipSwap4: `With that secret the seller is paid on BNB Chain, automatically by the keeper or from this page.`,
    tipSwap5: `If the seller does not lock, your payment refunds after 72 hours. If you do not claim, the seller's ANET (L1) returns when the Layer 1 lock expires. A trade pays at least 1 USDT or 0.1 wANET (BNB Chain).`,
    tipFee1: `0.25% of the payment, paid by the buyer on top: the seller receives the full price.`,
    tipFee2: `It is kept only when the trade completes and goes to A Network's EVM Reserve Treasury. A refund returns everything, fee included.`,
    tipFee3: `It is fixed in the AnetAtomicSwap contract: no one can change it. This page checks it on-chain before you approve.`,
    tipFee4: `<strong>Total cost:</strong> the buyer pays the price, the 0.25% fee on top (refunded with the payment on a refund) and BNB gas. The seller pays the 0.00025 ANET Layer 1 network fee for the lock, plus the ANET Core Wallet fee when their spendable ANET (L1) covers it (see Selling ANET (L1)).`,
    tipSellTitle: `Selling ANET (L1)`,
    tipSell1: `Any wallet with ANET (L1) can sell and set a price (White Paper v6.0). You need no wANET; your ANET (L1) is enough.`,
    tipSell2: `With ANET Core Wallet alone, you offer only your spendable (unlocked) ANET (L1), which any buyer can take. With an A Network account, coins still vesting sell only to buyers with 1,000 sessions; unlocked coins sell to anyone.`,
    tipSell3: `Choose how you are paid: USDT, priced in US dollars per ANET (L1), or wANET (BNB Chain), priced in wANET per ANET (L1). Each trade takes at least 1 ANET (L1), or your whole offer when it is smaller. Payment goes straight to the BNB Chain account shown under Paid to.`,
    tipSell4: `You receive your full price: the buyer pays the 0.25% P2P fee on top.`,
    tipSell5: `Publish again to update your offer; Close my offer withdraws it.`,
    tipSell6: `When a buyer locks a payment, accept it here and approve the lock in ANET Core Wallet that holds your wallet. Each lock pays the 0.00025 ANET network fee.`,
    tipSell7: `Before asking you to approve, this page reads the buyer's lock on BNB Chain and checks that it pays your own address. If it pays another address, it asks for nothing and says so: do not approve that trade.`,
    tipSell8: `<strong>ANET Core Wallet fee:</strong> when your spendable (unlocked) ANET (L1) covers the lock and its fees, the lock also pays 0.00025 ANET (25,000 ANTS) to A Network (ANET9FE2DD1124F3A660F5E4F78F17D3BDB42A52). It is a second transfer, so it pays one more 0.00025 ANET network fee: 0.00075 ANET per lock in all. You approve it with the lock, and it is sent only after Layer 1 accepts the lock; it is not returned if the buyer does not claim. A lock of ANET (L1) still vesting pays only the network fee, because vesting ANET cannot go to that address (AIP-2).`,
    tipSell9: `Your ANET (L1) leaves your wallet only to the buyer, and only once their payment is locked for you.`,
    tipConnect1: `Trade with ANET Core Wallet alone: no A Network account and no app. Any wallet can buy, and any wallet with spendable (unlocked) ANET (L1) can sell.`,
    tipConnect2: `To connect, ANET Core Wallet signs a sign-in (“Prove you own this wallet”). It moves no funds and pays no fee. The session stays in this browser tab only and ends when you close it or press Disconnect.`,
    tipConnect3: `Your BNB Chain account connects too: ANET Core Wallet's, or the BNB Chain wallet you chose with Connect BNB / ETH. It receives your payments when you sell and pays when you buy, in USDT or wANET with a little BNB for gas.`,
    tipConnect4: `You approve every lock and payment in your wallet. This page never sees your keys or your 12 words.`,
    tipConnect5: `Not installed? Add ANET Core Wallet from the Chrome Web Store, then reload this page.`,
    tipConnect6: `With an A Network account (Continue with A Network), your account's rules apply: payments go to a BNB Chain wallet linked in the Member Portal, and you can also sell ANET (L1) that is still vesting to wallets with 1,000 sessions.`,
    linkPrivacy: `Wallet Extension Privacy`,
    tipPayout1: `Buyers lock their payment on BNB Chain for this account. It receives your full price when the trade completes.`,
    tipPayout2: `With ANET Core Wallet, it is the BNB Chain account connected in this browser, shown here and never typed. To be paid to another account, switch it in your wallet before you publish.`,
    tipPayout3: `With an A Network account, choose one of the BNB Chain wallets linked in the Member Portal.`,
    tipPayout4: `Before you approve a lock, this page checks on BNB Chain that the buyer's payment goes to this address.`,
    tipTrades1: `<strong>Your secret file (buyers only):</strong> when you pay, this page creates a random secret code for the trade, like a one-time key. Your payment is locked with it, and the seller locks the ANET (L1) with it too.`,
    tipTrades2: `This page uses the code to claim your ANET (L1). That reveals the code on the chain, and the seller is then paid with it. Nobody can take the payment without delivering the ANET (L1).`,
    tipTrades3: `The code stays in this browser. Press <strong>Save secret</strong> to keep a backup file. <strong>Import your secret file</strong> appears only if you open the trade in another browser or phone, or after clearing browser data: load your backup file so this page can claim.`,
    tipTrades4: `If the file is lost, you cannot claim the ANET (L1), but you lose no money: after its 72 hours your payment is refunded (the keeper sends it, or press Refund). Sellers never need a secret file.`,
    tipTrades5: `<strong>Buying:</strong> once your payment is locked, keep the secret file this page saves. When the seller locks your ANET (L1), this page claims it (keep it open, or come back within about 7 hours of the seller's lock). In another browser, use Import secret first.`,
    tipTrades6: `<strong>Selling:</strong> when a buyer pays, press Accept and approve the lock in ANET Core Wallet, while at least 36 hours remain on the buyer's lock. Once the buyer claims, the keeper pays you on BNB Chain, or press Collect.`,
    tipTrades7: `<strong>Refunds:</strong> if the seller never locks, press Refund once the payment's 72 hours have passed. If the buyer never claims, the seller's ANET (L1) can be refunded once the Layer 1 lock expires (free; anyone can send it).`,
    tipTrades8: `Every step is on-chain. If this site is down, you can still claim or refund.`,
    linkRecover: `Recover without A Network`,

    /* ── Wallet app: the P2P screens ── */
    back: `← Back`,
    paused: `Paused`,
    offline: `Offline`,
    l1At: `Layer 1 is at block {height}.`,
    appTip1: `Mined ANET (L1) for USDT or wANET on BNB Chain. Each trade is an atomic swap: both sides complete, or both get their funds back. Sellers set their prices. Not investment advice.`,
    appTip2: `Opens by itself at Layer 1 block 60,000; the readiness review passed on 30 December 2026.`,
    appTip3: `Offers come from api.a-network.net. Every payment and lock is on chain, signed in this wallet after you confirm. Recover (My trades) finishes a trade from the chains alone.`,
    signinLead: `Sign in with this wallet to sell and see your trades.`,
    aboutSignin: `About signing in`,
    signinTip: `The wallet signs a proof that this address is yours for the P2P service (api.a-network.net/p2p). No account, no funds moved. It lasts 12 hours, or until the wallet locks.`,
    signIn: `Sign in`,
    amountAnet: `Amount (ANET)`,
    aboutPayment: `About the payment`,
    appFeeTip1: `The seller's price plus the P2P fee of 0.25 %, locked in the swap contract AnetAtomicSwap (0x674b…63a5) on BNB Chain. The fee is kept only when the trade completes; a refund returns all of it.`,
    appFeeTip2: `Paid from this wallet's BNB Chain address, which also pays the network fee in BNB. The seller has 36 hours to lock the ANET (L1) for you; if not, Refund returns your payment after 72 hours.`,
    review: `Review`,
    aboutPayoutAddress: `About the payout address`,
    appPayoutTip1: `Buyers pay this wallet's own BNB Chain address. It is not typed and cannot be changed here, and the wallet locks ANET (L1) only for a payment to it.`,
    appPayoutTip2: `You sell spendable ANET (L1) only. For each trade you lock the ANET when the buyer has paid; that lock pays the network fee (0.00025 ANET) and is followed by the ANET Core Wallet fee (0.00025 ANET, with its own network fee).`,
    closeOffer: `Close offer`,
    nextStepEach: `Next step for each trade`,
    recover: `Recover`,
    appTradesTip1: `Buyer: Save secret keeps a copy of the secret that claims your ANET (L1). Claim once the seller's lock is on Layer 1. If the seller does not lock, Refund returns your payment after 72 hours.`,
    appTradesTip2: `Seller: Accept locks the ANET (L1) for a buyer who paid you. Collect takes your payment with the secret the buyer's claim published; A Network's keeper usually does it for you.`,
    cancel: `Cancel`,
    confirm: `Confirm`,
    done: `Done`,
    aboutSecret: `About the secret`,
    appSecretTip1: `This wallet keeps the secret, encrypted with your password, and Claim uses it. A copy lets you claim from another device: Import secret in Recover, or on the DEX page.`,
    appSecretTip2: `Keep it private until you have claimed: with it the seller could be paid before locking your ANET (L1).`,
    reveal: `Reveal`,
    noOneWatching: `Make sure no one is watching your screen.`,
    copy: `Copy`,
    aboutRecover: `About Recover`,
    appRecoverTip1: `The trades saved in this wallet. Each step reads the locks from Layer 1 (explorer.a-network.net and its followers) and BNB Chain, and works without the P2P service.`,
    appRecoverTip2: `Claim: your ANET (L1), with your secret. Collect: your payment, with the secret the buyer's claim published. Refund: your payment after its 72 hours, or your ANET (L1) from its lock's expiry block.`,
    secretFile: `Secret file`,
    importBtn: `Import`,
    nxKeepCopy: `Keep a copy of your secret`,
    nxImportRecover: `Import your secret in Recover`,
    nxImport: `Import your secret`,
    nxLockAnet: `Lock the ANET for the buyer`,
    rcNotFound: `Payment not found on BNB Chain`,
    rcNotPaid: `Not paid`,
    rcTooLate: `Too late to collect: the payment refunds to the buyer`,
    rcGetAnetBack: `Get your ANET (L1) back`,
    rcRefundBlock: `Refund from block {block}`,
    rcClaimedWait: `Buyer claimed: waiting for the secret`,
    rcNotLocked: `Not locked`,
    errNoHash: `This trade has no valid hash.`,
    errP2pSignin: `Your P2P sign-in ended. Sign in again.`,
    errSignatureApp: `The sign-in signature was refused. Try again.`,
    errPayoutAddress: `This BNB Chain address cannot receive payments.`,
    errMarketClosed: `The P2P market opens at Layer 1 block 60,000.`,
    errSuspended: `New P2P trades are paused. Started trades still settle.`,
    errServiceDown: `The P2P service is not answering. Started trades can be finished in Recover.`,
    errSigninFirst: `Sign in to the P2P market first.`,
    errRefusedL1: `Refused by Layer 1`,
    errChain: `The node reports chain "{chain}", but this wallet only signs for {expected}. Nothing was signed.`,
    errAccountChanged: `The account changed after you reviewed this. Nothing was signed: go back and review it again.`,
    errWouldFail: `This would fail on BNB Chain: {error}`,
    errNoBnb: `Not enough BNB for the network fee: about {fee} is needed.`,
    errTxPendingApp: `BNB Chain has not confirmed it yet. Check Activity, then open Recover.`,
    errNoSecretApp: `This wallet does not have the secret. Import it in Recover.`,
    errSecretWallet: `The saved secret does not open with this wallet. Import the secret file in Recover.`,
    errWalletLocked: `Wallet is locked. Unlock it and try again.`,
    errSecretTrade: `The saved secret does not open this trade.`,
    notConfirmed: `Not confirmed. Nothing was signed.`,
    errSigninDownApp: `Sign-in is unavailable right now. Try again later.`,
    cSigninTitle: `Sign in to the P2P market`,
    cSigninNote: `Proves this wallet is yours to api.a-network.net. Nothing moves.`,
    rAccount: `Account`,
    rMovesFunds: `Moves funds`,
    vNo: `No`,
    rSession: `Session`,
    v12h: `12 hours`,
    vYours: `yours`,
    signing: `Signing on this device…`,
    perAnet: `{price} per ANET`,
    offerSubApp: `{amount} ANET · min {min}`,
    rangeApp: `{min} to {max} ANET`,
    spendableApp: `Spendable: {amount} ANET`,
    priceWanet: `Price (wANET per ANET)`,
    priceUsd: `Price (USD per ANET)`,
    yourOfferApp: `Your offer: {amount} ANET left`,
    tradeBuyApp: `Buy {amount} ANET`,
    tradeSellApp: `Sell {amount} ANET`,
    errEnterRange: `Enter {min} to {max} ANET.`,
    errNotOpen: `The P2P market is not open yet.`,
    errBalanceApp: `This wallet has {balance} on BNB Chain; the payment with its 0.25% fee is {total}.`,
    cApproveTitle: `Approve {token}`,
    cApproveNote: `Step 1 of 2: lets the swap contract take exactly this payment. The lock follows.`,
    rNetwork: `Network`,
    rAllowance: `Allowance`,
    rSpender: `Spender`,
    rNetworkFee: `Network fee`,
    vFeeMax: `≈ {fee} (max)`,
    approve: `Approve`,
    waitingBsc: `Waiting for BNB Chain…`,
    cLockNote: `Held for the seller until you claim the ANET (L1); if the seller does not lock it, Refund returns it.`,
    cLockNote2: `Step 2 of 2. Held for the seller until you claim the ANET (L1); if the seller does not lock it, Refund returns it.`,
    rYouGet: `You get`,
    rSeller: `Seller`,
    vFromDate: `from {date}`,
    rContract: `Contract`,
    cwVesting: `Part of this ANET (L1) is still vesting (AIP-2): it stays locked in your wallet until its unlock dates, which the seller's lock shows.`,
    errQuoteOld: `This quote is too old. Nothing was sent: review the purchase again.`,
    errLockIdApp: `The payment is locked, but its id was not found. Open Recover.`,
    fnPaidSave: `Payment locked. Save your secret in My trades; Claim once the seller has locked the ANET (L1).`,
    fnNotRegistered: `Payment locked, not registered yet ({error}). The wallet tries again in My trades; otherwise Refund from {date} in Recover.`,
    errSpendableLock: `You have {amount} ANET (L1) spendable; the lock also pays 0.00025 ANET.`,
    cUpdateOffer: `Update offer`,
    cPublishOffer: `Publish offer`,
    cPublishNote: `Buyers see it in Buy. You lock ANET (L1) only for a buyer who has paid.`,
    rYouSell: `You sell`,
    rPrice: `Price`,
    rPerTrade: `Per trade`,
    vFromAnet: `from {amount} ANET`,
    rFees: `Fees`,
    vPerTrade: `per trade`,
    rOffer: `Offer`,
    vAnetLeft: `{amount} ANET left`,
    rTradesStarted: `Trades started`,
    vStillSettle: `still settle`,
    closing: `Closing…`,
    cLockAnetTitle: `Lock ANET for the buyer`,
    cLockAnetNote: `The buyer claims it with the swap secret, which then pays you on BNB Chain. If not claimed, it comes back to you.`,
    rYouLock: `You lock`,
    rBuyer: `Buyer`,
    rClaimBy: `Claim by`,
    vBlock: `block {block}`,
    vFromBlock: `from block {block}`,
    v2Transfers: `2 transfers`,
    rWalletFee: `Wallet fee`,
    rTotal: `Total`,
    lock: `Lock`,
    checkingTrade: `Checking the trade…`,
    sendingL1: `Sending to Layer 1…`,
    nNotRegistered: `Not registered with the P2P service yet ({error}); the wallet tries again in My trades.`,
    fnLocked: `Locked {amount} ANET (L1) for the buyer. Pending until the next block.`,
    errNonce: `your next Layer 1 transaction number could not be read`,
    nFeePaid: `ANET Core Wallet fee: {amount} ANET.`,
    nFeeNotSent: `The ANET Core Wallet fee was not sent ({error}). Your lock is not affected.`,
    errNotLockedYet: `The seller has not locked the ANET (L1) yet.`,
    errNotSealed: `The seller's lock is not sealed on Layer 1 yet. Try again in a minute.`,
    cClaimTitle: `Claim ANET`,
    cClaimNote: `Reveals your secret on Layer 1; with it the seller is paid on BNB Chain.`,
    rFrom: `From`,
    rTo: `To`,
    vNone: `None`,
    cwStillVesting: `Still vesting, it keeps its unlock dates: {dates}.`,
    unlockApp: `{amount} ANET on {date}`,
    fnClaimed: `Claimed {amount} ANET (L1). It arrives with the next block.`,
    errCollected: `This payment was already collected.`,
    errPaymentNotOpen: `The buyer's payment is not open on BNB Chain.`,
    errTooLateCollect: `Too late to collect: the payment refunds to the buyer.`,
    cCollectTitle: `Collect payment`,
    cCollectNote: `Sends the secret the buyer published to the swap contract, which pays the trade's address.`,
    fnCollected: `Payment collected.`,
    errNotOpenBsc: `This payment is not open on BNB Chain: it was claimed or refunded.`,
    errRefundFrom: `Refund from {date}.`,
    cRefundTitle: `Refund payment`,
    cRefundNote: `The swap contract returns the payment with its fee to the address that paid.`,
    rYouGetBack: `You get back`,
    fnRefunded: `Payment refunded.`,
    errL1NotOpen: `This Layer 1 lock is not open.`,
    errL1NotMine: `This Layer 1 lock was not made by this wallet.`,
    errRefundBlock: `Refund from block {block}.`,
    cRefundAnetTitle: `Refund ANET`,
    cRefundAnetNote: `Nobody claimed this lock before its expiry block: Layer 1 returns it to you.`,
    fnRefundSent: `Refund sent. The ANET (L1) returns with the next block.`,
    secretCopied: `Secret copied`,
    noSaved: `No trades saved in this wallet yet.`,
    readingChains: `Reading the chains…`,
    errSecretOther: `This secret is for another wallet. Switch to that account, then import it.`,
    txOn: `{hash} on {explorer}`,
    // The offers list: its filters and each seller's record (2 Jan 2027).
    available: `Available`,
    limit: `Limit`,
    allAssets: `All`,
    sortBy: `Sort by`,
    newest: `Newest`,
    tradesDone: `Trades done: {count}`,
    sessionsCount: `Sessions: {count}`,
    noMatch: `No offers match.`,
  });

  // Shown with the English original under the translation: do or do not approve, the secret file, what a confirmation
  // signs or sends.
  const SAFE = Object.freeze([
    'payoutOther', 'nxApproveLock', 'approveCore', 'approveSignin', 'approveAmount', 'lockInWallet',
    'nxKeepFile', 'nxImportFile', 'nxKeepCopy', 'nxImportRecover', 'nxImport', 'lockedKeepFile', 'fnPaidSave',
    'errNotSecretFile', 'errSecretDamaged', 'errNoSecretWeb', 'errNoSecretApp', 'errSecretWallet', 'errSecretTrade', 'errSecretOther',
    'cfVestingPay', 'cfVestingClaim', 'cwVesting', 'cwStillVesting',
    'cSigninNote', 'cApproveNote', 'cLockNote', 'cLockNote2', 'cPublishNote', 'cLockAnetNote', 'cClaimNote', 'cCollectNote',
    'cRefundNote', 'cRefundAnetNote',
    'tipSwap1', 'tipFee3', 'tipSell6', 'tipSell7', 'tipSell8', 'tipConnect4', 'tipPayout4', 'tipTrades3', 'tipTrades4', 'tipTrades6',
    'appSecretTip2', 'noOneWatching',
  ]);
  const SAFE_SET = new Set(SAFE);
  // Placeholders whose value is itself English to translate: an error in a message, a quote's field, unlock dates.
  const NESTED = Object.freeze({ error: 'message', field: 'exact', dates: 'list' });

  const DICT = Object.create(null);
  const PH = /\{([a-zA-Z][a-zA-Z0-9]*)\}/g;
  const PH_SPLIT = /\{[a-zA-Z][a-zA-Z0-9]*\}/;
  const placeholders = (s) => Array.from(String(s).matchAll(PH), (m) => m[1]).sort();
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

  // English → key, and the templates as patterns for messages that come already filled in (errors): the most literal
  // text first, and only templates with enough of it to be unmistakable.
  const compile = (key) => {
    const en = EN[key];
    const parts = en.split(PH_SPLIT);
    const source = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)');
    return { key, names: Array.from(en.matchAll(PH), (m) => m[1]), re: new RegExp(`^${source}$`), weight: parts.join('').length };
  };
  const BY_EN = new Map();
  const PATTERNS = [];
  for (const [key, en] of Object.entries(EN)) {
    if (!BY_EN.has(en)) BY_EN.set(en, key);
    if (!placeholders(en).length || en.includes('<')) continue;
    const pattern = compile(key);
    if (pattern.weight >= 10) PATTERNS.push(pattern);
  }
  PATTERNS.sort((a, b) => b.weight - a.weight);
  const LIST_ITEMS = ['unlockApp', 'unlockWeb'].map(compile); // the app's "… ANET on …" first

  /** The catalog entry of an English message: { key, params } (params null for plain text), or null. */
  function lookup(message) {
    const s = String(message == null ? '' : message);
    const key = BY_EN.get(s);
    if (key) return { key, params: null };
    for (const p of PATTERNS) {
      const m = p.re.exec(s);
      if (m) return { key: p.key, params: Object.fromEntries(p.names.map((n, i) => [n, m[i + 1]])) };
    }
    return null;
  }

  const fill = (s, params) => String(s).replace(PH, (m, name) => (own(params, name) && params[name] != null ? String(params[name]) : m));

  /* ── Languages ── */

  const byCode = (code) => LANGS.find((l) => l.code === code) || null;
  const has = (code) => Boolean(byCode(code));
  const loaded = (code) => code === 'en' || Boolean(DICT[code]);
  const dirOf = (code) => ((byCode(code) || {}).dir === 'rtl' ? 'rtl' : 'ltr');

  /** A language file's words: EN's keys (tests/frontend/p2p-i18n.test.mjs checks each language has them all). */
  function add(code, dict) {
    if (!has(code) || code === 'en' || !dict || typeof dict !== 'object') return false;
    DICT[code] = Object.freeze({ ...dict });
    return true;
  }

  /** The offered language for a BCP 47 tag (en-US, fil-PH, zh-Hans-CN…), or null. Traditional Chinese is not offered. */
  function match(tag) {
    const parts = String(tag || '').toLowerCase().replace(/_/g, '-').split('-').filter(Boolean);
    const base = parts[0] || '';
    if (base === 'zh') return parts.includes('hant') || (!parts.includes('hans') && ['tw', 'hk', 'mo'].includes(parts[1])) ? null : 'zh-Hans';
    const code = { tl: 'fil', in: 'id' }[base] || base;
    return code !== 'zh-hans' && has(code) ? code : null;
  }
  /** The device's first language that is offered (English included), else English. */
  function detect(list) {
    for (const tag of [].concat(list || [])) {
      const code = match(tag);
      if (code) return code;
    }
    return 'en';
  }
  /** The saved choice when it is offered, else the device's language. */
  const pick = (saved, list) => (has(saved) ? saved : detect(list));

  /* ── Right to left: what stays left to right ── */

  // A run of Latin letters and digits, with what may sit inside it: ANET (L1), 0.00025 ANET, api.a-network.net/p2p, AIP-5…
  const LATIN = /[A-Za-z0-9][A-Za-z0-9.,:/#@&_+%()…\- ]*[A-Za-z0-9%)…]|[A-Za-z0-9]/g;
  const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  const LTR_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0900-\u0DFF\u0E00-\u0EFF\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
  function strong(s) {
    for (const c of String(s)) {
      if (RTL_CHAR.test(c)) return 'rtl';
      if (LTR_CHAR.test(c)) return 'ltr';
    }
    return null;
  }
  const count = (s, c) => s.split(c).length - 1;
  /** Text as pieces: translated words ('text'), and left-to-right runs ('ltr') or values written right to left ('rtl'). */
  function isolate(segs) {
    const out = [];
    for (const seg of segs) {
      if (seg.kind === 'val') {
        out.push({ s: seg.s, dir: strong(seg.s) === 'rtl' ? 'rtl' : 'ltr' });
        continue;
      }
      let last = 0;
      for (const m of seg.s.matchAll(LATIN)) {
        let run = m[0];
        while (run.endsWith(')') && count(run, '(') < count(run, ')')) run = run.slice(0, -1).replace(/[\s.,:]+$/, '');
        if (!run) continue;
        if (m.index > last) out.push({ s: seg.s.slice(last, m.index), dir: 'text' });
        out.push({ s: run, dir: 'ltr' });
        last = m.index + run.length;
      }
      if (last < seg.s.length) out.push({ s: seg.s.slice(last), dir: 'text' });
    }
    // An amount and its symbol, or two names in a row, stay one piece.
    for (let i = 0; i + 2 < out.length; i++) {
      if (out[i].dir === 'ltr' && out[i + 1].dir === 'text' && /^[ \u00A0]+$/.test(out[i + 1].s) && out[i + 2].dir === 'ltr') {
        out.splice(i, 3, { s: out[i].s + out[i + 1].s + out[i + 2].s, dir: 'ltr' });
        i -= 1;
      }
    }
    return out;
  }
  // Short left-to-right pieces never break across lines.
  const whole = (s) => (s.length <= 24 ? s.replace(/ /g, '\u00A0') : s);
  const LRI = '\u2066', RLI = '\u2067', PDI = '\u2069';
  function asText(segs, rtl) {
    if (!rtl) return segs.map((x) => x.s).join('');
    return isolate(segs).map((x) => (x.dir === 'ltr' ? LRI + whole(x.s) + PDI : x.dir === 'rtl' ? RLI + x.s + PDI : x.s)).join('');
  }
  function asHtml(segs, rtl) {
    if (!rtl) return esc(segs.map((x) => x.s).join(''));
    return isolate(segs).map((x) => (x.dir === 'text' ? esc(x.s) : `<bdi dir="${x.dir}">${esc(x.dir === 'ltr' ? whole(x.s) : x.s)}</bdi>`)).join('');
  }
  // Markup from this dictionary (<strong>, <a href>): only its text between the tags is isolated.
  function markupRtl(html) {
    return String(html).split(/(<[^>]+>)/).map((part) => (part.startsWith('<') ? part
      : isolate([{ s: part, kind: 'text' }]).map((x) => (x.dir === 'text' ? x.s : `<bdi dir="ltr">${x.s}</bdi>`)).join(''))).join('');
  }

  /* ── The translator of one language ── */

  /** Translates into `code` when its words are loaded, else English. */
  function translator(code) {
    const lang = has(code) && loaded(code) ? code : 'en';
    const dict = lang === 'en' ? null : DICT[lang];
    const info = byCode(lang);
    const rtl = dirOf(lang) === 'rtl';
    const sep = info.sep || ', ';

    // Value of a nested placeholder, translated: { segs, safe } or null to keep it as it is.
    function nested(name, value, depth) {
      const how = NESTED[name];
      if (!how || depth > 1) return null;
      if (how === 'exact') {
        const key = BY_EN.get(value);
        return key && own(dict, key) ? { segs: [{ s: dict[key], kind: 'text' }], safe: false } : null;
      }
      if (how === 'message') {
        const r = resolve(value, null, depth + 1);
        return r.translated ? { segs: r.segs, safe: r.safe } : null;
      }
      // A list of unlock dates: each one by its own template.
      const done = value.split(', ').map((item) => {
        for (const item_ of LIST_ITEMS) {
          const hit = item_.re.exec(item);
          if (hit && own(dict, item_.key)) return build(dict[item_.key], Object.fromEntries(item_.names.map((n, i) => [n, hit[i + 1]])), depth + 1).segs;
        }
        return null;
      });
      if (done.some((d) => !d)) return null;
      const segs = [];
      done.forEach((d, i) => { if (i) segs.push({ s: sep, kind: 'text' }); segs.push(...d); });
      return { segs, safe: false };
    }

    function build(template, values, depth) {
      const segs = [];
      let safe = false;
      let last = 0;
      for (const m of String(template).matchAll(PH)) {
        if (m.index > last) segs.push({ s: template.slice(last, m.index), kind: 'text' });
        const name = m[1];
        if (own(values, name) && values[name] != null) {
          const raw = String(values[name]);
          const sub = dict ? nested(name, raw, depth) : null;
          if (sub) { segs.push(...sub.segs); safe = safe || sub.safe; } else segs.push({ s: raw, kind: 'val' });
        } else {
          segs.push({ s: m[0], kind: 'text' });
        }
        last = m.index + m[0].length;
      }
      if (last < template.length) segs.push({ s: template.slice(last), kind: 'text' });
      return { segs, safe };
    }

    /** { segs, english, key, translated, safe } for an English template with `params`, or a message already filled. */
    function resolve(source, params, depth = 0) {
      const en = String(source == null ? '' : source);
      let key = null;
      let values = params || null;
      if (values) key = BY_EN.get(en) || null;
      else {
        const hit = lookup(en);
        if (hit) { key = hit.key; values = hit.params; }
      }
      const english = values ? fill(key ? EN[key] : en, values) : en;
      const target = key && dict && own(dict, key) ? dict[key] : null;
      // English left as it is reads left to right as a whole, its full stop included.
      if (target == null && rtl && dict) return { segs: [{ s: english, kind: 'val' }], english, key, translated: false, safe: false };
      const { segs, safe } = build(target != null ? target : key ? EN[key] : en, values, depth);
      return { segs, english, key, translated: target != null, safe: target != null && (SAFE_SET.has(key) || safe) };
    }

    const text = (s, params) => (dict ? asText(resolve(s, params).segs, rtl) : fill(s, params));
    const html = (s, params) => {
      if (!dict) return esc(fill(s, params));
      const r = resolve(s, params);
      return asHtml(r.segs, rtl) + (r.safe ? `<span class="p2p-en" lang="en" dir="ltr">${esc(r.english)}</span>` : '');
    };
    /** { text, english, safe }: for pages that build the English original themselves (the wallet's DOM, confirm()). */
    const parts = (s, params) => {
      if (!dict) { const english = fill(s, params); return { text: english, english, safe: false }; }
      const r = resolve(s, params);
      return { text: asText(r.segs, rtl), english: r.english, safe: r.safe };
    };
    /** A catalog entry as HTML (tips: it may hold <strong> and <a href>), with its English under a safety one. */
    function staticHtml(key) {
      if (!own(EN, key)) return '';
      if (!EN[key].includes('<')) return html(EN[key]);
      const target = dict && own(dict, key) ? dict[key] : null;
      if (target == null) return EN[key];
      return (rtl ? markupRtl(target) : target) + (SAFE_SET.has(key) ? `<span class="p2p-en" lang="en" dir="ltr">${EN[key]}</span>` : '');
    }
    /** English markup from a page's own code (a link in a sentence): its catalog entry in this language, else itself. */
    const markup = (en) => (BY_EN.has(en) ? staticHtml(BY_EN.get(en)) : en);
    return Object.freeze({ lang, dir: rtl ? 'rtl' : 'ltr', rtl, text, html, parts, staticHtml, markup });
  }

  /* ── Pages ── */

  /**
   * Translates the fixed words under `scope`: data-p2p-k="key" (a catalog entry, HTML allowed), data-p2p-t="English"
   * (a label), data-p2p-aria / data-p2p-title="English" (those attributes).
   */
  function apply(scope, tr) {
    if (!scope || typeof scope.querySelectorAll !== 'function' || !tr) return;
    scope.querySelectorAll('[data-p2p-k]').forEach((el) => { const k = el.getAttribute('data-p2p-k'); if (own(EN, k)) el.innerHTML = tr.staticHtml(k); });
    scope.querySelectorAll('[data-p2p-t]').forEach((el) => { el.innerHTML = tr.html(el.getAttribute('data-p2p-t')); });
    scope.querySelectorAll('[data-p2p-aria]').forEach((el) => el.setAttribute('aria-label', tr.text(el.getAttribute('data-p2p-aria'))));
    scope.querySelectorAll('[data-p2p-title]').forEach((el) => el.setAttribute('title', tr.text(el.getAttribute('data-p2p-title'))));
  }
  /** The language and direction of a P2P container. */
  function setLang(el, tr) {
    if (!el || typeof el.setAttribute !== 'function' || !tr) return;
    el.setAttribute('lang', tr.lang);
    el.setAttribute('dir', tr.dir);
  }

  // The DEX page loads the chosen language's file, next to this one and with its ?v= (the app loads them all itself).
  const SELF = (() => { try { return (root.document && root.document.currentScript && root.document.currentScript.src) || ''; } catch (_) { return ''; } })();
  const pending = Object.create(null);
  /** Resolves true once `code`'s words are here, false when its file does not load. */
  function load(code) {
    if (loaded(code)) return Promise.resolve(has(code));
    const doc = root.document;
    if (!has(code) || !SELF || !doc || typeof doc.createElement !== 'function' || !doc.head) return Promise.resolve(false);
    if (!pending[code]) {
      pending[code] = new Promise((resolve) => {
        const url = new URL(SELF);
        url.pathname = url.pathname.replace(/p2p-i18n\.js$/, `p2p-i18n-${code}.js`);
        const script = doc.createElement('script');
        script.src = url.href;
        script.async = true;
        script.onload = () => { if (!loaded(code)) delete pending[code]; resolve(loaded(code)); };
        script.onerror = () => { delete pending[code]; script.remove(); resolve(false); };
        doc.head.appendChild(script);
      });
    }
    return pending[code];
  }

  root.AnetP2PI18n = Object.freeze({
    LANGS, EN, SAFE, KEY, NESTED,
    add, has, loaded, dirOf, detect, pick, translator, apply, setLang, load, lookup, placeholders,
    words: (code) => DICT[code] || null,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
