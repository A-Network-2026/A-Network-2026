/* Developer hub (developers/): a Copy button in the head of every code block.
 * Markup: <div class="code"><div class="code-head">curl</div><pre tabindex="0"><code>…</code></pre></div>
 * CSP-safe (script-src 'self', no inline code); without JavaScript the code stays selectable.
 * Tested in tests/frontend/developers.test.mjs. */
(function (global) {
  'use strict';
  const document = global.document;

  function copyText(text) {
    if (global.navigator && global.navigator.clipboard && global.isSecureContext) return global.navigator.clipboard.writeText(text);
    return new Promise((resolve, reject) => {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.className = 'sr';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) {}
      area.remove();
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  let status = null; // one polite live region tells screen readers that the copy worked
  function announce(text) {
    if (!status) {
      status = document.createElement('span');
      status.className = 'sr';
      status.setAttribute('role', 'status');
      document.body.appendChild(status);
    }
    status.textContent = text;
  }

  function addCopyButton(block) {
    const head = block.querySelector('.code-head');
    const pre = block.querySelector('pre');
    if (!head || !pre || head.querySelector('.copy-btn')) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-btn';
    button.textContent = 'Copy';
    let timer = 0;
    const show = (text) => {
      button.textContent = text;
      announce(text);
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = 'Copy'; }, 1600);
    };
    button.addEventListener('click', () => copyText(pre.textContent).then(() => show('Copied'), () => show('Select the text to copy')));
    head.appendChild(button);
    return button;
  }

  global.AnetDevelopers = { copyText, addCopyButton };
  if (document) document.querySelectorAll('.code').forEach(addCopyButton);
})(window);
