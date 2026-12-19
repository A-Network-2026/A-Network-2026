/* AnetScan — the A Network mainnet explorer (scan.html): network figures, latest blocks and
 * transactions, validators and search, read live from the chain node. Everything that comes
 * from the node or from the search box is escaped before it reaches innerHTML. */
(function () {
  "use strict";

  // ── Data source ─────────────────────────────────────────────────────
  // The explorer reads the anet-chain JSON RPC DIRECTLY at
  // explorer.a-network.net. This is the actual chain node, so there is
  // no proxy hop and the data is real and live. NODE_UI is the node's own
  // HTML explorer (block and account pages).
  const CHAIN_NODE = "https://explorer.a-network.net";
  const NODE_UI = CHAIN_NODE + "/explorer";
  const API_TIMEOUT_MS = 6000;

  async function fetchJson(url, timeoutMs = API_TIMEOUT_MS) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        cache: "no-store",
        signal: ctl.signal,
        headers: { "accept": "application/json" }
      });
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (j && j.error) throw new Error(j.error);
      return j;
    } catch (e) { clearTimeout(t); throw e; }
  }

  function $(sel) { return document.querySelector(sel); }

  function fmt(n, decimals = 0) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    const num = Number(n);
    if (Math.abs(num) >= 1e9) return (num / 1e9).toFixed(2) + " B";
    if (Math.abs(num) >= 1e6) return (num / 1e6).toFixed(2) + " M";
    if (Math.abs(num) >= 1e3) return num.toLocaleString(undefined, { maximumFractionDigits: decimals });
    return num.toLocaleString(undefined, { maximumFractionDigits: decimals });
  }

  // 1 ANET = 100,000,000 ANTS. Render an integer ant balance as a whole-ANET
  // string with up to 8 decimals (trailing zeros trimmed).
  const ANTS_PER_ANET = 100000000;
  function formatAnet(ants) {
    const n = Number(ants || 0);
    if (!Number.isFinite(n)) return "0";
    const anet = n / ANTS_PER_ANET;
    return anet.toLocaleString(undefined, { maximumFractionDigits: 8 });
  }

  function fmtUsd(n, decimals = 4) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    return "$" + Number(n).toLocaleString(undefined, { maximumFractionDigits: decimals });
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

  // Real gas label for the closed-loop economy. Gas is paid in ANET, settled in
  // ANTS. Shows the recent average network fee per transaction (ANTS) when the
  // block window carried fee-bearing txs; otherwise the near-zero baseline.
  function gasLabel(stats) {
    if (stats && Number(stats.gasAnts) > 0) {
      return fmt(stats.gasAnts, 2) + " ANTS";
    }
    return "~0 ANTS";
  }

  // Escape network and user text before it goes into innerHTML.
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /* ── Demo / fallback data ─────────────────────────── */
  function demoStats() {
    // Used until live api wires up. Conservative honest placeholders.
    return {
      price: { value: null, change24h: null },
      gasGwei: 0.001,
      gasAnts: 0,
      transactions24h: null,
      tps: null,
      latestBlock: { height: 0, timeSec: 0.5 },
      marketCapAnts: null,
      circulatingAnts: null,
      votingPowerAnet: null,
      txChart14d: Array.from({ length: 14 }, () => 0)
    };
  }

  // Area chart in the SVG's own viewBox units (the SVG stretches to its box);
  // the line keeps a 2px stroke however wide the chart is drawn.
  function drawChart(svg, points) {
    if (!svg || !points || !points.length) return;
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const w = (vb && vb.width) || 320;
    const h = (vb && vb.height) || 110;
    const max = Math.max(...points, 1);
    const min = Math.min(...points, 0);
    const range = max - min || 1;
    const step = w / Math.max(points.length - 1, 1);
    const path = points.map((p, i) => {
      const x = i * step;
      const y = h - 8 - ((p - min) / range) * (h - 20);
      return (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    svg.innerHTML =
      `<path class="chart-area" d="${path} L ${w},${h} L 0,${h} Z"/>` +
      `<path class="chart-line" d="${path}" vector-effect="non-scaling-stroke"/>`;
  }

  /* ── Derive chain stats from a Block[] window ─────── */
  function deriveChainStats(blocks) {
    const stats = {
      price: { value: null, change24h: null },
      gasGwei: 0.001,
      gasAnts: 0,
      transactions24h: 0,
      tps: null,
      latestBlock: { height: 0, timeSec: 0.5 },
      marketCapAnts: null,
      circulatingAnts: null,
      votingPowerAnet: null,
      txChart14d: Array(14).fill(0)
    };
    if (!Array.isArray(blocks) || !blocks.length) return stats;

    const dayMs = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const startMs = nowMs - 14 * dayMs;

    let txs24h = 0;
    let activatedAnts = 0;
    let windowFeesAnts = 0;
    let windowTxs = 0;
    for (const b of blocks) {
      const ts = b && b.epoch_end ? Date.parse(b.epoch_end) : NaN;
      const txCount = Array.isArray(b.transactions) ? b.transactions.length : 0;
      windowFeesAnts += Number(b.total_fees_ants || 0);
      windowTxs += txCount;
      if (Number.isFinite(ts)) {
        if (nowMs - ts <= dayMs) txs24h += txCount;
        if (ts >= startMs) {
          const idx = Math.min(13, Math.max(0, Math.floor((ts - startMs) / dayMs)));
          stats.txChart14d[idx] += txCount;
        }
      }
      if (Number(b.activated_supply_ants) > activatedAnts) activatedAnts = Number(b.activated_supply_ants);
    }
    stats.transactions24h = txs24h;
    // Real gas tracker: average network fee per transaction (in ANTS) across
    // the recent block window. Falls back to the closed-loop minimum when the
    // window carried no fee-bearing transactions.
    if (windowTxs > 0 && windowFeesAnts > 0) {
      stats.gasAnts = windowFeesAnts / windowTxs;
    } else {
      stats.gasAnts = 0;
    }
    if (activatedAnts > 0) {
      stats.marketCapAnts = activatedAnts;
      stats.circulatingAnts = activatedAnts;
    }

    const latest = blocks[blocks.length - 1];
    stats.latestBlock.height = Number(latest.block_height || 0);

    if (blocks.length >= 2) {
      const tail = blocks.slice(-16);
      const gaps = [];
      let tailTxs = 0;
      for (let i = 0; i < tail.length; i++) {
        tailTxs += Array.isArray(tail[i].transactions) ? tail[i].transactions.length : 0;
        if (i === 0) continue;
        const a = Date.parse(tail[i - 1].epoch_end || tail[i - 1].epoch_start);
        const c = Date.parse(tail[i].epoch_end || tail[i].epoch_start);
        if (Number.isFinite(a) && Number.isFinite(c) && c > a) gaps.push((c - a) / 1000);
      }
      if (gaps.length) {
        const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
        stats.latestBlock.timeSec = Number(avgGap.toFixed(2));
        if (avgGap > 0 && tail.length > 0) {
          const spanSec = avgGap * tail.length;
          stats.tps = Number((tailTxs / Math.max(spanSec, 1)).toFixed(2));
        }
      }
    }

    // Voting power proxy: count of distinct validators across the window.
    const validators = new Set();
    for (const b of blocks) {
      if (Array.isArray(b.miners)) for (const m of b.miners) validators.add(String(m));
    }
    if (validators.size > 0) stats.votingPowerAnet = validators.size;

    return stats;
  }

  /* ── Map raw Block[] -> Latest Blocks rows ────────── */
  function mapBlocks(blocks, limit) {
    if (!Array.isArray(blocks)) return [];
    const reversed = blocks.slice().reverse();
    const out = [];
    for (const b of reversed) {
      out.push({
        height: Number(b.block_height || 0),
        timestamp: b.epoch_end ? Math.floor(Date.parse(b.epoch_end) / 1000) : 0,
        validator: Array.isArray(b.miners) && b.miners.length ? String(b.miners[0]) : "",
        txCount: Array.isArray(b.transactions) ? b.transactions.length : 0,
        reward: b.total_fees_ants != null ? Number(b.total_fees_ants) : null,
        event: typeof b.block_event === "string" ? b.block_event : null
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  /* ── Flatten Block[] -> Latest Transactions rows ──── */
  function mapTransactions(blocks, limit) {
    if (!Array.isArray(blocks)) return [];
    const reversed = blocks.slice().reverse();
    const out = [];
    for (const b of reversed) {
      const ts = b.epoch_end ? Math.floor(Date.parse(b.epoch_end) / 1000) : 0;
      const height = Number(b.block_height || 0);
      const txs = Array.isArray(b.transactions) ? b.transactions : [];
      for (let i = txs.length - 1; i >= 0; i--) {
        const t = txs[i] || {};
        out.push({
          hash: String(t.tx_hash || t.hash || t.id || (`blk${b.block_height || 0}-${i}`)),
          timestamp: ts,
          height,
          from: String(t.from || t.sender || t.source || ""),
          to: String(t.to || t.recipient || t.destination || ""),
          valueAnts: t.amount_ants != null ? Number(t.amount_ants)
                    : (t.value_ants != null ? Number(t.value_ants)
                    : (t.amount != null ? Number(t.amount) : null))
        });
        if (out.length >= limit) break;
      }
      // Synthesize a row from block_event so the user sees real activity
      // even on blocks whose transactions[] is empty (the chain folds many
      // events into block_event today).
      if (txs.length === 0 && typeof b.block_event === "string" && b.block_event.length > 0) {
        out.push({
          hash: `blk${b.block_height || 0}`,
          timestamp: ts,
          height,
          from: "block event",
          to: b.block_event,
          valueAnts: null,
          isEvent: true
        });
      }
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  }

  /* ── Rows and tables rendered into scan.html ──────── */
  const ICON = {
    block: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2l7.6 4.2v9.2L12 20.8l-7.6-4.2V7.4L12 3.2z"/><path d="M4.6 7.5L12 11.7l7.4-4.2M12 11.7v9"/></svg>',
    tx: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/></svg>',
    event: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3L5 13.5h6.2L10.5 21 19 10.5h-6.2L13 3z"/></svg>'
  };

  function blockLink(height) {
    const h = Number(height) || 0;
    return `<a class="hit" href="${NODE_UI}/blocks/${h}" target="_blank" rel="noopener">#${esc(fmt(h))}</a>`;
  }

  function emptyRow(msg) {
    return `<li class="empty">${esc(msg)}</li>`;
  }

  function blockRow(b) {
    const by = b.validator
      ? `By <span title="${esc(b.validator)}">${esc(shortHash(b.validator, 10, 4))}</span>`
      : "No validator";
    const fees = b.reward ? ` · ${esc(fmt(b.reward))} ANTS fees` : "";
    return `<li>
      <span class="tile" aria-hidden="true">${ICON.block}</span>
      <div class="row-main">
        <span class="row-title">${blockLink(b.height)}<span class="ago">${esc(timeAgo(b.timestamp))}</span></span>
        <span class="row-sub">${by}${fees}</span>
        ${b.event ? `<span class="row-sub event" title="${esc(b.event)}">${esc(b.event)}</span>` : ""}
      </div>
      <span class="tag plain">${esc(fmt(b.txCount || 0))} txn${b.txCount === 1 ? "" : "s"}</span>
    </li>`;
  }

  function txRow(t) {
    if (t.isEvent) {
      return `<li>
        <span class="tile event" aria-hidden="true">${ICON.event}</span>
        <div class="row-main">
          <span class="row-title">${blockLink(t.height)}<span class="ago">${esc(timeAgo(t.timestamp))}</span></span>
          <span class="row-sub event main" title="${esc(t.to)}">${esc(t.to)}</span>
        </div>
        <span class="tag warn">Event</span>
      </li>`;
    }
    return `<li>
      <span class="tile" aria-hidden="true">${ICON.tx}</span>
      <div class="row-main">
        <span class="row-title"><span class="mono" title="${esc(t.hash)}">${esc(shortHash(t.hash, 8, 6))}</span><span class="ago">${esc(timeAgo(t.timestamp))}</span></span>
        <span class="row-sub">From <span title="${esc(t.from)}">${esc(shortHash(t.from, 10, 4))}</span> → <span title="${esc(t.to)}">${esc(shortHash(t.to, 10, 4))}</span></span>
      </div>
      <span class="row-value">${t.valueAnts != null ? esc(fmt(t.valueAnts)) : "0"} ANTS</span>
    </li>`;
  }

  function accountLink(addr, head, tail) {
    const a = String(addr || "");
    return `<a class="hit mono" href="${NODE_UI}/accounts/${esc(encodeURIComponent(a))}" title="${esc(a)}" target="_blank" rel="noopener">${esc(shortHash(a, head, tail))}</a>`;
  }

  // The on-chain validator directory (GET /validators).
  function validatorTable(dir) {
    const retired = dir.bootstrap_retired === true;
    const summary = `<ul class="chips val-summary" aria-label="Validator set">
      <li class="plain">${esc(fmt(dir.total_eligible))} eligible</li>
      <li class="${Number(dir.online_count) > 0 ? "good" : "plain"}">${esc(fmt(dir.online_count))} online</li>
      ${retired
        ? `<li class="good">Bootstrap retired · fully organic</li>`
        : `<li class="warn">${esc(fmt(dir.bootstrap_count))} bootstrap</li>`}
      <li class="plain">${esc(fmt(dir.organic_count))} organic</li>
      <li class="plain">Cap ${esc(fmt(dir.max_validators))}</li>
    </ul>`;
    const rows = dir.validators.slice(0, 12).map((v) => {
      const power = (Number(v.voting_power_bps || 0) / 100).toFixed(2);
      const status = v.online ? "Online" : (v.last_seen_at ? "Offline" : "No heartbeat");
      const seen = v.last_seen_at ? timeAgo(Math.floor(Date.parse(v.last_seen_at) / 1000)) : "";
      return `<tr>
        <td class="rank">${esc(fmt(v.rank))}</td>
        <td>${accountLink(v.address, 12, 6)}</td>
        <td><span class="status ${v.online ? "on" : (v.last_seen_at ? "off" : "")}">${status}</span>${seen ? `<span class="ago">${esc(seen)}</span>` : ""}</td>
        <td class="r">${esc(fmt(v.sessions))}</td>
        <td class="r">${esc(power)}%</td>
        <td><span class="tag ${v.is_bootstrap ? "warn" : "plain"}">${v.is_bootstrap ? "Bootstrap" : "Organic"}</span></td>
        <td>${v.eligible ? '<span class="tag good">Eligible</span>' : '<span class="tag plain">Not eligible</span>'}</td>
      </tr>`;
    }).join("");
    return summary + `<div class="table-scroll"><table class="data-table val-table">
      <thead><tr><th scope="col">#</th><th scope="col">Validator</th><th scope="col">Status</th><th scope="col" class="r">Sessions</th><th scope="col" class="r">Voting power</th><th scope="col">Origin</th><th scope="col">Eligibility</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  // Fallback: a best-effort signer list derived from the block window.
  function signerTable(blocksRaw) {
    const validators = new Map();
    for (const b of blocksRaw) {
      const ts = b && b.epoch_end ? Math.floor(Date.parse(b.epoch_end) / 1000) : 0;
      if (Array.isArray(b.miners)) {
        for (const m of b.miners) {
          const key = String(m);
          const prev = validators.get(key) || { blocks: 0, lastSeen: 0 };
          prev.blocks += 1;
          if (ts > prev.lastSeen) prev.lastSeen = ts;
          validators.set(key, prev);
        }
      }
    }
    const sorted = Array.from(validators.entries())
      .sort((a, b) => b[1].blocks - a[1].blocks)
      .slice(0, 8);
    if (!sorted.length) return `<p class="empty-note">Validator set warming up.</p>`;
    const rows = sorted.map(([addr, v], i) => `<tr>
        <td class="rank">${i + 1}</td>
        <td>${accountLink(addr, 12, 6)}</td>
        <td>${esc(timeAgo(v.lastSeen))}</td>
        <td class="r">${esc(fmt(v.blocks))}</td>
        <td><span class="tag good">Active</span></td>
      </tr>`).join("");
    return `<p class="table-note">Block signers in the latest blocks.</p><div class="table-scroll"><table class="data-table val-table">
      <thead><tr><th scope="col">#</th><th scope="col">Validator</th><th scope="col">Last signed</th><th scope="col" class="r">Blocks signed</th><th scope="col">Status</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  // A figure: the value, then an optional muted line under it.
  function setStat(sel, main, sub, subClass) {
    const el = $(sel);
    if (!el) return;
    el.textContent = main;
    if (sub) {
      const s = document.createElement("span");
      s.className = "sub" + (subClass ? " " + subClass : "");
      s.textContent = sub;
      el.appendChild(s);
    }
  }

  function fill(sel, html) {
    const el = $(sel);
    if (!el) return;
    el.innerHTML = html;
    el.removeAttribute("aria-busy");
  }

  /* ── Mainnet renderer (scan.html) ──────────────────── */
  async function renderMainnet() {
    if (!document.body.classList.contains("page-scan")) return;
    let stats = demoStats();
    let blocksRaw = [];
    let reachable = true;
    try {
      // ONE call to the chain node covers all three tiles. The chain returns
      // the latest window of blocks oldest-first.
      blocksRaw = await fetchJson(CHAIN_NODE + "/blocks?limit=64");
      if (!Array.isArray(blocksRaw)) blocksRaw = [];
    } catch (_) { blocksRaw = []; reachable = false; }

    // Rich, read-only validator directory (sessions, voting power, online
    // status, bootstrap-vs-organic). Optional — falls back to block-derived
    // signer list if the endpoint is unavailable.
    let validatorDir = null;
    try {
      const vd = await fetchJson(CHAIN_NODE + "/validators");
      if (vd && Array.isArray(vd.validators)) validatorDir = vd;
    } catch (_) { validatorDir = null; }

    if (blocksRaw.length) stats = Object.assign(stats, deriveChainStats(blocksRaw));
    const blocks = mapBlocks(blocksRaw, 6);
    const txs = mapTransactions(blocksRaw, 6);
    const offline = "Could not reach the A Network chain node. Retrying…";

    const netEl = $("#scanNet");
    if (netEl) {
      netEl.className = reachable ? "good live" : "bad";
      netEl.textContent = reachable ? "Mainnet" : "Node unreachable";
    }

    const hasPrice = Boolean(stats.price && stats.price.value != null);
    const change = hasPrice && stats.price.change24h != null ? Number(stats.price.change24h) : null;
    const changeText = change != null ? (change >= 0 ? "+" : "") + change.toFixed(2) + "% (24h)" : "";

    const priceEl = $("#anetPrice");
    if (priceEl) {
      priceEl.textContent = hasPrice ? fmtUsd(stats.price.value) : "—";
      const chip = priceEl.closest("li");
      if (chip) chip.hidden = !hasPrice;
    }
    // Without an answer from the node there is no fee to show.
    const gas = reachable ? gasLabel(stats) : "—";
    const gasEl = $("#anetGas");
    if (gasEl) gasEl.textContent = gas;

    setStat("#statPrice", hasPrice ? fmtUsd(stats.price.value) : "—", changeText, change != null && change < 0 ? "down" : "up");
    setStat("#statTxs", stats.transactions24h != null ? fmt(stats.transactions24h) : "—",
      stats.tps ? Number(stats.tps).toFixed(1) + " TPS" : "");
    setStat("#statGas", gas, reachable ? "per transaction" : "");
    setStat("#statMcap", stats.marketCapAnts != null ? fmt(stats.marketCapAnts) : "—",
      stats.marketCapAnts != null ? "ANTS" : "");
    const height = stats.latestBlock && stats.latestBlock.height;
    setStat("#statBlock", height ? fmt(height) : "—",
      height ? "every ~" + blockTime(stats.latestBlock.timeSec || 0.5) : "");
    if (validatorDir) {
      setStat("#statVoting", fmt(validatorDir.total_eligible), fmt(validatorDir.online_count || 0) + " online");
    } else {
      setStat("#statVoting", stats.votingPowerAnet != null ? fmt(stats.votingPowerAnet) : "—",
        stats.votingPowerAnet != null ? "in the latest blocks" : "");
    }

    const chart = $("#txChart");
    if (reachable) drawChart(chart, stats.txChart14d);
    else if (chart) chart.innerHTML = "";

    fill("#latestBlocks", blocks.length
      ? blocks.map(blockRow).join("")
      : emptyRow(reachable ? "No blocks yet. Validators are booting." : offline));

    fill("#latestTxs", txs.length
      ? txs.map(txRow).join("")
      : emptyRow(reachable ? "No transactions in the recent block window." : offline));

    // ── Validators panel (id="validators" anchor) ──
    if (validatorDir && validatorDir.validators.length) {
      fill("#latestValidators", validatorTable(validatorDir));
    } else {
      fill("#latestValidators", reachable ? signerTable(blocksRaw) : `<p class="empty-note">${esc(offline)}</p>`);
    }

    // ── Tokens panel: ANTS circulating supply ──
    const antsSupplyEl = $("#tokenAnetSupply");
    if (antsSupplyEl) {
      antsSupplyEl.textContent = stats.circulatingAnts != null
        ? fmt(stats.circulatingAnts) + " ANTS"
        : "—";
    }
  }

  /* ── Search ────────────────────────────────────────── */

  function isoToUnix(iso) {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  }

  function showSearchPanel(title, html) {
    const panel = $("#scanResults");
    const body = $("#scanResultsBody");
    const titleEl = $("#scanResultsTitle");
    if (!panel || !body) return;
    if (titleEl) titleEl.textContent = title;
    body.innerHTML = html;
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function searchError(msg) {
    return `<p class="msg">${esc(msg)}</p>`;
  }

  // Label/value rows; every value must already be escaped HTML.
  function kvList(rows) {
    return `<ul class="list kv">${rows.filter(Boolean).map(([label, value]) =>
      `<li><span class="row-label">${label}</span><span class="row-value">${value}</span></li>`).join("")}</ul>`;
  }

  function actionLink(href, label, external) {
    return `<p class="result-actions"><a class="btn btn-alt btn-sm" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ""}>${esc(label)}</a></p>`;
  }

  function renderAccountResult(acc) {
    const statusLabel = acc.status === "ACTIVATED"
      ? "Activated on-chain"
      : acc.status === "NOT_ACTIVATED"
        ? "Mining · not yet activated"
        : "Account";
    const sessions = Number(acc.sessions || 0);
    // AIP-2: the chain node reports the spendable and locked parts once it is active.
    const v = acc.vesting;
    const next = $("#tip-locked-next");
    if (next) {
      next.textContent = v && v.next ? `Next unlock: ${formatAnet(v.next.ants)} ANET on ${v.next.date}.` : "";
      next.hidden = !(v && v.next);
    }
    return kvList([
      ["Address", `<code>${esc(acc.address)}</code>`],
      ["Status", esc(statusLabel)],
      ["Balance", `${esc(acc.anet_balance)} ANET`],
      ["ANTS", esc(fmt(acc.ants_balance))],
      v ? ["Spendable", `${esc(formatAnet(v.spendable))} ANET`] : null,
      v ? ["Locked", `${esc(formatAnet(v.locked))} ANET <button type="button" class="tip-btn" aria-label="About locked ANET" aria-expanded="false" aria-controls="tip-locked"></button>`] : null,
      ["Sessions", esc(fmt(sessions))],
      ["Referrals", esc(fmt(acc.referrals))],
      ["Validator", acc.is_validator ? '<span class="tag good">Validator</span>' : "Not a validator"],
      ["Mining eligibility", acc.is_eligible
        ? '<span class="tag good">Eligible</span>'
        : `${esc(fmt(Math.max(0, 1000 - sessions)))} sessions to the Genesis Unlock`]
    ]) + (acc.status === "ACTIVATED"
      ? actionLink(`${NODE_UI}/accounts/${encodeURIComponent(acc.address)}`, "Open on the chain node ↗", true)
      : "");
  }

  function renderBlockResult(b) {
    const height = Number(b.block_height || 0);
    const ts = isoToUnix(b.epoch_end || b.epoch_start);
    const txs = Array.isArray(b.transactions) ? b.transactions : [];
    const miners = Array.isArray(b.miners) ? b.miners.length : 0;
    const rows = txs.slice(0, 12).map((t) => {
      const hash = String(t.tx_hash || t.hash || "—");
      return `<li>
        <span class="tile" aria-hidden="true">${ICON.tx}</span>
        <div class="row-main">
          <span class="row-title"><span class="mono" title="${esc(hash)}">${esc(shortHash(hash, 10, 6))}</span></span>
          <span class="row-sub">${esc(shortHash(t.from, 10, 4))} → ${esc(shortHash(t.to, 10, 4))}</span>
        </div>
        <span class="row-value">${t.amount_ants != null ? esc(fmt(t.amount_ants)) + " ANTS" : "—"}</span>
      </li>`;
    }).join("");
    const event = typeof b.block_event === "string" && b.block_event ? b.block_event : "";
    return kvList([
      ["Height", `#${esc(fmt(height))}`],
      ["Time", esc(timeAgo(ts))],
      ["Transactions", esc(fmt(txs.length))],
      ["Validators", esc(fmt(miners))],
      ["Fees", `${esc(fmt(b.total_fees_ants || 0))} ANTS`],
      event ? ["Event", esc(event)] : null,
      ["Hash", `<code>${esc(b.hash || "—")}</code>`]
    ]) + (rows
      ? `<h3 class="section-label">Transactions</h3><ul class="list feed">${rows}</ul>`
      : searchError("This block carried no individual transactions.")) +
      actionLink(`${NODE_UI}/blocks/${height}`, "Open on the chain node ↗", true);
  }

  function renderTxResult(t, blockHeight) {
    const hash = String(t.tx_hash || t.hash || "—");
    const height = Number(blockHeight) || 0;
    return kvList([
      ["Hash", `<code>${esc(hash)}</code>`],
      ["From", `<code>${esc(t.from || "—")}</code>`],
      ["To", `<code>${esc(t.to || "—")}</code>`],
      ["Amount", t.amount_ants != null ? `${esc(fmt(t.amount_ants))} ANTS` : "—"],
      ["Fee", `${esc(fmt(t.fee_ants || 0))} ANTS`],
      ["Block", `#${esc(fmt(height))}`],
      ["Type", esc(t.tx_type || "transfer")],
      ["Nonce", esc(t.nonce != null ? t.nonce : "—")],
      t.memo ? ["Memo", esc(t.memo)] : null
    ]) + actionLink(`${NODE_UI}/blocks/${height}`, "Open the block on the chain node ↗", true);
  }

  async function lookupAccount(addr) {
    // Resolve a wallet from BOTH chain views in parallel:
    //   /account/full/:addr — hybrid endpoint that returns data for on-chain
    //     (activated) AND Web2-only (mined sessions, not yet activated) wallets,
    //     including session count and direct referrals. This is what lets a
    //     miner who has not activated on-chain still show up in search.
    //   /accounts/:addr     — pure on-chain view (validator status, block-
    //     derived mined-proof count, on-chain session count). 404s for wallets
    //     that only exist in Web2, so it is best-effort enrichment.
    const [full, onchain] = await Promise.all([
      fetchJson(CHAIN_NODE + "/account/full/" + encodeURIComponent(addr)).catch(() => null),
      fetchJson(CHAIN_NODE + "/accounts/" + encodeURIComponent(addr)).catch(() => null),
    ]);
    if (!full && !onchain) return null;

    const web2 = (full && full.web2) || {};
    const onchainAnts = Number(
      (onchain && onchain.ants_balance) ||
      (full && full.onchain && full.onchain.ants_balance) || 0
    );
    const ants = Math.max(Number(web2.ants_balance || 0), onchainAnts);
    const sessions = Math.max(
      Number(web2.sessions || 0),
      Number((onchain && onchain.sessions) || 0)
    );
    return {
      address: (onchain && onchain.address) || (full && full.address) || addr,
      ants_balance: ants,
      anet_balance: formatAnet(ants),
      sessions,
      referrals: Number(web2.referrals || 0),
      is_validator: Boolean(onchain && onchain.is_validator),
      is_eligible: Boolean(web2.is_eligible) || sessions >= 1000,
      mined_proofs: Number((onchain && onchain.mined_proofs) || 0),
      status: (full && full.status) || (onchain ? "ACTIVATED" : "NOT_ACTIVATED"),
      vesting: onchain && typeof onchain.locked_ants === "number" ? window.AnetUI.balances(onchain) : null,
    };
  }
  async function lookupBlockByHeight(h) {
    try { return await fetchJson(CHAIN_NODE + "/blocks/height/" + encodeURIComponent(h)); }
    catch (_) { return null; }
  }
  async function lookupBlockByHash(h) {
    try { return await fetchJson(CHAIN_NODE + "/blocks/" + encodeURIComponent(h)); }
    catch (_) { return null; }
  }
  // No direct tx-by-hash endpoint on the chain node yet, so scan the recent
  // block window for a matching transaction hash.
  async function lookupTxByHash(h) {
    let blocks = [];
    try { blocks = await fetchJson(CHAIN_NODE + "/blocks?limit=256"); }
    catch (_) { return null; }
    if (!Array.isArray(blocks)) return null;
    const needle = String(h).toLowerCase();
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      const txs = Array.isArray(b.transactions) ? b.transactions : [];
      for (const t of txs) {
        const th = String(t.tx_hash || t.hash || "").toLowerCase();
        if (th && th === needle) return { tx: t, height: Number(b.block_height || 0) };
      }
    }
    return null;
  }

  async function runSearch(q, kind) {
    showSearchPanel("Searching…", searchError(`Looking up “${q}” …`));

    const raw = q.trim();
    const upper = raw.toUpperCase();
    const isNumber = /^[0-9]+$/.test(raw);
    const hashCandidate = raw.replace(/^0x/i, "");
    const isHash = /^[0-9a-f]{64}$/i.test(hashCandidate);
    const isAddress = /^ANET[0-9A-F]{20,60}$/i.test(raw);

    // Explicit filter selections.
    if (kind === "address" || kind === "validator") {
      const acc = await lookupAccount(upper);
      return acc
        ? showSearchPanel("Account", renderAccountResult(acc))
        : showSearchPanel("Not found", searchError(`No account found for “${raw}”.`));
    }
    if (kind === "block") {
      const b = isNumber ? await lookupBlockByHeight(raw) : await lookupBlockByHash(hashCandidate);
      return b
        ? showSearchPanel("Block #" + fmt(Number(b.block_height || 0)), renderBlockResult(b))
        : showSearchPanel("Not found", searchError(`No block found for “${raw}”.`));
    }
    if (kind === "tx") {
      const hit = await lookupTxByHash(hashCandidate);
      return hit
        ? showSearchPanel("Transaction", renderTxResult(hit.tx, hit.height))
        : showSearchPanel("Not found", searchError(`No transaction found for “${raw}” in the recent block window.`));
    }
    if (kind === "nft") {
      return showSearchPanel("NFT Identities", searchError("NFT Identities have their own gallery, searchable by name, ID or wallet.") +
        actionLink("nft.html?q=" + encodeURIComponent(raw.slice(0, 64)), "Search NFT Identities", false));
    }
    if (kind === "token") {
      return showSearchPanel("Tokens", searchError("Token lookup is not available on AnetScan yet."));
    }

    // "All filters" — auto-detect by shape.
    if (isNumber) {
      const b = await lookupBlockByHeight(raw);
      if (b) return showSearchPanel("Block #" + fmt(Number(b.block_height || 0)), renderBlockResult(b));
      return showSearchPanel("Not found", searchError(`No block at height ${raw}.`));
    }
    if (isAddress) {
      const acc = await lookupAccount(upper);
      if (acc) return showSearchPanel("Account", renderAccountResult(acc));
      return showSearchPanel("Not found", searchError(`No account found for “${raw}”.`));
    }
    if (isHash) {
      // Could be a block hash or a transaction hash — try block first.
      const b = await lookupBlockByHash(hashCandidate);
      if (b) return showSearchPanel("Block #" + fmt(Number(b.block_height || 0)), renderBlockResult(b));
      const hit = await lookupTxByHash(hashCandidate);
      if (hit) return showSearchPanel("Transaction", renderTxResult(hit.tx, hit.height));
      return showSearchPanel("Not found", searchError(`No block or transaction matches “${raw}”.`));
    }

    // Last resort: try it as an account address.
    const acc = await lookupAccount(upper);
    if (acc) return showSearchPanel("Account", renderAccountResult(acc));
    return showSearchPanel("Not found", searchError(
      `“${raw}” doesn't look like a block height, address, or transaction hash.`));
  }

  function search(q, kind) {
    runSearch(q, kind).catch((err) => {
      showSearchPanel("Search error", searchError(
        "Something went wrong reaching the chain node. Please try again."));
      if (window.console) console.warn("search failed", err);
    });
  }

  function bindSearch() {
    const form = $("#scanSearch");
    if (!form) return;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = String($("#scanQuery").value || "").trim();
      const kind = String($("#scanFilter") && $("#scanFilter").value || "all");
      if (!q) return;
      search(q, kind);
    });
    const closeBtn = $("#scanResultsClose");
    if (closeBtn) closeBtn.addEventListener("click", () => {
      const panel = $("#scanResults");
      if (panel) panel.hidden = true;
      const input = $("#scanQuery");
      if (input) input.focus();
    });
    // scan.html?q=… (e.g. the mint transaction link in the member portal) runs that search.
    const initial = String(new URLSearchParams(window.location.search).get("q") || "").trim().slice(0, 128);
    if (initial) {
      $("#scanQuery").value = initial;
      search(initial, "all");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindSearch();
    renderMainnet();
    // Auto-refresh every 15s so the explorer feels live without burning CPU.
    setInterval(renderMainnet, 15000);
  });
})();
