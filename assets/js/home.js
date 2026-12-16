/* A Network home page (index.html): the ANTS bubbles map (live /stats/network and /stats/countries;
 * no numbers while they are unavailable), the BNB Chain utility-token wallet, balance and price,
 * and the ?ref= invite redirect. Moved out of the page's inline <script> unchanged; the buttons are
 * wired with data-home-action instead of inline onclick handlers. Loaded after app-download.js
 * (window.AnetApp is used by the invite redirect). Network data stays escaped (escapeHtml / textContent). */
async function fetchJsonWithFallback(path) {
  const apiBaseUrls = ['https://api.a-network.net', 'https://rmp-site.onrender.com'];
  let lastError = null;

  for (const baseUrl of apiBaseUrls) {
    try {
      const res = await fetch(`${baseUrl}${path}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = await res.json();
      if (payload && payload.error) {
        throw new Error(payload.error);
      }
      return payload;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error(`Failed to fetch ${path}`);
}

async function initAntsBubbleMap() {
  const cloud = document.getElementById('antsBubbleCloud');
  const linksSvg = document.getElementById('antsBubbleLinks');
  const legend = document.getElementById('antsLegend');
  const totalEl = document.getElementById('antsMapTotal');
  const detailTitle = document.getElementById('antsDetailTitle');
  const detailMeta = document.getElementById('antsDetailMeta');
  const detailBody = document.getElementById('antsDetailBody');
  const updatedAtEl = document.getElementById('antsMapUpdatedAt');
  const hoverCard = document.getElementById('antsHoverCard');
  if (!cloud || !linksSvg || !legend || !totalEl || !detailTitle || !detailMeta || !detailBody || !updatedAtEl || !hoverCard) {
    return;
  }

  const zones = [
    'Hive Core', 'Atlas Node', 'Kite Route', 'Forge South', 'Delta Mesh', 'Ridge Link',
    'Nova Grid', 'Pulse Yard', 'Cobalt Wing', 'Orion Field', 'Helix Gate', 'Signal Nest'
  ];

  // Maps short country codes returned by the backend to a friendly
  // display name so the legend reads naturally ("Singapore" not "SG").
  const countryCodeToName = {
    SG: 'Singapore', NP: 'Nepal', ET: 'Ethiopia', BJ: 'Benin',
    CI: 'Ivory Coast', BF: 'Burkina Faso', MY: 'Malaysia', KW: 'Kuwait',
    RW: 'Rwanda', TG: 'Togo', UAE: 'UAE', USA: 'USA'
  };
  function prettyCountryName(raw) {
    const name = String(raw || '').trim();
    if (!name) return 'Global';
    return countryCodeToName[name] || name;
  }

  let networkStats = null;
  let countryStats = null;
  let statsFetchError = null;
  try {
    const [networkPayload, countriesPayload] = await Promise.all([
      fetchJsonWithFallback('/stats/network'),
      fetchJsonWithFallback('/stats/countries')
    ]);
    networkStats = networkPayload;
    countryStats = countriesPayload;
  } catch (err) {
    statsFetchError = err;
    console.warn('Live stats for the ANTS map are unavailable:', err);
  }

  function seededRandom(seed) {
    const x = Math.sin(seed) * 10000;
    return x - Math.floor(x);
  }

  function generateAntSvg(colorIndex) {
    const bodies = ['#1a1a1a','#8b1a0a','#5c3010','#2a5a1a','#c47a2a','#3a1a6e','#1a3520','#6b3a1a'];
    const legs  = ['#2a2a2a','#a02800','#7a4818','#3a7a28','#e09040','#4a2a8a','#28483a','#8b5220'];
    const ci = Math.abs(Math.floor(colorIndex * 100)) % bodies.length;
    const b = bodies[ci], l = legs[ci];
    return `<svg width="100%" height="100%" viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg" overflow="visible">`
      + `<line x1="22" y1="8" x2="14" y2="2" stroke="${l}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<circle cx="13.5" cy="1.5" r="1.6" fill="${b}"/>`
      + `<line x1="28" y1="8" x2="36" y2="2" stroke="${l}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<circle cx="36.5" cy="1.5" r="1.6" fill="${b}"/>`
      + `<circle cx="25" cy="13" r="6" fill="${b}"/>`
      + `<circle cx="22" cy="11.5" r="1.4" fill="rgba(255,255,255,0.85)"/>`
      + `<circle cx="28" cy="11.5" r="1.4" fill="rgba(255,255,255,0.85)"/>`
      + `<circle cx="22.4" cy="11.7" r="0.7" fill="#111"/>`
      + `<circle cx="28.4" cy="11.7" r="0.7" fill="#111"/>`
      + `<line x1="25" y1="19" x2="25" y2="21" stroke="${l}" stroke-width="2"/>`
      + `<circle cx="25" cy="25" r="5.2" fill="${b}"/>`
      + `<line x1="19.8" y1="22.5" x2="8" y2="18" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="19.8" y1="25" x2="8" y2="25" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="19.8" y1="27.5" x2="8" y2="32" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="30.2" y1="22.5" x2="42" y2="18" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="30.2" y1="25" x2="42" y2="25" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="30.2" y1="27.5" x2="42" y2="32" stroke="${l}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<line x1="25" y1="30.2" x2="25" y2="32.5" stroke="${l}" stroke-width="1.8"/>`
      + `<ellipse cx="25" cy="41" rx="5.8" ry="8" fill="${b}"/>`
      + `</svg>`;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const bubblesData = [];
  const bubbleCount = 92;
  const liveCountries = Array.isArray(countryStats?.countries) ? countryStats.countries : [];
  const topCountries = liveCountries.slice(0, zones.length);
  const totalCountryUsers = topCountries.reduce((sum, item) => sum + Number(item?.users || 0), 0);
  // Prefer real backend signals in this order:
  //   1. usersOnline           — miners currently online right now ("live")
  //   2. totalActiveMiners     — active in the current rolling window
  //   3. totalRealMiners       — cumulative real miner accounts
  // Without any of them the map shows no numbers ("—"), never invented ones.
  const usersOnlineLive = Number(
    networkStats?.usersOnline ?? networkStats?.users_online ?? 0,
  );
  const totalActiveLive = Number(
    networkStats?.totalActiveMiners ?? networkStats?.total_active_miners ?? 0,
  );
  const totalRealLive = Number(
    networkStats?.totalRealMiners ?? networkStats?.total_real_miners ?? 0,
  );
  const totalUsersLive = Number(
    networkStats?.totalUsers ?? networkStats?.total_users ?? 0,
  );
  const totalActiveMiners =
    usersOnlineLive > 0 ? usersOnlineLive
    : totalActiveLive > 0 ? totalActiveLive
    : totalRealLive > 0 ? totalRealLive
    : 0;
  const hasLive = totalActiveMiners > 0;
  const headlineLabel =
    usersOnlineLive > 0 ? 'Miners online right now'
    : totalActiveLive > 0 ? 'Active miners (rolling window)'
    : totalRealLive > 0 ? 'Total real miners'
    : 'Miners online right now';

  const zoneMeta = zones.map((zoneName, idx) => {
    const country = topCountries[idx];
    if (country && totalCountryUsers > 0) {
      const users = Number(country.users || 0);
      const friendly = prettyCountryName(country.country);
      return {
        // Use the real country name as the visible zone label so the
        // map and legend show backend truth, not synthetic codenames.
        zoneName: friendly,
        country: friendly,
        users,
        share: users / totalCountryUsers,
        fromLive: true,
      };
    }

    return {
      zoneName,
      country: '',
      users: 0,
      share: 0,
      fromLive: false,
    };
  });

  const liveShareCount = zoneMeta.filter((z) => z.fromLive).length;
  for (let i = 0; i < bubbleCount; i++) {
    const seed = i + 1;
    const size = Math.round(42 + seededRandom(seed * 1.7) * 20);
    const x = Math.round(20 + seededRandom(seed * 2.1) * 930);
    const y = Math.round(18 + seededRandom(seed * 2.9) * 500);
    const zoneName = zones[i % zones.length];
    const zoneInfo = zoneMeta[i % zoneMeta.length];
    const zoneShare = zoneInfo.fromLive
      ? zoneInfo.share
      : (1 / zones.length);
    const weightJitter = 0.7 + (seededRandom(seed * 4.7) * 0.6);
    const value = hasLive ? Math.max(1, Math.round(totalActiveMiners * zoneShare * weightJitter)) : 0;
    const id = `${zoneName.toLowerCase().replace(/\s+/g, '-')}-${i + 1}`;
    bubblesData.push({
      id,
      x,
      y,
      size,
      value,
      zoneName,
      role: `${zoneName} colony`,
      inside: `Inside this bubble: miner pods, session reliability score, ANTS pressure index, and conversion readiness signals for ${zoneName}.${zoneInfo.fromLive ? ` Country focus: ${zoneInfo.country}.` : ''}`,
      country: zoneInfo.country,
      source: zoneInfo.fromLive ? 'live' : 'fallback',
      colorIndex: seededRandom((i + 1) * 3.7)
    });
  }

  cloud.innerHTML = bubblesData.map((item, index) => {
    const left = Math.max(0, Math.min(1000 - item.size, item.x)) / 1000 * 100;
    const top = Math.max(0, Math.min(560 - item.size, item.y)) / 560 * 100;
    const delay = (index % 11) * -0.6;
    const duration = 7 + (index % 5);
    return `
      <button class="ants-avatar-bubble" role="listitem" data-id="${item.id}" data-value="${item.value}" data-zone="${item.zoneName}" aria-label="${item.zoneName} bubble"
        style="left: ${left}%;  top: ${top}%;  width: ${item.size}px;  height: ${item.size}px;  --float-delay: ${delay}s;  --float-duration: ${duration}s">
        <span class="ants-avatar-core">${generateAntSvg(item.colorIndex)}</span>
      </button>`;
  }).join('');

  const bubbles = Array.from(cloud.querySelectorAll('.ants-avatar-bubble'));
  const indexById = {};
  bubblesData.forEach((item, idx) => { indexById[item.id] = idx; });

  const links = [];
  for (let i = 0; i < bubblesData.length; i++) {
    const origin = bubblesData[i];
    let nearestIndex = -1;
    let nearestDistance = Infinity;
    for (let j = 0; j < bubblesData.length; j++) {
      if (i === j) continue;
      const other = bubblesData[j];
      const dx = origin.x - other.x;
      const dy = origin.y - other.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = j;
      }
    }

    if (nearestIndex >= 0 && nearestDistance < 210) {
      const first = Math.min(i, nearestIndex);
      const second = Math.max(i, nearestIndex);
      const key = `${first}-${second}`;
      if (!links.some((l) => l.key === key)) {
        links.push({
          key,
          a: bubblesData[first].id,
          b: bubblesData[second].id,
          x1: bubblesData[first].x + (bubblesData[first].size / 2),
          y1: bubblesData[first].y + (bubblesData[first].size / 2),
          x2: bubblesData[second].x + (bubblesData[second].size / 2),
          y2: bubblesData[second].y + (bubblesData[second].size / 2)
        });
      }
    }
  }

  linksSvg.innerHTML = links.map((link) => {
    return `<line class="ants-cloud-link" data-a="${link.a}" data-b="${link.b}" x1="${link.x1}" y1="${link.y1}" x2="${link.x2}" y2="${link.y2}"></line>`;
  }).join('');
  const linkEls = Array.from(linksSvg.querySelectorAll('.ants-cloud-link'));

  const zoneInsights = {
    'Hive Core': 'Primary coordination hub',
    'Atlas Node': 'Validation corridor',
    'Kite Route': 'Transit channel',
    'Forge South': 'Growth basin',
    'Delta Mesh': 'Settlement mesh',
    'Ridge Link': 'Edge relay'
  };

  let total = 0;
  // Aggregate bubble values by zone so the legend lists each zone once
  // with the combined active-miner count (the previous code listed the
  // top 12 individual bubbles which produced duplicated zone names).
  const zoneTotals = new Map();
  const zoneFirstId = new Map();
  bubblesData.forEach((item) => {
    const value = Number(item.value || 0);
    total += value;
    zoneTotals.set(item.zoneName, (zoneTotals.get(item.zoneName) || 0) + value);
    if (!zoneFirstId.has(item.zoneName)) {
      zoneFirstId.set(item.zoneName, item.id);
    }
  });

  const aggregatedZones = Array.from(zoneTotals.entries())
    .map(([zoneName, value]) => ({
      zoneName,
      value,
      id: zoneFirstId.get(zoneName),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 12);

  const legendHtml = aggregatedZones.map((item) => {
    return `<li data-zoneid="${item.id}"><button type="button"><span>${escapeHtml(item.zoneName)}</span><span>${item.value.toLocaleString()}</span></button></li>`;
  }).join('');

  totalEl.textContent = hasLive ? totalActiveMiners.toLocaleString() : '—';
  // Rename the headline so it reflects which backend signal we used.
  const headlineHeading = totalEl.parentElement && totalEl.parentElement.querySelector('h3');
  if (headlineHeading) headlineHeading.textContent = headlineLabel;
  // Surface additional real numbers under the headline so the page is
  // honest about what's a live signal and what is unavailable.
  const headlineSub = totalEl.parentElement && totalEl.parentElement.querySelector('.tiny');
  if (headlineSub) {
    const parts = [];
    if (totalRealLive > 0) parts.push(`${totalRealLive.toLocaleString()} total real miners`);
    if (totalUsersLive > 0) parts.push(`${totalUsersLive.toLocaleString()} verified users`);
    headlineSub.textContent = !hasLive
      ? 'Live stats are unavailable right now.'
      : parts.length
        ? `Live from /stats/network — ${parts.join(' · ')}.`
        : 'Live from backend stats: active miners and verified user distribution snapshots.';
  }
  legend.innerHTML = hasLive ? legendHtml : '';

  const legendItems = Array.from(legend.querySelectorAll('li'));

  function setLastUpdatedLabel(dateValue) {
    if (!hasLive) {
      updatedAtEl.textContent = 'Last updated: —';
      return;
    }
    const date = dateValue ? new Date(dateValue) : new Date();
    updatedAtEl.textContent = `Last updated: ${date.toLocaleString()}`;
  }

  function positionHoverCard(x, y) {
    const surface = hoverCard.parentElement;
    const surfaceW = surface.offsetWidth || 600;
    const surfaceH = surface.offsetHeight || 460;
    const cardWidth = hoverCard.offsetWidth || 240;
    const cardHeight = hoverCard.offsetHeight || 160;
    const left = Math.min(Math.max(8, x), surfaceW - cardWidth - 8);
    const top = Math.min(Math.max(8, y), surfaceH - cardHeight - 8);

    hoverCard.style.left = `${left}px`;
    hoverCard.style.top = `${top}px`;
  }

  function showHoverCard(selected) {
    const connections = linkEls.filter((line) => line.dataset.a === selected.id || line.dataset.b === selected.id).length;
    hoverCard.innerHTML = `
      <div class="ants-hover-head">
        <span class="avatar">${generateAntSvg(selected.colorIndex)}</span>
        <div>
          <div class="title">${escapeHtml(selected.zoneName)}</div>
          <div class="sub">${escapeHtml(selected.source === 'live' ? `${selected.country} | Live backend` : hasLive ? 'Even share of the live total' : 'Live stats unavailable')}</div>
        </div>
      </div>
      <div class="ants-hover-grid">
        <div class="ants-hover-stat"><small>Active miners</small><strong>${hasLive ? Number(selected.value || 0).toLocaleString() : '—'}</strong></div>
        <div class="ants-hover-stat"><small>Live links</small><strong>${connections.toLocaleString()}</strong></div>
      </div>
      <p>${escapeHtml(selected.inside)}</p>
    `;

    const surface = hoverCard.parentElement;
    const surfaceW = surface.offsetWidth || 600;
    const surfaceH = surface.offsetHeight || 460;
    const bubbleX = ((selected.x + selected.size / 2) / 1000) * surfaceW;
    const bubbleY = ((selected.y + selected.size / 2) / 560) * surfaceH;
    const preferRight = bubbleX < surfaceW * 0.64;
    const cardX = preferRight ? bubbleX + 16 : bubbleX - 256;
    const cardY = bubbleY - 72;
    positionHoverCard(cardX, cardY);

    hoverCard.classList.add('is-visible');
    hoverCard.setAttribute('aria-hidden', 'false');
  }

  function hideHoverCard() {
    hoverCard.classList.remove('is-visible');
    hoverCard.setAttribute('aria-hidden', 'true');
  }

  function setActiveZone(zoneId) {
    bubbles.forEach((bubble) => {
      bubble.classList.toggle('is-selected', bubble.dataset.id === zoneId);
    });

    legendItems.forEach((item) => {
      item.classList.toggle('is-selected', item.dataset.zoneid === zoneId);
    });

    linkEls.forEach((line) => {
      line.classList.toggle('active', line.dataset.a === zoneId || line.dataset.b === zoneId);
    });

    const zoneIndex = indexById[zoneId];
    const selected = typeof zoneIndex === 'number' ? bubblesData[zoneIndex] : null;
    if (!selected) {
      return;
    }
    const role = zoneInsights[selected.zoneName] || `${selected.zoneName} colony`;
    const connections = linkEls.filter((line) => line.dataset.a === zoneId || line.dataset.b === zoneId).length;
    const sourceLabel = selected.source === 'live' ? 'Live backend' : hasLive ? 'Even share of the live total' : 'Live stats unavailable';
    const countryLabel = selected.country ? ` | Country: ${selected.country}` : '';

    detailTitle.textContent = `${selected.zoneName} | Inside View`;
    detailMeta.textContent = `${role} | Active miners: ${hasLive ? selected.value.toLocaleString() : '—'} | Live links: ${connections}${countryLabel} | Source: ${sourceLabel}`;
    detailBody.textContent = selected.inside;
    showHoverCard(selected);
  }

  bubbles.forEach((bubble) => {
    bubble.addEventListener('mouseenter', () => {
      setActiveZone(bubble.dataset.id || '');
    });

    bubble.addEventListener('click', () => {
      setActiveZone(bubble.dataset.id || '');
    });

    bubble.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setActiveZone(bubble.dataset.id || '');
      }
    });
  });

  cloud.addEventListener('mouseleave', () => {
    hideHoverCard();
  });

  cloud.addEventListener('touchstart', (event) => {
    const touchedBubble = event.target.closest('.ants-avatar-bubble');
    if (!touchedBubble) {
      hideHoverCard();
    }
  }, { passive: true });

  legendItems.forEach((item) => {
    item.querySelector('button')?.addEventListener('click', () => {
      setActiveZone(item.dataset.zoneid || '');
    });
  });

  setActiveZone(bubbles[0]?.dataset.id || '');
  setLastUpdatedLabel(networkStats?.snapshotComputedAt || networkStats?.updatedAt || Date.now());

  if (statsFetchError || !hasLive) {
    detailMeta.textContent = 'Live stats are unavailable right now. No numbers are shown until they load.';
  } else if (liveShareCount === 0) {
    detailMeta.textContent = 'Live active miners loaded; country distribution unavailable, showing even zone weights.';
  }
}

initAntsBubbleMap();

let provider;
let signer;
let userAddress;
let ethersLoader;

const tokenAddress = '0x791055A7d52AA392eaE8De04250497f33807E46A';
const pairAddress = '0xb90071e377a31a6ea2cfdebe19a4d5226c420b6b';
const abi = [
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)'
];

