/*
 * Run a node page (a-network.net/node/): points the download links at the latest ANET Core release.
 * Without JavaScript, or if GitHub's API is unreachable, the links in the page (the current release) stay.
 * Only release assets of A-Network-2026/anet-chain are used.
 */
(function () {
  'use strict';
  const API = 'https://api.github.com/repos/A-Network-2026/anet-chain/releases/latest';
  const BASE = 'https://github.com/A-Network-2026/anet-chain/releases/download/';

  fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then((release) => {
      const tag = release && String(release.tag_name || '');
      if (!/^v\d+\.\d+\.\d+$/.test(tag) || !Array.isArray(release.assets)) return;
      const url = (suffix) => {
        const asset = release.assets.find((a) => a && a.name === `anet-core-${tag}-${suffix}`);
        const href = asset && String(asset.browser_download_url || '');
        return href.startsWith(`${BASE}${tag}/`) ? { href, size: Number(asset.size) || 0 } : null;
      };

      const exe = url('windows-x86_64-setup.exe');
      if (exe) {
        document.getElementById('win-download').href = exe.href;
        const mb = exe.size ? ` · ${Math.max(1, Math.round(exe.size / 1048576))} MB` : '';
        document.getElementById('win-version').textContent = `ANET Core ${tag}${mb} · Windows 10 and 11, 64-bit`;
      }
      document.querySelectorAll('[data-node-cmd]').forEach((el) => {
        const tarball = url(`${el.getAttribute('data-node-cmd')}.tar.gz`);
        if (tarball) el.textContent = el.textContent.replace(/https:\S+\.tar\.gz/, tarball.href);
      });
    })
    .catch(() => {});
})();
