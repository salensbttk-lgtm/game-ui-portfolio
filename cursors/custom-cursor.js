(() => {
  if (typeof window === 'undefined') return;
  const fineQuery = window.matchMedia?.('(pointer: fine)');
  if (!fineQuery || !fineQuery.matches) return;
  if (document.getElementById('monolith-cursor')) return;

  // The full-screen project and its host share one top-layer sprite. An
  // independent project tab (or a host without popovers) owns its own sprite.
  const projectFrame = window.frameElement;
  if (projectFrame?.matches('#azure-project .azure-project-frame > iframe')) {
    const host = projectFrame.ownerDocument.getElementById('monolith-cursor');
    if (host?.attachDetail) {
      host.attachDetail(window, projectFrame);
      return;
    }
  }

  const scriptEl = document.currentScript;
  const baseUrl = scriptEl?.src || window.location.href;
  const defaultSrc = new URL('./cursor-default@2x.png', baseUrl).href;
  const pointerSrc = new URL('./cursor-pointer@2x.png', baseUrl).href;

  // Hotspots on 36x36 CSS px canvas matching exact arrow apex (6,1) and 🤟 index tip (10,1)
  const HOTSPOT_DEFAULT = { x: 6, y: 1 };
  const HOTSPOT_POINTER = { x: 10, y: 1 };

  const INTERACTIVE_SELECTOR = [
    'a',
    'button:not(:disabled)',
    'summary',
    'label[for]',
    'select:not(:disabled)',
    'input[type="checkbox"]:not(:disabled)',
    'input[type="radio"]:not(:disabled)',
    'input[type="range"]:not(:disabled)',
    'input[type="color"]:not(:disabled)',
    '[role="button"]:not([aria-disabled="true"])',
    '[data-cursor="pointer"]',
    '.crt-row',
    '.crt-close',
    '.crt-dialog button',
    '.disc-index button',
    '.scene-btn',
    '.ctrl-check',
    '.project-launcher-close',
    '.azure-project-close',
    '.moon-gallery-card',
    '.moon-gallery-index button',
    '.moon-draw-controls button',
    '.pb-dual-screen',
    '.pb-fan-arrow',
    '.pb-reward-card',
    '.pb-tab-btn',
    '.pb-wing-card',
    '.portfolio-theme-fab',
    '.portfolio-theme-btn',
    '.portfolio-theme-foot button',
  ].join(',');

  const TEXT_SELECTOR = [
    'input[type="text"]',
    'input[type="search"]',
    'input[type="email"]',
    'input[type="url"]',
    'input[type="number"]',
    'textarea',
    '[contenteditable="true"]',
  ].join(',');

  const root = document.documentElement;
  const wrap = document.createElement('div');
  wrap.id = 'monolith-cursor';
  wrap.setAttribute('aria-hidden', 'true');

  const imgDefault = document.createElement('img');
  imgDefault.className = 'cc-default';
  imgDefault.alt = '';
  imgDefault.decoding = 'sync';
  imgDefault.src = defaultSrc;

  const imgPointer = document.createElement('img');
  imgPointer.className = 'cc-pointer';
  imgPointer.alt = '';
  imgPointer.decoding = 'sync';
  imgPointer.src = pointerSrc;

  wrap.append(imgDefault, imgPointer);

  const supportsPopover = typeof wrap.showPopover === 'function';
  if (supportsPopover) {
    wrap.setAttribute('popover', 'manual');
  }

  let mounted = false;
  let visible = false;
  let isPointer = false;
  let isText = false;
  let lastX = -200;
  let lastY = -200;
  let overStageCanvas = false;
  let lastPathInteractive = false;
  let stageEl = null;

  function promoteTopLayer() {
    if (!supportsPopover || !wrap.isConnected) return;
    try {
      if (wrap.matches(':popover-open')) wrap.hidePopover();
      wrap.showPopover();
    } catch {}
  }

  function mount() {
    if (mounted || !document.body) return;
    mounted = true;
    document.body.appendChild(wrap);
    root.classList.add('cc-active');
    promoteTopLayer();

    if (supportsPopover && wrap.matches(':popover-open')) {
      wrap.attachDetail = bindPointerEvents;
    }
    stageEl = document.getElementById('stage');
    if (stageEl) {
      new MutationObserver(() => {
        if (overStageCanvas) syncMode();
      }).observe(stageEl, { attributes: true, attributeFilter: ['class'] });
    }

    // Re-promote popover above any modal <dialog> when opened
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target.tagName === 'DIALOG' && m.target.hasAttribute('open')) {
          promoteTopLayer();
          break;
        }
      }
    }).observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
  }

  function stageIsInteractive() {
    if (!stageEl) stageEl = document.getElementById('stage');
    if (!stageEl) return false;
    const cl = stageEl.classList;
    if (cl.contains('dragging')) return false;
    if (cl.contains('disc-mode')) return cl.contains('disc-hit');
    return cl.contains('interactive-hit') || cl.contains('resume-hit');
  }

  function applyTransform() {
    const hs = isPointer ? HOTSPOT_POINTER : HOTSPOT_DEFAULT;
    wrap.style.transform = `translate3d(${(lastX - hs.x).toFixed(1)}px, ${(lastY - hs.y).toFixed(1)}px, 0)`;
  }

  function syncMode() {
    const nextPointer = !isText && (lastPathInteractive || (overStageCanvas && stageIsInteractive()));
    if (nextPointer !== isPointer) {
      isPointer = nextPointer;
      wrap.classList.toggle('is-pointer', isPointer);
      applyTransform();
    }
  }

  function show() {
    if (!visible && !isText) {
      visible = true;
      wrap.classList.add('is-visible');
    }
  }

  function hide() {
    if (visible) {
      visible = false;
      wrap.classList.remove('is-visible');
    }
  }

  function inspectPath(e, pageRoot) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    let hitText = false;
    let hitInteractive = false;
    let hitCanvas = false;
    let hitIframe = false;

    for (let i = 0; i < path.length; i++) {
      const node = path[i];
      if (!node || node.nodeType !== 1) continue;
      if (node.tagName === 'IFRAME') {
        // The child document will supply the actual hit target.
        if (node.matches('#azure-project .azure-project-frame > iframe')) return;
        hitIframe = true;
        break;
      }
      if (node.id === 'webgl-canvas') {
        hitCanvas = true;
      }
      if (!hitText && node.matches?.(TEXT_SELECTOR)) {
        hitText = true;
        break;
      }
      if (!hitInteractive && node.matches?.(INTERACTIVE_SELECTOR)) {
        hitInteractive = true;
      }
    }

    if (hitIframe) {
      hide();
      return;
    }

    overStageCanvas = hitCanvas && !hitInteractive;
    lastPathInteractive = hitInteractive;

    isText = hitText;
    pageRoot.classList.toggle('cc-text', isText);
    if (isText) hide();

    syncMode();
    if (!isText) show();
  }

  function bindPointerEvents(view, frame = null) {
    const doc = view.document;
    const pageRoot = doc.documentElement;
    if (frame) pageRoot.classList.add('cc-active');
    function track(e) {
      // Only the live chapter can update the cursor during a two-frame swap.
      if (frame && (frame.inert || !frame.isConnected)) return;
      if (e.pointerType === 'touch') { hide(); return; }
      if (!mounted) mount();
      // #azure-project and its iframe are full viewport and borderless.
      // Their client coordinates already match, with no layout read per move.
      lastX = e.clientX;
      lastY = e.clientY;
      inspectPath(e, pageRoot);
      applyTransform();
    }
    for (const type of ['pointerover', 'pointermove', 'pointerdown', 'pointerup']) {
      view.addEventListener(type, track, {capture:true, passive:true});
    }
    doc.addEventListener('pointerout', e => {
      if (e.relatedTarget || (frame && (frame.inert || !frame.isConnected))) return;
      pageRoot.classList.remove('cc-text');
      hide();
    }, true);
    view.addEventListener('blur', () => {
      if (!doc.hasFocus() && (!frame || (frame.isConnected && !frame.inert))) hide();
    });
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden && (!frame || (frame.isConnected && !frame.inert))) hide();
    });
  }

  bindPointerEvents(window);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
