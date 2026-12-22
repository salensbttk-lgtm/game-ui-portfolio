(() => {
  if (typeof window === 'undefined') return;
  const fineQuery = window.matchMedia?.('(pointer: fine)');
  if (!fineQuery || !fineQuery.matches) return;
  if (document.getElementById('monolith-cursor')) return;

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

  function inspectPath(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    let hitText = false;
    let hitInteractive = false;
    let hitCanvas = false;
    let hitIframe = false;

    for (let i = 0; i < path.length; i++) {
      const node = path[i];
      if (!node || node.nodeType !== 1) continue;
      if (node.tagName === 'IFRAME') {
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

    if (hitText !== isText) {
      isText = hitText;
      root.classList.toggle('cc-text', isText);
      if (isText) hide();
    }

    syncMode();
    if (!isText) show();
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      hide();
      return;
    }
    if (!mounted) mount();
    lastX = e.clientX;
    lastY = e.clientY;
    inspectPath(e);
    applyTransform();
  }, { capture: true, passive: true });

  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      hide();
      return;
    }
    if (!mounted) mount();
    lastX = e.clientX;
    lastY = e.clientY;
    inspectPath(e);
    applyTransform();
  }, { capture: true, passive: true });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return;
    if (mounted) {
      inspectPath(e);
      applyTransform();
    }
  }, { capture: true, passive: true });

  document.addEventListener('pointerout', (e) => {
    if (!e.relatedTarget) hide();
  }, true);

  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
