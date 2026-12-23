(() => {
  if (!window.__MOBILE_LITE__) return;

  const HANDOFF_KEY = 'piggy-dither-handoff';
  const BAYER8 = [
     0,32, 8,40, 2,34,10,42,
    48,16,56,24,50,18,58,26,
    12,44, 4,36,14,46, 6,38,
    60,28,52,20,62,30,54,22,
     3,35,11,43, 1,33, 9,41,
    51,19,59,27,49,17,57,25,
    15,47, 7,39,13,45, 5,37,
    63,31,55,23,61,29,53,21,
  ];

  // Keep both transfers off screen. Some WebKit versions paint a partially
  // downloaded baseline JPEG even when its final height is already known.
  function createResumeReader(modal) {
    let page = modal.querySelector('#ma-resume-img');
    const status = modal.querySelector('[role="status"]');
    const retry = modal.querySelector('[data-resume-retry]');
    const previewURL = './mobile-thumbs/resume-preview.webp?v=20261223';
    const originalURL = './resume-a4.jpg?v=20261222-qinrui';
    let quality = 0, preview, opening, needsRetry = false;
    let resolvePaint;
    const painted = new Promise(resolve => { resolvePaint = resolve; });

    async function load(url, level, priority, timeout) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      let src;
      try {
        const response = await fetch(url, {priority, signal:controller.signal});
        if (response.status !== 200) return false;
        const file = await response.blob();
        // A server can also end a chunked response early with status 200.
        if (level === 2) {
          const end = new Uint8Array(await file.slice(-2).arrayBuffer());
          if (end[0] !== 255 || end[1] !== 217) return false;
        }
        if (quality >= level) return true;
        const image = new Image();
        image.alt = page.alt;
        image.id = page.id;
        image.decoding = 'async';
        src = URL.createObjectURL(file);
        image.src = src;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) return false;
        if (quality < level) {
          const previous = page;
          previous.replaceWith(image);
          page = image;
          quality = level;
          src = null;
          if (previous.src.startsWith('blob:')) URL.revokeObjectURL(previous.src);
          status.hidden = true;
          resolvePaint();
        }
        return true;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
        if (src) URL.revokeObjectURL(src);
      }
    }

    function prepare(idle = false) {
      if (quality) return Promise.resolve(true);
      if (!preview) {
        preview = load(previewURL, 1, idle ? 'low' : 'high', 5500)
          .finally(() => { preview = null; });
      }
      return preview;
    }
    async function read() {
      retry.hidden = true;
      const hint = setTimeout(() => { if (!quality) status.hidden = false; }, 520);
      const low = prepare();
      // Give the small copy a head start on slow links, but never let a
      // missing preview block the original.
      await Promise.race([low, new Promise(done => setTimeout(done, 850))]);
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        if (attempt) await new Promise(done => setTimeout(done, 420));
        const refresh = needsRetry || attempt ? '&r=' + Date.now() : '';
        ok = await load(originalURL + refresh, 2, 'high', 12000);
        if (!ok && !quality) prepare();
      }
      clearTimeout(hint);
      needsRetry = !ok;
      status.hidden = true;
      if (!ok) {
        retry.textContent = quality ? '重试高清图' : '重新加载简历';
        retry.hidden = false;
        resolvePaint();
      }
    }
    function open() {
      if (!opening && quality < 2) opening = read().finally(() => { opening = null; });
    }
    retry.addEventListener('click', open);
    window.__stageReady?.then(() => {
      const warm = () => {
        if (!document.hidden && !navigator.connection?.saveData && !document.querySelector('.ma-overlay.is-open')) prepare(true);
      };
      if (window.requestIdleCallback) requestIdleCallback(warm, {timeout:1800});
      else setTimeout(warm, 450);
    });
    return {open, painted};
  }

  const DISCS = [
    {
      num: '01',
      title: '嫦娥 · 金秋追月',
      sub1: '围绕嫦娥展开的中秋角色活动，涵盖主界面、召唤与兑换。',
      sub2: '月夜深蓝配国风纹样，用暖金高亮自然托出奖励与操作。',
      tl1: 'DISC 01 // MC-001',
      tl2: 'MOON CHASER · EVENT UI',
      br1: 'VISUAL DIRECTION · HUD',
      br2: 'CLICK DISC TO LAUNCH ↗',
      discImg: './disc-tray/assets/fronts/01.webp',
      href: './projects/moon-chase/view/index.html',
    },
    {
      num: '02',
      title: '猪猪消除战',
      sub1: '以“小猪全球冒险”为主题的 3D 立体三消休闲全套界面。',
      sub2: '圆润玩具质感配明亮轻快 UI，热闹画面里一眼看清目标。',
      tl1: 'DISC 02 // MP-002',
      tl2: 'MATCH PIGGY · 3D MATCH',
      br1: 'GAME UI · CASUAL HUD',
      br2: 'CLICK DISC TO LAUNCH ↗',
      discImg: './disc-tray/assets/fronts/02.webp',
      href: './projects/azure-gift/view/index.html',
    },
    {
      num: '03',
      title: '钻石充值',
      sub1: '夏日棋牌商业化活动，串联周周卡、甜心好礼与翻牌玩法。',
      sub2: '避开红金厚重感，用清透冰蓝和票券排版让档位清爽好懂。',
      tl1: 'DISC 03 // DT-003',
      tl2: 'DIAMOND TOP-UP · UI',
      br1: 'MONETIZATION · MOTION',
      br2: 'CLICK DISC TO LAUNCH ↗',
      discImg: './disc-tray/assets/fronts/03.webp',
      href: './projects/diamond-topup/view/index.html',
    },
    {
      num: '04',
      title: '商业化活动设计',
      sub1: '涵盖日常促销、开局礼包与限时抢购的 6 套商业化弹窗。',
      sub2: '共用宝箱档位结构，切换电音、国潮与波普画风保持新鲜。',
      tl1: 'DISC 04 // EO-004',
      tl2: 'EVENTS & OFFERS · UI',
      br1: 'LIVE-OPS · PACKAGING',
      br2: 'CLICK DISC TO LAUNCH ↗',
      discImg: './disc-tray/assets/fronts/04.webp',
      href: './projects/events-offers/view/index.html',
    },
    {
      num: '05',
      title: '每日充值',
      sub1: '面向日常留存的星月累充抽奖，含星辰与月光双阶藏宝阁。',
      sub2: '用星云弧阵替代生硬方格转盘，赋予每日充值轻盈仪式感。',
      tl1: 'DISC 05 // DT-005',
      tl2: 'DAILY TOP-UP · VAULT',
      br1: 'DAILY LOOP · UX FLOW',
      br2: 'CLICK DISC TO LAUNCH ↗',
      discImg: './disc-tray/assets/fronts/05.webp',
      href: './projects/daily-topup/view/index.html',
    },
  ];

  const isForcedMobile = new URLSearchParams(location.search).get('mobile') === '1';
  const linkSuffix = isForcedMobile ? '?mobile=1' : '';

  const CLOSE_BTN_HTML = (id, label) => `
    <button type="button" class="ma-close-btn notranslate" id="${id}" translate="no" aria-label="${label}">
      <span class="cb tl"></span><span class="cb tr"></span>
      <span class="cb bl"></span><span class="cb br"></span>
      <span class="close-label" aria-hidden="true"></span>
    </button>
  `;

  function buildValleySvg() {
    const lines = [];
    for (let i = 0; i < 7; i++) {
      const y = 8 + i * 10.5;
      const amp = 4 + (i % 3) * 2.5;
      const pts = [];
      for (let s = 0; s <= 12; s++) {
        const x = (s / 12) * 180;
        const dip = Math.sin((s / 12) * Math.PI) * (9 + i * 1.4);
        const ridge = Math.sin(s * 1.3 + i * 0.9) * amp * 0.45;
        pts.push(`${x.toFixed(1)},${(y + dip + ridge).toFixed(1)}`);
      }
      lines.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="rgba(244,247,248,${(0.22 + i * 0.08).toFixed(2)})" stroke-width="0.9"/>`);
    }
    return `<svg class="ma-valley-svg" viewBox="0 0 180 86" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
  }

  // Lightweight 2D Canvas 8x8 Bayer #C0FF04 Transition (Zero WebGL, ~0.2ms/frame)
  function createBayerCurtain() {
    let canvas = document.getElementById('ma-bayer-curtain');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'ma-bayer-curtain';
      document.body.appendChild(canvas);
    }
    const ctx = canvas.getContext('2d', { alpha: true });
    let raf = 0;

    function run(mode, durationMs, onDone) {
      if (!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        canvas.classList.remove('is-active');
        onDone?.();
        return;
      }
      cancelAnimationFrame(raf);
      const aspect = Math.max(0.35, Math.min(3, window.innerWidth / Math.max(1, window.innerHeight)));
      const h = aspect < 1 ? 168 : 108;
      const w = Math.max(64, Math.round(h * aspect));
      canvas.width = w;
      canvas.height = h;
      const img = ctx.createImageData(w, h);
      const data = img.data;
      canvas.classList.add('is-active');

      const t0 = performance.now();
      const spread = 0.44;
      const draw = (now) => {
        const raw = Math.min(1, (now - t0) / durationMs);
        const p = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
        const cover = mode === 'cover' ? p : 1 - p;
        for (let y = 0; y < h; y++) {
          const by = (y & 7) << 3;
          const ny = y / h;
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) << 2;
            const wave = 0.5 + 0.3 * Math.sin(x * 0.06 + ny * 2.8) + 0.2 * Math.cos(y * 0.05 - (x / w) * 3.4);
            const level = cover * (1 + spread) - (1 - wave) * spread;
            const thr = (BAYER8[by | (x & 7)] + 0.5) / 64;
            if (level >= thr) {
              data[idx] = 192;
              data[idx + 1] = 255;
              data[idx + 2] = 4;
              data[idx + 3] = 255;
            } else {
              data[idx + 3] = 0;
            }
          }
        }
        ctx.putImageData(img, 0, 0);
        if (raw < 1) {
          raf = requestAnimationFrame(draw);
        } else {
          if (mode === 'reveal') {
            canvas.classList.remove('is-active');
            ctx.clearRect(0, 0, w, h);
          }
          onDone?.();
        }
      };
      if (mode === 'reveal') draw(t0);
      else raf = requestAnimationFrame(draw);
    }

    return { run };
  }

  function render() {
    if (document.getElementById('mobile-archive')) return;

    const bayerCurtain = createBayerCurtain();
    let navigating = false;
    function navigateWithBayer(href) {
      if (navigating || !href || href === '#') return;
      navigating = true;
      try {
        const archive = {overlay:activeOverlay?.id, disc:currentDisc};
        history.replaceState({...history.state,archive},'');
      } catch {}
      const parsed = new URL(href, location.href);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        window.location.assign(parsed.href);
        return;
      }
      try {
        sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({
          mode: 'wipe',
          url: parsed.pathname + parsed.search + parsed.hash,
          time: Date.now(),
          label: '',
        }));
      } catch {}
      bayerCurtain.run('cover', 290, () => {
        window.location.assign(parsed.href);
      });
    }

    const root = document.createElement('div');
    root.id = 'mobile-archive';
    root.innerHTML = `
      <!-- Static 2:1 Horizontal Scrollable Hardware Stage (Zero 3D Tilt / Zero Gyro) -->
      <div class="ma-scroll-stage" id="ma-scroll-stage">
        <div class="ma-scroll-track">
          <div class="ma-scene-canvas" id="ma-scene-canvas">
            <img class="ma-scene-img" src="${window.__mobileStage}" alt="复古 3D 硬件作品集场景" decoding="async" fetchpriority="high">
            <button type="button" class="ma-hotspot" data-target="discs" aria-label="打开选碟展廊">
              <span class="ma-pin"><i class="ma-pin-dot"></i>光碟 01–05</span>
            </button>
            <button type="button" class="ma-hotspot" data-target="resume" aria-label="查看个人简历">
              <span class="ma-pin"><i class="ma-pin-dot"></i>简历</span>
            </button>
            <button type="button" class="ma-hotspot" data-target="crt" aria-label="打开 CRT 菜单">
              <span class="ma-pin"><i class="ma-pin-dot"></i>CRT 菜单</span>
            </button>
          </div>
        </div>
      </div>

      <div class="ma-atmosphere"></div>
      <div class="ma-ruler left"></div>
      <div class="ma-ruler right"></div>

      <!-- Home Editorial HUD (Portrait: Mobile HUD | Landscape: Full Desktop #archive-hud Layout) -->
      <header class="ma-hud-top">
        <div class="ma-brand">
          <h1>PORTFOLIO</h1>
          <p class="ma-brand-exp">// Portfolio expedition · 2026</p>
          <p class="ma-brand-desc">精选游戏 UI 档案 · 01 → 05</p>
        </div>
        <div class="ma-top-right">
          <section class="ma-telemetry" aria-label="遥测">
            <dl>
              <dt>VIEW</dt><dd id="ma-pan-readout">CENTER · 2:1 PAN</dd>
              <dt>TEMP</dt><dd>-42.6 °C · STATIC</dd>
            </dl>
            <p class="ma-hud-target" id="ma-hud-target">/// TARGET · STANDBY</p>
          </section>
        </div>
      </header>

      <!-- Desktop-style Left Disc Index (Shown in Landscape) -->
      <nav class="ma-disc-index" id="ma-disc-index" aria-label="光碟索引">
        ${DISCS.map((d, i) => `
          <button type="button" data-idx="${i}">
            <span>${d.num}</span>
            <span class="ma-disc-name">${d.tl2.split(' · ')[0]}</span>
          </button>
        `).join('')}
      </nav>

      <!-- Desktop-style Bottom-Left Guide & Bottom-Right Valley Widget (Shown in Landscape) -->
      <aside class="ma-desktop-guide">
        <span class="ma-dg-line">左右滑动浏览场景 · 点击标签或目录进入</span>
        <div class="ma-dg-progress">
          <span class="ma-dg-bars" id="ma-dg-bars">${DISCS.map(() => '<i></i>').join('')}</span>
          <span id="ma-dg-count">0/5</span>
        </div>
      </aside>

      <aside class="ma-valley-widget" aria-label="风况与雪谷地形">
        <header><span>WIND · 14.2 M/S</span><strong>LIVE</strong></header>
        ${buildValleySvg()}
        <footer><span>TOPO // VALLEY_09</span><span>N31.2° E121.4°</span></footer>
      </aside>

      <footer class="ma-hud-bottom">
        <div class="ma-hint-line">左右滑动浏览场景 · 点击标签进入</div>
        <div class="ma-dock">
          <button type="button" class="ma-dock-btn primary" id="ma-dock-discs">选碟展廊 01–05</button>
          <button type="button" class="ma-dock-btn" id="ma-dock-crt">CRT 菜单</button>
          <button type="button" class="ma-dock-btn" id="ma-dock-resume">简历</button>
        </div>
      </footer>

      <!-- OVERLAY 1: Mobile Disc Showcase Gallery (Swipeable Circular Discs) -->
      <section class="ma-overlay" id="ma-disc-gallery" aria-label="光盘作品展廊" aria-hidden="true">
        ${CLOSE_BTN_HTML('ma-gallery-close', '关闭光盘展廊')}
        <div class="ma-gallery-layout">
          <header class="ma-gallery-head">
            <div class="ma-gallery-kicker" id="ma-g-kicker">光碟 01 / 05</div>
            <h2 id="ma-g-title"></h2>
            <p><span id="ma-g-sub1"></span><br><span id="ma-g-sub2"></span></p>
          </header>

          <div class="ma-carousel-stage" id="ma-carousel-stage">
            <button type="button" class="ma-nav-arrow prev" id="ma-disc-prev" aria-label="上一张光盘">
              <svg viewBox="0 0 22 34"><rect x="14.5" y="1.5" width="4.4" height="4.4"/><rect x="8.2" y="8.0" width="4.4" height="4.4"/><rect x="2.0" y="14.6" width="4.4" height="4.4"/><rect x="8.2" y="21.2" width="4.4" height="4.4"/><rect x="14.5" y="27.8" width="4.4" height="4.4"/></svg>
            </button>
            <div class="ma-disc-track" id="ma-disc-track">
              ${DISCS.map((d, idx) => `
                <button type="button" class="ma-disc-slide" data-idx="${idx}" aria-label="${d.title}">
                  <div class="ma-disc-plate">
                    <img src="${d.discImg}" alt="${d.title}" loading="lazy" decoding="async">
                  </div>
                </button>
              `).join('')}
            </div>
            <button type="button" class="ma-nav-arrow next" id="ma-disc-next" aria-label="下一张光盘">
              <svg viewBox="0 0 22 34"><rect x="3.1" y="1.5" width="4.4" height="4.4"/><rect x="9.4" y="8.0" width="4.4" height="4.4"/><rect x="15.6" y="14.6" width="4.4" height="4.4"/><rect x="9.4" y="21.2" width="4.4" height="4.4"/><rect x="3.1" y="27.8" width="4.4" height="4.4"/></svg>
            </button>
          </div>

          <div class="ma-gallery-foot">
            <div class="ma-callouts">
              <div class="ma-callout-col">
                <strong id="ma-g-tl1"></strong>
                <span id="ma-g-tl2"></span>
              </div>
              <div class="ma-callout-col right">
                <strong id="ma-g-br1"></strong>
                <span id="ma-g-br2"></span>
              </div>
            </div>
            <a class="ma-enter-btn" id="ma-g-enter" href="#">点击进入项目详情 ↗</a>
            <div class="ma-dots-row">
              <span>左右滑动切换光盘 · 点击光盘打开</span>
              <div class="ma-dots" id="ma-g-dots">
                ${DISCS.map(() => '<i></i>').join('')}
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- OVERLAY 2: Mobile CRT Fullscreen Menu -->
      <section class="ma-overlay" id="ma-crt-overlay" aria-label="CRT 作品目录" aria-hidden="true">
        ${CLOSE_BTN_HTML('ma-crt-close', '关闭 CRT 菜单')}
        <div class="ma-crt-inner">
          <div class="ma-crt-mast">
            <div class="en">PORTFOLIO</div>
            <div class="zh">作品集</div>
            <div class="yr">ARCHIVE // 2026</div>
          </div>
          <nav class="ma-crt-menu" aria-label="作品目录">
            ${DISCS.map((d) => `
              <a class="ma-crt-row" href="${d.href}${linkSuffix}">
                <span>${d.title}</span>
                <span class="dots"></span>
                <span class="num">${d.num}</span>
              </a>
            `).join('')}
          </nav>
        </div>
      </section>

      <!-- OVERLAY 3: Mobile Fullscreen Resume Reader -->
      <section class="ma-overlay" id="ma-resume-modal" aria-label="个人简历" aria-hidden="true">
        ${CLOSE_BTN_HTML('ma-resume-close', '关闭简历')}
        <span class="ma-resume-hint" role="status" hidden>简历加载中…</span>
        <button class="ma-resume-hint" type="button" data-resume-retry hidden>重新加载简历</button>
        <div class="ma-resume-scroll">
          <img id="ma-resume-img" alt="秦瑞 个人简历" decoding="async">
        </div>
      </section>
    `;

    document.body.prepend(root);

    // =========================================================================
    // 1. STATIC HORIZONTAL SCROLL STAGE (Auto-Centered on Computer Rig)
    // =========================================================================
    const scrollStage = document.getElementById('ma-scroll-stage');
    const stageImg = root.querySelector('.ma-scene-img');
    window.__stageReady.then(() => {
      if (stageImg.getAttribute('src') !== window.__mobileStage) stageImg.src = window.__mobileStage;
    });
    const panReadout = document.getElementById('ma-pan-readout');
    const seenDiscs = new Set();
    const dgBars = [...document.querySelectorAll('#ma-dg-bars i')];
    const dgCount = document.getElementById('ma-dg-count');
    const discIndexBtns = [...document.querySelectorAll('#ma-disc-index button')];

    function centerStage() {
      const maxScroll = Math.max(0, scrollStage.scrollWidth - scrollStage.clientWidth);
      const panGuide = maxScroll > 1 ? '左右滑动浏览场景 · ' : '';
      root.querySelector('.ma-hint-line').textContent = panGuide + '点击标签进入';
      root.querySelector('.ma-dg-line').textContent = panGuide + '点击标签或目录进入';
      if (panReadout) panReadout.textContent = maxScroll > 1 ? 'CENTER · 2:1 PAN' : 'CENTER · STATIC';
      // Center on x = 50% (CRT monitor + resume + PC chassis dead-center)
      scrollStage.scrollLeft = Math.round(maxScroll * 0.5);
    }
    centerStage();
    requestAnimationFrame(centerStage);
    window.addEventListener('resize', centerStage, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(centerStage, 80), { passive: true });

    // Optional mouse drag-to-scroll for desktop ?mobile=1 previews (touch uses native scroll)
    let mouseDrag = false, mouseStartX = 0, mouseStartScroll = 0, mouseMoved = false;
    scrollStage.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      mouseDrag = true;
      mouseMoved = false;
      mouseStartX = e.clientX;
      mouseStartScroll = scrollStage.scrollLeft;
    });
    window.addEventListener('pointermove', (e) => {
      if (!mouseDrag) return;
      const dx = e.clientX - mouseStartX;
      if (Math.abs(dx) > 6) mouseMoved = true;
      if (mouseMoved) scrollStage.scrollLeft = mouseStartScroll - dx;
    });
    window.addEventListener('pointerup', () => { mouseDrag = false; });

    scrollStage.addEventListener('scroll', () => {
      if (!panReadout) return;
      const maxScroll = Math.max(1, scrollStage.scrollWidth - scrollStage.clientWidth);
      const pct = Math.round(((scrollStage.scrollLeft / maxScroll) - 0.5) * 100);
      panReadout.textContent = pct === 0 ? 'CENTER · 2:1 PAN' : `PAN ${pct > 0 ? '+' : ''}${pct}% · STATIC`;
    }, { passive: true });

    // =========================================================================
    // 2. OVERLAY CONTROLLER (Disc Gallery / CRT Menu / Resume Reader)
    // =========================================================================
    const galleryEl = document.getElementById('ma-disc-gallery');
    const crtEl = document.getElementById('ma-crt-overlay');
    const resumeEl = document.getElementById('ma-resume-modal');
    const resume = createResumeReader(resumeEl);

    let activeOverlay = null;
    let galleryRaf = 0;

    function openOverlay(el) {
      [galleryEl, crtEl, resumeEl].forEach((ov) => {
        const show = ov === el;
        ov.classList.toggle('is-open', show);
        ov.setAttribute('aria-hidden', show ? 'false' : 'true');
      });
      activeOverlay = el;
      if (el === resumeEl) resume.open();
      if (el === galleryEl) kickGallery();
      else if (galleryRaf) { cancelAnimationFrame(galleryRaf); galleryRaf = 0; }
    }
    function closeAll() {
      openOverlay(null);
    }

    // Bind Hardware Hotspots + Bottom Dock + Landscape Disc Index
    root.querySelectorAll('.ma-hotspot').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (mouseMoved) { mouseMoved = false; return; }
        const t = btn.dataset.target;
        if (t === 'discs') openGallery(0);
        else if (t === 'crt') openOverlay(crtEl);
        else if (t === 'resume') openOverlay(resumeEl);
      });
    });

    discIndexBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx) || 0;
        openGallery(idx);
      });
    });

    document.getElementById('ma-dock-discs').addEventListener('click', () => openGallery(currentDisc));
    document.getElementById('ma-dock-crt').addEventListener('click', () => openOverlay(crtEl));
    document.getElementById('ma-dock-resume').addEventListener('click', () => openOverlay(resumeEl));
    document.getElementById('ma-gallery-close').addEventListener('click', closeAll);
    document.getElementById('ma-crt-close').addEventListener('click', closeAll);
    document.getElementById('ma-resume-close').addEventListener('click', closeAll);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeOverlay) closeAll();
    });

    // =========================================================================
    // 3. SWIPEABLE COVERFLOW DISC GALLERY (On-Demand rAF — Zero Idle Drain)
    // =========================================================================
    const slides = [...document.querySelectorAll('.ma-disc-slide')];
    const dots = [...document.querySelectorAll('#ma-g-dots i')];
    const carouselStage = document.getElementById('ma-carousel-stage');
    const gKicker = document.getElementById('ma-g-kicker');
    const gTitle = document.getElementById('ma-g-title');
    const gSub1 = document.getElementById('ma-g-sub1');
    const gSub2 = document.getElementById('ma-g-sub2');
    const gTl1 = document.getElementById('ma-g-tl1');
    const gTl2 = document.getElementById('ma-g-tl2');
    const gBr1 = document.getElementById('ma-g-br1');
    const gBr2 = document.getElementById('ma-g-br2');
    const gEnter = document.getElementById('ma-g-enter');

    const N = DISCS.length;
    let currentDisc = 0;
    let carouselPos = 0;
    let carouselTarget = 0;
    let swipeActive = false;
    let swipeStartX = 0;
    let swipeBasePos = 0;
    let swipeMoved = false;

    function wrapIdx(i) {
      return ((i % N) + N) % N;
    }

    function shortestDelta(idx, centerFloat) {
      const c = ((centerFloat % N) + N) % N;
      let d = idx - c;
      if (d > N / 2) d -= N;
      if (d < -N / 2) d += N;
      return d;
    }

    function paintDiscs() {
      const spacing = Math.min(window.innerWidth * 0.56, 220);
      slides.forEach((slide, idx) => {
        const d = shortestDelta(idx, carouselPos);
        const absD = Math.abs(d);
        const x = d * spacing;
        const z = -absD * 145;
        const ry = -d * 34;
        const sc = Math.max(0.58, 1 - absD * 0.24);
        const bright = Math.max(0.28, 1 - absD * 0.56);
        const op = absD <= 1.5 ? 1 : Math.max(0, 1 - (absD - 1.5) * 3.2);
        slide.style.transform = `translate3d(${x.toFixed(1)}px, 0, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
        slide.style.opacity = op.toFixed(3);
        slide.style.filter = `brightness(${bright.toFixed(3)})`;
        slide.style.pointerEvents = absD < 1.35 ? 'auto' : 'none';
        slide.style.zIndex = String(10 - Math.round(absD * 3));
        slide.classList.toggle('is-center', absD < 0.28);
      });
    }

    function galleryTick() {
      galleryRaf = 0;
      if (activeOverlay !== galleryEl || document.hidden) return;
      if (!swipeActive) {
        const diff = carouselTarget - carouselPos;
        if (Math.abs(diff) < 0.002) {
          carouselPos = carouselTarget;
          paintDiscs();
          return;
        }
        carouselPos += diff * 0.18;
      }
      paintDiscs();
      galleryRaf = requestAnimationFrame(galleryTick);
    }

    function kickGallery() {
      paintDiscs();
      if (!galleryRaf && activeOverlay === galleryEl) {
        galleryRaf = requestAnimationFrame(galleryTick);
      }
    }

    function updateDiscCopy(idx) {
      const d = DISCS[idx];
      gKicker.textContent = `光碟 ${d.num} / 0${N}`;
      gTitle.textContent = d.title;
      gSub1.textContent = d.sub1;
      gSub2.textContent = d.sub2;
      gTl1.dataset.label = d.tl1;
      gTl2.dataset.label = d.tl2;
      gBr1.dataset.label = d.br1;
      gBr2.dataset.label = d.br2;
      gTl1.textContent = '';
      gTl2.textContent = '';
      gBr1.textContent = '';
      gBr2.textContent = '';
      gEnter.href = `${d.href}${linkSuffix}`;
      dots.forEach((dot, i) => dot.classList.toggle('is-active', i === idx));
      seenDiscs.add(idx);
      dgBars.forEach((bar, i) => bar.classList.toggle('seen', seenDiscs.has(i)));
      if (dgCount) dgCount.textContent = `${seenDiscs.size}/${N}`;
      discIndexBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
    }

    function openGallery(startIndex = 0) {
      currentDisc = wrapIdx(startIndex);
      carouselTarget = currentDisc;
      carouselPos = currentDisc;
      updateDiscCopy(currentDisc);
      openOverlay(galleryEl);
    }

    function stepDisc(delta) {
      carouselTarget += delta;
      currentDisc = wrapIdx(Math.round(carouselTarget));
      updateDiscCopy(currentDisc);
      kickGallery();
    }

    document.getElementById('ma-disc-prev').addEventListener('click', () => stepDisc(-1));
    document.getElementById('ma-disc-next').addEventListener('click', () => stepDisc(1));

    carouselStage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ma-nav-arrow')) return;
      swipeActive = true;
      swipeMoved = false;
      swipeStartX = e.clientX;
      swipeBasePos = carouselPos;
      kickGallery();
    });
    carouselStage.addEventListener('pointermove', (e) => {
      if (!swipeActive) return;
      const dx = e.clientX - swipeStartX;
      if (Math.abs(dx) > 8) swipeMoved = true;
      if (swipeMoved) {
        carouselPos = swipeBasePos - dx / Math.min(window.innerWidth * 0.65, 250);
        carouselTarget = Math.round(carouselPos);
        const nearest = wrapIdx(carouselTarget);
        if (nearest !== currentDisc) {
          currentDisc = nearest;
          updateDiscCopy(currentDisc);
        }
      }
    });
    const endSwipe = () => {
      if (!swipeActive) return;
      swipeActive = false;
      carouselTarget = Math.round(carouselPos);
      currentDisc = wrapIdx(carouselTarget);
      updateDiscCopy(currentDisc);
      kickGallery();
    };
    carouselStage.addEventListener('pointerup', endSwipe);
    carouselStage.addEventListener('pointercancel', endSwipe);

    // Bayer wipe transitions for ALL project links (Center disc, Enter button, CRT rows)
    slides.forEach((slide, idx) => {
      slide.addEventListener('click', () => {
        if (swipeMoved) return;
        const d = shortestDelta(idx, carouselTarget);
        if (Math.abs(d) < 0.25) {
          navigateWithBayer(`${DISCS[idx].href}${linkSuffix}`);
        } else {
          stepDisc(Math.sign(d));
        }
      });
    });

    gEnter.addEventListener('click', (e) => {
      e.preventDefault();
      navigateWithBayer(gEnter.getAttribute('href'));
    });

    root.querySelectorAll('.ma-crt-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        e.preventDefault();
        navigateWithBayer(row.getAttribute('href'));
      });
    });

    updateDiscCopy(0);
    paintDiscs();

    const params = new URLSearchParams(location.search);
    const select = params.get('disc');
    if (window.__archiveBack?.overlay === galleryEl.id) openGallery(window.__archiveBack.disc);
    else if (window.__archiveBack?.overlay === crtEl.id) openOverlay(crtEl);
    else if (params.get('resume') === '1' || location.hash === '#resume') openOverlay(resumeEl);
    else if (/^0?[1-5]$/.test(select)) openGallery(Number(select) - 1);
    else if (params.get('select') === '1') openGallery(0);

    // Match the outgoing frame before the first paint, even if the hero is uncached.
    const html = document.documentElement;
    if (html.hasAttribute('data-mobile-return')) {
      try { sessionStorage.removeItem(HANDOFF_KEY); } catch {}
      const target = activeOverlay === galleryEl ? slides[currentDisc].querySelector('img') : stageImg;
      const paint = activeOverlay === resumeEl ? resume.painted : target?.decode?.().catch(() => {});
      Promise.race([paint, new Promise(done => setTimeout(done, 2200))]).then(() => {
        bayerCurtain.run('reveal', 340);
        delete html.dataset.mobileReturn;
      });
    }
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      navigating = false;
      delete html.dataset.mobileReturn;
      bayerCurtain.run('reveal', 340);
      kickGallery();
    });
    window.addEventListener('visibilitychange', () => { if (!document.hidden) kickGallery(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render, { once: true });
  } else {
    render();
  }
})();
