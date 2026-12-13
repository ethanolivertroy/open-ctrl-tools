import { crc32 } from "node:zlib";

import { Resvg } from "@resvg/resvg-js";

import { FONT_FAMILY, fontFiles } from "../fonts.js";

export interface PngOptions {
  /** Pixel density multiplier. 2 is crisp on retina screens, 3 matches Eraser's highest export. */
  scale?: number;
  /** Written to the PNG's `Title` text chunk. */
  title?: string;
  /** Written to the PNG's `Description` text chunk, where image viewers and asset managers read alt text. */
  description?: string;
}

/** CSS pixels per inch: a PNG at scale 1 shows at its diagram size. */
const CSS_DPI = 96;
const PNG_SIGNATURE_LENGTH = 8;

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** An uncompressed international text chunk: UTF-8 text under a Latin-1 keyword. */
function textChunk(keyword: string, text: string): Buffer {
  return chunk(
    "iTXt",
    Buffer.concat([Buffer.from(`${keyword}\0\0\0\0\0`, "latin1"), Buffer.from(text, "utf8")]),
  );
}

function physicalSizeChunk(scale: number): Buffer {
  const pixelsPerMetre = Math.round((CSS_DPI * scale) / 0.0254);
  const data = Buffer.alloc(9);
  data.writeUInt32BE(pixelsPerMetre, 0);
  data.writeUInt32BE(pixelsPerMetre, 4);
  data.writeUInt8(1, 8);
  return chunk("pHYs", data);
}

/** Inserts chunks right after IHDR, which a PNG always starts with. */
function withChunks(png: Buffer, extra: Buffer[]): Buffer {
  const ihdrEnd = PNG_SIGNATURE_LENGTH + 12 + png.readUInt32BE(PNG_SIGNATURE_LENGTH);
  return Buffer.concat([png.subarray(0, ihdrEnd), ...extra, png.subarray(ihdrEnd)]);
}

/**
 * Largest PNG, in pixels, the renderer will allocate: about 400 MB of RGBA.
 * resvg allocates the whole canvas up front, so an oversized document would
 * otherwise grow the process until the machine runs out of memory.
 */
export const MAX_PNG_PIXELS = 100_000_000;

export function svgToPng(svg: string, options: PngOptions = {}): Buffer {
  const scale = options.scale ?? 2;
  const resvg = new Resvg(svg, {
    fitTo: { mode: "zoom", value: scale },
    font: {
      fontFiles: fontFiles(),
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
      sansSerifFamily: FONT_FAMILY,
    },
    shapeRendering: 2,
    textRendering: 1,
    imageRendering: 0,
  });
  const width = Math.ceil(resvg.width * scale);
  const height = Math.ceil(resvg.height * scale);
  if (width * height > MAX_PNG_PIXELS)
    throw new Error(
      `a ${width}x${height} PNG is over the ${MAX_PNG_PIXELS / 1_000_000} million pixel budget; lower --scale, split the diagram, or render SVG`,
    );
  const extra = [physicalSizeChunk(scale)];
  if (options.title?.trim()) extra.push(textChunk("Title", options.title));
  if (options.description?.trim()) extra.push(textChunk("Description", options.description));
  return withChunks(resvg.render().asPng(), extra);
}
