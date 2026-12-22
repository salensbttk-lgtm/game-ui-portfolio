(() => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(location.search);
  const forceMobile = params.get('mobile') === '1';
  const forceDesktop = params.get('desktop') === '1';
  const isCoarseSmall = window.matchMedia?.('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 820;
  const isMobileUa = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent) && window.innerWidth <= 900;
  const isMobile = !forceDesktop && (forceMobile || isCoarseSmall || isMobileUa);

  // ---------------------------------------------------------------------------
  // 1. Universal (Desktop + Mobile): Async decode + lazy load below-the-fold
  //    images so entering a project page never stutters from concurrent decodes.
  //    Visual output is 100% identical; hero images stay eager.
  // ---------------------------------------------------------------------------
  function applyImageHints(img, isFirst) {
    if (!img || img.tagName !== 'IMG') return;
    if (img.closest('#monolith-cursor')) return;
    if (!img.hasAttribute('decoding')) img.decoding = 'async';
    if (img.hasAttribute('loading')) return;
    const isHero = isFirst || !!img.closest('.mp-hero-art, .hero, [data-hero], header');
    if (isHero) {
      img.loading = 'eager';
      return;
    }
    const rect = img.getBoundingClientRect ? img.getBoundingClientRect() : null;
    if (rect && rect.height > 0 && rect.top < window.innerHeight * 1.15) {
      img.loading = 'eager';
    } else {
      img.loading = 'lazy';
    }
  }

  function markImages(rootNode) {
    if (!rootNode || !rootNode.querySelectorAll) return;
    const imgs = rootNode.querySelectorAll('img');
    imgs.forEach((img, idx) => applyImageHints(img, idx === 0));
  }

  function observeImages() {
    if (!document.body) return;
    markImages(document.body);
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.tagName === 'IMG') {
            applyImageHints(node, false);
          } else if (node.querySelectorAll) {
            node.querySelectorAll('img').forEach((img) => applyImageHints(img, false));
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observeImages, { once: true });
  } else {
    observeImages();
  }

  // ---------------------------------------------------------------------------
  // 2. Mobile-only GPU Guard: Disable heavy continuous WebGL background canvases
  //    & CRT sweeps on mobile GPUs while keeping desktop visuals 100% untouched.
  // ---------------------------------------------------------------------------
  if (!isMobile) return;

  document.documentElement.classList.add('mobile-perf');

  const style = document.createElement('style');
  style.textContent = `
    html.mobile-perf canvas.site-dither,
    html.mobile-perf .portfolio-crt-canvas,
    html.mobile-perf .crt-refresh-sweep,
    html.mobile-perf .crt-refresh-window {
      display: none !important;
    }
    html.mobile-perf body,
    html.mobile-perf .mp-detail {
      background:
        radial-gradient(ellipse 90% 45% at 50% 0%, rgba(192, 255, 4, 0.05), transparent 68%),
        #090b0a !important;
    }
  `;
  document.head.appendChild(style);

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (
      (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') &&
      (this.classList.contains('site-dither') || this.classList.contains('portfolio-crt-canvas'))
    ) {
      return null;
    }
    return origGetContext.call(this, type, attrs);
  };
})();
