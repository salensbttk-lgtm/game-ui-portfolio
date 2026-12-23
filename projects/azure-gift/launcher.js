import {bootFilmFrame} from './boot-film.js';

const filmUrl = new URL('./media/crt-start-v2-30.mp4', import.meta.url);
const destinations = new Set(['close', 'home', 'resume', 'select', 'next']);

const BUILD_TAG = '20261223-chapter';
const PROJECT_REGISTRY = {
  1: {
    title: 'MOON CHASE · 嫦娥 · 金秋追月',
    url: new URL('../moon-chase/view/index.html?embedded&v=' + BUILD_TAG, import.meta.url),
    waitForReady: true,
  },
  2: {
    title: 'MATCH PIGGY · 猪猪消除战',
    url: new URL('./view/index.html?embedded&v=' + BUILD_TAG, import.meta.url),
    waitForReady: true,
  },
  3: {
    title: 'DIAMOND TOP-UP · 钻石充值',
    url: new URL('../diamond-topup/view/index.html?embedded&v=' + BUILD_TAG, import.meta.url),
    waitForReady: true,
  },
  4: {
    title: 'EVENTS & OFFERS · 商业化活动设计',
    url: new URL('../events-offers/view/index.html?embedded&v=' + BUILD_TAG, import.meta.url),
    waitForReady: true,
  },
  5: {
    title: 'DAILY TOP-UP · 每日充值',
    url: new URL('../daily-topup/view/index.html?embedded&v=' + BUILD_TAG, import.meta.url),
    waitForReady: true,
  },
};

const DISC_ORDER = Object.keys(PROJECT_REGISTRY).map(Number).sort((a, b) => a - b);

