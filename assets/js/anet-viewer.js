/**
 * anet-viewer.js — A Network full-screen image viewer, shared by the NFT Identity portal and the NFT Identity
 * gallery: pinch, wheel, double-click / double-tap, + − 0 and arrow keys, and drag. Focus stays inside while it
 * is open and returns to the opener. AnetViewer.open(button) shows the <img> inside the button, titled by the
 * button's data-title. The dialog is created on first use (class "viewer", styled by identity.css and
 * anet-ui.css). CSP-safe: no inline handlers, no eval. The zoom maths is exported for tests.
 */
(function (global) {
  'use strict';

  const ZOOM_MAX = 6;
  const ZOOM_TOGGLE = 2.5;
  const ZOOM_STEP = 1.5;

  // Scale 1–6× around a focal point given relative to the stage centre; while zoomed the image always covers
  // the middle of the stage. box = { width, height } of the image at 1× and { stageWidth, stageHeight }.
  function clampView(view, box) {
    const scale = Math.min(ZOOM_MAX, Math.max(1, Number(view && view.scale) || 1));
    const limitX = Math.max(0, (box.width * scale - box.stageWidth) / 2);
    const limitY = Math.max(0, (box.height * scale - box.stageHeight) / 2);
    const clamp = (value, limit) => Math.min(limit, Math.max(-limit, Number(value) || 0)) || 0;
    return { scale, x: clamp(view && view.x, limitX), y: clamp(view && view.y, limitY) };
  }

  function zoomTo(view, scale, focal, box) {
    const next = Math.min(ZOOM_MAX, Math.max(1, Number(scale) || 1));
    const f = focal || { x: 0, y: 0 };
    const k = next / view.scale;
    return clampView({ scale: next, x: f.x - (f.x - view.x) * k, y: f.y - (f.y - view.y) * k }, box);
  }

  // Double-click / double-tap: 2.5× at the point, or back to 1×.
  function toggleZoom(view, focal, box) {
    return view.scale > 1 ? clampView({ scale: 1, x: 0, y: 0 }, box) : zoomTo(view, ZOOM_TOGGLE, focal, box);
  }

  const v = {
    root: null, el: null, opener: null, view: { scale: 1, x: 0, y: 0 }, box: null,
    pointers: new Map(), gesture: null, lastTap: null, pointerType: '', level: '', inert: [],
  };
  const isOpen = () => Boolean(v.root) && !v.root.hidden;
  const api = { ZOOM_MAX, ZOOM_TOGGLE, ZOOM_STEP, clampView, zoomTo, toggleZoom, isOpen, open: openViewer, close: closeViewer };
  global.AnetViewer = api;

  const document = global.document;
  const touchFirst = () => Boolean(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);
  const icon = (path) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="' + path + '"/></svg>';
  const MARKUP = '<div class="viewer-bar"><h2 id="anet-viewer-title" class="viewer-title"></h2>'
    + '<button type="button" class="round viewer-close" aria-label="Close">' + icon('M6 6l12 12M18 6L6 18') + '</button></div>'
    + '<div class="viewer-stage"><img alt=""></div>'
    + '<div class="viewer-tools">'
    + '<button type="button" class="round viewer-out" aria-label="Zoom out">' + icon('M6 12h12') + '</button>'
    + '<span class="zoom-level" aria-live="polite">100%</span>'
    + '<button type="button" class="round viewer-in" aria-label="Zoom in">' + icon('M6 12h12M12 6v12') + '</button>'
    + '<button type="button" class="btn btn-alt btn-sm viewer-reset">Reset</button></div>'
    + '<p class="viewer-help"></p>';

  function build() {
    if (v.root) return;
    const root = document.createElement('div');
    root.className = 'viewer';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'anet-viewer-title');
    root.hidden = true;
    root.innerHTML = MARKUP;
    document.body.appendChild(root);
    const q = (selector) => root.querySelector(selector);
    v.root = root;
    v.el = {
      title: q('.viewer-title'), close: q('.viewer-close'), stage: q('.viewer-stage'), img: q('.viewer-stage img'),
      level: q('.zoom-level'), zoomIn: q('.viewer-in'), zoomOut: q('.viewer-out'), reset: q('.viewer-reset'), help: q('.viewer-help'),
    };
    wire();
  }

  // Everything else on the page is inert while the viewer is open.
  function setPageInert(on) {
    if (on) {
      v.inert = Array.from(document.body.children).filter((el) => el !== v.root && !el.hasAttribute('inert'));
      v.inert.forEach((el) => el.setAttribute('inert', ''));
    } else {
      v.inert.forEach((el) => el.removeAttribute('inert'));
      v.inert = [];
    }
  }

  function openViewer(button) {
    const img = button && button.querySelector('img');
    const src = img && img.getAttribute('src');
    if (!src || !document) return;
    build();
    const full = v.el.img;
    full.alt = img.alt || '';
    full.src = src;
    v.el.title.textContent = button.dataset.title || 'NFT Identity';
    v.el.help.textContent = touchFirst() ? 'Pinch or double-tap to zoom · drag to move' : 'Scroll or double-click to zoom · drag to move';
    v.opener = button;
    v.view = { scale: 1, x: 0, y: 0 };
    v.pointers.clear();
    v.gesture = null;
    v.lastTap = null;
    v.root.hidden = false;
    document.documentElement.classList.add('viewer-open');
    setPageInert(true);
    layout();
    if (!full.complete) full.addEventListener('load', layout, { once: true });
    v.el.close.focus();
  }

  function closeViewer() {
    if (!isOpen()) return;
    v.root.hidden = true;
    v.el.img.removeAttribute('src');
    document.documentElement.classList.remove('viewer-open');
    setPageInert(false);
    v.pointers.clear();
    v.gesture = null;
    const opener = v.opener;
    v.opener = null;
    if (opener && document.contains(opener) && !opener.hidden) opener.focus();
  }

  // Fits the image (square artwork, or its natural ratio) into the stage at 1× and keeps the zoom.
  function layout() {
    if (!isOpen()) return;
    const img = v.el.img;
    const rect = v.el.stage.getBoundingClientRect();
    const pad = rect.width < 600 ? 12 : 32;
    const ratio = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
    const maxW = Math.max(1, rect.width - pad * 2);
    const maxH = Math.max(1, rect.height - pad * 2);
    const width = Math.round(Math.min(maxW, maxH * ratio));
    const height = Math.round(width / ratio);
    img.style.width = width + 'px';
    img.style.height = height + 'px';
    img.style.marginLeft = -width / 2 + 'px';
    img.style.marginTop = -height / 2 + 'px';
    v.box = { width, height, stageWidth: rect.width, stageHeight: rect.height, left: rect.left, top: rect.top };
    setView(v.view);
  }

  function setView(view) {
    if (!v.box) return;
    v.view = clampView(view, v.box);
    const z = v.view;
    v.el.img.style.transform = 'translate(' + z.x.toFixed(1) + 'px, ' + z.y.toFixed(1) + 'px) scale(' + z.scale.toFixed(3) + ')';
    v.el.stage.classList.toggle('zoomed', z.scale > 1.001);
    const level = Math.round(z.scale * 100) + '%';
    if (v.level !== level) {
      v.level = level;
      v.el.level.textContent = level;
    }
    v.el.zoomOut.setAttribute('aria-disabled', String(z.scale <= 1.001));
    v.el.reset.setAttribute('aria-disabled', String(z.scale <= 1.001));
    v.el.zoomIn.setAttribute('aria-disabled', String(z.scale >= ZOOM_MAX - 0.001));
  }

  // A pointer position relative to the stage centre.
  function stagePoint(event) {
    const b = v.box;
    return { x: event.clientX - (b.left + b.stageWidth / 2), y: event.clientY - (b.top + b.stageHeight / 2) };
  }

  function onImage(point) {
    const z = v.view;
    const b = v.box;
    return Math.abs(point.x - z.x) <= (b.width * z.scale) / 2 && Math.abs(point.y - z.y) <= (b.height * z.scale) / 2;
  }

  function startGesture() {
    const points = Array.from(v.pointers.values());
    if (points.length >= 2) {
      const [a, b] = points;
      v.gesture = { type: 'pinch', start: v.view, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    } else if (points.length === 1) {
      v.gesture = { type: 'pan', start: v.view, from: points[0], moved: Boolean(v.gesture), at: Date.now() };
    } else {
      v.gesture = null;
    }
  }

  function zoomBy(factor) {
    setView(zoomTo(v.view, v.view.scale * factor, { x: 0, y: 0 }, v.box));
  }

  function onKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeViewer();
    } else if (event.key === 'Tab') {
      const items = Array.from(v.root.querySelectorAll('button')).filter((b) => !b.hidden);
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !v.root.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !v.root.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === '0') {
      event.preventDefault();
      setView({ scale: 1, x: 0, y: 0 });
    } else if (event.key.indexOf('Arrow') === 0 && v.view.scale > 1) {
      event.preventDefault();
      const step = 60;
      const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key] || [0, 0];
      setView({ scale: v.view.scale, x: v.view.x + d[0], y: v.view.y + d[1] });
    }
  }

  function wire() {
    const stage = v.el.stage;
    stage.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      if (stage.setPointerCapture) stage.setPointerCapture(event.pointerId);
      v.pointerType = event.pointerType;
      v.pointers.set(event.pointerId, stagePoint(event));
      v.gesture = null;
      startGesture();
      stage.classList.toggle('dragging', v.view.scale > 1.001);
    });
    stage.addEventListener('pointermove', (event) => {
      if (!v.pointers.has(event.pointerId) || !v.gesture) return;
      v.pointers.set(event.pointerId, stagePoint(event));
      const g = v.gesture;
      if (g.type === 'pinch' && v.pointers.size >= 2) {
        const [a, b] = Array.from(v.pointers.values());
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scale = Math.min(ZOOM_MAX, Math.max(1, g.start.scale * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist)));
        const k = scale / g.start.scale;
        setView({ scale, x: mid.x - (g.mid.x - g.start.x) * k, y: mid.y - (g.mid.y - g.start.y) * k });
      } else if (g.type === 'pan') {
        const p = v.pointers.get(event.pointerId);
        const dx = p.x - g.from.x;
        const dy = p.y - g.from.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) g.moved = true;
        if (v.view.scale > 1) setView({ scale: v.view.scale, x: g.start.x + dx, y: g.start.y + dy });
      }
    });
    const end = (event) => {
      if (!v.pointers.has(event.pointerId)) return;
      const g = v.gesture;
      const point = v.pointers.get(event.pointerId);
      v.pointers.delete(event.pointerId);
      const tap = event.type === 'pointerup' && g && g.type === 'pan' && !g.moved && Date.now() - g.at < 400;
      if (v.pointers.size > 0) {
        v.gesture = { type: 'pinch-end' };
        startGesture();
        return;
      }
      v.gesture = null;
      stage.classList.remove('dragging');
      if (!tap) return;
      if (event.pointerType === 'mouse') {
        if (!onImage(point)) closeViewer();
        return;
      }
      const last = v.lastTap;
      if (last && Date.now() - last.at < 320 && Math.hypot(point.x - last.x, point.y - last.y) < 32) {
        v.lastTap = null;
        setView(toggleZoom(v.view, point, v.box));
      } else {
        v.lastTap = { at: Date.now(), x: point.x, y: point.y };
      }
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('dblclick', (event) => {
      if (v.pointerType !== 'mouse') return;
      event.preventDefault();
      setView(toggleZoom(v.view, stagePoint(event), v.box));
    });
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? v.box.stageHeight : 1;
      const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0015));
      setView(zoomTo(v.view, v.view.scale * factor, stagePoint(event), v.box));
    }, { passive: false });
    v.root.addEventListener('keydown', onKey);
    v.el.close.addEventListener('click', closeViewer);
    v.el.zoomIn.addEventListener('click', () => zoomBy(ZOOM_STEP));
    v.el.zoomOut.addEventListener('click', () => zoomBy(1 / ZOOM_STEP));
    v.el.reset.addEventListener('click', () => setView({ scale: 1, x: 0, y: 0 }));
    v.el.img.addEventListener('dragstart', (event) => event.preventDefault());
    document.addEventListener('focusin', (event) => {
      if (isOpen() && !v.root.contains(event.target)) v.el.close.focus();
    });
    global.addEventListener('resize', layout);
  }
})(typeof window !== 'undefined' ? window : globalThis);
