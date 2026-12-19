/* Layer 1 seal check for whitepaper.html and its archived versions whitepaper-v<version>.html (Version 5.0,
   part E): hashes the exact bytes of the page it runs on in the browser, finds the version in
   whitepaper-seal.json and compares the digest with the ProtocolUpdate event recorded in that block on A Network
   Layer 1. */
(function () {
  'use strict';

  var box = document.getElementById('wp-seal');
  if (!box) return;
  var NODE = 'https://explorer.a-network.net';
  var title = box.querySelector('h4');
  var text = box.querySelector('p');

  function say(heading, message, tone) {
    title.textContent = heading;
    text.textContent = message;
    box.className = 'panel ' + ({ ok: 'panel-green', warn: 'panel-amber', bad: 'panel-red' }[tone] || 'panel-accent');
  }

  function hex(buffer) {
    return Array.from(new Uint8Array(buffer), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function attr(event, key) {
    return event && event.attributes ? String(event.attributes[key] || '') : '';
  }

  if (!window.crypto || !window.crypto.subtle || !window.fetch) {
    say('Layer 1 seal', 'This browser cannot compute SHA-256 here. Use the commands above.', 'warn');
    return;
  }
  say('Layer 1 seal', 'Checking this page against Layer 1…');

  Promise.all([
    fetch(location.href.split('#')[0], { cache: 'no-store' }).then(function (r) { return r.arrayBuffer(); })
      .then(function (bytes) { return crypto.subtle.digest('SHA-256', bytes); }).then(hex),
    fetch('whitepaper-seal.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { versions: [] }; }),
  ]).then(function (results) {
    var digest = results[0];
    var record = (results[1].versions || []).filter(function (v) { return v.document_sha256 === digest; })[0];
    if (!record) {
      say('Not sealed yet', 'This page has SHA-256 ' + digest + '. It is not recorded on Layer 1 yet; each version is sealed shortly after publication.', 'warn');
      return null;
    }
    return fetch(NODE + '/blocks/height/' + encodeURIComponent(record.block_height), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('block ' + r.status); return r.json(); })
      .then(function (block) {
        var events = (block && block.events) || [];
        var sealed = events.some(function (e) {
          return e.event_type === 'ProtocolUpdate' && attr(e, 'document_sha256') === digest && attr(e, 'version') === String(record.version);
        });
        if (sealed) {
          say('Sealed on Layer 1', 'Version ' + record.version + ' of this paper (SHA-256 ' + digest + ') is recorded in block ' + record.block_height + '. The page you are reading is that exact text.', 'ok');
        } else {
          say('Seal not confirmed', 'Block ' + record.block_height + ' does not contain this digest. Check by hand with the commands above.', 'bad');
        }
      });
  }).catch(function () {
    say('Could not check the seal', 'Layer 1 could not be reached from this browser. Check by hand with the commands above.', 'warn');
  });
})();
