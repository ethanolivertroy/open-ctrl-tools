/**
 * Largest SVG any engine may return. A diagram that draws more than this is
 * almost always runaway input, and rasterizing it would stall the PNG and PDF
 * converters, so the render stops with an error instead.
 */
export const MAX_SVG_BYTES = 32 * 1024 * 1024;

export class SvgTooLargeError extends Error {
  readonly bytes: number;
  readonly maxBytes: number;

  constructor(bytes: number, maxBytes: number) {
    super(
      `the rendered SVG is ${formatBytes(bytes)}, over the ${formatBytes(maxBytes)} cap; split the diagram or raise maxSvgBytes`,
    );
    this.name = "SvgTooLargeError";
    this.bytes = bytes;
    this.maxBytes = maxBytes;
  }
}

/** Throws `SvgTooLargeError` when `svg` is larger than `maxBytes` in UTF-8. */
export function assertSvgSize(svg: string, maxBytes = MAX_SVG_BYTES): string {
  // Every UTF-16 code unit is at most 3 UTF-8 bytes, so short strings skip the count.
  if (svg.length * 3 <= maxBytes) return svg;
  const bytes = Buffer.byteLength(svg, "utf8");
  if (bytes > maxBytes) throw new SvgTooLargeError(bytes, maxBytes);
  return svg;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MiB`;
  if (bytes >= 1024) return `${Math.round((bytes / 1024) * 10) / 10} KiB`;
  return `${bytes} bytes`;
}
