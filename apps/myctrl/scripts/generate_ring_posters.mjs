// Run on Node 22.23+ to render the static fallback from the homepage's ring geometry.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { createRingShadow } from '../src/lib/home-ring-shadow.ts';

for (const portrait of [false, true]) {
  const width = portrait ? 180 : 440;
  const height = portrait ? 390 : 275;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const render = createRingShadow(pixels, width, height, portrait);
  render(0, 0);
  const output = new URL('../public/img/ring-shadow' + (portrait ? '-portrait' : '') + '.webp', import.meta.url);
  await sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } })
    .resize(width * 3, height * 3, { kernel: 'nearest' })
    .webp({ lossless: true })
    .toFile(fileURLToPath(output));
}
