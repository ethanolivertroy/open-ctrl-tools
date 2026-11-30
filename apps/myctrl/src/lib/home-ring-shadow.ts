// Orthographic view of an equatorial ring plane and a unit sphere.
// Return an alpha-mask renderer so the homepage and static posters use the same geometry.
export function createRingShadow(pixels: Uint8ClampedArray, width: number, height: number, portrait: boolean) {
  const count = width * height;
  const east = new Float32Array(count);
  const north = new Float32Array(count);
  const surface = new Float32Array(count);
  const thresholds = new Float32Array(count);
  const sky = new Uint8Array(count);
  const radius = portrait ? width * .207 : height * .218;
  const cx = width * (portrait ? .65 : .78);
  const cy = height * (portrait ? .80 : .555);
  const tilt = .22;
  const sunX = -.72, sunY = .46, sunZ = Math.sqrt(1 - sunX * sunX - sunY * sunY);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  let seed = 19;
  pixels.fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const dx = (x - cx) / radius, dy = (cy - y) / radius;
      east[i] = dx * Math.cos(tilt) + dy * Math.sin(tilt);
      north[i] = -dx * Math.sin(tilt) + dy * Math.cos(tilt);
      const depthSquared = 1 - dx * dx - dy * dy;
      surface[i] = depthSquared > 0 ? Math.sqrt(depthSquared) : -1;
      thresholds[i] = (bayer[(y % 4) * 4 + x % 4] + .5) / 16;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      sky[i] = seed > 0xffbc0000 ? 126 : 0;
      pixels[i * 4 + 3] = sky[i];
    }
  }

  // The atmosphere wraps in longitude. Advect its belts at different rates.
  const textureWidth = 384, textureHeight = 160;
  const atmosphere = new Float32Array(textureWidth * textureHeight);
  for (let row = 0; row < textureHeight; row++) {
    const latitude = 2 * row / (textureHeight - 1) - 1;
    for (let col = 0; col < textureWidth; col++) {
      const lon = col / textureWidth * 2 * Math.PI;
      const stormLongitude = Math.atan2(Math.sin(lon - 1.1), Math.cos(lon - 1.1));
      const oval = (stormLongitude / .48) ** 2 + ((latitude + .18) / .115) ** 2;
      const flow = latitude + .029 * Math.sin(lon * 3 + 8 * latitude)
        + .014 * Math.sin(lon * 7 - latitude * 13) + .085 * Math.exp(-oval);
      const belts = .105 * Math.sin(flow * 25) + .052 * Math.sin(flow * 61 + .8 * Math.sin(lon * 3));
      atmosphere[row * textureWidth + col] = .65 + belts
        + .19 * Math.exp(-oval * 1.6) - .13 * Math.exp(-((oval - 1) ** 2) * 3);
    }
  }

  // The same radial optical-depth profile controls visible bands and their shadows.
  const inner = 1.19, outer = 2.23;
  const profile = new Float32Array(1024);
  const stops = [[inner, .02], [1.28, .16], [1.47, .29], [1.54, .75], [1.83, .94],
    [1.86, .83], [1.89, .06], [1.94, .08], [1.965, .68], [2.12, .64], [2.15, .22], [2.18, .46], [outer, 0]];
  let band = 0;
  for (let i = 0; i < profile.length; i++) {
    const r = inner + (outer - inner) * i / (profile.length - 1);
    while (band < stops.length - 2 && r > stops[band + 1][0]) band++;
    const [a, start] = stops[band], [b, end] = stops[band + 1];
    const groove = .88 + .085 * Math.sin(142 * r) + .032 * Math.sin(287 * r);
    profile[i] = (start + (end - start) * (r - a) / (b - a)) * groove;
  }
  const radialScale = (profile.length - 1) / (outer - inner);
  function opacity(r: number) {
    return r <= inner || r >= outer ? 0 : profile[Math.floor((r - inner) * radialScale)];
  }

  const left = Math.max(0, Math.floor(cx - (outer + .02) * radius));
  const right = Math.min(width, Math.ceil(cx + (outer + .02) * radius));
  const top = Math.max(0, Math.floor(cy - 1.46 * radius));
  const bottom = Math.min(height, Math.ceil(cy + 1.46 * radius));
  return function render(seconds: number, progress: number) {
    // Scroll controls latitude above/below the rings. Time only moves material.
    const elevation = (.50 - .86 * progress);
    const sinE = Math.sin(elevation), cosE = Math.cos(elevation);
    const pixel = 1 / radius;
    const opening = Math.max(Math.abs(sinE), .65 * pixel);
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = y * width + x;
        const u = east[i], v = north[i], depth = surface[i];
        let light = sky[i] / 255;
        if (depth >= 0) {
          const globeY = v * cosE + depth * sinE, globeZ = depth * cosE - v * sinE;
          const lon = Math.atan2(u, globeZ) - seconds * (.22 + .055 * Math.cos(globeY * 9));
          const col = Math.floor((lon / (2 * Math.PI) % 1 + 1) % 1 * textureWidth);
          const row = Math.min(textureHeight - 1, Math.max(0, Math.round((globeY + 1) * .5 * (textureHeight - 1))));
          const sun = Math.max(0, u * sunX + globeY * sunY + globeZ * sunZ);
          // Trace towards the sun to locate the shadow of each ring on the clouds.
          const travel = -globeY / sunY;
          const shade = travel > 0 ? opacity(Math.hypot(u + travel * sunX, globeZ + travel * sunZ)) : 0;
          light = .055 + atmosphere[row * textureWidth + col] * Math.sqrt(sun) * (1 - .84 * shade);
          light += .11 * (1 - depth) ** 4 * (.22 + sun);
        }
        const ringZ = -v / opening * (sinE < 0 ? -1 : 1);
        const ringRadius = Math.sqrt(u * u + ringZ * ringZ);
        const density = opacity(ringRadius);
        if (density > 0 && (depth < 0 || ringZ * cosE > depth)) {
          const towardsSun = -(u * sunX + ringZ * sunZ);
          const clearance = ringRadius * ringRadius - towardsSun * towardsSun;
          const sunlight = towardsSun <= 0 ? 1 : Math.min(1, Math.max(0, (clearance - .92) / .18));
          const underside = .52 + .48 * Math.min(1, Math.max(0, .5 + sinE * 3));
          const azimuth = Math.atan2(ringZ, u);
          const streak = .94 + .06 * Math.sin(3 * azimuth - seconds * .4 / ringRadius ** 1.5 + 9 * ringRadius);
          const ringLight = (.14 + .75 * sunlight) * underside * streak;
          const coverage = Math.min(.99, density * (1.05 + .19 / (opening + .18)));
          light += coverage * (ringLight - light);
        }
        pixels[i * 4 + 3] = Math.min(3, Math.floor(light * 3 + thresholds[i])) * 85;
      }
    }
  };
}