export function createAzureProject(dialog, {onExit, onDiscChange}) {
  const film = dialog.querySelector('.azure-project-film');
  const frameHost = dialog.querySelector('.azure-project-frame');
  const closeButton = dialog.querySelector('[data-project-close]');
  const retryButton = dialog.querySelector('[data-project-retry]');
  const status = dialog.querySelector('[data-project-status]');
  const copy = status.querySelector('p');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let filmAsset = null;
  let active = null;

  function hasProject(discNumber) {
    return Object.prototype.hasOwnProperty.call(PROJECT_REGISTRY, discNumber);
  }

  function prepare() {
    if (reducedMotion.matches) return Promise.resolve(false);
    filmAsset ??= fetch(filmUrl, {signal:AbortSignal.timeout?.(3000)}).then(async response => {
      if (!response.ok) throw Error('CRT film unavailable');
      const bytes = await response.arrayBuffer();
      film.src = URL.createObjectURL(new Blob([bytes], {type:'video/mp4'}));
      return true;
    }).catch(() => {
      filmAsset = null;
      return false;
    });
    return filmAsset;
  }

  function reveal(state) {
    if (!state.ready || state.booting || state.entered) return;
    state.entered = true;
    dialog.dataset.phase = 'detail';
    status.hidden = true;
    state.frame.inert = false;
    state.prevFrame?.remove();
    state.prevFrame = null;
    try {
      state.frame.contentWindow?.postMessage({channel:'azure-gift', type:'enter'}, state.project.url.origin);
    } catch {}
  }

  function bindStandaloneFallback(state, frame) {
    frame.addEventListener('load', () => {
      if (active !== state) return;
      if (state.project.waitForReady) return;
      // Fallback only for projects without native embedded postMessage support.
      try {
        const win = frame.contentWindow;
        const doc = frame.contentDocument;
        if (win && doc) {
          win.addEventListener('keydown', event => {
            if (event.defaultPrevented || event.key !== 'Escape' || event.repeat) return;
            event.preventDefault();
            close('close');
          });
          doc.addEventListener('click', event => {
            const link = event.target?.closest?.('a[href]');
            if (!link) return;
            const raw = link.getAttribute('href');
            if (!raw || raw.startsWith('#')) return;
            const target = new URL(link.href, win.location.href);
            if (target.origin !== window.location.origin) return;
            if (target.searchParams.has('resume')) {
              event.preventDefault();
              close('resume');
            } else if (target.searchParams.has('disc')) {
              const discNum = Number(target.searchParams.get('disc'));
              event.preventDefault();
              if (link.closest('.mp-outro') && hasProject(discNum)) switchDisc(discNum);
              else close('select');
            } else if (target.pathname === window.location.pathname || target.pathname.endsWith('/dither-monolith-3d/')) {
              event.preventDefault();
              state.homeRequested = true;
            } else if (target.pathname.includes('/projects/') && link.closest('.mp-outro')) {
              event.preventDefault();
              advanceNext();
            }
          }, true);
        }
      } catch {}

      if (!state.project.waitForReady && !state.ready) {
        clearTimeout(state.loadDeadline);
        state.ready = true;
        state.frame.dataset.ready = '';
        reveal(state);
      }
    }, {once: true});
  }

  function newFrame(project, wipe) {
    const frame = document.createElement('iframe');
    frame.title = project.title;
    frame.inert = true;
    if (wipe) frame.dataset.chapterWipe = '';
    frame.src = project.url.href;
    return frame;
  }

  function markReady(state) {
    clearTimeout(state.loadDeadline);
    state.ready = true;
    state.frame.dataset.ready = '';
    reveal(state);
  }

  // A confirmed bounce or click may prepare ONE destination. Until the
  // existing wipe commits, only the outgoing frame can issue navigation.
  function stageNext(state) {
    if (!state.entered || state.staged || reducedMotion.matches) return;
    const discNumber = nextDiscNumber(state.discNumber);
    const project = PROJECT_REGISTRY[discNumber];
    if (!project?.waitForReady) return;
    const frame = newFrame(project, true);
    frame.dataset.staged = '';
    state.staged = {discNumber, frame};
    frameHost.append(frame);
  }

  function loadDetail(state, {keepPrevious = false, staged = null} = {}) {
    if (!keepPrevious) {
      state.prevFrame?.remove();
      state.prevFrame = null;
      state.frame?.remove();
    } else if (state.frame) {
      state.prevFrame?.remove();
      state.prevFrame = state.frame;
      state.prevFrame.inert = true;
    }
    state.ready = false;
    state.frame = staged?.frame ?? newFrame(state.project, state.chapterWipe);
    bindStandaloneFallback(state, state.frame);
    if (staged) {
      state.frame.removeAttribute('data-staged');
    } else {
      frameHost.append(state.frame);
    }
    // Keep the status overlay hidden during fast local loads; only show on genuine timeout.
    status.hidden = true;
    copy.textContent = '';
    retryButton.hidden = true;
    state.loadDeadline = setTimeout(() => {
      if (active !== state || state.ready) return;
      status.hidden = false;
      copy.textContent = '详情加载超时';
      retryButton.hidden = false;
    }, 8000);
  }

  function playFilm(state) {
    const listeners = new AbortController();
    let tick = 0, timeout = 0, lastMask = 'none';
    const frameCallback = !!film.requestVideoFrameCallback;

    state.stopFilm = () => {
      listeners.abort();
      clearTimeout(timeout);
      if (frameCallback) film.cancelVideoFrameCallback(tick);
      else cancelAnimationFrame(tick);
      film.pause();
      film.hidden = true;
      film.style.maskImage = film.style.webkitMaskImage = 'none';
      if (film.readyState > 0) film.currentTime = 0;
    };
    function finish() {
      if (active !== state || !state.booting) return;
      state.stopFilm();
      state.booting = false;
      status.hidden = true;
      reveal(state);
    }
    function draw(_now, metadata) {
      if (active !== state || !state.booting) return;
      const mask = state.ready ? bootFilmFrame(metadata?.mediaTime ?? film.currentTime).mask : 'none';
      if (mask !== lastMask) {
        film.style.maskImage = film.style.webkitMaskImage = mask;
        lastMask = mask;
      }
      tick = frameCallback ? film.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    }

    film.hidden = false;
    for (const event of ['ended', 'error']) {
      film.addEventListener(event, finish, {signal:listeners.signal, once:true});
    }
    film.addEventListener('playing', () => {
      clearTimeout(timeout);
      timeout = setTimeout(finish, 3200);
    }, {signal:listeners.signal, once:true});
    timeout = setTimeout(finish, 1600);
    tick = frameCallback ? film.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    prepare().then(ready => {
      if (active !== state || !state.booting) return;
      if (ready && !film.error) film.play().catch(finish);
      else finish();
    });
  }

  function nextDiscNumber(current) {
    const idx = DISC_ORDER.indexOf(current);
    return DISC_ORDER[(idx + 1 + DISC_ORDER.length) % DISC_ORDER.length];
  }

  function switchDisc(discNumber) {
    if (!active) return;
    const project = PROJECT_REGISTRY[discNumber];
    if (!project) return;
    const prev = active;
    prev.stopFilm?.();
    clearTimeout(prev.loadDeadline);
    const state = {
      source: prev.source,
      chapterWipe: !reducedMotion.matches,
      discNumber,
      project,
      booting: false,
      ready: false,
      entered: false,
      frame: prev.frame,
      prevFrame: prev.prevFrame || null,
    };
    active = state;
    dialog.setAttribute('aria-label', project.title);
    dialog.dataset.phase = 'detail';
    status.hidden = true;
    onDiscChange?.(discNumber);
    const staged = state.chapterWipe && prev.staged?.discNumber === discNumber ? prev.staged : null;
    if (!staged) prev.staged?.frame.remove();
    prev.staged = null;
    loadDetail(state, {keepPrevious:true, staged});
  }

  function advanceNext() {
    if (!active) return;
    switchDisc(nextDiscNumber(active.discNumber));
  }

  function open(source, discNumber = 1) {
    if (active) return;
    const project = PROJECT_REGISTRY[discNumber];
    if (!project) return;
    const booting = source === 'ps3' && !reducedMotion.matches;
    const state = {source, discNumber, project, booting, ready:false, entered:false};
    active = state;
    dialog.setAttribute('aria-label', project.title);
    dialog.dataset.phase = booting ? 'boot' : 'detail';
    status.hidden = true;
    dialog.showModal();
    if (closeButton) closeButton.focus({preventScroll:true});
    else dialog.focus({preventScroll:true});
    onDiscChange?.(discNumber);
    if (booting) playFilm(state);
    loadDetail(state);
  }

  function close(destination = 'close') {
    if (!active) return;
    const state = active;
    active = null;
    state.staged?.frame.remove();
    state.stopFilm?.();
    clearTimeout(state.loadDeadline);
    state.prevFrame?.remove();
    state.frame?.remove();
    dialog.close();
    delete dialog.dataset.phase;
    onExit(state.source, destination, state.discNumber);
  }

  closeButton?.addEventListener('click', () => close());
  retryButton.addEventListener('click', () => {
    if (active && !active.ready) {
      clearTimeout(active.loadDeadline);
      loadDetail(active);
    }
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.repeat) {
      event.preventDefault();
      close();
    }
  });
  window.addEventListener('message', event => {
    const state = active;
    if (!state || event.origin !== state.project.url.origin || event.data?.channel !== 'azure-gift') return;
    if (event.source !== state.frame?.contentWindow) return;
    if (event.data.type === 'prepare-next') {
      stageNext(state);
    } else if (event.data.type === 'ready') {
      markReady(state);
    } else if (event.data.type === 'exit' && destinations.has(event.data.destination)) {
      if (event.data.destination === 'next') advanceNext();
      else if (event.data.destination === 'home') state.homeRequested = true;
      else close(event.data.destination);
    }
  });
  // Remove the iframe in the same animation frame that paints the monitor.
  function flushHomeExit() {
    if (active?.homeRequested) close('home');
  }
  return {prepare, open, hasProject, flushHomeExit, get active() {return !!active;}};
}
