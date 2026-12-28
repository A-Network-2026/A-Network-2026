/**
 * ANET Core Wallet — sites that imitate A Network (S10). check(origin) → { level: 'block' | 'warn' | '', reason }.
 * 'block': a site on the scam list below. 'warn': a site that is not on a-network.net but uses its name, a typo of it
 * or digits for its letters (a-netw0rk.net, anetwork-wallet.com, a-network.net.verify.io).
 */
(function (global) {
  'use strict';

  var OFFICIAL = ['a-network.net']; // and its subdomains
  var BLOCKED = []; // exact hostnames reported as A Network scams
  var BRAND = 'anetwork';
  var DIGITS = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't' };

  function hostOf(origin) {
    try { return new URL(String(origin)).hostname.toLowerCase().replace(/\.$/, ''); } catch (_) { return ''; }
  }
  var fold = function (s) { return s.normalize('NFKC').toLowerCase().replace(/[013457]/g, function (d) { return DIGITS[d]; }).replace(/[^a-z]/g, ''); };

  // At most one letter added, dropped, replaced or two neighbours swapped, keeping the leading "a" (so not "network").
  function nearBrand(word) {
    if (word === BRAND) return true;
    if (word[0] !== 'a' || Math.abs(word.length - BRAND.length) > 1) return false;
    var a = word, b = BRAND, i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    var rest = function (x, y) { return a.slice(x) === b.slice(y); };
    return rest(i + 1, i + 1) || rest(i + 1, i) || rest(i, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(i + 2, i + 2));
  }

  function check(origin) {
    var host = hostOf(origin);
    if (!host || host === 'localhost') return { level: '', reason: '' };
    if (OFFICIAL.some(function (d) { return host === d || host.slice(-d.length - 1) === '.' + d; })) return { level: '', reason: '' };
    if (BLOCKED.indexOf(host) >= 0) return { level: 'block', reason: host + ' is a reported scam site. Nothing will be signed.' };
    var labels = host.split('.').slice(0, -1);
    var named = labels.some(function (l) { return nearBrand(fold(l)); }) || fold(labels.join('')).indexOf(BRAND) >= 0;
    return named
      ? { level: 'warn', reason: host + ' is not an A Network site but looks like one. A Network\'s sites are on a-network.net only.' }
      : { level: '', reason: '' };
  }

  global.AnetPhishing = { check: check, OFFICIAL: OFFICIAL, BLOCKED: BLOCKED };
})(typeof window !== 'undefined' ? window : this);
