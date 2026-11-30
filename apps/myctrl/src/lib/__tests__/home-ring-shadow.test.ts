import { expect, it } from 'vitest';
import { createRingShadow } from '../home-ring-shadow';

it('crosses the ring plane on scroll and retraces the view at the same instant', () => {
  const width = 240, height = 150;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const draw = createRingShadow(pixels, width, height, false);
  // Sample outside the globe. A rotating flat picture retains its projected area,
  // whereas these bands almost disappear edge-on and reopen on the other side.
  function litRingPixels() {
    let count = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (Math.hypot(x - .78 * width, y - .555 * height) < .23 * height) continue;
        if (pixels[(y * width + x) * 4 + 3] >= 170) count++;
      }
    }
    return count;
  }
  draw(1, 0);
  const above = pixels.slice();
  const open = litRingPixels();
  draw(1, .58);
  const edge = litRingPixels();
  draw(1, 1);
  expect(open).toBeGreaterThan(200);
  expect(edge).toBeLessThan(open / 6);
  expect(litRingPixels()).toBeGreaterThan(edge * 3);
  draw(1, 0);
  expect(Buffer.from(pixels).equals(Buffer.from(above))).toBe(true);
});
