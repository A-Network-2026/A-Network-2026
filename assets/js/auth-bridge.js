/* Bridge pages for A Network sign-in (auth/approve.html, auth/pi-callback.html). */
(function () {
  'use strict';

  var page = document.body.getAttribute('data-page');

  // QR codes on the sign-in page point here, so a phone camera can open the request in the app.
  if (page === 'approve') {
    var id = new URLSearchParams(window.location.search).get('r') || '';
    var link = document.getElementById('openApp');
    if (/^[A-Za-z0-9_-]{22}$/.test(id)) {
      link.href = 'anetwork://login?request=' + id;
    } else {
      link.hidden = true;
      document.getElementById('bridgeStatus').textContent = 'This sign-in code is not valid. Start again on the website.';
    }
  }

  // Pi Sign-in returns here with the result in the URL fragment, which never reaches any server.
  // Hand it to the A Network sign-in page, which completes it in the browser that started it.
  if (page === 'pi-callback') {
    if (window.location.hash.length > 1) {
      window.location.replace('https://api.a-network.net/oauth/pi/return' + window.location.hash);
    } else {
      document.getElementById('piStatus').textContent = 'Pi sign-in did not return a result. Start again on the A Network website.';
    }
  }
})();
