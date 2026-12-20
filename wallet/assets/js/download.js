/* Download page: points ANET Core's links at the latest GitHub release.
 * Without JavaScript, or when GitHub's API is unreachable, the page keeps its links to the releases page.
 * Only release assets of A-Network-2026/anet-chain are used. Pure helpers: window.WalletDownload. */
(function (global) {
  'use strict';

  const API = 'https://api.github.com/repos/A-Network-2026/anet-chain/releases/latest';
  const BASE = 'https://github.com/A-Network-2026/anet-chain/releases/download/';
  const SUFFIX = {
    windows: 'windows-x86_64-setup.exe',
    macos: 'macos-arm64.tar.gz',
    linux: 'linux-x86_64.tar.gz',
    android: 'android-aarch64.tar.gz',
  };

  /** { tag, date, assets: { windows, macos, linux, android, sums } } from a GitHub release, or null. */
  function readRelease(release) {
    const tag = release && String(release.tag_name || '');
    if (!/^v\d+\.\d+\.\d+$/.test(tag) || !Array.isArray(release.assets)) return null;
    const find = (name) => {
      const asset = release.assets.find((a) => a && a.name === name);
      const href = asset && String(asset.browser_download_url || '');
      return href && href.startsWith(`${BASE}${tag}/`) ? { href, size: Number(asset.size) || 0 } : null;
    };
    const assets = {};
    for (const [key, suffix] of Object.entries(SUFFIX)) assets[key] = find(`anet-core-${tag}-${suffix}`);
    assets.sums = find('SHA256SUMS');
    const published = Date.parse(release.published_at || '');
    return { tag, date: Number.isFinite(published) ? new Date(published).toISOString().slice(0, 10) : '', assets };
  }

  global.WalletDownload = { readRelease };

  const document = global.document;
  if (!document || !document.getElementById('core-version')) return;

  fetch(API, { headers: { Accept: 'application/vnd.github+json' }, referrerPolicy: 'no-referrer' })
    .then((response) => (response.ok ? response.json() : null))
    .then((json) => {
      const release = readRelease(json);
      if (!release) return;
      document.getElementById('core-version').textContent = `${release.tag}${release.date ? ', ' + release.date : ''}`;
      document.querySelectorAll('[data-core-asset]').forEach((a) => {
        const asset = release.assets[a.getAttribute('data-core-asset')];
        if (!asset) return;
        a.href = asset.href;
        const size = a.querySelector('[data-core-size]');
        if (size && asset.size) size.textContent = asset.size < 1048576 ? `${Math.max(1, Math.round(asset.size / 1024))} KB` : `${Math.round(asset.size / 1048576)} MB`;
      });
    })
    .catch(() => { /* keep the static links to the releases page */ });
})(window);
