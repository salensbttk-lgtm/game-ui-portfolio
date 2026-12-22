(() => {
  if (!window.__MOBILE_LITE__) return;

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

  function buildDustHtml() {
    const coords = [
      [12, 18, 0], [82, 15, 1], [24, 34, 0], [74, 29, 0], [9, 62, 1],
      [88, 54, 0], [31, 78, 0], [67, 74, 1], [48, 22, 0], [18, 86, 0],
      [85, 81, 0], [56, 88, 1], [41, 44, 0], [92, 36, 0], [6, 42, 0],
    ];
    return coords
      .map(([x, y, isAcid]) => `<span class="ma-mote${isAcid ? ' acid' : ''}" style="left:${x}%;top:${y}%"></span>`)
      .join('');
  }

  function buildValleySvg() {
    // Lightweight vector wireframe echoing desktop #valley-plot (zero WebGL cost)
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

  function render() {
    if (document.getElementById('mobile-archive')) return;
    document.body.classList.remove('startup-loading', 'startup-building', 'startup-fallback');

    const root = document.createElement('div');
    root.id = 'mobile-archive';
    root.innerHTML = `
      <!-- 2.5D Pseudo-3D Parallax Stage -->
      <div class="ma-viewport" id="ma-viewport">
        <div class="ma-bg-sky" id="ma-bg-sky"></div>
        <div class="ma-rig-anchor">
          <div class="ma-rig" id="ma-rig">
            <picture class="ma-rig-pic">
              <source media="(orientation: landscape)" srcset="./mobile-thumbs/stage-wide.jpg?v=20261222-w1">
              <img class="ma-rig-img" src="./mobile-thumbs/stage-clean.jpg?v=20261222-m4" alt="复古 3D 硬件作品集场景" decoding="async">
            </picture>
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
        <div class="ma-fg-dust" id="ma-fg-dust">${buildDustHtml()}</div>
        <div class="ma-atmosphere"></div>
        <div class="ma-ruler left"></div>
        <div class="ma-ruler right"></div>
      </div>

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
              <dt>ORBIT</dt><dd id="ma-orbit-readout">YAW +0.0° / PITCH +0.0°</dd>
              <dt>TEMP</dt><dd>-42.6 °C · 60 FPS</dd>
            </dl>
            <p class="ma-hud-target" id="ma-hud-target">/// TARGET · STANDBY</p>
          </section>
          <button type="button" class="ma-gyro-btn" id="ma-gyro-btn" aria-pressed="false">
            <span class="ma-gyro-dot"></span>
            <span id="ma-gyro-label">体感视角</span>
          </button>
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
        <span class="ma-dg-line">晃动或滑动移视角 · 点击硬件或目录进入</span>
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
        <div class="ma-hint-line">晃动手机或滑动移视角 · 点击硬件进入</div>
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
        <div class="ma-resume-scroll">
          <img id="ma-resume-img" alt="秦瑞 个人简历" decoding="async">
        </div>
      </section>
    `;

    document.body.prepend(root);

    // =========================================================================
    // 1. 2.5D PARALLAX PHYSICS (Gyroscope Tilt + Touch Drag + Subtle Breath)
    // =========================================================================
    const viewport = document.getElementById('ma-viewport');
    const bgSky = document.getElementById('ma-bg-sky');
    const rigEl = document.getElementById('ma-rig');
    const fgDust = document.getElementById('ma-fg-dust');
    const gyroBtn = document.getElementById('ma-gyro-btn');
    const gyroLabel = document.getElementById('ma-gyro-label');
    const orbitReadout = document.getElementById('ma-orbit-readout');
    const seenDiscs = new Set();
    const dgBars = [...document.querySelectorAll('#ma-dg-bars i')];
    const dgCount = document.getElementById('ma-dg-count');
    const discIndexBtns = [...document.querySelectorAll('#ma-disc-index button')];

    const isLandscape = () => window.innerWidth > window.innerHeight && window.innerHeight <= 520;
    const getBaseX = () => (isLandscape() ? 0 : -0.10);

    // Normalized view offset [-1, 1]; centered in landscape, slightly left-centered (-0.10) in portrait
    let targetX = getBaseX(), targetY = 0;
    let curX = targetX, curY = 0;
    let gyroEnabled = false;
    let gyroBaseBeta = null;
    let dragActive = false;
    let dragStartX = 0, dragStartY = 0, dragOrigX = targetX, dragOrigY = 0;
    let dragMoved = false;

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    window.addEventListener('resize', () => {
      if (!dragActive && !gyroEnabled) {
        targetX = getBaseX();
        targetY = 0;
      }
    }, { passive: true });

    function onOrientation(e) {
      if (e.gamma == null || e.beta == null) return;
      if (gyroBaseBeta === null) gyroBaseBeta = clamp(e.beta, 20, 75);
      // Tilt left/right (±28 deg) & forward/back (±22 deg)
      const nx = clamp(e.gamma / 26, -1, 1);
      const ny = clamp((e.beta - gyroBaseBeta) / 22, -1, 1);
      if (!dragActive) {
        targetX = clamp(getBaseX() - nx * 0.92, -1, 1);
        targetY = clamp(-ny * 0.78, -1, 1);
      }
    }

    async function enableGyro(fromUserGesture) {
      if (gyroEnabled) return;
      if (typeof DeviceOrientationEvent === 'undefined') {
        gyroLabel.textContent = '滑动视角';
        return;
      }
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        if (!fromUserGesture) return; // iOS 13+ requires user tap
        try {
          const state = await DeviceOrientationEvent.requestPermission();
          if (state !== 'granted') {
            gyroLabel.textContent = '滑动视角';
            return;
          }
        } catch {
          gyroLabel.textContent = '滑动视角';
          return;
        }
      }
      gyroEnabled = true;
      gyroBaseBeta = null;
      window.addEventListener('deviceorientation', onOrientation, { passive: true });
      gyroBtn.classList.add('is-active');
      gyroBtn.setAttribute('aria-pressed', 'true');
      gyroLabel.textContent = '体感已开启';
    }

    // Auto-enable on Android / non-permission browsers; tap button on iOS
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') {
      enableGyro(false);
    }
    gyroBtn.addEventListener('click', () => {
      if (gyroEnabled) {
        gyroEnabled = false;
        window.removeEventListener('deviceorientation', onOrientation);
        gyroBtn.classList.remove('is-active');
        gyroBtn.setAttribute('aria-pressed', 'false');
        gyroLabel.textContent = '体感视角';
        targetX = getBaseX();
        targetY = 0;
      } else {
        enableGyro(true);
      }
    });

    // Touch / pointer drag to pan pseudo-3D view smoothly
    viewport.addEventListener('pointerdown', (e) => {
      dragActive = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragOrigX = targetX;
      dragOrigY = targetY;
    });
    viewport.addEventListener('pointermove', (e) => {
      if (!dragActive) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dx, dy) > 8) dragMoved = true;
      if (dragMoved) {
        targetX = clamp(dragOrigX + dx / (window.innerWidth * 0.42), -1, 1);
        targetY = clamp(dragOrigY + dy / (window.innerHeight * 0.45), -1, 1);
      }
    });
    const endDrag = () => { dragActive = false; };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);

    // =========================================================================
    // 2. OVERLAY CONTROLLER (Disc Gallery / CRT Menu / Resume Reader)
    // =========================================================================
    const galleryEl = document.getElementById('ma-disc-gallery');
    const crtEl = document.getElementById('ma-crt-overlay');
    const resumeEl = document.getElementById('ma-resume-modal');
    const resumeImg = document.getElementById('ma-resume-img');

    let activeOverlay = null;
    let rafId = 0;
    function needsLoop() {
      return !document.hidden && (!activeOverlay || activeOverlay === galleryEl);
    }
    function syncLoop() {
      if (needsLoop()) {
        if (!rafId) rafId = requestAnimationFrame(tick);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }
    document.addEventListener('visibilitychange', syncLoop);

    function openOverlay(el) {
      [galleryEl, crtEl, resumeEl].forEach((ov) => {
        const show = ov === el;
        ov.classList.toggle('is-open', show);
        ov.setAttribute('aria-hidden', show ? 'false' : 'true');
      });
      activeOverlay = el;
      if (el === resumeEl && !resumeImg.src) {
        resumeImg.src = './resume-a4.jpg?v=20261222-qinrui';
      }
      syncLoop();
    }
    function closeAll() {
      openOverlay(null);
    }

    // Bind Hardware Hotspots + Bottom Dock
    root.querySelectorAll('.ma-hotspot').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (dragMoved) return;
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
    // 3. SWIPEABLE 3D COVERFLOW DISC GALLERY (Replicating #disc-gallery)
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
    let carouselPos = 0;     // continuous float index
    let carouselTarget = 0;  // integer target index
    let swipeActive = false;
    let swipeStartX = 0;
    let swipeBasePos = 0;
    let swipeMoved = false;

    function wrapIdx(i) {
      return ((i % N) + N) % N;
    }

    function shortestDelta(idx, centerFloat) {
      let d = idx - wrapIdx(Math.round(centerFloat));
      // Smooth continuous delta
      let c = ((centerFloat % N) + N) % N;
      d = idx - c;
      if (d > N / 2) d -= N;
      if (d < -N / 2) d += N;
      return d;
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
    }

    document.getElementById('ma-disc-prev').addEventListener('click', () => stepDisc(-1));
    document.getElementById('ma-disc-next').addEventListener('click', () => stepDisc(1));

    // Touch swipe on the carousel stage
    carouselStage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ma-nav-arrow')) return;
      swipeActive = true;
      swipeMoved = false;
      swipeStartX = e.clientX;
      swipeBasePos = carouselPos;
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
    };
    carouselStage.addEventListener('pointerup', endSwipe);
    carouselStage.addEventListener('pointercancel', endSwipe);

    slides.forEach((slide, idx) => {
      slide.addEventListener('click', () => {
        if (swipeMoved) return;
        const d = shortestDelta(idx, carouselTarget);
        if (Math.abs(d) < 0.25) {
          window.location.assign(`${DISCS[idx].href}${linkSuffix}`);
        } else {
          stepDisc(Math.sign(d));
        }
      });
    });

    updateDiscCopy(0);

    // =========================================================================
    // 4. LIGHTWEIGHT 60FPS ANIMATION LOOP (Only transforms — zero WebGL!)
    //    Automatically pauses when CRT/Resume overlays or tab are inactive.
    // =========================================================================
    const t0 = performance.now();
    let lastOrbitText = '';
    function tick(now) {
      rafId = 0;
      if (!needsLoop()) return;
      const elapsed = (now - t0) * 0.001;
      // Gentle idle breathing drift when not dragging or tilting
      const idleX = (!dragActive && !gyroEnabled) ? Math.sin(elapsed * 0.55) * 0.08 : 0;
      const idleY = (!dragActive && !gyroEnabled) ? Math.cos(elapsed * 0.42) * 0.05 : 0;

      curX += (clamp(targetX + idleX, -1, 1) - curX) * 0.09;
      curY += (clamp(targetY + idleY, -1, 1) - curY) * 0.09;

      if (!activeOverlay) {
        // Multi-plane 2.5D parallax transforms (clamped inside overscan in landscape so zero black edges ever appear)
        const land = isLandscape();
        const maxPanX = land ? Math.min(window.innerWidth * 0.042, 36) : Math.min(window.innerWidth * 0.34, 140);
        const maxPanY = land ? Math.min(window.innerHeight * 0.045, 18) : 32;
        const panX = curX * maxPanX;
        const panY = curY * maxPanY;
        const rotY = -curX * (land ? 4.2 : 8.5);
        const rotX = curY * (land ? 2.8 : 5.5);

        if (!land) {
          bgSky.style.transform = `translate3d(${(panX * 0.28).toFixed(1)}px, ${(panY * 0.32).toFixed(1)}px, 0) scale(1.06)`;
        }
        rigEl.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) rotateY(${rotY.toFixed(2)}deg) rotateX(${rotX.toFixed(2)}deg)`;
        fgDust.style.transform = `translate3d(${(panX * 1.42).toFixed(1)}px, ${(panY * 1.35).toFixed(1)}px, 0)`;
        if (land && orbitReadout) {
          const yaw = (-curX * 12.5).toFixed(1);
          const pitch = (curY * 6.0).toFixed(1);
          const nextOrbit = `YAW ${yaw >= 0 ? '+' : ''}${yaw}° / PITCH ${pitch >= 0 ? '+' : ''}${pitch}°`;
          if (nextOrbit !== lastOrbitText) {
            lastOrbitText = nextOrbit;
            orbitReadout.textContent = nextOrbit;
          }
        }
      } else if (activeOverlay === galleryEl) {
        if (!swipeActive) {
          carouselPos += (carouselTarget - carouselPos) * 0.16;
        }
        const spacing = Math.min(window.innerWidth * 0.56, 220);
        slides.forEach((slide, idx) => {
          const d = shortestDelta(idx, carouselPos);
          const absD = Math.abs(d);
          const x = d * spacing;
          const z = -absD * 145;
          const ry = -d * 34 + (absD < 0.3 ? -curX * 9 : 0);
          const rx = absD < 0.3 ? curY * 6 : 0;
          const sc = Math.max(0.58, 1 - absD * 0.24);
          // Solid opaque discs: darken flanking discs via brightness instead of making them semi-transparent
          const bright = Math.max(0.28, 1 - absD * 0.56);
          const op = absD <= 1.5 ? 1 : Math.max(0, 1 - (absD - 1.5) * 3.2);
          slide.style.transform = `translate3d(${x.toFixed(1)}px, 0, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
          slide.style.opacity = op.toFixed(3);
          slide.style.filter = `brightness(${bright.toFixed(3)})`;
          slide.style.pointerEvents = absD < 1.35 ? 'auto' : 'none';
          slide.style.zIndex = String(10 - Math.round(absD * 3));
          slide.classList.toggle('is-center', absD < 0.28);
        });
      }
      if (needsLoop()) rafId = requestAnimationFrame(tick);
    }
    syncLoop();

    // Handle deep links back from project pages (#resume or ?select=1)
    if (location.hash === '#resume') openOverlay(resumeEl);
    else if (new URLSearchParams(location.search).get('select') === '1') openGallery(0);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render, { once: true });
  } else {
    render();
  }
})();
