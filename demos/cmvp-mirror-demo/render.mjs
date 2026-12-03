// Deterministic frame renderer for index.html.
//   node render.mjs qa            keyframe contact sheets + stills in qa/
//   node render.mjs full          every frame into frames_out/
//   node render.mjs range A B     frames A..B only
//   node render.mjs events        sound cue list into assets/events.json, for make_audio.py
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH) {
    return createRequire(path.resolve(process.env.PLAYWRIGHT_PATH))('playwright');
  }
  return await import('playwright');
}
const { chromium } = await loadPlaywright();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'frames_out');
const QA_DIR = path.join(__dirname, 'qa');
const QA_FRAMES_DIR = path.join(QA_DIR, 'frames');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = path.posix.normalize(decodeURIComponent((req.url || '/').split('?')[0])).replace(/^(\.\.(\/|\\|$))+/, '');
      const filePath = path.join(rootDir, rel === '/' ? 'index.html' : rel);
      if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function main() {
  const mode = process.argv[2] || 'qa';
  const { server, port } = await startStaticServer(__dirname);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--hide-scrollbars'],
  });

  const createReadyPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, colorScheme: 'dark' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
    const info = await page.evaluate(async () => {
      await window.ready;
      return { duration: window.DURATION, fps: window.FPS, qa: window.QA_TIMES, sound: window.SOUND };
    });
    return { ctx, page, info };
  };

  try {
    if (mode === 'events') {
      const { ctx, info } = await createReadyPage();
      await ctx.close();
      const out = path.join(__dirname, 'assets', 'events.json');
      fs.writeFileSync(out, JSON.stringify(info.sound, null, 1) + '\n');
      console.log(`[events] ${info.sound.events.length} cues over ${info.sound.duration}s in ${out}`);
    } else if (mode === 'qa') {
      fs.rmSync(QA_DIR, { recursive: true, force: true });
      fs.mkdirSync(QA_FRAMES_DIR, { recursive: true });
      const { ctx, page, info } = await createReadyPage();
      const D = info.duration;
      const { times, stills } = info.qa;
      for (let i = 0; i < times.length; i++) {
        await page.evaluate((t) => window.renderAt(t), Math.min(D - 0.001, times[i]));
        await page.screenshot({ path: path.join(QA_FRAMES_DIR, `${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 92 });
      }
      for (const [name, t] of Object.entries(stills)) {
        await page.evaluate((tv) => window.renderAt(tv), Math.min(D - 0.001, t));
        await page.screenshot({ path: path.join(QA_DIR, `still_${name}.jpg`), type: 'jpeg', quality: 95 });
      }
      await ctx.close();
      execFileSync('python3', ['-c', `
import json, math, sys
from PIL import Image, ImageDraw
times = json.loads(sys.argv[1]); frames = sys.argv[2]; out = sys.argv[3]
for s in range(math.ceil(len(times) / 16)):
    sheet = Image.new("RGB", (480 * 4, 270 * 4), (14, 13, 11))
    for k in range(16):
        i = s * 16 + k
        if i >= len(times): break
        im = Image.open(f"{frames}/{i:03d}.jpg").resize((480, 270))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 96, 20], fill=(14, 13, 11)); d.text((6, 4), f"{times[i]:.2f}s", fill=(242, 239, 232))
        sheet.paste(im, ((k % 4) * 480, (k // 4) * 270))
    sheet.save(f"{out}/sheet{s + 1}.jpg", quality=90)
`, JSON.stringify(times), QA_FRAMES_DIR, QA_DIR], { stdio: 'inherit' });
      console.log(`[qa] ${times.length} keyframes and ${Object.keys(stills).length} stills in ${QA_DIR}`);
    } else if (mode === 'full' || mode === 'range') {
      const WORKERS = Number(process.env.WORKERS || 6);
      const pages = await Promise.all(Array.from({ length: WORKERS }, () => createReadyPage()));
      const { duration: D, fps } = pages[0].info;
      const total = Math.round(D * fps);
      const start = mode === 'range' ? Math.max(0, Number(process.argv[3] ?? 0)) : 0;
      const end = mode === 'range' ? Math.min(total - 1, Number(process.argv[4] ?? total - 1)) : total - 1;
      if (mode === 'full') fs.rmSync(OUT_DIR, { recursive: true, force: true });
      fs.mkdirSync(OUT_DIR, { recursive: true });
      console.log(`[${mode}] frames ${start}..${end} @ ${fps}fps, ${WORKERS} workers`);
      let next = start;
      let done = 0;
      const t0 = Date.now();
      await Promise.all(pages.map(async ({ page }) => {
        for (;;) {
          const i = next++;
          if (i > end) break;
          await page.evaluate((t) => window.renderAt(t), Math.min(D - 0.0005, i / fps));
          await page.screenshot({ path: path.join(OUT_DIR, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 96 });
          if (++done % 300 === 0) console.log(`[${mode}] ${done}/${end - start + 1} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
        }
      }));
      for (const { ctx } of pages) await ctx.close();
      console.log(`[${mode}] wrote ${end - start + 1} frames to ${OUT_DIR}`);
    } else {
      throw new Error(`Unknown mode: ${mode}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