function ensureEthers() {
  if (window.ethers) {
    return Promise.resolve(window.ethers);
  }

  if (!ethersLoader) {
    ethersLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/ethers@5.7.2/dist/ethers.umd.min.js';
      // Pinned to the published npm file: the browser refuses any other bytes.
      script.integrity = 'sha384-Htz1SE4Sl5aitpvFgr2j0sfsGUIuSXI6t8hEyrlQ93zflEF3a29bH2AvkUROUw7J';
      script.crossOrigin = 'anonymous';
      script.async = true;
      script.onload = () => resolve(window.ethers);
      script.onerror = () => reject(new Error('Failed to load wallet library'));
      document.head.appendChild(script);
    });
  }

  return ethersLoader;
}

async function connectWallet() {
  if (!window.ethereum) {
    alert('Install MetaMask or another compatible wallet.');
    return;
  }

  const ethers = await ensureEthers();

  provider = new ethers.providers.Web3Provider(window.ethereum);

  try {
    await provider.send('eth_requestAccounts', []);
    await provider.send('wallet_switchEthereumChain', [{ chainId: '0x38' }]);
  } catch (err) {
    if (err.code === 4902) {
      await provider.send('wallet_addEthereumChain', [{
        chainId: '0x38',
        chainName: 'BNB Smart Chain',
        nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
        rpcUrls: ['https://bsc-dataseed.binance.org/'],
        blockExplorerUrls: ['https://bscscan.com']
      }]);
    } else {
      console.error(err);
      return;
    }
  }

  signer = provider.getSigner();
  userAddress = await signer.getAddress();
  document.getElementById('wallet').innerText = `${userAddress.slice(0, 6)}...${userAddress.slice(-4)}`;
  await getBalance();
}

