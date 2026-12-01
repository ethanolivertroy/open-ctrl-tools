import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import http from 'http';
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
const OUT_DIR = path.join(__dirname, 'frames_out');
const QA_DIR = path.join(__dirname, 'qa');
const QA_FRAMES_DIR = path.join(QA_DIR, 'frames');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      const safeRel = path.posix.normalize(decodeURIComponent(rawUrl)).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(rootDir, safeRel === '/' ? 'index.html' : safeRel);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.stat(filePath, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function main() {
  const mode = process.argv[2] || 'qa';
  const { server, port } = await startStaticServer(__dirname);
  const url = `http://127.0.0.1:${port}/index.html`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--no-sandbox',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--mute-audio',
      '--hide-scrollbars',
    ],
  });

  try {
    const createReadyPage = async () => {
      const ctx = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
        colorScheme: 'dark',
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
      await page.goto(url, { waitUntil: 'load' });
      const info = await page.evaluate(async () => {
        await window.ready;
        return { duration: window.DURATION, meta: window.QA_TIMES || null };
      });
      return { ctx, page, info };
    };

    if (mode === 'qa') {
      fs.rmSync(QA_FRAMES_DIR, { recursive: true, force: true });
      fs.mkdirSync(QA_FRAMES_DIR, { recursive: true });

      const { ctx, page, info } = await createReadyPage();
      const D = info.duration;
      const defaultTimes = [
        0.5, 1.25, 2.2, 2.95,
        3.15, 5.2, 7.6, 8.2,
        9.45, 10.6, 11.4, 13.0,
        14.6, 15.8, 17.5, 19.5,
        20.28, 22.0, 24.0, 25.55,
        27.2, 29.0, 31.2, 33.8,
        36.8, 37.9, 38.67, 39.46,
        40.25, 41.5, 43.2, D - 0.15,
      ];
      const times = info.meta?.times || defaultTimes;
      const labels = info.meta?.labels || times.map((t) => `${t.toFixed(2)}s`);
      const stills = info.meta?.stills || {
        intro: 1.35,
        search: 11.5,
        voice: 33.5,
        wipe: 38.67,
        grid: 41.5,
        outro: 43.3,
      };

      console.log(`[qa] Duration=${D.toFixed(4)}s, capturing ${times.length} keyframes + ${Object.keys(stills).length} stills`);
      for (let i = 0; i < times.length; i++) {
        const t = Math.max(0, Math.min(D - 0.001, times[i]));
        await page.evaluate((tVal) => window.renderAt(tVal), t);
        await page.screenshot({
          path: path.join(QA_FRAMES_DIR, `${String(i).padStart(3, '0')}.jpg`),
          type: 'jpeg',
          quality: 94,
        });
      }

      for (const [name, tRaw] of Object.entries(stills)) {
        const t = Math.max(0, Math.min(D - 0.001, tRaw));
        await page.evaluate((tVal) => window.renderAt(tVal), t);
        await page.screenshot({
          path: path.join(QA_DIR, `still_${name}.jpg`),
          type: 'jpeg',
          quality: 95,
        });
      }
      await ctx.close();

      const pyCode = `
import json
from PIL import Image, ImageDraw
times = ${JSON.stringify(times)}
labels = ${JSON.stringify(labels)}
for s_idx, offset in enumerate([0, 16]):
    sheet = Image.new("RGB", (480*4, 270*4), (17, 17, 27))
    for k in range(16):
        idx = offset + k
        if idx >= len(times):
            break
        im = Image.open(f"${QA_FRAMES_DIR}/{idx:03d}.jpg").resize((480, 270))
        d = ImageDraw.Draw(im)
        txt = f"#{idx:02d} {times[idx]:.2f}s {labels[idx]}"
        d.rectangle([0, 0, min(480, 14 + len(txt)*6.5), 22], fill=(17, 17, 27))
        d.text((6, 4), txt, fill=(203, 166, 247))
        sheet.paste(im, ((k % 4) * 480, (k // 4) * 270))
    sheet.save(f"${QA_DIR}/sheet{s_idx+1}.jpg", quality=92)
print("QA sheets written.")
`;
      execFileSync('python3', ['-c', pyCode], { stdio: 'inherit' });
    } else if (mode === 'full' || mode === 'range') {
      const WORKERS = 4;
      const pages = await Promise.all(Array.from({ length: WORKERS }, () => createReadyPage()));
      const D = pages[0].info.duration;
      const totalFrames = Math.round(D * 60);
      const startIdx = mode === 'range' ? Math.max(0, Number(process.argv[3] ?? 0)) : 0;
      const endIdx = mode === 'range' ? Math.min(totalFrames - 1, Number(process.argv[4] ?? totalFrames - 1)) : totalFrames - 1;
      const count = endIdx - startIdx + 1;
      console.log(`[${mode}] Rendering frames ${startIdx}..${endIdx} (${count} frames) @ 60fps using ${WORKERS} workers`);

      if (mode === 'full') fs.rmSync(OUT_DIR, { recursive: true, force: true });
      fs.mkdirSync(OUT_DIR, { recursive: true });

      let nextIdx = startIdx;
      let done = 0;
      const tStart = Date.now();

      await Promise.all(
        pages.map(async ({ page }) => {
          while (true) {
            const idx = nextIdx++;
            if (idx > endIdx) break;
            const t = Math.min(D - 0.0005, idx / 60);
            await page.evaluate((tVal) => window.renderAt(tVal), t);
            await page.screenshot({
              path: path.join(OUT_DIR, `${String(idx).padStart(5, '0')}.jpg`),
              type: 'jpeg',
              quality: 96,
            });
            done++;
            if (done % 250 === 0 || done === count) {
              const sec = ((Date.now() - tStart) / 1000).toFixed(1);
              console.log(`[${mode}] ${done}/${count} (${((done / count) * 100).toFixed(1)}%) in ${sec}s`);
            }
          }
        }),
      );

      for (const { ctx } of pages) await ctx.close();
      console.log(`[${mode}] Complete: ${count} frames written to ${OUT_DIR}`);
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
