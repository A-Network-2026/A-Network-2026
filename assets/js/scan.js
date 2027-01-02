/* AnetScan — the A Network Layer 1 explorer (scan.html), Etherscan-style. The home page shows the network figures
 * and the latest blocks and transactions; hash routes (#/block/:height, #/tx/:hash, #/address/:addr, #/blocks,
 * #/txs, #/accounts, #/tokens, #/token/:symbol, #/validators, #/supply, #/dex, #/charts) make every view a shareable
 * link on GitHub Pages. Everything is read live from the chain node's JSON API; pure helpers are in scan-lib.js. What
 * comes from the node, the URL or the search box is escaped before it reaches innerHTML. */
(function () {
  "use strict";

  const L = window.AnetScanLib;
  // Mainnet by default. ?net=testnet reads the public testnet (anet-testnet-1); ?node= a node on this computer, such as
  // a testnet run with anet-chain scripts/testnet/run-local.sh (localhost only: no other site is ever read).
  const NET = (() => {
    const q = new URLSearchParams(location.search);
    const node = String(q.get("node") || "").trim().replace(/\/+$/, "");
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(node)) return { id: "local", node, label: "Your node" };
    if (q.get("net") === "testnet") return { id: "testnet", node: "https://testnet.a-network.net", label: "Testnet" };
    return { id: "mainnet", node: "https://explorer.a-network.net", label: "Mainnet" };
  })();
  const CHAIN_NODE = NET.node;
  const MAINNET = NET.id === "mainnet";
  // The node's Web2 views (/account/full) answer browsers only on the website's own origins (ANET Core 0.11.1 CORS);
  // AnetScan served from anywhere else, or on another network, reads the public routes alone.
  const SITE_ORIGIN = MAINNET && /^https:\/\/(www\.)?a-network\.net$/.test(location.origin);
  // ANRC-20 tokens of the 2026 live tests: still on chain (ANRC-20 has no burn), shown as archived.
  const ARCHIVED = MAINNET ? ["CJ", "CJC", "DG"] : [];
  const API_TIMEOUT_MS = 8000;
  const RANGE_TIMEOUT_MS = 30000; // 256 blocks can be megabytes when they carry many events
  const WINDOW = 256; // the largest range GET /blocks?from=&to= returns
  const PER_PAGE = 25;
  const FIXED_FEE_ANTS = 25000;
  if (!MAINNET) document.title = `AnetScan | A Network ${NET.id === "local" ? "explorer of your node" : "Testnet Explorer"}`;
  const TITLE = document.title;

  async function fetchJson(url, timeoutMs = API_TIMEOUT_MS) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { cache: "no-store", signal: ctl.signal, headers: { accept: "application/json" } });
      if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status, body: await r.json().catch(() => null) });
      const j = await r.json();
      if (j && j.error) throw new Error(j.error);
      return j;
    } finally { clearTimeout(t); }
  }
  const get = (path, timeoutMs) => fetchJson(CHAIN_NODE + path, timeoutMs);
  const range = (from, to) => get(`/blocks?from=${from}&to=${to}`, RANGE_TIMEOUT_MS);
  const tipHeight = () => get("/sync/head").then((h) => Number(h.tip_height) || 0);

  // The wANET price of the PancakeSwap v2 ANET/WBNB pool (DexScreener), as on the wANET page (wanet.js); kept a minute.
  // Mainnet only: test ANET has no value.
  let priceAsk = null;
  let priceAt = 0;
  function anetPrice() {
    const W = window.AnetWanet;
    if (!W || !MAINNET) return Promise.resolve(null);
    if (!priceAsk || Date.now() - priceAt > 60000) {
      priceAt = Date.now();
      priceAsk = fetch(`https://api.dexscreener.com/latest/dex/pairs/bsc/${W.PAIR}`, { headers: { accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : null)).then(W.pairStats).catch(() => null);
    }
    return priceAsk;
  }

  /* ── Formatting ───────────────────────────────────── */
  const $ = (sel) => document.querySelector(sel);
  const num = (n) => L.units(n, 0);
  const anet = (ants) => L.units(ants, 8); // exact: 1 ANET = 100,000,000 ANTS
  const short = (ants) => (Number(ants) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const pct = (x) => (Number.isFinite(x) ? (x * 100).toLocaleString("en-US", { maximumSignificantDigits: 3 }) + "%" : "—");
  const usd = (n, digits) => (window.AnetWanet && Number.isFinite(n) ? window.AnetWanet.fmtUsd(n, digits) : "—");

  // Escape network and user text before it goes into innerHTML.
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function timeAgo(ts) {
    if (!ts) return "—";
    const s = Math.max(0, Math.floor((Date.now() - Number(ts) * 1000) / 1000));
    const ago = (n, unit) => n + " " + unit + (n === 1 ? "" : "s") + " ago";
    if (s < 60) return ago(s, "sec");
    if (s < 3600) return ago(Math.floor(s / 60), "min");
    if (s < 86400) return ago(Math.floor(s / 3600), "hr");
    return ago(Math.floor(s / 86400), "day");
  }

  function shortHash(h, head = 6, tail = 4) {
    if (!h) return "—";
    const s = String(h);
    if (s.length <= head + tail + 3) return s;
    return s.slice(0, head) + "…" + s.slice(-tail);
  }

  // Average time between blocks, in seconds or minutes.
  function blockTime(sec) {
    const s = Number(sec) || 0;
    if (s >= 120) return (s / 60).toFixed(1) + " min";
    return (s >= 10 ? Math.round(s) : s.toFixed(1)) + " s";
  }

  // Relative time with the absolute UTC time (tables put the UTC time in a tooltip).
  const toMs = (t) => (typeof t === "number" ? t : Date.parse(t || ""));
  const utc = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "medium", hourCycle: "h23" }) + " UTC";
  const when = (t) => (Number.isFinite(toMs(t)) ? `${esc(timeAgo(toMs(t) / 1000))} <span class="muted">(${esc(utc(toMs(t)))})</span>` : "—");
  const age = (t) => (Number.isFinite(toMs(t)) ? `<span title="${esc(utc(toMs(t)))}">${esc(timeAgo(toMs(t) / 1000))}</span>` : "—");

  /* ── Markup pieces; every value is escaped here or by the caller ── */
  const ICON = {
    block: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2l7.6 4.2v9.2L12 20.8l-7.6-4.2V7.4L12 3.2z"/><path d="M4.6 7.5L12 11.7l7.4-4.2M12 11.7v9"/></svg>',
    tx: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/></svg>',
    event: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3L5 13.5h6.2L10.5 21 19 10.5h-6.2L13 3z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>'
  };
  const to = (page, id, query) => esc(L.href(page, id, query));
  const tag = (text, kind = "plain", title) => `<span class="tag ${kind}"${title ? ` title="${esc(title)}"` : ""}>${esc(text)}</span>`;
  const copy = (v) => (v ? `<button type="button" class="copy" data-copy="${esc(v)}" aria-label="Copy">${ICON.copy}</button>` : "");
  const mono = (v) => (v ? `<span class="mono">${esc(v)}</span>${copy(v)}` : "—");
  const blockA = (h) => `<a href="${to("block", h)}">${esc(num(h))}</a>`;
  const confirmations = (n) => `${num(n)} confirmation${Number(n) === 1 ? "" : "s"}`;
  const txA = (hash, height) => (hash ? `<a class="mono" href="${to("tx", hash, height != null ? { block: height } : null)}" title="${esc(hash)}">${esc(shortHash(hash, 10, 6))}</a>` : "—");
  function addrA(a, full) {
    const s = String(a || "");
    const text = esc(full ? s : shortHash(s, 10, 4));
    if (/^__dex_pool_(.+)__$/.test(s)) return `<a href="#/dex">${esc(s.slice(11, -2))} pool</a>`;
    if (!/^ANET[0-9A-F]{20,60}$/i.test(s)) return s ? `<span class="mono">${text}</span>` : "—";
    return `<a class="mono" href="${to("address", s)}" title="${esc(s)}">${text}</a>` + (full ? copy(s) : "");
  }
  const pre = (value) => `<pre class="json">${esc(JSON.stringify(value == null ? {} : value, null, 2))}</pre>`;
  const details = (e) => esc(Object.entries((e && e.attributes) || {}).map(([k, v]) => `${k}: ${v}`).join(" · "));
  const card = (title, body, extra = "") => `<section class="card">${title || extra ? `<div class="card-head"><h2>${title}</h2>${extra}</div>` : ""}${body}</section>`;

  // Etherscan-style overview rows: [label, value HTML, tip key].
  const rows = (list) => `<dl class="ov">${list.filter(Boolean).map(([label, value, key]) =>
    `<div><dt>${esc(label)}${key ? tip(key) : ""}</dt><dd>${value}</dd></div>`).join("")}</dl>`;

  // A table that scrolls sideways inside its card on phones. A column "Label|r" is right-aligned.
  function table(cols, data, empty) {
    if (!data.length) return `<p class="empty-note">${esc(empty)}</p>`;
    const spec = cols.map((c) => c.split("|"));
    const cls = (i) => (spec[i][1] ? ` class="${spec[i][1]}"` : "");
    return `<div class="table-scroll"><table class="data-table"><thead><tr>${spec.map(([h], i) => `<th scope="col"${cls(i)}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${
      data.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  const pageOf = (q, pages) => Math.min(Math.max(1, parseInt(q.p, 10) || 1), Math.max(1, pages));
  function pager(p, pages, link) {
    if (pages <= 1) return "";
    const step = (n, label, name) => (n >= 1 && n <= pages && n !== p
      ? `<a class="btn btn-alt btn-sm" href="${esc(link(n))}" aria-label="${name}">${label}</a>`
      : `<span class="btn btn-alt btn-sm" aria-disabled="true">${label}</span>`);
    return `<nav class="pager" aria-label="Pages">${step(1, "First", "First page")}${step(p - 1, "‹", "Previous page")}<span class="pager-at">Page ${num(p)} of ${num(pages)}</span>${step(p + 1, "›", "Next page")}${step(pages, "Last", "Last page")}</nav>`;
  }

  // Breadcrumbs, the title and an optional line under it, then the page.
  function view(trail, title, sub, body) {
    const crumbs = [["Home", "#/"], ...trail].map(([label, link], i, all) => (i < all.length - 1
      ? `<a href="${esc(link)}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`)).join('<span aria-hidden="true">›</span>');
    return `<nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav><div class="view-head"><h1 tabindex="-1">${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${body}`;
  }
  const notFound = (msg) => ["Not found", view([["Not found"]], "Not found", "", card("", `<p>${esc(msg)}</p><p class="result-actions"><a class="btn btn-alt btn-sm" href="#/">AnetScan home</a></p>`))];

  /* ── (i) tips: short labels on screen, the full detail one tap away ── */
  const LOCKED = ["Locked ANET is still vesting. It can move only by transfer to a wallet with at least 1,000 sessions, and it keeps its unlock dates there.",
    "Unlocked ANET can go to any address, even a wallet with 0 sessions. It also pays network fees; bridge, wrap, swaps, liquidity, tokens, .ant names, Creator NFTs and bids use unlocked ANET only."];
  const TIPS = {
    price: ["ANET (L1) price", "No native ANET trade has been completed and verified on Layer 1 yet, so native ANET has no market price. The native P2P market opens by itself at block 60,000 (AIP-5; readiness approved 30 December 2026).", "A price will appear here only from completed, verified native trades: never from an open offer, and never from wANET."],
    wanet: ["wANET price", "The USD price of wANET, the BEP-20 token on BNB Chain (its contract symbol is ANET), in the PancakeSwap v2 ANET/WBNB pool (0xB900…0b6B), as DexScreener reports it. The 24 h change is the pool's. Read once a minute.", "wANET is a separate market on another chain. Its price is not the price of native ANET (L1)."],
    blocktime: ["Average block time", "The average time between the epoch ends of the latest 64 blocks."],
    fee: ["Network fee", "Every fee-bearing action pays a fixed 25,000 ANTS (0.00025 ANET), as the node's /network/fee reports. Mining sessions, sign-in, reads, NFT Identity issuance and system events pay none.", "A block's fees are split equally over its fee recipients."],
    supply: ["Supply issued", "ANET (L1) issued so far against the fixed cap of 21,000,000 ANET. 1 ANET = 100,000,000 ANTS. Burns never lower the issued total."],
    validators: ["Validators", "The live validator set, derived on chain from session counts (most sessions first): session weight, voting power, bootstrap or organic origin, and online status from validator heartbeats."],
    latest: ["Latest transactions", "Transactions in the latest 64 blocks. When they hold none, the latest block events are listed instead, marked Event."],
    txs: ["Transactions", "This list reads the chain 256 blocks per page and shows their transactions, with DEX and token actions recorded as events with a transaction hash.", "Most blocks carry only events (sessions, NFT Identity): open a block to see them. Any transaction or signed action opens from the search box by its hash."],
    txscan: ["Finding a transaction", "AnetScan asks the chain node for the hash (GET /transactions/:hash, ANET Core 0.11.1). It finds a transaction in any block, a signed action (NFT Identity, .ant name, ANRC-20, DEX and more) by the hash its events carry, and a transfer or action that the producer has queued for its next block.", "A hash that is neither may be a block's: AnetScan then opens that block.", "If the node cannot answer, AnetScan reads the block named in the link (…?block=height), else the latest 512 blocks."],
    status: ["Status", "Sealed: the block producer signed the block and the chain built on it. Pending: the producer accepted it for its next block.", "Confirmations count the blocks from this block to the latest one, both included."],
    miners: ["Fee recipients", "The block's miners. The block's network fees are split equally over them; from the AIP-8 height a bootstrap seat's share goes to the chain's payout wallet."],
    stateRoot: ["State root", "Hash of the whole chain state after this block. Every node that replays the chain reaches the same root."],
    size: ["Size", "Bytes of the block's JSON as the node serves it."],
    value: ["Value", "The ANET balance × the ANET price shown on the home page (the wANET price of the PancakeSwap v2 ANET/WBNB pool, from DexScreener)."],
    spendable: ["Spendable", "The wallet's unlocked ANET not already committed to its pending transfers.", ...LOCKED],
    locked: ["Locked", ...LOCKED],
    sessions: ["Sessions", "Mining sessions of this wallet (the larger of the app's and the chain's count). At 1,000 sessions a wallet is eligible: the Genesis Unlock, a validator seat, and receiving locked ANET."],
    name: [".ant name", "The wallet's primary .ant name (its reverse record) in the Names registry."],
    activity: ["Transactions", "The node's account activity: L1 transfers, plus DEX, token and app actions recorded as events. The nonce is the next one this wallet's transfers must use. Download CSV saves up to 5,000 rows."],
    circulating: ["Circulating", "Issued ANET (L1) that is not locked: outstanding − locked (the node's spendable_ants)."],
    burned: ["Burned", "ANET destroyed by native burns. Burns never lower the issued total, so burned ANET is never issued again."],
    remaining: ["Remaining", "Max supply − issued: ANET that mining can still issue."],
    tokens: ["Tokens", "ANET is the native coin of A Network L1. ANRC-20 tokens are created on L1. wANET is the BEP-20 mirror of ANET on BNB Chain; the vault releases it with 2-of-3 EIP-712 signatures."],
    holders: ["Holders", "Balances from the token registry of the latest block."],
    dex: ["DEX pools", "Native L1 AMM pools: ANET against ANRC-20 tokens, priced by their reserves. They are separate from wANET on BNB Chain."],
    charts: ["Charts", "Daily totals from the chain node (GET /stats/daily, ANET Core 0.11.1), by each block's time in UTC: blocks, transactions, events, network fees and new accounts, for up to 90 days.", "A day is complete once the node holds a block of a later day. The charts show complete days; the table marks the last day Partial while it can still grow."],
    accounts: ["Top accounts", "Every account in the chain node's verified ledger, ranked by total balance, locked ANET included (GET /accounts/top, ANET Core 0.11.1). Nothing is left out: addresses that no key controls are listed with their kind.", "Kinds: Wallet; Bootstrap seat (a bootstrap validator seat of the chain); Fee reserve, HTLC escrow and .ant market escrow (system addresses); Bridge treasury (ANET000…000, the sender of bridge credits, which nets to zero).", "% of issued: the balance against the ANET (L1) issued so far (/supply). Balances add up to less: the rest is in DEX pool reserves or wrapped as WANET (L1), which are not accounts.", "Spendable and locked: AIP-2 vesting at this moment. Sessions: sealed on chain. Validator: a fee recipient of the latest block."]
  };
  function tip(key) {
    const id = "tip-x-" + key;
    if (!document.getElementById(id)) {
      const [title, ...lines] = TIPS[key];
      const box = document.createElement("div");
      Object.assign(box, { id, className: "tip", hidden: true, tabIndex: -1 });
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-labelledby", id + "-t");
      box.innerHTML = `<button type="button" class="tip-close" aria-label="Close">×</button><h3 id="${id}-t">${esc(title)}</h3>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}`;
      document.body.appendChild(box);
    }
    return `<button type="button" class="tip-btn" aria-label="About ${esc(TIPS[key][0])}" aria-expanded="false" aria-controls="${id}"></button>`;
  }

  // Area chart in the SVG's own units (it stretches to its box); the line keeps a 2px stroke at any width.
  function chartSvg(points, label) {
    const w = 320, h = 110, max = Math.max(...points, 1), step = w / Math.max(points.length - 1, 1);
    const path = points.map((p, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${(h - 8 - (p / max) * (h - 20)).toFixed(1)}`).join(" ");
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><path class="chart-area" d="${path} L ${w},${h} L 0,${h} Z"/><path class="chart-line" d="${path}" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // A horizontal bar of [value, class] parts (SVG, so the page needs no inline style).
  function bar(parts) {
    const total = parts.reduce((s, [v]) => s + Math.max(0, v), 0) || 1;
    let x = 0;
    return `<svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">${parts.map(([v, cls]) => {
      const w = v > 0 ? Math.max(0.8, (v / total) * 100) : 0;
      const r = `<rect class="${cls}" x="${x.toFixed(3)}" width="${w.toFixed(3)}" height="10"/>`;
      x += w;
      return r;
    }).join("")}</svg>`;
  }

  /* ── Chain data ───────────────────────────────────── */
  // Transactions of these blocks, newest first, under the ids the chain gives them. DEX, token and app actions that
  // the chain records as events with a transaction hash are listed too.
  async function txsOf(blocks) {
    const out = [];
    for (const b of blocks) {
      const txs = Array.isArray(b.transactions) ? b.transactions : [];
      const ids = await Promise.all(txs.map(L.txId));
      const list = txs.map((t, i) => ({ hash: ids[i], height: b.block_height, time: b.epoch_end, type: t.tx_type, from: t.from, to: t.to, ants: t.amount_ants, fee: t.fee_ants }));
      for (const e of Array.isArray(b.events) ? b.events : []) {
        const hash = String((e && e.tx_hash) || "").toLowerCase();
        const a = (e && e.attributes) || {};
        if (hash && !ids.includes(hash)) list.push({ hash, height: b.block_height, time: e.timestamp || b.epoch_end, type: e.event_type, from: a.from || a.wallet || a.owner, to: a.to, ants: a.symbol === "ANET" ? a.amount : null, fee: null });
      }
      out.push(...list.reverse());
    }
    return out;
  }

  // The record GET /transactions/:hash gives, from the first of these blocks that seals the hash (the fallback).
  async function recordAmong(hash, blocks, top) {
    for (const b of blocks) {
      const ids = await Promise.all((b.transactions || []).map(L.txId));
      const rec = L.recordIn(hash, b, ids.indexOf(hash), top);
      if (rec) return rec;
    }
    return null;
  }

  async function lookupAccount(addr) {
    // Both chain views in parallel: /account/full also knows wallets that mined in the app but are not on chain
    // yet (their sessions); /accounts is the on-chain state (balances, AIP-2 vesting, tokens, validator flag).
    const [full, onchain] = await Promise.all([
      SITE_ORIGIN ? get("/account/full/" + encodeURIComponent(addr)).catch(() => null) : null,
      get("/accounts/" + encodeURIComponent(addr)).catch(() => null),
    ]);
    if (!full && !onchain) return null;
    const web2 = (full && full.web2) || {};
    const ants = Number((onchain && onchain.ants_balance) || (full && full.onchain && full.onchain.ants_balance) || 0);
    return {
      ants_balance: ants,
      sessions: Math.max(Number(web2.sessions || 0), Number((onchain && onchain.sessions) || 0)),
      is_validator: Boolean(onchain && onchain.is_validator),
      status: (full && full.status) || (onchain ? "ACTIVATED" : "NOT_ACTIVATED"),
      assets: (onchain && onchain.asset_balances) || {},
      vesting: window.AnetUI.balances(onchain || { ants_balance: ants }),
    };
  }

  /* ── Home ─────────────────────────────────────────── */
  function blockRow(b) {
    const miners = Array.isArray(b.miners) ? b.miners : [];
    const n = Array.isArray(b.transactions) ? b.transactions.length : 0;
    return `<li>
      <span class="tile" aria-hidden="true">${ICON.block}</span>
      <div class="row-main">
        <span class="row-title">${blockA(b.block_height)}<span class="ago">${age(b.epoch_end)}</span></span>
        <span class="row-sub">${miners.length ? "By " + addrA(miners[0]) : "No validator"}${Number(b.total_fees_ants) ? ` · ${anet(b.total_fees_ants)} ANET fees` : ""}</span>
        ${b.block_event ? `<span class="row-sub event" title="${esc(b.block_event)}">${esc(b.block_event)}</span>` : ""}
      </div>
      <span class="tag plain">${num(n)} txn${n === 1 ? "" : "s"}</span>
    </li>`;
  }

  function txRow(t) {
    return `<li>
      <span class="tile" aria-hidden="true">${ICON.tx}</span>
      <div class="row-main">
        <span class="row-title">${txA(t.hash, t.height)}<span class="ago">${age(t.time)}</span></span>
        <span class="row-sub">From ${addrA(t.from)} → ${addrA(t.to)}</span>
      </div>
      <span class="row-value">${t.ants != null ? anet(t.ants) + " ANET" : esc(t.type)}</span>
    </li>`;
  }

  function eventRow(b) {
    return `<li>
      <span class="tile event" aria-hidden="true">${ICON.event}</span>
      <div class="row-main">
        <span class="row-title">${blockA(b.block_height)}<span class="ago">${age(b.epoch_end)}</span></span>
        <span class="row-sub event main" title="${esc(b.block_event)}">${esc(b.block_event)}</span>
      </div>
      <span class="tag warn">Event</span>
    </li>`;
  }

  function statsHtml(d) {
    const p = d.price, s = d.supply, v = d.validators;
    const change = p && Number.isFinite(p.change24h) ? p.change24h : null;
    const stat = (label, key, value, sub, cls = "") =>
      `<div class="stat"><dt>${esc(label)}${key ? tip(key) : ""}</dt><dd>${value}${sub ? `<span class="sub ${cls}">${sub}</span>` : ""}</dd></div>`;
    return [
      stat("ANET (L1) price", "price", "—", "No verified market price available"),
      stat("wANET price", "wanet", p ? esc(usd(p.priceUsd)) : "—", change != null ? esc(window.AnetWanet.fmtPct(change)) + " (24h)" : "", change < 0 ? "down" : "up"),
      stat("Latest block", "", d.latest ? blockA(d.latest.block_height) : "—", d.latest ? esc(timeAgo(toMs(d.latest.epoch_end) / 1000)) : ""),
      stat("Avg block time", "blocktime", d.gap > 0 ? esc(blockTime(d.gap)) : "—", d.gap > 0 ? "latest 64 blocks" : ""),
      stat("Network fee", "fee", `${anet(d.fee)} ANET`, `${num(d.fee)} ANTS, fixed`),
      stat("Supply issued", "supply", s ? `<a href="#/supply">${esc(short(s.issued_ants))} ANET</a>` : "—", s ? `${esc(pct(s.issued_ants / s.max_supply_ants))} of 21M` : ""),
      stat("Validators", "validators", v ? `<a href="#/validators">${num(v.total_eligible)}</a>` : "—", v ? (v.online_count ? `${num(v.online_count)} online` : `${num(v.bootstrap_count || 0)} bootstrap · ${num(v.organic_count || 0)} organic`) : ""),
      stat("Accounts", "accounts", d.accounts ? `<a href="#/accounts">${num(d.accounts.total)}</a>` : "—", d.accounts ? "Top accounts by balance" : ""),
    ].join("");
  }

  function fill(sel, html) {
    const el = $(sel);
    if (!el || el.querySelector('[aria-expanded="true"]')) return; // keep an open (i) tip's button in place
    el.innerHTML = html;
    el.removeAttribute("aria-busy");
  }

  async function renderHome() {
    const [blocks, supply, validators, fee, price, accounts] = await Promise.all([
      get("/blocks?limit=64").catch(() => null), get("/supply").catch(() => null), get("/validators").catch(() => null),
      get("/network/fee").catch(() => null), anetPrice(), get("/accounts/top?limit=1").catch(() => null)]);
    const list = Array.isArray(blocks) ? blocks.slice().reverse() : [];
    const latest = list[0];
    const gap = list.length > 1 ? (toMs(latest.epoch_end) - toMs(list[list.length - 1].epoch_end)) / 1000 / (list.length - 1) : 0;
    fill("#homeStats", statsHtml({ price, supply, validators, latest, gap, accounts, fee: fee && fee.fixed_fee_ants != null ? fee.fixed_fee_ants : FIXED_FEE_ANTS }));
    const net = $("#scanNet");
    net.className = blocks ? "good live" : "bad";
    net.textContent = blocks ? NET.label : "Node unreachable";
    const offline = '<li class="empty">Could not reach the A Network chain node. Retrying…</li>';
    fill("#latestBlocks", list.length ? list.slice(0, 6).map(blockRow).join("") : offline);
    const txs = (await txsOf(list)).slice(0, 6);
    const events = list.filter((b) => b.block_event).slice(0, 6);
    fill("#latestTxs", txs.length ? txs.map(txRow).join("") : events.length ? events.map(eventRow).join("")
      : blocks ? '<li class="empty">No transactions in the latest 64 blocks.</li>' : offline);
  }

  /* ── Blocks and transactions ──────────────────────── */
  async function pageBlocks(_, q) {
    const top = await tipHeight();
    const pages = Math.ceil((top + 1) / PER_PAGE), p = pageOf(q, pages);
    const last = top - (p - 1) * PER_PAGE, first = Math.max(0, last - PER_PAGE + 1);
    const blocks = (await range(first, last)).reverse();
    const data = blocks.map((b) => {
      const miners = Array.isArray(b.miners) ? b.miners : [];
      return [blockA(b.block_height), age(b.epoch_end), num((b.transactions || []).length), num((b.events || []).length),
        miners.length ? addrA(miners[0]) + (miners.length > 1 ? ` <span class="muted">+${miners.length - 1}</span>` : "") : "—", anet(b.total_fees_ants)];
    });
    return ["Blocks", view([["Blocks"]], "Blocks", `Blocks #${num(first)} to #${num(last)}`,
      card("", table(["Block", "Age", "Txns|r", "Events|r", "Fee recipients", "Fees (ANET)|r"], data, "No blocks in this range.") + pager(p, pages, (n) => L.href("blocks", "", { p: n }))))];
  }

  async function pageBlock(id) {
    const key = String(id).toLowerCase();
    if (!/^\d{1,15}$/.test(key) && !/^[0-9a-f]{64}$/.test(key)) return notFound(`“${id}” is not a block height or hash.`);
    const [b, tipH] = await Promise.all([get("/blocks/" + key, RANGE_TIMEOUT_MS), tipHeight().catch(() => null)]);
    const h = Number(b.block_height);
    const top = tipH == null ? h : tipH;
    const miners = Array.isArray(b.miners) ? b.miners : [];
    const events = Array.isArray(b.events) ? b.events : [];
    const txs = await txsOf([b]);
    const counts = events.reduce((m, e) => m.set(e.event_type, (m.get(e.event_type) || 0) + 1), new Map());
    const step = (n, label, name) => `<a class="btn btn-alt btn-sm step" href="${to("block", n)}" aria-label="${name}">${label}</a>`;
    const overview = rows([
      ["Block height", `<b>${esc(num(h))}</b>${h > 0 ? step(h - 1, "‹", "Previous block") : ""}${h < top ? step(h + 1, "›", "Next block") : ""}`],
      ["Status", `${tag("Sealed", "good")} <span class="muted">${confirmations(Math.max(0, top - h) + 1)}</span>`, "status"],
      ["Timestamp", when(b.epoch_end)],
      ["Transactions", `${num((b.transactions || []).length)} transactions and ${num(events.length)} events`],
      ["Fee recipients", miners.length ? miners.map((m) => `<span class="line">${addrA(m, true)}</span>`).join("") : "—", "miners"],
      ["Total fees", `${anet(b.total_fees_ants)} ANET${miners.length ? ` <span class="muted">(${anet(b.fee_per_miner)} each)</span>` : ""}`],
      ["Hash", mono(b.hash)],
      ["Parent hash", b.previous_hash ? `<a class="mono" href="${to("block", b.previous_hash)}">${esc(b.previous_hash)}</a>${copy(b.previous_hash)}` : "—"],
      ["State root", mono(b.state_root), "stateRoot"],
      b.producer_signature ? ["Producer signature", `<span class="mono" title="${esc(b.producer_signature)}">${esc(shortHash(b.producer_signature, 18, 18))}</span>${copy(b.producer_signature)}`] : null,
      ["Size", `${num(new TextEncoder().encode(JSON.stringify(b)).length)} bytes`, "size"],
    ]);
    const txTable = table(["Txn hash", "Type", "From", "To", "Value (ANET)|r", "Fee (ANET)|r"],
      txs.map((t) => [txA(t.hash, h), tag(t.type), addrA(t.from), addrA(t.to), t.ants != null ? anet(t.ants) : "—", t.fee != null ? anet(t.fee) : "—"]), "No transactions in this block.");
    const chips = `<ul class="chips ev-chips">${[...counts].map(([type, n]) => `<li class="plain">${esc(type)} <b>${num(n)}</b></li>`).join("")}</ul>`;
    const evTable = table(["Type", "Txn", "Details|wrap"], events.slice(0, 50).map((e) => [tag(e.event_type), txA(L.eventHashes(e)[0], h), details(e)]), "No events in this block.");
    const raw = `<a class="btn btn-alt btn-sm" href="${esc(`${CHAIN_NODE}/blocks/${h}`)}" target="_blank" rel="noopener">Raw JSON ↗</a>`;
    return [`Block #${num(h)}`, view([["Blocks", "#/blocks"], [`#${num(h)}`]], `Block <span class="muted">#${esc(num(h))}</span>`, "",
      card("Overview", overview, raw) + card("Transactions", txTable) +
      card("Events", (events.length ? chips : "") + (b.block_event ? `<p class="table-note">${esc(b.block_event)}</p>` : "") + evTable +
        (events.length > 50 ? `<p class="table-note">The first 50 of ${num(events.length)} events. All are in the raw block JSON.</p>` : "")))];
  }

  async function pageTxs(_, q) {
    const top = await tipHeight();
    const pages = Math.ceil((top + 1) / WINDOW), p = pageOf(q, pages);
    const last = top - (p - 1) * WINDOW, first = Math.max(0, last - WINDOW + 1);
    const txs = await txsOf((await range(first, last)).reverse());
    const data = txs.map((t) => [txA(t.hash, t.height), tag(t.type), blockA(t.height), age(t.time), addrA(t.from), addrA(t.to),
      t.ants != null ? anet(t.ants) : "—", t.fee != null ? anet(t.fee) : "—"]);
    return ["Transactions", view([["Transactions"]], `Transactions${tip("txs")}`, `Blocks #${num(first)} to #${num(last)}`,
      card("", table(["Txn hash", "Type", "Block", "Age", "From", "To", "Value (ANET)|r", "Fee (ANET)|r"], data,
        `No transactions in blocks #${num(first)} to #${num(last)}. Most blocks carry only events: open a block to see them.`) + pager(p, pages, (n) => L.href("txs", "", { p: n }))))];
  }

  async function pageTx(id, q) {
    const hash = String(id).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) return notFound(`“${id}” is not a transaction hash.`);
    const trail = [["Transactions", "#/txs"], [shortHash(hash, 8, 6)]];
    // ANET Core 0.11.1 looks the hash up in every block and the producer's queue. Its 404 JSON means that no
    // transaction or action has it, so it may be a block's; any other failure falls back to reading blocks.
    let rec = null;
    try {
      rec = await get("/transactions/" + hash);
    } catch (err) {
      if (!(err.status === 404 && err.body && err.body.error)) return scanForTx(hash, q, trail);
    }
    if (rec) return txPage(hash, rec, trail, true);
    const blk = await blockByHash(hash);
    if (blk) return openBlock(blk, trail);
    return ["Transaction", view(trail, "Transaction", mono(hash), card("", `<p>No transaction, action or block on the chain has this hash.${tip("txscan")}</p>`))];
  }

  // The fallback when the node cannot answer GET /transactions/:hash: the block named in the link, else the latest
  // 512 blocks, then a block with this hash.
  async function scanForTx(hash, q, trail) {
    const [top, named] = await Promise.all([tipHeight(),
      /^\d{1,15}$/.test(q.block || "") ? get("/blocks/" + q.block, RANGE_TIMEOUT_MS).catch(() => null) : null]);
    let rec = named && await recordAmong(hash, [named], top);
    const first = Math.max(0, top - 2 * WINDOW + 1);
    let scanned = [];
    if (!rec) {
      const near = Math.max(first, top - WINDOW + 1);
      scanned = (await Promise.all([range(near, top), first < near ? range(first, near - 1) : []])).flat();
      rec = await recordAmong(hash, scanned, top);
    }
    if (rec) return txPage(hash, rec, trail, false);
    if (!named) {
      // The hash of a block: recent ones are already loaded; older ones are asked from the node.
      const blk = scanned.find((b) => String(b.hash || "").toLowerCase() === hash) || await blockByHash(hash);
      if (blk) return openBlock(blk, trail);
    }
    return ["Transaction", view(trail, "Transaction", mono(hash), card("", `<p>Not found in ${named ? `block #${esc(num(q.block))} or ` : ""}the latest 512 blocks (#${num(first)} to #${num(top)}).${tip("txscan")}</p>`))];
  }

  // The block with this hash, or null (GET /blocks/:id reads an id of digits only as a height).
  const blockByHash = (hash) => get("/blocks/" + hash, RANGE_TIMEOUT_MS)
    .then((b) => (b && b.block_height != null && String(b.hash || "").toLowerCase() === hash ? b : null), () => null);

  function openBlock(b, trail) {
    location.replace("#/block/" + Number(b.block_height));
    return ["Block", view(trail, "Block", "", card("", "<p>Opening the block…</p>"))];
  }

  // A record of GET /transactions/:hash (or the fallback's copy): a block transaction, or a signed action that the
  // block records as events. A pending one is queued by the producer for its next block.
  function txPage(hash, rec, trail, fromNode) {
    const s = L.txSummary(rec);
    const t = rec.transaction;
    const pending = rec.status === "pending";
    const h = rec.block_height;
    const block = h == null ? "—" : `<a href="${to("block", rec.block_hash || h)}">${esc(num(h))}</a>`;
    const events = Array.isArray(rec.events) ? rec.events : [];
    const overview = rows([
      ["Transaction hash", mono(hash), "txscan"],
      ["Status", pending ? tag("Pending", "warn") : tag("Sealed", "good"), "status"],
      ["Block", pending ? '<span class="muted">Next block</span>' : `${block} <span class="muted">${confirmations(rec.confirmations)}</span>`],
      ["Timestamp", when(rec.block_time || s.time)],
      ["Type", tag(s.type || "—") + (rec.kind === "action" ? " " + tag("Action", "plain") : "")],
      ["From", addrA(s.from, true)],
      ["To", addrA(s.to, true)],
      s.ants != null ? ["Value", `${anet(s.ants)} ANET`] : null,
      s.fee != null ? ["Transaction fee", `${anet(s.fee)} ANET`, "fee"] : null,
      t ? ["Nonce", num(s.nonce)] : null,
      s.memo ? ["Memo", esc(s.memo)] : null,
    ]);
    const raw = fromNode ? `<a class="btn btn-alt btn-sm" href="${esc(`${CHAIN_NODE}/transactions/${hash}`)}" target="_blank" rel="noopener">Raw JSON ↗</a>` : "";
    return ["Transaction", view(trail, "Transaction details", "", card("Overview", overview, raw) + (t ? card("Input data", pre(t.payload)) : "") +
      card("Events", table(["Type", "Index|r", "Details|wrap"], events.map((e) => [tag(e.event_type), e.index != null ? num(e.index) : "—", details(e)]), "No event carries this hash.")))];
  }

  /* ── Top accounts and addresses ───────────────────── */
  const KINDS = { wallet: ["Wallet", "plain"], bootstrap_seat: ["Bootstrap seat", "warn"], fee_reserve: ["Fee reserve", ""], htlc_escrow: ["HTLC escrow", ""],
    ant_market_escrow: [".ant market escrow", ""], bridge_treasury: ["Bridge treasury", ""], other: ["Other", "plain"] };
  const SIZES = [25, 50, 100];

  async function pageAccounts(_, q) {
    const size = SIZES.includes(Number(q.ps)) ? Number(q.ps) : PER_PAGE;
    const [r, supply] = await Promise.all([get(`/accounts/top?limit=${size}&offset=${(pageOf(q, Infinity) - 1) * size}`), get("/supply").catch(() => null)]);
    const pages = Math.ceil((Number(r.total) || 0) / size), p = pageOf(q, pages);
    const query = (n) => Object.assign(size === PER_PAGE ? {} : { ps: size }, n > 1 ? { p: n } : {});
    const data = (r.accounts || []).map((a) => {
      const [label, kind] = KINDS[a.kind] || [String(a.kind || "—"), "plain"];
      // System names such as __tpow_fee_reserve__ are shown whole; addresses are shortened.
      return [num(a.rank), addrA(a.address, !/^ANET/i.test(a.address)), tag(label, kind), anet(a.ants_balance), supply ? esc(L.share(a.ants_balance, supply.issued_ants)) : "—",
        anet(a.spendable_ants), anet(a.locked_ants), num(a.sessions), a.validator ? tag("Yes", "good") : "—"];
    });
    const sizes = SIZES.map((n) => `<a href="${to("accounts", "", n === PER_PAGE ? null : { ps: n })}"${n === size ? ' aria-current="page"' : ""}>${n} rows</a>`).join("");
    return ["Top accounts", view([["Top accounts"]], `Top accounts${tip("accounts")}`, `${num(r.total)} accounts by balance${r.height != null ? ` · as of block ${blockA(r.height)}` : ""}`,
      card("", `<nav class="tabs" aria-label="Rows per page">${sizes}</nav><div class="rich">` +
        table(["#|r", "Address", "Kind", "Balance (ANET)|r", "% of issued|r", "Spendable|r", "Locked|r", "Sessions|r", "Validator"], data, "No accounts on this page.") +
        "</div>" + pager(p, pages, (n) => L.href("accounts", "", query(n)))))];
  }

  const ADDRESS_TABS = {
    async txs(a, q) {
      const r = await get(`/accounts/${a}/activity?limit=${PER_PAGE}&offset=${(pageOf(q, Infinity) - 1) * PER_PAGE}`);
      const pages = Math.ceil((Number(r.total) || 0) / PER_PAGE), p = pageOf(q, pages);
      const dir = { incoming: tag("IN", "good"), outgoing: tag("OUT", "warn") };
      const data = (r.history || []).map((t) => [txA(t.tx_hash, t.block_number), tag(t.transaction_type, "plain", t.description),
        t.block_number != null ? blockA(t.block_number) : tag(t.status, "warn"), age(t.confirmed_at || t.created_at),
        addrA(t.from_address), dir[t.direction] || "", addrA(t.to_address), anet(t.amount), anet(t.fee_ants)]);
      return `<div class="tab-head"><p class="muted">${num(r.total)} transactions · nonce ${num(r.next_nonce)}${tip("activity")}</p>` +
        `<button type="button" class="btn btn-alt btn-sm" data-csv="${esc(a)}">Download CSV</button></div>` +
        table(["Txn hash", "Method", "Block", "Age", "From", "", "To", "Value (ANET)|r", "Fee (ANET)|r"], data, "No transactions yet.") +
        pager(p, pages, (n) => L.href("address", a, { p: n }));
    },
    async tokens(a, q, acc) {
      const list = await get("/tokens/anrc20").catch(() => []);
      const meta = new Map((Array.isArray(list) ? list : []).map((t) => [t.symbol, t]));
      return table(["Token", "Name", "Balance|r"], Object.entries(acc.assets).map(([sym, amount]) => {
        const t = meta.get(sym) || {};
        return [`<a href="${to("token", sym)}">${esc(sym)}</a>`, esc(t.name || ""), L.units(amount, t.decimals != null ? t.decimals : 8)];
      }), "No ANRC-20 tokens.");
    },
    async nfts(a) {
      const r = await get(`/creator-nft/owner/${a}`);
      return table(["Token ID", "Creator", "Minted in", "Age", "Royalty|r", "Listing"], (r.tokens || []).map((n) => [
        `<span class="mono" title="${esc(n.token_id)}">${esc(shortHash(n.token_id, 10, 6))}</span>`, addrA(n.creator),
        n.minted_height != null ? blockA(n.minted_height) : "—", age(n.minted_at_ms),
        esc((Number(n.royalty_bps || 0) / 100).toFixed(2)) + "%", n.listing ? tag("Listed", "good") : "—"]), "No Creator NFTs.");
    },
    async names(a) {
      const r = await get(`/domains/owner/${a}`);
      return table(["Name", "", "Resolves to", "Registered"], (r.domains || []).map((d) => [
        esc(d.name), d.is_primary ? tag("Primary", "good") : "", addrA(d.resolver), age(d.registered_at)]), "No .ant names.");
    },
  };

  async function pageAddress(id, q) {
    const a = String(id).toUpperCase();
    if (!/^ANET[0-9A-F]{20,60}$/.test(a)) return notFound(`“${id}” is not an A Network address.`);
    const tab = ADDRESS_TABS[q.tab] ? q.tab : "txs";
    const [acc, reverse, price] = await Promise.all([lookupAccount(a), get(`/domains/reverse/${a}`).catch(() => null), anetPrice()]);
    if (!acc) throw new Error("HTTP 404");
    const v = acc.vesting;
    const s = acc.sessions;
    const tabs = [["txs", "Transactions"], ["tokens", "Tokens"], ["nfts", "NFTs"], ["names", "Names"]].map(([k, label]) =>
      `<a href="${to("address", a, k === "txs" ? null : { tab: k })}"${k === tab ? ' aria-current="page"' : ""}>${label}</a>`).join("");
    const body = `<div class="ov-pair">` +
      card("Overview", rows([
        ["Balance", `<b>${anet(acc.ants_balance)} ANET</b>`],
        ["Value", price ? esc(usd((acc.ants_balance / 1e8) * price.priceUsd)) : "—", "value"],
        ["Spendable", `${anet(v.spendable)} ANET`, "spendable"],
        ["Locked", `${anet(v.locked)} ANET${v.next ? `<span class="sub">Next unlock: ${anet(v.next.ants)} ANET on ${esc(v.next.date)}</span>` : ""}`, "locked"],
      ])) +
      card("More info", rows([
        [".ant name", reverse && reverse.name ? esc(reverse.name) : "—", "name"],
        ["Sessions", `${num(s)} ${s >= 1000 ? tag("1,000 reached", "good") : tag(`${num(1000 - s)} to 1,000`)}`, "sessions"],
        ["Validator", acc.is_validator ? tag("Validator", "good") : "No"],
        ["On chain", acc.status === "ACTIVATED" ? tag("Activated", "good") : tag("Not activated")],
      ])) + `</div>` +
      card("", `<nav class="tabs" aria-label="Address details">${tabs}</nav>${await ADDRESS_TABS[tab](a, q, acc)}`);
    return [`Address ${shortHash(a, 10, 4)}`, view([["Address"]], "Address", mono(a), body)];
  }

  async function downloadCsv(btn) {
    const a = btn.dataset.csv;
    const plain = (ants) => anet(ants).replace(/,/g, "");
    btn.disabled = true;
    btn.textContent = "Preparing…";
    try {
      const out = [["Txn hash", "Status", "Block", "Time (UTC)", "Type", "Direction", "From", "To", "Value (ANET)", "Fee (ANET)", "Description"]];
      for (let offset = 0, total = 1; offset < total && offset < 5000; offset += 500) {
        const r = await get(`/accounts/${encodeURIComponent(a)}/activity?limit=500&offset=${offset}`);
        total = Number(r.total) || 0;
        for (const t of r.history || []) {
          out.push([t.tx_hash, t.status, t.block_number, t.confirmed_at || t.created_at, t.transaction_type, t.direction,
            t.from_address, t.to_address, plain(t.amount), plain(t.fee_ants), t.description]);
        }
      }
      const url = URL.createObjectURL(new Blob([L.toCsv(out)], { type: "text/csv;charset=utf-8" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: `anetscan-${a}.csv` });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      btn.textContent = "Download CSV";
    } catch (_) {
      btn.textContent = "Download failed, retry";
    }
    btn.disabled = false;
  }

  /* ── Tokens, validators, supply, DEX, charts ──────── */
  async function pageTokens() {
    const [list, supply] = await Promise.all([get("/tokens/anrc20"), get("/supply").catch(() => null)]);
    const wanet = window.AnetWanet ? `https://bscscan.com/token/${window.AnetWanet.TOKEN}` : "https://bscscan.com";
    const data = [
      [`<a href="#/supply">ANET</a>`, "A Network (native)", supply ? anet(supply.issued_ants) : "—", "—", "—", tag("Native", "good")],
      ...(Array.isArray(list) ? list : []).map((t) => [`<a href="${to("token", t.symbol)}">${esc(t.symbol)}</a>`, esc(t.name),
        L.units(t.total_supply_units != null ? t.total_supply_units : t.total_supply, t.decimals), num(t.holders), addrA(t.owner), tokenTag(t.symbol)]),
      ...(MAINNET ? [[`<a href="${esc(wanet)}" target="_blank" rel="noopener">wANET ↗</a>`, "Wrapped ANET on BNB Chain", "—", "—", "—", tag("BEP-20")]] : []),
    ];
    return ["Tokens", view([["Tokens"]], `Tokens${tip("tokens")}`, "", card("", table(["Token", "Name", "Total supply|r", "Holders|r", "Owner", "Standard"], data, "No tokens.")))];
  }

  const tokenTag = (symbol) => (ARCHIVED.includes(String(symbol).toUpperCase()) ? tag("ANRC-20 · archived test", "warn") : tag("ANRC-20"));

  async function pageToken(id) {
    const sym = String(id).toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,11}$/.test(sym)) return notFound(`“${id}” is not a token symbol.`);
    const [t, latest, pool] = await Promise.all([get("/tokens/anrc20/" + sym), get("/blocks?limit=1").catch(() => null), get("/dex/pools").then((ps) => (Array.isArray(ps) ? ps : []).find((p) => String(p.token_symbol || "").toUpperCase() === sym) || null).catch(() => null)]);
    const reg = Array.isArray(latest) && latest[0] && latest[0].token_registry && latest[0].token_registry[sym];
    const holders = Object.entries((reg && reg.balances) || {}).sort((x, y) => Number(y[1]) - Number(x[1]));
    const supply = t.total_supply_units != null ? t.total_supply_units : t.total_supply;
    const overview = rows([
      ["Name", esc(t.name)],
      ["Symbol", esc(t.symbol)],
      ["Total supply", `${L.units(supply, t.decimals)} ${esc(t.symbol)}`],
      ["Decimals", num(t.decimals)],
      ["Holders", num(t.holders)],
      ["Owner", addrA(t.owner, true)],
      ["Mintable", t.mintable ? "Yes" : "No"],
      pool ? ["DEX pool", `<a href="#/dex">${esc(pool.pair_id)}</a>`] : null,
    ]);
    const data = holders.slice(0, 100).map(([who, amount], i) => [num(i + 1), addrA(who, false),
      L.units(amount, t.decimals), esc(pct(Number(amount) / Number(supply)))]);
    return [`${t.symbol} token`, view([["Tokens", "#/tokens"], [sym]], `${esc(t.name)} <span class="muted">(${esc(t.symbol)})</span>`, tokenTag(sym),
      card("Overview", overview) + card(`Holders${tip("holders")}`, table(["#", "Address", "Quantity|r", "Share|r"], data, "No holders in the latest block.")))];
  }

  // The on-chain validator directory (GET /validators).
  function validatorTable(dir) {
    const summary = `<ul class="chips val-summary" aria-label="Validator set">
      <li class="plain">${num(dir.total_eligible)} eligible</li>
      <li class="${Number(dir.online_count) > 0 ? "good" : "plain"}">${num(dir.online_count || 0)} with a heartbeat</li>
      ${dir.bootstrap_retired === true ? '<li class="good">Bootstrap retired · fully organic</li>' : `<li class="warn">${num(dir.bootstrap_count)} bootstrap</li>`}
      <li class="plain">${num(dir.organic_count)} organic</li>
      <li class="plain">Cap ${num(dir.max_validators)}</li>
    </ul>`;
    const data = (dir.validators || []).map((v) => {
      const status = v.online ? "Online" : (v.last_seen_at ? "Offline" : "No heartbeat");
      return [num(v.rank), addrA(v.address),
        `<span class="status ${v.online ? "on" : (v.last_seen_at ? "off" : "")}">${status}</span>${v.last_seen_at ? `<span class="ago">${age(v.last_seen_at)}</span>` : ""}`,
        num(v.sessions), esc((Number(v.voting_power_bps || 0) / 100).toFixed(2)) + "%",
        tag(v.is_bootstrap ? "Bootstrap" : "Organic", v.is_bootstrap ? "warn" : "plain"), v.eligible ? tag("Eligible", "good") : tag("Not eligible")];
    });
    return summary + table(["#", "Validator", "Status", "Sessions|r", "Voting power|r", "Origin", "Eligibility"], data, "No validators yet.");
  }

  async function pageValidators() {
    const dir = await get("/validators");
    return ["Validators", view([["Validators"]], `Validators${tip("validators")}`, "", card("", validatorTable(dir)))];
  }

  async function pageSupply() {
    const [s, burns] = await Promise.all([get("/supply"), get("/burns").catch(() => null)]);
    const [max, issued, circ, locked, burned] = ["max_supply_ants", "issued_ants", "spendable_ants", "locked_ants", "burned_ants"].map((k) => Number(s[k]) || 0);
    const legend = (items) => `<ul class="legend">${items.map(([cls, label, ants]) => `<li><i class="${cls}"></i>${esc(label)} <b>${anet(ants)} ANET</b></li>`).join("")}</ul>`;
    const overview = rows([
      ["Max supply", `${anet(s.max_supply_ants)} ANET`],
      ["Issued", `${anet(s.issued_ants)} ANET <span class="muted">${esc(pct(issued / max))} of the cap</span>`, "supply"],
      ["Circulating", `${anet(s.spendable_ants)} ANET`, "circulating"],
      ["Locked", `${anet(s.locked_ants)} ANET`, "locked"],
      ["Burned", `${anet(s.burned_ants)} ANET`, "burned"],
      ["Remaining", `${anet(s.remaining_ants)} ANET`, "remaining"],
      ["As of block", blockA(s.height)],
    ]);
    return ["Supply", view([["Supply"]], "ANET supply", "21,000,000 ANET cap · 1 ANET = 100,000,000 ANTS",
      card("Overview", overview) +
      card("Issued of the cap", bar([[issued, "b1"], [max - issued, "b0"]]) + legend([["b1", "Issued", s.issued_ants], ["b0", "Remaining", s.remaining_ants]])) +
      card("Issued ANET", bar([[circ, "b1"], [locked, "b2"], [burned, "b3"]]) + legend([["b1", "Circulating", s.spendable_ants], ["b2", "Locked", s.locked_ants], ["b3", "Burned", s.burned_ants]])) +
      card(`Burn records${tip("burned")}`, table(["Block", "Kind", "Wallet or seat", "ANET|r", "Sealed"], ((burns && burns.records) || []).map((r) =>
        [blockA(r.height), tag(r.kind), addrA(r.wallet_or_seat), anet(r.ants), age(r.sealed_at)]), burns ? "No burns yet." : "Burn records are unavailable right now.")))];
  }

  async function pageDex() {
    const [pools, tokens] = await Promise.all([get("/dex/pools"), get("/tokens/anrc20").catch(() => [])]);
    const decimals = (sym) => { const t = (Array.isArray(tokens) ? tokens : []).find((x) => x.symbol === sym); return t ? t.decimals : 8; };
    const data = (Array.isArray(pools) ? pools : []).map((p) => {
      const d = decimals(p.token_symbol);
      const rate = Number(p.token_reserve_units) / 10 ** d / (Number(p.anet_reserve_ants) / 1e8);
      return [esc(p.pair_id), anet(p.anet_reserve_ants), `${L.units(p.token_reserve_units, d)} <a href="${to("token", p.token_symbol)}">${esc(p.token_symbol)}</a>`,
        Number.isFinite(rate) ? esc(`1 ANET = ${rate.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${p.token_symbol}`) : "—",
        esc((Number(p.fee_bps) / 100).toFixed(2)) + "%", num(p.lp_holders), age(p.updated_at)];
    });
    return ["DEX pools", view([["DEX"]], `DEX pools${tip("dex")}`, "",
      card("", table(["Pair", "ANET reserve|r", "Token reserve|r", "Price", "Fee|r", "LP holders|r", "Updated"], data, "No pools yet.") +
        '<p class="result-actions"><a class="btn btn-alt btn-sm" href="dex.html">Open the DEX</a></p>'))];
  }

  async function pageCharts(_, q) {
    const span = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
    const r = await get(`/stats/daily?days=${span}`);
    const list = Array.isArray(r.days) ? r.days : [];
    const done = list.filter((d) => d.complete); // the last day can still grow
    const box = (title, key) => `<figure class="chart-box"><figcaption>${esc(title)}</figcaption>` + (done.length
      ? `${chartSvg(done.map((d) => Number(d[key]) || 0), title + " per UTC day")}<div class="chart-axis" aria-hidden="true"><span>${esc(done[0].date)}</span><span>${esc(done[done.length - 1].date)}</span></div>`
      : '<p class="empty-note">No complete day yet.</p>') + "</figure>";
    const spans = [7, 30, 90].map((n) => `<a href="${to("charts", "", n === 30 ? null : { days: n })}"${n === span ? ' aria-current="page"' : ""}>${n} days</a>`).join("");
    const data = list.slice().reverse().map((d) => [esc(d.date) + (d.complete ? "" : " " + tag("Partial", "warn")), num(d.blocks), num(d.transactions),
      num(d.events), anet(d.fees_ants), num(d.new_accounts)]);
    return ["Charts", view([["Charts"]], `Charts${tip("charts")}`, list.length ? `Daily, ${esc(list[0].date)} to ${esc(list[list.length - 1].date)} (UTC)` : "",
      card("", `<nav class="tabs" aria-label="Days">${spans}</nav><div class="chart-grid">${box("Blocks", "blocks")}${box("Transactions", "transactions")}${box("Events", "events")}${box("Fees (ANTS)", "fees_ants")}</div>`) +
      card("Per day", table(["Day (UTC)", "Blocks|r", "Txns|r", "Events|r", "Fees (ANET)|r", "New accounts|r"], data, "No days yet.")))];
  }

  /* ── Router ───────────────────────────────────────── */
  const PAGES = { blocks: pageBlocks, block: pageBlock, txs: pageTxs, tx: pageTx, accounts: pageAccounts, address: pageAddress,
    tokens: pageTokens, token: pageToken, validators: pageValidators, supply: pageSupply, dex: pageDex, charts: pageCharts };
  const NAV = { block: "blocks", tx: "txs", token: "tokens" };
  const BLOCKCHAIN = ["blocks", "block", "txs", "tx", "accounts", "validators", "supply"];
  let seq = 0;

  async function render(focus) {
    // An in-page anchor such as #main is no route: it keeps the current view (the first view is home).
    const route = L.parseRoute(location.hash) || (seq ? null : { page: "home", id: "", query: {} });
    if (!route) return;
    const mine = ++seq;
    const home = route.page === "home";
    $("#scanMsg").textContent = "";
    const current = NAV[route.page] || route.page;
    document.querySelectorAll("[data-nav]").forEach((a) => (a.dataset.nav === current ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    $(".scan-menu > summary").classList.toggle("on", BLOCKCHAIN.includes(route.page));
    $(".scan-menu").open = false;
    $("#scanHero").hidden = !home;
    $("#home").hidden = !home;
    const out = $("#view");
    out.hidden = home;
    if (home) {
      document.title = TITLE;
      return renderHome();
    }
    out.setAttribute("aria-busy", "true");
    out.innerHTML = '<p class="loading">Loading…</p>';
    let title, html;
    try {
      [title, html] = route.page === "notfound" ? notFound("There is no such page on AnetScan.") : await PAGES[route.page](route.id, route.query);
    } catch (err) {
      [title, html] = /HTTP 404/.test(String(err && err.message)) ? notFound("The chain node has no record of this.")
        : ["Unavailable", view([["Unavailable"]], "Unavailable", "", card("", '<p>Could not reach the A Network chain node.</p><p class="result-actions"><button type="button" class="btn btn-alt btn-sm" data-retry>Try again</button></p>'))];
    }
    if (mine !== seq) return;
    out.innerHTML = html;
    out.removeAttribute("aria-busy");
    document.title = `${title} | AnetScan`;
    if (focus) out.querySelector("h1").focus({ preventScroll: true });
  }

  function go(page, id) {
    const target = L.href(page, id);
    if (location.hash === target) render(true);
    else location.hash = target;
  }

  /* ── Search ───────────────────────────────────────── */
  async function search(q, filter) {
    const say = (text) => { $("#scanMsg").textContent = text; };
    say("");
    if (filter === "nft") return location.assign("nft.html?q=" + encodeURIComponent(q.slice(0, 64)));
    let c = L.classify(q, filter);
    if (!c) return say("Enter an address, transaction hash, block, .ant name or token symbol.");
    say("Searching…");
    // A 64-hex hash opens the transaction page, which also recognises a block hash.
    if (c.kind === "hash") c = { kind: "tx", value: c.value };
    if (c.kind === "token") {
      const t = await get("/tokens/anrc20/" + c.value).catch(() => null);
      if (t) c = { kind: "token", value: t.symbol };
      else if (filter === "token") return say(`No ANRC-20 token ${c.value}.`);
      else c = { kind: "name", value: c.value.toLowerCase() + ".ant" };
    }
    if (c.kind === "name") {
      const d = await get("/domains/name/" + encodeURIComponent(c.value)).catch(() => null);
      const target = d && d.registered && (d.resolver || d.owner);
      if (!target) return say(filter === "all" && !/\.ant$/i.test(q.trim()) ? `Nothing found for “${q.trim()}”.` : `${c.value} is not registered.`);
      c = { kind: "address", value: target };
    }
    say("");
    go(c.kind, c.value);
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#scanSearch").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = String($("#scanQuery").value || "").trim().slice(0, 128);
      if (q) search(q, $("#scanFilter").value).catch(() => { $("#scanMsg").textContent = "Could not reach the chain node. Try again."; });
    });
    document.addEventListener("click", (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const c = t.closest(".copy");
      if (c && navigator.clipboard) {
        navigator.clipboard.writeText(c.dataset.copy).then(() => {
          c.classList.add("done");
          c.setAttribute("aria-label", "Copied");
          setTimeout(() => { c.classList.remove("done"); c.setAttribute("aria-label", "Copy"); }, 1500);
        }, () => {});
      }
      if (t.closest("[data-csv]")) downloadCsv(t.closest("[data-csv]"));
      if (t.closest("[data-retry]")) render(true);
      if (!t.closest(".scan-menu")) $(".scan-menu").open = false;
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") $(".scan-menu").open = false; });
    window.addEventListener("hashchange", () => {
      if (!L.parseRoute(location.hash)) return;
      window.scrollTo(0, 0);
      render(true);
    });
    render(false);
    // scan.html?q=… (the member portal and the guide link here) runs that search.
    // The network switch: the shown network marked; "Your node" opens a node on this computer (localhost only).
    document.querySelectorAll("[data-net]").forEach((a) => { if (a.dataset.net === NET.id) a.setAttribute("aria-current", "page"); });
    if (!MAINNET) {
      $(".scan-chips").insertAdjacentHTML("beforeend", `<li class="warn">${NET.id === "testnet" ? "Test ANET has no value" : esc(NET.node)}</li>`);
      $(".scan-nav").insertAdjacentHTML("beforeend", `<a href="#/" class="tag warn" title="AnetScan is showing ${esc(NET.label.toLowerCase())}">${esc(NET.label)}</a>`);
    }
    const nodeForm = $("#scanNodeForm");
    $("#scanYourNode").addEventListener("click", (e) => {
      e.preventDefault();
      nodeForm.hidden = !nodeForm.hidden;
      if (!nodeForm.hidden) { $("#scanNodeUrl").value = NET.id === "local" ? NET.node : "http://127.0.0.1:18781"; $("#scanNodeUrl").focus(); }
    });
    nodeForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const url = $("#scanNodeUrl").value.trim().replace(/\/+$/, "");
      if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(url)) { $("#scanNodeMsg").textContent = "Enter a node on this computer, for example http://127.0.0.1:18781."; return; }
      location.href = `scan.html?node=${encodeURIComponent(url)}`;
    });
    const initial = String(new URLSearchParams(location.search).get("q") || "").trim().slice(0, 128);
    if (initial && (L.parseRoute(location.hash) || { page: "home" }).page === "home") {
      $("#scanQuery").value = initial;
      search(initial, "all").catch(() => {});
    }
    // The home page refreshes every 15 s so it feels live without burning CPU.
    setInterval(() => { if (!$("#home").hidden && !document.hidden) renderHome(); }, 15000);
  });
})();
