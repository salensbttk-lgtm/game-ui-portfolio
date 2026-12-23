(() => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(location.search);
  const forceMobile = params.get('mobile') === '1';
  const forceDesktop = params.get('desktop') === '1';
  const isCoarseSmall = window.matchMedia?.('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 820;
  const isMobileUa = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent) && window.innerWidth <= 900;
  const isMobile = !forceDesktop && (forceMobile || isCoarseSmall || isMobileUa);

  const queues = new WeakMap();
  function enqueue(img, port) {
    if (!port || !window.IntersectionObserver) { img.loading = 'eager'; return; }
    let queue = queues.get(port);
    if (!queue) {
      queue = new IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
          if (!isIntersecting) continue;
          queue.unobserve(target);
          target.loading = 'eager';
        }
      }, { root: port, rootMargin: '140% 0px' });
      queues.set(port, queue);
    }
    queue.observe(img);
  }

  // Catch even fast, cached failures before React has finished mounting.
  if (isMobile) {
    const link = [...document.querySelectorAll('link[data-cover]')].find(el => !el.media || matchMedia(el.media).matches);
    if (link) {
      const preview = new Image();
      preview.fetchPriority = 'high';
      preview.src = link.href.replace(/\.webp(?:\?.*)?$/, '-preview.webp');
      window.__coverPreview = preview;
    }
    const retry = img => {
      const raw = img.currentSrc || img.src;
      if (!raw || raw.startsWith('data:')) return;
      const url = new URL(raw, document.baseURI);
      url.searchParams.set('r', Date.now());
      // Retry the selected candidate, not a fallback ignored by srcset.
      img.removeAttribute('srcset');
      img.loading = 'eager';
      img.src = url.href;
    };
    document.addEventListener('error', event => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || !img.closest('.mp-detail')) return;
      if (!img.dataset.mpRetried) {
        img.dataset.mpRetried = '1';
        const old = img.src;
        setTimeout(() => { if (img.isConnected && old === img.src && !img.naturalWidth) retry(img); }, 250);
        return;
      }
      if (img.parentElement.querySelector('.mp-retry')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mp-retry';
      button.textContent = img.dataset.coverState === 'preview' ? '重试高清图' : '重新加载';
      button.onclick = e => { e.stopPropagation(); button.remove(); retry(img); };
      img.addEventListener('load', () => button.remove(), {once:true});
      img.parentElement.append(button);
    }, true);
  }

  function applyImageHints(img, isFirst) {
    if (!img || img.tagName !== 'IMG') return;
    if (img.closest('#monolith-cursor')) return;
    if (!img.hasAttribute('decoding')) img.decoding = 'async';

    const sizesAttr = img.getAttribute('sizes');
    if (sizesAttr && /^\s*auto\s*,/i.test(sizesAttr)) {
      img.setAttribute('sizes', sizesAttr.replace(/^\s*auto\s*,\s*/i, ''));
    }

    if (isMobile) {
      if (img.closest('.mp-hero-art')) {
        img.fetchPriority = 'high';
        img.loading = 'eager';
      } else if (img.closest('.mp-scrollport')) {
        if (!img.complete) {
          img.loading = 'lazy';
          enqueue(img, img.closest('.mp-scrollport'));
        }
      }
      return;
    }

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

  function preserveMobileParam(rootNode) {
    if (!forceMobile || !rootNode || !rootNode.querySelectorAll) return;
    rootNode.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
      if (href.includes('mobile=1')) return;
      try {
        const u = new URL(href, location.href);
        if (u.origin !== location.origin) return;
        u.searchParams.set('mobile', '1');
        a.setAttribute('href', u.pathname + u.search + u.hash);
      } catch {}
    });
  }

  function markImages(rootNode) {
    if (!rootNode || !rootNode.querySelectorAll) return;
    rootNode.querySelectorAll('img').forEach((img, idx) => applyImageHints(img, idx === 0));
    preserveMobileParam(rootNode);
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
            preserveMobileParam(node);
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
  // 2. Mobile-only Guard:
  //    - Zero WebGL contexts on mobile detail pages (static per-project Bayer
  //      smoke PNG replaces WebGL smoke; DitherFill runs 2D Canvas Bayer wipe).
  //    - Never clip an original without a painted reveal layer.
  //    - Never allow click-to-zoom lightbox hijacking; native scroll stays smooth.
  // ---------------------------------------------------------------------------
  if (!isMobile) return;

  document.documentElement.classList.add('mobile-perf');

  const style = document.createElement('style');
  style.textContent = `
    html.mobile-perf canvas.site-dither,
    html.mobile-perf canvas.moon-art-dots,
    html.mobile-perf canvas.moon-hero-reveal,
    html.mobile-perf canvas.dither-lens__canvas,
    html.mobile-perf .portfolio-crt-canvas,
    html.mobile-perf .crt-refresh-sweep,
    html.mobile-perf .crt-refresh-window,
    html.mobile-perf .mp-hero-bleed {
      display: none !important;
    }
    html.mobile-perf { --detail-smoke: url('../media/mobile-smoke-bg.png?v=20261223'); }
    @media (orientation:landscape) {
      html.mobile-perf { --detail-smoke: url('../media/mobile-smoke-bg-wide.png?v=20261223'); }
    }
    @media (min-width:600px) and (min-height:600px) {
      html.mobile-perf { --detail-smoke: url('../media/mobile-smoke-bg-tablet.png?v=20261223'); }
    }
    @media (min-width:600px) and (min-height:600px) and (orientation:landscape) {
      html.mobile-perf { --detail-smoke: url('../media/mobile-smoke-bg-tablet-wide.png?v=20261223'); }
    }
    html.mobile-perf body,
    html.mobile-perf .mp-detail {
      background-color: #07080A !important;
      background-image: var(--detail-smoke) !important;
      background-position: center center !important;
      background-size: cover !important;
      background-repeat: no-repeat !important;
      background-attachment: fixed !important;
      image-rendering: auto;
    }
    html.mobile-perf .mp-detail img,
    html.mobile-perf .mp-detail picture {
      image-rendering: auto;
    }
    html.mobile-perf .dither-reveal-image[data-dither-reveal="waiting"] > .dither-reveal__original {
      clip-path: none;
    }
    html.mobile-perf .mp-hero-art img[data-cover-state="waiting"],
    html.mobile-perf .mp-hero-art img[data-cover-state="preview"] { opacity: 0; }
    html.mobile-perf .mp-retry {
      position:absolute; inset:0; margin:auto; width:max-content; height:38px; z-index:6;
      background:#07080a; color:var(--mp-green); border:1px solid; padding:0 14px;
    }
    html.mobile-perf .mp-detail[data-reading] .mp-frame,
    html.mobile-perf:has(.mp-detail[data-reading]) .portfolio-theme-ui:not(:has(.portfolio-theme-drawer)) {
      visibility:hidden;
    }
    html.mobile-perf .mp-detail[data-scrolled] .mp-nav-links {
      background:var(--mp-bg, #07080a);
      box-shadow:0 0 12px 8px var(--mp-bg, #07080a);
    }
    html.mobile-perf canvas.dither-fill {
      image-rendering: pixelated;
    }
  `;
  document.head.appendChild(style);

  // Hide floating tools while reading down, restore them on an upward scroll.
  let last = 0, travel = 0;
  document.addEventListener('scroll', event => {
    const port = event.target;
    if (!port.matches?.('.mp-scrollport')) return;
    const page = port.closest('.mp-detail');
    if (!page) return;
    const y = Math.max(0, port.scrollTop);
    const dy = y - last;
    travel = Math.sign(dy) === Math.sign(travel) ? travel + dy : dy;
    last = y;
    page.toggleAttribute('data-scrolled', y > 48);
    if (y <= 48 || travel < -12) page.removeAttribute('data-reading');
    else if (travel > 12 && !page.querySelector('.mp-nav :focus-visible')) page.setAttribute('data-reading', '');
  }, {capture:true, passive:true});

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (
      (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') &&
      (
        this.classList.contains('site-dither') ||
        this.classList.contains('moon-art-dots') ||
        this.classList.contains('portfolio-crt-canvas') ||
        this.classList.contains('dither-lens__canvas') ||
        this.classList.contains('dither-fill')
      )
    ) {
      return null;
    }
    return origGetContext.call(this, type, attrs);
  };
})();