async function getBalance() {
  try {
    const ethers = await ensureEthers();

    if (!provider || !userAddress) {
      alert('Connect wallet first');
      return;
    }

    const network = await provider.getNetwork();
    if (network.chainId !== 56) {
      alert('Switch to BNB Smart Chain');
      return;
    }

    const contract = new ethers.Contract(tokenAddress, abi, provider);
    const balance = await contract.balanceOf(userAddress);
    const decimals = await contract.decimals();
    const formatted = Number(ethers.utils.formatUnits(balance, decimals));
    document.getElementById('balance').innerText = formatted.toLocaleString(undefined, { maximumFractionDigits: 4 });
  } catch (e) {
    console.error(e);
    alert('Failed to fetch balance');
  }
}

async function getPrice() {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/pairs/bsc/${pairAddress}`);
    const data = await res.json();
    const usd = Number(data?.pair?.priceUsd || 0);
    document.getElementById('price').innerText = usd ? `$${usd.toFixed(4)}` : 'Unavailable';
  } catch (e) {
    console.error(e);
    document.getElementById('price').innerText = 'Unavailable';
  }
}

getPrice();

if (window.ethereum) {
  window.ethereum.on('chainChanged', () => location.reload());
  window.ethereum.on('accountsChanged', () => location.reload());
}

// Connect wallet / Check balance / Refresh price (formerly inline onclick handlers)
const homeActions = { connect: connectWallet, balance: getBalance, price: getPrice };
document.querySelectorAll('[data-home-action]').forEach((button) => {
  const action = homeActions[button.getAttribute('data-home-action')];
  if (action) button.addEventListener('click', () => { action(); });
});

(function handleReferralRedirect() {
  const params = new URLSearchParams(window.location.search);
  const rawCode =
    params.get('ref') ||
    params.get('code') ||
    params.get('ant') ||
    params.get('invite') ||
    '';
  const antCode = rawCode.trim();
  if (!antCode) {
    return;
  }

  const src = (params.get('src') || 'google').toLowerCase();
  // Public store listing for the visitor's platform (assets/js/app-download.js); the Telegram
  // channel stays the fallback only for the sideload (APK) campaign.
  const app = window.AnetApp;
  const store = app ? (app.storeUrl(app.platform()) || app.PLAY_STORE) : 'https://play.google.com/store/apps/details?id=com.anetwork.app';
  const fallback = src === 'apk' ? 'https://t.me/A_Network_Community/8189' : store;

  const deepLink = `anetwork://invite?ref=${encodeURIComponent(antCode)}&src=${encodeURIComponent(src)}`;

  const fallbackTimer = window.setTimeout(() => {
    if (!document.hidden) {
      window.location.replace(fallback);
    }
  }, 1800);

  const cancelFallback = () => window.clearTimeout(fallbackTimer);
  window.addEventListener('blur', cancelFallback, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelFallback();
    }
  }, { once: true });

  window.location.href = deepLink;
})();
