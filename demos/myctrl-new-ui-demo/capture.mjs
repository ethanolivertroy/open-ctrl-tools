import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH) {
    const req = createRequire(path.resolve(process.env.PLAYWRIGHT_PATH));
    return req('playwright');
  }
  return await import('playwright');
}
const { chromium } = await loadPlaywright();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, 'assets');
const CLIPS_DIR = path.join(ASSETS_DIR, 'clips');
const THEMES_DIR = path.join(ASSETS_DIR, 'themes');
const BASE_URL = 'https://myctrl.tools';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const CURSOR_INIT_SCRIPT = () => {
  const ensure = () => {
    if (!document.body || document.getElementById('__demo_cursor')) return;
    const style = document.createElement('style');
    style.id = '__demo_cursor_style';
    style.textContent = `
      #__demo_cursor {
        position: fixed; left: 0; top: 0; width: 26px; height: 26px;
        pointer-events: none; z-index: 2147483647;
        transform: translate3d(-100px, -100px, 0);
        transform-origin: 4px 3px;
        filter: drop-shadow(0 3px 8px rgba(0,0,0,0.45));
        transition: transform 80ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      @keyframes __demo_ripple_anim {
        0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.85; }
        100% { transform: translate(-50%, -50%) scale(1.85); opacity: 0; }
      }
      .__demo_ripple {
        position: fixed; width: 34px; height: 34px; border-radius: 999px;
        border: 2px solid #cba6f7; background: rgba(203,166,247,0.16);
        pointer-events: none; z-index: 2147483646;
        animation: __demo_ripple_anim 420ms cubic-bezier(0.23, 1, 0.32, 1) forwards;
      }
    `;
    document.head.appendChild(style);
    const el = document.createElement('div');
    el.id = '__demo_cursor';
    el.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <path d="M4.5 2.5L19.5 11.2L12.6 13.1L9.6 19.6L4.5 2.5Z" fill="#11111b" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>`;
    document.body.appendChild(el);
    window.__demoPos = { x: -100, y: -100, down: false };
    window.__demoSet = (x, y, down = false) => {
      window.__demoPos = { x, y, down };
      el.style.transform = `translate3d(${x - 4}px, ${y - 3}px, 0) scale(${down ? 0.84 : 1})`;
    };
    window.__demoRipple = (x, y) => {
      const r = document.createElement('div');
      r.className = '__demo_ripple';
      r.style.left = `${x}px`;
      r.style.top = `${y}px`;
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 460);
    };
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensure, { once: true });
  } else {
    ensure();
  }
  const obs = new MutationObserver(() => {
    if (!document.getElementById('__demo_cursor') && document.body) ensure();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
};

function createController(page) {
  let mx = 640;
  let my = 360;
  async function setCursor(x, y, down = false) {
    mx = x;
    my = y;
    await page.evaluate(({ x, y, down }) => window.__demoSet?.(x, y, down), { x, y, down }).catch(() => {});
  }
  async function moveTo(tx, ty, ms = 420) {
    const sx = mx;
    const sy = my;
    const steps = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const u = easeInOutCubic(i / steps);
      const cx = sx + (tx - sx) * u;
      const cy = sy + (ty - sy) * u;
      await page.mouse.move(cx, cy);
      await setCursor(cx, cy, false);
      await sleep(ms / steps);
    }
  }
  async function clickLoc(locator, moveMs = 420) {
    await locator.waitFor({ state: 'visible', timeout: 10000 });
    const box = await locator.boundingBox();
    if (!box) throw new Error('Missing boundingBox for click target');
    const tx = box.x + box.width / 2;
    const ty = box.y + box.height / 2;
    await moveTo(tx, ty, moveMs);
    await setCursor(tx, ty, true);
    await page.evaluate(({ tx, ty }) => window.__demoRipple?.(tx, ty), { tx, ty }).catch(() => {});
    await sleep(75);
    await page.mouse.click(tx, ty);
    await setCursor(tx, ty, false);
  }
  async function smoothScroll(deltaY, ms = 1800) {
    await page.evaluate(
      ({ deltaY, ms }) =>
        new Promise((resolve) => {
          const startY = window.scrollY;
          const t0 = performance.now();
          const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
          function step(now) {
            const u = Math.min(1, (now - t0) / ms);
            window.scrollTo(0, startY + deltaY * ease(u));
            if (u < 1) requestAnimationFrame(step);
            else resolve();
          }
          requestAnimationFrame(step);
        }),
      { deltaY, ms },
    );
  }
  return { setCursor, moveTo, clickLoc, smoothScroll };
}

async function startRecorder(context, page, clipName) {
  const dir = path.join(CLIPS_DIR, clipName);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await context.newCDPSession(page);
  const frames = [];
  const marks = {};
  let recording = true;
  let t0 = null;
  let pending = Promise.resolve();

  cdp.on('Page.screencastFrame', (evt) => {
    const ts = evt.metadata?.timestamp ?? Date.now() / 1000;
    const idx = frames.length;
    const relPath = `clips/${clipName}/${String(idx).padStart(4, '0')}.jpg`;
    if (recording) {
      if (t0 === null) t0 = ts;
      frames.push([relPath, ts - t0]);
      const buf = Buffer.from(evt.data, 'base64');
      pending = pending.then(() => fs.promises.writeFile(path.join(ASSETS_DIR, relPath), buf));
    }
    void cdp.send('Page.screencastFrameAck', { sessionId: evt.sessionId }).catch(() => {});
  });

  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 94,
    maxWidth: 4000,
    maxHeight: 4000,
    everyNthFrame: 1,
  });

  const mark = (name) => {
    const rel = frames.length > 0 ? frames[frames.length - 1][1] : 0;
    marks[name] = { frame: Math.max(0, frames.length - 1), t: rel };
    console.log(`[${clipName}] mark ${name} -> frame=${marks[name].frame}, t=${rel.toFixed(3)}s`);
  };

  const stop = async () => {
    mark('end');
    recording = false;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await pending;
    await cdp.detach().catch(() => {});
    const manifest = { clip: clipName, count: frames.length, duration: frames.at(-1)?.[1] ?? 0, frames, marks };
    fs.writeFileSync(path.join(CLIPS_DIR, `${clipName}.json`), JSON.stringify(manifest));
    console.log(`[${clipName}] saved ${frames.length} frames, dur=${manifest.duration.toFixed(2)}s`);
  };

  return { mark, stop };
}

async function captureTour() {
  console.log('=== Launching Tour Capture (2x Retina 2560x1440) ===');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--force-device-scale-factor=2',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
    });
    await context.addInitScript(CURSOR_INIT_SCRIPT);
    const page = await context.newPage();
    const ctrl = createController(page);

    // 1. HERO
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#home-landscape.motion-ready', { timeout: 6000 }).catch(() => {});
    await sleep(800);
    await ctrl.setCursor(760, 420);
    const recHero = await startRecorder(context, page, 'hero');
    recHero.mark('start');
    await sleep(1200);
    const nextSceneBtn = page.locator('#next-scene');
    if (await nextSceneBtn.isVisible().catch(() => false)) {
      recHero.mark('before_scene_switch');
      await ctrl.clickLoc(nextSceneBtn, 520);
      recHero.mark('scene_switch');
      await sleep(950);
    }
    recHero.mark('scroll_start');
    await ctrl.smoothScroll(760, 1700);
    recHero.mark('scroll_end');
    await sleep(900);
    await recHero.stop();

    // 2. SEARCH
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#home-landscape.motion-ready', { timeout: 5000 }).catch(() => {});
    await sleep(600);
    await ctrl.setCursor(520, 560);
    const recSearch = await startRecorder(context, page, 'search');
    recSearch.mark('start');
    await sleep(350);
    await ctrl.clickLoc(page.locator('[data-command-search-trigger]').first(), 440);
    recSearch.mark('open');
    await sleep(500);
    for (const [kName, ch] of [['key_A', 'A'], ['key_C', 'C'], ['key_dash', '-'], ['key_2', '2']]) {
      await page.keyboard.type(ch);
      recSearch.mark(kName);
      await sleep(180);
    }
    await sleep(1100);
    recSearch.mark('results');
    await page.keyboard.press('Enter');
    recSearch.mark('enter');
    await page.waitForLoadState('networkidle').catch(() => {});
    await sleep(700);
    await recSearch.stop();

    // 3. CONTROL (AC-2)
    await page.goto(`${BASE_URL}/frameworks/nist-800-53-r5/ac-2`, { waitUntil: 'networkidle' });
    await sleep(800);
    await ctrl.setCursor(860, 260);
    const recControl = await startRecorder(context, page, 'control');
    recControl.mark('start');
    await sleep(900);
    await ctrl.moveTo(640, 380, 500);
    recControl.mark('scroll_start');
    await ctrl.smoothScroll(540, 2100);
    recControl.mark('scroll_end');
    await sleep(800);
    await recControl.stop();

    // 4. EXPLORE (Compare Frameworks)
    await page.goto(`${BASE_URL}/explore/#compare/nist-800-53-r5/fedramp-rev5`, { waitUntil: 'networkidle' });
    await sleep(1400);
    await ctrl.setCursor(620, 320);
    const recExplore = await startRecorder(context, page, 'explore');
    recExplore.mark('start');
    await sleep(1000);
    const familyBtn = page.getByText('Family breakdown', { exact: false }).first();
    if (await familyBtn.isVisible().catch(() => false)) {
      await ctrl.clickLoc(familyBtn, 500);
      recExplore.mark('family');
      await sleep(850);
    }
    recExplore.mark('scroll_start');
    await ctrl.smoothScroll(480, 1700);
    recExplore.mark('scroll_end');
    await sleep(850);
    await recExplore.stop();

    // 5. THEMES (Static 2560x1440 PNGs)
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#home-landscape.motion-ready', { timeout: 5000 }).catch(() => {});
    await sleep(900);
    fs.rmSync(THEMES_DIR, { recursive: true, force: true });
    fs.mkdirSync(THEMES_DIR, { recursive: true });
    for (const name of ['Catppuccin Mocha', 'Clean Light', 'Dark Monochrome', 'Black & White']) {
      await page.locator('#myctrl-theme-trigger').click();
      await sleep(320);
      await page.getByText(name, { exact: true }).first().click();
      await page.mouse.move(-40, -40);
      await page.evaluate(() => {
        document.getElementById('__demo_cursor')?.remove();
        document.querySelectorAll('.__demo_ripple').forEach((n) => n.remove());
      });
      await sleep(1600);
      const safe = name.replace(/\W+/g, '_').replace(/^_|_$/g, '');
      const outPath = path.join(THEMES_DIR, `${safe}.png`);
      await page.screenshot({ path: outPath });
      console.log(`[themes] saved ${outPath}`);
    }
  } finally {
    await browser.close();
  }
}

