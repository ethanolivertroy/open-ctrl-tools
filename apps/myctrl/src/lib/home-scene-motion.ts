import { createRingShadow } from './home-ring-shadow';

// The nebula, galaxy and horizon use seamless sheets of dithered alpha masks.
const columns = 8;
const rows = 9;
const frameCount = columns * rows;
const frameDuration = 1000 / 14;
const pauseKey = 'myctrl-home-motion-paused';

export function initHomeMotion(landscape: HTMLElement, canvas: HTMLCanvasElement, button: HTMLButtonElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const context = ctx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = matchMedia('(orientation: portrait)');
  let paused = false;
  let playWithReducedMotion = false;
  let source = '';
  let sheet: HTMLImageElement | null = null;
  let ring: { image: ImageData; render: ReturnType<typeof createRingShadow> } | null = null;
  let loading: HTMLImageElement | null = null;
  let failed = false;
  let timer = 0;
  let rafId = 0;
  let lastTick = 0;
  let elapsed = 0;
  let progress = 0;
  let scrollRange = 0;
  let currentFrame = -1;
  let ink = getComputedStyle(landscape).color;
  let initialDeferred = document.readyState !== 'complete';

  function stopLoop() {
    clearTimeout(timer);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function paint(frame: number) {
    if (frame < 0) return;
    const { width, height } = canvas;
    if (ring) {
      context.putImageData(ring.image, 0, 0);
    } else if (sheet) {
      const x = (frame % columns) * width;
      const y = Math.floor(frame / columns) * height;
      context.globalCompositeOperation = 'copy';
      context.drawImage(sheet, x, y, width, height, 0, 0, width, height);
    } else {
      return;
    }
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = ink;
    context.fillRect(0, 0, width, height);
    currentFrame = frame;
    landscape.classList.add('motion-ready');
  }

  function scheduleNextTick() {
    const delay = ring ? 1000 / 28 : frameDuration;
    timer = window.setTimeout(() => {
      rafId = requestAnimationFrame(tick);
    }, delay);
  }

  function tick() {
    rafId = 0;
    if (paused || document.hidden) return;
    const now = performance.now();
    elapsed += now - lastTick;
    lastTick = now;
    if (ring) {
      ring.render(elapsed / 1000, progress);
      paint(0);
    } else {
      const frame = Math.floor(elapsed / frameDuration + progress * frameCount * .85) % frameCount;
      if (frame !== currentFrame) paint(frame);
    }
    scheduleNextTick();
  }

  function updateScrollRange() {
    scrollRange = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    measureScroll();
  }

  function measureScroll() {
    progress = scrollRange > 0 ? Math.max(0, Math.min(1, scrollY / scrollRange)) : 0;
    if (!paused && !reduced.matches) landscape.style.setProperty('--scene-delay', `${-progress}s`);
  }

  function sync() {
    stopLoop();
    const scene = landscape.dataset.scene;
    if (!scene) return;
    const view = scene + (portrait.matches ? '-portrait' : '');
    if (view !== source) {
      source = view;
      sheet = loading = null;
      ring = null;
      failed = false;
      elapsed = 0;
      currentFrame = -1;
      landscape.classList.remove('motion-ready');
    }
    const enabled = !landscape.hidden && !failed;
    const showPoster = reduced.matches && !playWithReducedMotion;
    button.hidden = !enabled;
    button.dataset.paused = String(paused || showPoster);
    button.title = (paused || showPoster) ? 'Play background animation' : 'Pause background animation';
    button.setAttribute('aria-label', button.title);
    if (!enabled || showPoster) {
      landscape.classList.remove('motion-ready');
      currentFrame = -1;
      return;
    }
    if (paused || document.hidden) return;
    if (initialDeferred) return;
    updateScrollRange();
    if (scene === 'ring-shadow' && !ring) {
      canvas.width = portrait.matches ? 180 : 440;
      canvas.height = portrait.matches ? 390 : 275;
      const image = context.createImageData(canvas.width, canvas.height);
      ring = { image, render: createRingShadow(image.data, canvas.width, canvas.height, portrait.matches) };
    }
    if (sheet || ring) {
      lastTick = performance.now();
      tick();
      return;
    }
    if (loading) return;
    const image = new Image();
    image.decoding = 'async';
    loading = image;
    image.src = `/img/motion/${view}.webp`;
    image.decode().then(() => {
      if (loading !== image) return;
      sheet = image;
      loading = null;
      canvas.width = image.naturalWidth / columns;
      canvas.height = image.naturalHeight / rows;
      sync();
    }).catch(() => {
      if (loading !== image) return;
      failed = true;
      loading = null;
      sync();
    });
  }

  function startMotionAfterPaint() {
    if (!initialDeferred) return;
    initialDeferred = false;
    sync();
  }

  function readPause() {
    try { paused = localStorage.getItem(pauseKey) === 'true'; } catch { /* Storage is optional. */ }
  }
  readPause();
  button.addEventListener('click', () => {
    initialDeferred = false;
    if (reduced.matches) {
      // Explicit play applies to this page only. New visits still honor the OS preference.
      playWithReducedMotion = paused || !playWithReducedMotion;
      paused = false;
    } else {
      paused = !paused;
      try { localStorage.setItem(pauseKey, String(paused)); } catch { /* Keep this tab's choice. */ }
    }
    sync();
  });
  window.addEventListener('storage', event => {
    if (event.key === pauseKey || event.key === null) { readPause(); sync(); }
  });
  new MutationObserver(() => {
    initialDeferred = false;
    sync();
  }).observe(landscape, { attributes: true, attributeFilter: ['data-scene', 'hidden'] });
  new MutationObserver(() => {
    ink = getComputedStyle(landscape).color;
    if (landscape.classList.contains('motion-ready')) paint(currentFrame);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  portrait.addEventListener('change', sync);
  reduced.addEventListener('change', () => { playWithReducedMotion = false; readPause(); sync(); });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('pagehide', stopLoop);
  window.addEventListener('scroll', measureScroll, { passive: true });
  window.addEventListener('resize', updateScrollRange, { passive: true });
  sync();
  if (initialDeferred) {
    const scheduleStart = () => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(startMotionAfterPaint, { timeout: 600 });
      } else {
        globalThis.setTimeout(startMotionAfterPaint, 150);
      }
    };
    if (document.readyState === 'complete') {
      scheduleStart();
    } else {
      window.addEventListener('load', scheduleStart, { once: true });
    }
  }
}