function makeSpeechPcmBase64(numSamples, phaseOffset, amp) {
  const buf = new Int16Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    const t = (phaseOffset + i) / 24000;
    const env = amp * (0.65 + 0.35 * Math.sin(t * 28.0));
    const s = Math.sin(t * 2 * Math.PI * 165) * 0.55 + Math.sin(t * 2 * Math.PI * 330) * 0.3 + Math.sin(t * 2 * Math.PI * 510) * 0.15;
    buf[i] = Math.max(-32767, Math.min(32767, Math.round(s * env * 22000)));
  }
  return Buffer.from(buf.buffer).toString('base64');
}

async function captureVoice() {
  console.log('=== Launching Voice Capture (2.5x Retina 3200x1800) ===');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--force-device-scale-factor=2.5',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2.5,
      colorScheme: 'dark',
    });
    await context.grantPermissions(['microphone'], { origin: BASE_URL });
    await context.addInitScript(CURSOR_INIT_SCRIPT);
    const page = await context.newPage();
    const ctrl = createController(page);

    // Step 1: Open voice panel once so Dexie creates 'myctrl' IndexedDB cleanly
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await sleep(700);
    await page.locator('[data-ai-chat-trigger][data-ai-tab="voice"]').first().click();
    await sleep(1000);

    // Seed Grok config into providerConfigs store
    const seeded = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('myctrl');
          req.onsuccess = () => {
            const db = req.result;
            const stores = Array.from(db.objectStoreNames);
            if (!stores.includes('providerConfigs')) {
              db.close();
              reject(new Error(`Missing providerConfigs in stores: ${stores.join(',')}`));
              return;
            }
            const tx = db.transaction('providerConfigs', 'readwrite');
            tx.objectStore('providerConfigs').put({
              providerId: 'grok',
              apiKey: 'local-replay-placeholder',
              authType: 'api-key',
              model: 'grok-4-fast-reasoning',
              isDefault: true,
              updatedAt: Date.now(),
            });
            tx.oncomplete = () => {
              db.close();
              resolve(true);
            };
            tx.onerror = () => {
              db.close();
              reject(tx.error);
            };
          };
          req.onerror = () => reject(req.error);
        }),
    );
    console.log('[voice] IndexedDB seeded:', seeded);

    let markFn = () => {};

    // Intercept /api/voice/session
    await page.route('**/api/voice/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          provider: 'grok',
          ephemeralToken: 'local-replay-session',
          wsUrl: 'wss://api.x.ai/v1/realtime',
        }),
      });
    });

    // Intercept Grok Realtime WebSocket
    let sessionDoneResolve;
    const sessionDonePromise = new Promise((r) => {
      sessionDoneResolve = r;
    });

    await page.routeWebSocket('wss://api.x.ai/v1/realtime', (ws) => {
      console.log('[voice] Intercepted wss://api.x.ai/v1/realtime');
      let started = false;
      let replied = false;

      ws.onMessage(async (msg) => {
        let data;
        try {
          data = JSON.parse(String(msg));
        } catch {
          return;
        }
        if (data.type === 'session.update' && !started) {
          started = true;
          await sleep(260);
          ws.send(JSON.stringify({ type: 'session.updated' }));
          markFn('listening');

          await sleep(850);
          ws.send(
            JSON.stringify({
              type: 'conversation.item.input_audio_transcription.completed',
              transcript: 'What does account management require?',
            }),
          );
          markFn('user_transcript');

          await sleep(420);
          ws.send(
            JSON.stringify({
              type: 'response.function_call_arguments.done',
              call_id: 'call_ac2',
              name: 'get_control_context',
              arguments: JSON.stringify({
                frameworkId: 'nist-800-53-r5',
                controlIdOrSlug: 'AC-2',
              }),
            }),
          );
          markFn('tool_call');
        } else if (data.type === 'response.create' && !replied) {
          replied = true;
          await sleep(750);
          markFn('speaking');

          const answer =
            'NIST 800-53 AC-2 requires defining allowed account types, assigning account managers, and specifying conditions for group and role membership. Organizations must authorize, create, enable, modify, disable, and remove accounts—and promptly notify managers when users leave or change roles.';
          const chunks = answer.match(/.{1,12}(\s|$)|.{1,12}/g) || [answer];
          let sampleCursor = 0;
          for (let i = 0; i < chunks.length; i++) {
            const amp = 0.38 + 0.45 * Math.abs(Math.sin(i * 0.7));
            ws.send(
              JSON.stringify({
                type: 'response.output_audio.delta',
                delta: makeSpeechPcmBase64(2400, sampleCursor, amp),
              }),
            );
            sampleCursor += 2400;
            ws.send(
              JSON.stringify({
                type: 'response.output_audio_transcript.delta',
                delta: chunks[i],
              }),
            );
            await sleep(110);
          }
          ws.send(
            JSON.stringify({
              type: 'response.output_audio_transcript.done',
              transcript: answer,
            }),
          );
          ws.send(JSON.stringify({ type: 'response.done' }));
          markFn('done');
          sessionDoneResolve();
        }
      });
    });

    // Reload clean page and start recording
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#home-landscape.motion-ready', { timeout: 5000 }).catch(() => {});
    await sleep(900);
    await ctrl.setCursor(760, 420);

    const recVoice = await startRecorder(context, page, 'voice');
    markFn = recVoice.mark;
    recVoice.mark('start');
    await sleep(450);

    await ctrl.clickLoc(page.locator('[data-ai-chat-trigger][data-ai-tab="voice"]').first(), 520);
    recVoice.mark('voice_click');
    await sleep(950);

    const startBtn = page.getByRole('button', { name: /Start voice session/i });
    await startBtn.waitFor({ state: 'visible', timeout: 8000 });
    const isDisabled = await startBtn.isDisabled();
    console.log('[voice] Start button disabled?', isDisabled);
    if (isDisabled) {
      throw new Error('Start voice session button is disabled — Grok provider seeding failed');
    }

    await ctrl.clickLoc(startBtn, 500);
    recVoice.mark('start_click');

    await Promise.race([sessionDonePromise, sleep(14000)]);
    await sleep(1100);
    await recVoice.stop();
  } finally {
    await browser.close();
  }
}

const mode = process.argv[2] || 'all';
if (mode === 'all' || mode === 'tour') await captureTour();
if (mode === 'all' || mode === 'voice') await captureVoice();
console.log('Capture finished cleanly.');
