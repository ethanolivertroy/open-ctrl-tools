import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

import { Resvg } from "@resvg/resvg-js";
import * as fontkit from "fontkit";

import { FONT_FAMILY, fontFiles, nearestWeight } from "../fonts.js";
import { inlineStylesheets } from "./stylesheet.js";

export interface PdfOptions {
  /** Document title. Defaults to the SVG `<title>`. */
  title?: string;
  /** Document subject. Defaults to the SVG `<desc>`, the diagram's text description. */
  description?: string;
  /** Draw the whole page as one image instead of vectors, for SVG the vector writer cannot read. */
  raster?: boolean;
  /** Give up with `PdfConversionError` after this long. Default `PDF_TIME_LIMIT_MS`. */
  timeLimitMs?: number;
}

/** Longest a single SVG-to-PDF conversion may run before it is abandoned. */
export const PDF_TIME_LIMIT_MS = 20_000;

/** Largest page image, in pixels, the raster path draws. */
const MAX_RASTER_PIXELS = 40_000_000;

/** The SVG could not be written as a vector PDF. The raster path can still draw it. */
export class PdfConversionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PdfConversionError";
  }
}

/** Throws once the conversion has run past its time limit. */
type Deadline = () => void;

function deadline(limitMs: number): Deadline {
  const end = Date.now() + limitMs;
  let calls = 0;
  return () => {
    if (++calls % 256 === 0 && Date.now() > end)
      throw new PdfConversionError(`PDF conversion took longer than ${limitMs} ms and was stopped`);
  };
}

type Matrix = [number, number, number, number, number, number];

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

/** One absolute path command: move, line, cubic curve, or close. */
export interface DrawOp {
  op: "m" | "l" | "c" | "h";
  args: number[];
}

interface Face {
  key: number;
  font: fontkit.Font;
  subset: fontkit.Subset;
  unicode: Map<number, number[]>;
  widths: Map<number, number>;
}

interface ImageX {
  width: number;
  height: number;
  color: Buffer;
  mask: Buffer | null;
}

interface LinkNote {
  uri: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  any: boolean;
}

interface PaintState {
  matrix: Matrix;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash: number[] | null;
  lineCap: number;
  lineJoin: number;
  fillRule: "nonzero" | "evenodd";
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
  fontSize: number;
  fontWeight: number;
  color: string;
}

const SVG_NS = "http://www.w3.org/2000/svg";

const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  gray: "#808080",
  grey: "#808080",
};

const WEIGHT_FILE: Record<number, string> = {
  400: "Inter-Regular",
  500: "Inter-Medium",
  600: "Inter-SemiBold",
  700: "Inter-Bold",
};

/** File bytes, not a live font. Subsetting mutates fontkit's glyph cache, so each document opens its own. */
const fontBytes = new Map<number, Buffer>();

function faceFont(weight: number): fontkit.Font {
  const key = nearestWeight(weight);
  let bytes = fontBytes.get(key);
  if (!bytes) {
    const marker = WEIGHT_FILE[key];
    const path = fontFiles().find((file) => file.includes(marker ?? ""));
    if (!path) throw new Error(`missing bundled font for weight ${key}`);
    bytes = readFileSync(path);
    fontBytes.set(key, bytes);
  }
  const opened = fontkit.create(Buffer.from(bytes));
  if (!("layout" in opened)) throw new Error(`bundled font for weight ${key} is a collection`);
  return opened;
}

function num(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10000) / 10000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function userScale(m: Matrix): number {
  return Math.hypot(m[0], m[1]) || 1;
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (entity, code: string) => {
    if (code === "amp") return "&";
    if (code === "lt") return "<";
    if (code === "gt") return ">";
    if (code === "quot") return '"';
    if (code === "apos") return "'";
    const point = code.startsWith("#x") ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
  });
}

/** A small XML reader for the SVG this package writes and for the icon markup inside it. */
function parseXml(source: string, tick: Deadline = () => {}): XmlNode {
  const xml = source.replace(/<!DOCTYPE[^>]*>/gi, "").replace(/<\?[^?]*\?>/g, "");
  let i = 0;
  const skip = (): void => {
    for (;;) {
      tick();
      if (xml.startsWith("<!--", i)) {
        const end = xml.indexOf("-->", i + 4);
        i = end === -1 ? xml.length : end + 3;
        continue;
      }
      if (/\s/.test(xml[i] ?? "")) {
        i++;
        continue;
      }
      break;
    }
  };
  const element = (): XmlNode | string | null => {
    skip();
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      const text = xml.slice(i + 9, end === -1 ? xml.length : end);
      i = end === -1 ? xml.length : end + 3;
      return text.trim() ? text : null;
    }
    if (xml.startsWith("<!", i)) {
      const end = xml.indexOf(">", i);
      i = end === -1 ? xml.length : end + 1;
      return null;
    }
    if (i >= xml.length || xml[i] !== "<") {
      const start = i;
      while (i < xml.length && xml[i] !== "<") i++;
      const text = decodeXml(xml.slice(start, i));
      return text.trim() ? text : null;
    }
    if (xml.startsWith("</", i)) return null;
    i++;
    const nameEnd = xml.slice(i).search(/[\s/>]/);
    const rawName = xml.slice(i, i + (nameEnd === -1 ? xml.length - i : nameEnd));
    i += rawName.length;
    const name = rawName.includes(":") ? rawName.slice(rawName.indexOf(":") + 1) : rawName;
    const attrs: Record<string, string> = {};
    for (;;) {
      skip();
      if (xml[i] === "/" || xml[i] === ">" || i >= xml.length) break;
      const attrEnd = xml.slice(i).search(/[\s=/>]/);
      const rawAttr = xml.slice(i, attrEnd === -1 ? xml.length : i + attrEnd);
      i += rawAttr.length;
      skip();
      if (xml[i] !== "=") {
        // Every pass must consume input: a stray character that is not a name, `=`, `/`, or `>` is skipped.
        if (!rawAttr && xml[i] !== "/" && xml[i] !== ">") i++;
        continue;
      }
      i++;
      skip();
      const quote = xml[i];
      if (quote !== '"' && quote !== "'") continue;
      const close = xml.indexOf(quote, i + 1);
      const rawValue = xml.slice(i + 1, close === -1 ? xml.length : close);
      i = close === -1 ? xml.length : close + 1;
      const attr = rawAttr.includes(":") ? rawAttr.slice(rawAttr.lastIndexOf(":") + 1) : rawAttr;
      attrs[attr] = decodeXml(rawValue);
    }
    const selfClosing = xml[i] === "/";
    if (selfClosing) i++;
    if (xml[i] === ">") i++;
    const children: (XmlNode | string)[] = [];
    if (!selfClosing) {
      for (;;) {
        skip();
        if (xml.startsWith("</", i) || i >= xml.length) break;
        const before = i;
        const child = element();
        if (child) children.push(child);
        if (i === before) i++;
      }
      const close = xml.indexOf(">", i);
      i = close === -1 ? xml.length : close + 1;
    }
    return { name, attrs, children };
  };
  skip();
  const root = element();
  if (!root || typeof root === "string" || root.name !== "svg")
    throw new Error("PDF export expected an <svg> document");
  return root;
}

function childText(node: XmlNode): string {
  return node.children
    .filter((child): child is string => typeof child === "string")
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Text of a node and its inline `<tspan>` runs, which continue on the same line. */
function runText(node: XmlNode): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : child.name === "tspan" ? runText(child) : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** A `<tspan>` with its own position starts a new line rather than continuing the run. */
function isPositionedSpan(node: XmlNode | string): node is XmlNode {
  return typeof node !== "string" && node.name === "tspan" && (node.attrs.x !== undefined || node.attrs.y !== undefined);
}

function lengthOf(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value.replace(/px$/, "").trim());
  return Number.isFinite(parsed) ? parsed : fallback;
}

function viewBoxOf(value: string | undefined): [number, number, number, number] | null {
  if (!value) return null;
  const parts = value
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part)) || parts[2]! <= 0 || parts[3]! <= 0)
    return null;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

class PathScanner {
  private i = 0;

  constructor(private readonly d: string) {}

  private skip(): void {
    while (this.i < this.d.length && /[\s,]/.test(this.d[this.i]!)) this.i++;
  }

  hasNumber(): boolean {
    this.skip();
    return /[+-.\d]/.test(this.d[this.i] ?? "");
  }

  command(): string | null {
    this.skip();
    const char = this.d[this.i];
    if (char && /[MmLlHhVvCcSsQqTtAaZz]/.test(char)) {
      this.i++;
      return char;
    }
    return null;
  }

  number(): number {
    this.skip();
    const match = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(this.d.slice(this.i));
    if (!match) throw new Error("SVG path is missing a number");
    this.i += match[0].length;
    return Number(match[0]);
  }

  flag(): number {
    this.skip();
    const char = this.d[this.i];
    if (char !== "0" && char !== "1") throw new Error("SVG arc is missing a flag");
    this.i++;
    return char === "1" ? 1 : 0;
  }
}

function arcCubics(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  angle: number,
  large: number,
  sweep: number,
  x2: number,
  y2: number,
  curve: (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) => void,
): void {
  if (x1 === x2 && y1 === y2) return;
  if (rx === 0 || ry === 0) {
    curve(x1, y1, x2, y2, x2, y2);
    return;
  }
  const phi = (angle * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  let rxAbs = Math.abs(rx);
  let ryAbs = Math.abs(ry);
  const lambda = (x1p * x1p) / (rxAbs * rxAbs) + (y1p * y1p) / (ryAbs * ryAbs);
  if (lambda > 1) {
    const grown = Math.sqrt(lambda);
    rxAbs *= grown;
    ryAbs *= grown;
  }
  const rxSq = rxAbs * rxAbs;
  const rySq = ryAbs * ryAbs;
  let sq = rxSq * rySq - rxSq * y1p * y1p - rySq * x1p * x1p;
  const den = rxSq * y1p * y1p + rySq * x1p * x1p;
  sq = sq <= 0 || den <= 0 ? 0 : sq / den;
  const sign = large === sweep ? -1 : 1;
  const coef = sign * Math.sqrt(sq);
  const cxp = coef * ((rxAbs * y1p) / ryAbs);
  const cyp = coef * (-(ryAbs * x1p) / rxAbs);
  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
  const between = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    let turn = Math.acos(Math.min(1, Math.max(-1, dot / len)));
    if (ux * vy - uy * vx < 0) turn = -turn;
    return turn;
  };
  const start = between(1, 0, (x1p - cxp) / rxAbs, (y1p - cyp) / ryAbs);
  let sweepAngle = between(
    (x1p - cxp) / rxAbs,
    (y1p - cyp) / ryAbs,
    (-x1p - cxp) / rxAbs,
    (-y1p - cyp) / ryAbs,
  );
  if (!sweep && sweepAngle > 0) sweepAngle -= Math.PI * 2;
  else if (sweep && sweepAngle < 0) sweepAngle += Math.PI * 2;
  const segments = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2)));
  const delta = sweepAngle / segments;
  const alpha = (4 / 3) * Math.tan(delta / 4);
  for (let step = 0; step < segments; step++) {
    const t1 = start + step * delta;
    const t2 = t1 + delta;
    const point = (theta: number): [number, number, number, number] => {
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const px = rxAbs * c;
      const py = ryAbs * s;
      const dxp = -rxAbs * s;
      const dyp = ryAbs * c;
      return [
        cx + cosPhi * px - sinPhi * py,
        cy + sinPhi * px + cosPhi * py,
        cosPhi * dxp - sinPhi * dyp,
        sinPhi * dxp + cosPhi * dyp,
      ];
    };
    const [p1x, p1y, d1x, d1y] = point(t1);
    const [p2x, p2y, d2x, d2y] = point(t2);
    curve(p1x + alpha * d1x, p1y + alpha * d1y, p2x - alpha * d2x, p2y - alpha * d2y, p2x, p2y);
  }
}

/** An SVG path's `d` as absolute moves, lines, cubics, and closes. Arcs and quadratics become cubics. */
export function pathOps(d: string): DrawOp[] {
  const scan = new PathScanner(d);
  const ops: DrawOp[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCx = 0;
  let lastCy = 0;
  let prev = "";
  let cmd = scan.command();
  const curve = (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void => {
    ops.push({ op: "c", args: [c1x, c1y, c2x, c2y, x, y] });
    lastCx = c2x;
    lastCy = c2y;
    cx = x;
    cy = y;
  };
  while (cmd) {
    const relative = cmd === cmd.toLowerCase();
    const abs = (x: number, y: number): [number, number] => (relative ? [cx + x, cy + y] : [x, y]);
    switch (cmd) {
      case "M":
      case "m": {
        const [x, y] = abs(scan.number(), scan.number());
        ops.push({ op: "m", args: [x, y] });
        cx = sx = x;
        cy = sy = y;
        break;
      }
      case "L":
      case "l": {
        const [x, y] = abs(scan.number(), scan.number());
        ops.push({ op: "l", args: [x, y] });
        cx = x;
        cy = y;
        break;
      }
      case "H":
      case "h": {
        const x = relative ? cx + scan.number() : scan.number();
        ops.push({ op: "l", args: [x, cy] });
        cx = x;
        break;
      }
      case "V":
      case "v": {
        const y = relative ? cy + scan.number() : scan.number();
        ops.push({ op: "l", args: [cx, y] });
        cy = y;
        break;
      }
      case "C":
      case "c": {
        const [c1x, c1y] = abs(scan.number(), scan.number());
        const [c2x, c2y] = abs(scan.number(), scan.number());
        const [x, y] = abs(scan.number(), scan.number());
        curve(c1x, c1y, c2x, c2y, x, y);
        break;
      }
      case "S":
      case "s": {
        const c1x = prev === "C" || prev === "c" || prev === "S" || prev === "s" ? 2 * cx - lastCx : cx;
        const c1y = prev === "C" || prev === "c" || prev === "S" || prev === "s" ? 2 * cy - lastCy : cy;
        const [c2x, c2y] = abs(scan.number(), scan.number());
        const [x, y] = abs(scan.number(), scan.number());
        curve(c1x, c1y, c2x, c2y, x, y);
        break;
      }
      case "Q":
      case "q": {
        const [qx, qy] = abs(scan.number(), scan.number());
        const [x, y] = abs(scan.number(), scan.number());
        curve(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
        lastCx = qx;
        lastCy = qy;
        break;
      }
      case "T":
      case "t": {
        const qx = prev === "Q" || prev === "q" || prev === "T" || prev === "t" ? 2 * cx - lastCx : cx;
        const qy = prev === "Q" || prev === "q" || prev === "T" || prev === "t" ? 2 * cy - lastCy : cy;
        const [x, y] = abs(scan.number(), scan.number());
        curve(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
        lastCx = qx;
        lastCy = qy;
        break;
      }
      case "A":
      case "a": {
        const rx = scan.number();
        const ry = scan.number();
        const rotation = scan.number();
        const large = scan.flag();
        const sweep = scan.flag();
        const [x, y] = abs(scan.number(), scan.number());
        arcCubics(cx, cy, rx, ry, rotation, large, sweep, x, y, curve);
        break;
      }
      case "Z":
      case "z":
        ops.push({ op: "h", args: [] });
        cx = sx;
        cy = sy;
        break;
      default:
        throw new Error(`unsupported SVG path command ${cmd}`);
    }
    prev = cmd;
    if (cmd !== "Z" && cmd !== "z" && scan.hasNumber()) cmd = cmd === "M" ? "L" : cmd === "m" ? "l" : cmd;
    else cmd = scan.command();
  }
  return ops;
}

function roundedRect(x: number, y: number, w: number, h: number, rx: number, ry: number): DrawOp[] {
  const radiusX = Math.max(0, Math.min(rx, w / 2));
  const radiusY = Math.max(0, Math.min(ry, h / 2));
  if (radiusX === 0 || radiusY === 0) {
    return [
      { op: "m", args: [x, y] },
      { op: "l", args: [x + w, y] },
      { op: "l", args: [x + w, y + h] },
      { op: "l", args: [x, y + h] },
      { op: "h", args: [] },
    ];
  }
  const kx = radiusX * 0.5522847498;
  const ky = radiusY * 0.5522847498;
  return [
    { op: "m", args: [x + radiusX, y] },
    { op: "l", args: [x + w - radiusX, y] },
    { op: "c", args: [x + w - radiusX + kx, y, x + w, y + radiusY - ky, x + w, y + radiusY] },
    { op: "l", args: [x + w, y + h - radiusY] },
    { op: "c", args: [x + w, y + h - radiusY + ky, x + w - radiusX + kx, y + h, x + w - radiusX, y + h] },
    { op: "l", args: [x + radiusX, y + h] },
    { op: "c", args: [x + radiusX - kx, y + h, x, y + h - radiusY + ky, x, y + h - radiusY] },
    { op: "l", args: [x, y + radiusY] },
    { op: "c", args: [x, y + radiusY - ky, x + radiusX - kx, y, x + radiusX, y] },
    { op: "h", args: [] },
  ];
}

function ellipseOps(cx: number, cy: number, rx: number, ry: number): DrawOp[] {
  const kx = rx * 0.5522847498;
  const ky = ry * 0.5522847498;
  return [
    { op: "m", args: [cx + rx, cy] },
    { op: "c", args: [cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry] },
    { op: "c", args: [cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy] },
    { op: "c", args: [cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry] },
    { op: "c", args: [cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy] },
    { op: "h", args: [] },
  ];
}

function pointsOf(value: string): [number, number][] {
  const numbers = value
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((point) => Number.isFinite(point));
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i]!, numbers[i + 1]!]);
  return points;
}

function styleMap(style: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const part of style.split(";")) {
    const split = part.indexOf(":");
    if (split === -1) continue;
    out[part.slice(0, split).trim()] = part.slice(split + 1).trim();
  }
  return out;
}

function needsRaster(node: XmlNode, symbols: Map<string, XmlNode>): boolean {
  if (/^(linearGradient|radialGradient|mask|filter|image|pattern|textPath|fe[A-Z])/.test(node.name)) return true;
  const style = styleMap(node.attrs.style);
  const paint = `${node.attrs.fill ?? ""} ${node.attrs.stroke ?? ""} ${style.fill ?? ""} ${style.stroke ?? ""}`;
  if (/url\(/i.test(paint) || node.attrs["clip-path"] || style["clip-path"] || node.attrs.mask || node.attrs.filter)
    return true;
  if (node.name === "use") {
    const id = (node.attrs.href ?? "").replace(/^#/, "");
    const symbol = symbols.get(id);
    if (!symbol) return true;
    return symbol.children.some((child) => typeof child !== "string" && needsRaster(child, symbols));
  }
  return node.children.some((child) => typeof child !== "string" && needsRaster(child, symbols));
}

const SHAPES = new Set(["rect", "circle", "ellipse", "line", "path", "polygon", "polyline"]);

/** Elements that define paint, clipping, or effects and are never drawn where they stand. */
const NON_RENDERING = new Set(["defs", "symbol", "mask", "clipPath", "linearGradient", "radialGradient", "pattern", "filter", "marker"]);

/**
 * Whether a nested `<svg>` or `<use>` has to be drawn as one image: it has an
 * image, text on a path or painted with a gradient, or a group with a clip
 * path, mask, or filter. A shape with those is drawn as its own small image by
 * `paintShape`, so it does not turn the rest of the subtree into pixels.
 */
function needsSubtreeRaster(node: XmlNode, symbols: Map<string, XmlNode>): boolean {
  if (/^(image|feImage|textPath|foreignObject)$/.test(node.name)) return true;
  if (SHAPES.has(node.name) || (NON_RENDERING.has(node.name) && node.name !== "symbol")) return false;
  const style = styleMap(node.attrs.style);
  if (node.attrs["clip-path"] || style["clip-path"] || node.attrs.mask || style.mask || node.attrs.filter || style.filter)
    return true;
  if (node.name === "text" && /url\(/i.test(`${node.attrs.fill ?? ""} ${style.fill ?? ""}`)) return true;
  if (node.name === "use") {
    const symbol = symbols.get((node.attrs.href ?? "").replace(/^#/, ""));
    return !symbol || needsSubtreeRaster(symbol, symbols);
  }
  return node.children.some((child) => typeof child !== "string" && needsSubtreeRaster(child, symbols));
}

function serialize(node: XmlNode): string {
  const attrs = Object.entries(node.attrs)
    .map(([key, value]) => `${key}="${value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")}"`)
    .join(" ");
  const children = node.children.map((child) => (typeof child === "string" ? escapeText(child) : serialize(child))).join("");
  return `<${node.name}${attrs ? ` ${attrs}` : ""}>${children}</${node.name}>`;
}

function parseColor(input: string): { r: number; g: number; b: number; a: number } | null {
  const value = NAMED[input.trim().toLowerCase()] ?? input.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const raw = hex[1]!.length === 3 ? [...hex[1]!].map((char) => char + char).join("") : hex[1]!;
    return {
      r: Number.parseInt(raw.slice(0, 2), 16) / 255,
      g: Number.parseInt(raw.slice(2, 4), 16) / 255,
      b: Number.parseInt(raw.slice(4, 6), 16) / 255,
      a: 1,
    };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value);
  if (!rgb) return null;
  return { r: Number(rgb[1]) / 255, g: Number(rgb[2]) / 255, b: Number(rgb[3]) / 255, a: rgb[4] ? Number(rgb[4]) : 1 };
}

function channel(color: { r: number; g: number; b: number }): string {
  return `${num(color.r)} ${num(color.g)} ${num(color.b)}`;
}

function pdfText(value: string): string {
  const bytes = Buffer.alloc(2 + value.length * 2);
  bytes.writeUInt16BE(0xfeff, 0);
  for (let i = 0; i < value.length; i++) bytes.writeUInt16BE(value.charCodeAt(i), 2 + i * 2);
  return `<${bytes.toString("hex").toUpperCase()}>`;
}

function pdfLiteral(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (char === "\\" || char === "(" || char === ")") out += `\\${char}`;
    else if (code < 32 || code > 126) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += char;
  }
  return `(${out})`;
}

function attrNumber(attrs: Record<string, string>, name: string, fallback: number): number {
  const parsed = Number(attrs[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function presentation(state: PaintState, attrs: Record<string, string>): PaintState {
  const style = styleMap(attrs.style);
  const take = (name: string): string | undefined => style[name] ?? attrs[name];
  const next: PaintState = { ...state };
  if (take("color")) next.color = take("color")!;
  if (take("fill")) next.fill = take("fill") === "currentColor" ? next.color : take("fill")!;
  if (take("stroke")) next.stroke = take("stroke") === "currentColor" ? next.color : take("stroke")!;
  if (take("stroke-width")) next.strokeWidth = lengthOf(take("stroke-width"), next.strokeWidth);
  if (take("stroke-dasharray")) {
    const dash = take("stroke-dasharray")!;
    next.dash = dash === "none" ? null : dash.split(/[\s,]+/).map(Number).filter((part) => Number.isFinite(part));
  }
  const cap = take("stroke-linecap");
  if (cap === "round") next.lineCap = 1;
  else if (cap === "square") next.lineCap = 2;
  else if (cap === "butt") next.lineCap = 0;
  const join = take("stroke-linejoin");
  if (join === "round") next.lineJoin = 1;
  else if (join === "bevel") next.lineJoin = 2;
  else if (join === "miter") next.lineJoin = 0;
  if (take("fill-rule") === "evenodd" || take("clip-rule") === "evenodd") next.fillRule = "evenodd";
  if (take("opacity")) next.opacity = Number(take("opacity"));
  if (take("fill-opacity")) next.fillOpacity = Number(take("fill-opacity"));
  if (take("stroke-opacity")) next.strokeOpacity = Number(take("stroke-opacity"));
  if (take("font-size")) next.fontSize = lengthOf(take("font-size"), next.fontSize);
  if (take("font-weight")) next.fontWeight = Number(take("font-weight")) || next.fontWeight;
  if (attrs.transform) next.matrix = mul(state.matrix, transformOf(attrs.transform));
  return next;
}

function transformOf(value: string): Matrix {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  for (const match of value.matchAll(/(matrix|translate|scale|rotate)\(([^)]*)\)/g)) {
    const args = match[2]!.trim().split(/[\s,]+/).map(Number);
    const kind = match[1];
    let next: Matrix = [1, 0, 0, 1, 0, 0];
    if (kind === "matrix" && args.length === 6) next = [args[0]!, args[1]!, args[2]!, args[3]!, args[4]!, args[5]!];
    else if (kind === "translate") next = [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0];
    else if (kind === "scale") next = [args[0] ?? 1, 0, 0, args[1] ?? args[0] ?? 1, 0, 0];
    else if (kind === "rotate") {
      const radians = ((args[0] ?? 0) * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      next = [cos, sin, -sin, cos, 0, 0];
      if (args.length >= 3) {
        const cx = args[1] ?? 0;
        const cy = args[2] ?? 0;
        next = mul(mul([1, 0, 0, 1, cx, cy], next), [1, 0, 0, 1, -cx, -cy]);
      }
    }
    matrix = mul(matrix, next);
  }
  return matrix;
}

function openFace(weight: number): Face {
  const key = nearestWeight(weight);
  const font = faceFont(key);
  return {
    key,
    font,
    subset: font.createSubset(),
    unicode: new Map(),
    widths: new Map(),
  };
}

function includeGlyph(face: Face, glyph: fontkit.Glyph): number {
  const points = glyph.codePoints.slice();
  const mapped = (face.subset.includeGlyph as unknown as (glyph: fontkit.Glyph) => number)(glyph);
  if (!face.unicode.has(mapped) && points.length > 0) face.unicode.set(mapped, points);
  face.widths.set(mapped, Math.round((glyph.advanceWidth / face.font.unitsPerEm) * 1000));
  return mapped;
}

/**
 * Writes one page whose drawing is the SVG: shapes and text stay vectors, and
 * the title and description are stored where a PDF reader shows document
 * properties. An icon that uses a paint server is embedded as an image.
 */
export function svgToPdf(svg: string, options: PdfOptions = {}): Buffer {
  const tick = deadline(options.timeLimitMs ?? PDF_TIME_LIMIT_MS);
  const root = parseXml(options.raster ? svg : inlineStylesheets(svg), tick);
  const symbols = new Map<string, XmlNode>();
  const byId = new Map<string, XmlNode>();
  const index = (node: XmlNode): void => {
    if (node.name === "symbol" && node.attrs.id) symbols.set(node.attrs.id, node);
    if (node.attrs.id) byId.set(node.attrs.id, node);
    for (const child of node.children) if (typeof child !== "string") index(child);
  };
  index(root);
  const title = options.title?.trim() || root.children.find((child): child is XmlNode => typeof child !== "string" && child.name === "title")?.children.join("") || "";
  const description =
    options.description?.trim() ||
    (root.children.find((child): child is XmlNode => typeof child !== "string" && child.name === "desc")?.children ?? [])
      .filter((child): child is string => typeof child === "string")
      .join("")
      .trim();
  const pageWidth = lengthOf(root.attrs.width, viewBoxOf(root.attrs.viewBox)?.[2] ?? 0);
  const pageHeight = lengthOf(root.attrs.height, viewBoxOf(root.attrs.viewBox)?.[3] ?? 0);
  if (pageWidth <= 0 || pageHeight <= 0) throw new Error("SVG has no page size to put on a PDF page");
  const box = viewBoxOf(root.attrs.viewBox) ?? [0, 0, pageWidth, pageHeight];
  const sx = pageWidth / box[2]!;
  const sy = pageHeight / box[3]!;
  const state: PaintState = {
    matrix: [sx, 0, 0, -sy, -box[0]! * sx, pageHeight + box[1]! * sy],
    fill: "#000000",
    stroke: "none",
    strokeWidth: 1,
    dash: null,
    lineCap: 0,
    lineJoin: 0,
    fillRule: "nonzero",
    opacity: 1,
    fillOpacity: 1,
    strokeOpacity: 1,
    fontSize: 16,
    fontWeight: 400,
    color: "#000000",
  };
  const ops: string[] = [];
  const images: ImageX[] = [];
  const links: LinkNote[] = [];
  const faces = new Map<number, Face>();
  const gs = new Map<string, string>();
  const note = { link: null as LinkNote | null };

  const faceFor = (weight: number): Face => {
    const key = nearestWeight(weight);
    let face = faces.get(key);
    if (!face) {
      face = openFace(key);
      faces.set(key, face);
    }
    return face;
  };

  const mark = (m: Matrix, x: number, y: number): void => {
    if (!note.link) return;
    const [px, py] = apply(m, x, y);
    const link = note.link;
    link.minX = Math.min(link.minX, px);
    link.minY = Math.min(link.minY, py);
    link.maxX = Math.max(link.maxX, px);
    link.maxY = Math.max(link.maxY, py);
    link.any = true;
  };

  const markOps = (m: Matrix, drawn: DrawOp[]): void => {
    for (const op of drawn) for (let i = 0; i + 1 < op.args.length; i += 2) mark(m, op.args[i]!, op.args[i + 1]!);
  };

  const graphic = (alpha: number): string => {
    const key = num(Math.min(1, Math.max(0, alpha)));
    if (key === "1") return "";
    if (!gs.has(key)) gs.set(key, `Gs${gs.size}`);
    return `/${gs.get(key)} gs`;
  };

  const paintDraw = (current: PaintState, drawn: DrawOp[]): void => {
    if (drawn.length === 0) return;
    markOps(current.matrix, drawn);
    const fill = current.fill !== "none" ? parseColor(current.fill) : null;
    const stroke = current.stroke !== "none" ? parseColor(current.stroke) : null;
    if (!fill && !stroke) return;
    const scale = userScale(current.matrix);
    const commands = drawn.map((op) => {
      if (op.op === "h") return "h";
      const coords: string[] = [];
      for (let i = 0; i + 1 < op.args.length; i += 2) {
        const [x, y] = apply(current.matrix, op.args[i]!, op.args[i + 1]!);
        coords.push(num(x), num(y));
      }
      return `${coords.join(" ")} ${op.op}`;
    });
    const dash = current.dash?.length ? `[${current.dash.map((part) => num(part * scale)).join(" ")}] 0 d` : "[] 0 d";
    const alpha = (paint: { a: number } | null, extra: number): number =>
      (paint?.a ?? 1) * extra * (Number.isFinite(current.opacity) ? current.opacity : 1);
    const parts = ["q"];
    if (fill) parts.push(`${channel(fill)} rg`, graphic(alpha(fill, current.fillOpacity)));
    if (stroke) {
      parts.push(
        `${channel(stroke)} RG`,
        graphic(alpha(stroke, current.strokeOpacity)),
        `${num(current.strokeWidth * scale)} w`,
        `${current.lineCap} J`,
        `${current.lineJoin} j`,
        dash,
      );
    }
    parts.push(commands.join("\n"));
    const even = current.fillRule === "evenodd";
    parts.push(fill && stroke ? (even ? "B*" : "B") : fill ? (even ? "f*" : "f") : "S", "Q");
    ops.push(parts.filter(Boolean).join("\n"));
  };

  const paintImage = (
    current: PaintState,
    x: number,
    y: number,
    w: number,
    h: number,
    markup: string,
    zoom = 3,
  ): void => {
    if (w <= 0 || h <= 0) return;
    const rendered = new Resvg(markup, {
      fitTo: { mode: "zoom", value: zoom },
      font: {
        fontFiles: fontFiles(),
        loadSystemFonts: false,
        defaultFontFamily: FONT_FAMILY,
        sansSerifFamily: FONT_FAMILY,
      },
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
    }).render();
    const width = rendered.width;
    const height = rendered.height;
    const pixels = rendered.pixels;
    const color = Buffer.alloc(width * height * 3);
    const mask = Buffer.alloc(width * height);
    let opaque = true;
    for (let pixel = 0, at = 0; pixel < pixels.length; pixel += 4, at++) {
      color[at * 3] = pixels[pixel] ?? 0;
      color[at * 3 + 1] = pixels[pixel + 1] ?? 0;
      color[at * 3 + 2] = pixels[pixel + 2] ?? 0;
      mask[at] = pixels[pixel + 3] ?? 0;
      if ((pixels[pixel + 3] ?? 255) !== 255) opaque = false;
    }
    const id = images.push({ width, height, color, mask: opaque ? null : mask }) - 1;
    // Image space puts the first pixel row at v = 1, the top of the SVG box at y.
    const placed = mul(current.matrix, [w, 0, 0, -h, x, y + h]);
    mark(current.matrix, x, y);
    mark(current.matrix, x + w, y + h);
    ops.push(`q\n${placed.map(num).join(" ")} cm\n/Im${id} Do\nQ`);
  };

  /** Definitions (gradients, masks, clip paths) a node uses, and the ones those use in turn. */
  const referenced = (node: XmlNode): XmlNode[] => {
    const found = new Map<string, XmlNode>();
    const visit = (at: XmlNode): void => {
      for (const value of Object.values(at.attrs))
        for (const match of value.matchAll(/url\(\s*["']?#([^"')\s]+)|^#(\S+)$/g)) {
          const id = match[1] ?? match[2]!;
          const target = byId.get(id);
          if (!target || found.has(id)) continue;
          found.set(id, target);
          visit(target);
        }
      for (const child of at.children) if (typeof child !== "string") visit(child);
    };
    visit(node);
    return [...found.values()];
  };

  /**
   * Draws a shape the vector writer cannot paint (a gradient or pattern fill,
   * a clip path, mask, or filter) as an image of just that shape.
   */
  const paintShape = (node: XmlNode, current: PaintState, drawn: DrawOp[]): void => {
    if (!needsRaster(node, symbols)) {
      paintDraw(current, drawn);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const op of drawn)
      for (let i = 0; i + 1 < op.args.length; i += 2) {
        minX = Math.min(minX, op.args[i]!);
        maxX = Math.max(maxX, op.args[i]!);
        minY = Math.min(minY, op.args[i + 1]!);
        maxY = Math.max(maxY, op.args[i + 1]!);
      }
    if (!Number.isFinite(minX)) return;
    const pad = current.stroke !== "none" ? current.strokeWidth : 0;
    const x = minX - pad;
    const y = minY - pad;
    const w = maxX - minX + pad * 2;
    const h = maxY - minY + pad * 2;
    const attrs: Record<string, string> = {
      fill: current.fill,
      stroke: current.stroke,
      "stroke-width": String(current.strokeWidth),
      ...node.attrs,
    };
    delete attrs.transform;
    const defs = referenced(node).map(serialize).join("");
    paintImage(
      current,
      x,
      y,
      w,
      h,
      `<svg xmlns="${SVG_NS}" width="${num(w)}" height="${num(h)}" viewBox="${num(x)} ${num(y)} ${num(w)} ${num(h)}">` +
        `<defs>${defs}</defs>${serialize({ ...node, attrs })}</svg>`,
    );
  };

  const paintText = (node: XmlNode, current: PaintState): void => {
    if (node.children.some(isPositionedSpan)) {
      // Each positioned line is drawn as its own text, inheriting what the line leaves unset.
      for (const child of node.children) {
        if (!isPositionedSpan(child)) continue;
        const attrs: Record<string, string> = { ...node.attrs, ...child.attrs };
        if (child.attrs.x === undefined && node.attrs.x !== undefined) attrs.x = node.attrs.x;
        if (child.attrs.y === undefined && node.attrs.y !== undefined) attrs.y = node.attrs.y;
        delete attrs.transform;
        paintText({ name: "text", attrs, children: [runText(child)] }, presentation(current, { ...child.attrs, transform: "" }));
      }
      return;
    }
    const text = node.children.some((child) => typeof child !== "string" && child.name === "tspan")
      ? runText(node)
      : childText(node);
    const nested = node.children.filter((child): child is XmlNode => typeof child !== "string");
    if (!text) {
      for (const child of nested) paintNode(child, current);
      return;
    }
    const x = attrNumber(node.attrs, "x", 0);
    const y = attrNumber(node.attrs, "y", 0);
    const size = lengthOf(node.attrs["font-size"], current.fontSize) || current.fontSize;
    const weight = Number(node.attrs["font-weight"]) || current.fontWeight;
    const face = faceFor(weight);
    const run = face.font.layout(text);
    if (run.glyphs.length === 0) return;
    const natural = (run.advanceWidth / face.font.unitsPerEm) * size;
    const stretched = node.attrs.textLength ? lengthOf(node.attrs.textLength, natural) : natural;
    const horizontal = natural > 0 ? stretched / natural : 1;
    const anchor = node.attrs["text-anchor"] ?? "start";
    const shift = anchor === "middle" ? -stretched / 2 : anchor === "end" ? -stretched : 0;
    const fill = parseColor(current.fill === "currentColor" ? current.color : current.fill) ?? parseColor("#000000")!;
    const [ox, oy] = apply(current.matrix, x, y);
    const [rx, ry] = apply(current.matrix, x + 1, y);
    const [ux, uy] = apply(current.matrix, x, y - 1);
    const bx = rx - ox;
    const by = ry - oy;
    const vx = ux - ox;
    const vy = uy - oy;
    const shown = ["BT", `${channel(fill)} rg`, `/F${face.key} ${num(size)} Tf`, `${num(horizontal * 100)} Tz`];
    let pen = shift;
    for (let indexGlyph = 0; indexGlyph < run.glyphs.length; indexGlyph++) {
      const glyph = run.glyphs[indexGlyph]!;
      const position = run.positions[indexGlyph]!;
      const gid = includeGlyph(face, glyph);
      const penX = pen + (position.xOffset / face.font.unitsPerEm) * size * horizontal;
      const penY = (position.yOffset / face.font.unitsPerEm) * size;
      const ex = ox + bx * penX + vx * penY;
      const ey = oy + by * penX + vy * penY;
      shown.push(`${num(bx)} ${num(by)} ${num(vx)} ${num(vy)} ${num(ex)} ${num(ey)} Tm <${gid.toString(16).padStart(4, "0")}> Tj`);
      pen += (position.xAdvance / face.font.unitsPerEm) * size * horizontal;
    }
    shown.push("ET");
    ops.push(shown.join("\n"));
    mark(current.matrix, x + shift, y - size);
    mark(current.matrix, x + shift + stretched, y + size * 0.3);
  };

  const paintNode = (node: XmlNode, parent: PaintState): void => {
    tick();
    if (node.attrs.display === "none" || NON_RENDERING.has(node.name)) return;
    if (node.name === "title" || node.name === "desc" || node.name === "style" || node.name === "metadata") return;
    const current = presentation(parent, node.attrs);
    if (node.name === "a") {
      const href = node.attrs.href ?? "";
      const link: LinkNote = { uri: href, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, any: false };
      const previous = note.link;
      if (/^(https?:\/\/|mailto:)/i.test(href)) note.link = link;
      for (const child of node.children) if (typeof child !== "string") paintNode(child, current);
      note.link = previous;
      if (link.any) links.push(link);
      return;
    }
    if (node.name === "use") {
      const id = (node.attrs.href ?? "").replace(/^#/, "");
      const symbol = symbols.get(id);
      const x = attrNumber(node.attrs, "x", 0);
      const y = attrNumber(node.attrs, "y", 0);
      const w = lengthOf(node.attrs.width, 0);
      const h = lengthOf(node.attrs.height, 0);
      if (!symbol) return;
      const vb = viewBoxOf(symbol.attrs.viewBox) ?? [0, 0, w, h];
      if (needsSubtreeRaster(symbol, symbols)) {
        const inner = symbol.children.map((child) => (typeof child === "string" ? child : serialize(child))).join("");
        paintImage(
          current,
          x,
          y,
          w,
          h,
          `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb.join(" ")}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`,
        );
        return;
      }
      const scale = Math.min(w / vb[2]!, h / vb[3]!);
      const ox = x + (w - vb[2]! * scale) / 2 - vb[0]! * scale;
      const oy = y + (h - vb[3]! * scale) / 2 - vb[1]! * scale;
      const placed: PaintState = { ...current, matrix: mul(current.matrix, [scale, 0, 0, scale, ox, oy]) };
      for (const child of symbol.children) if (typeof child !== "string") paintNode(child, placed);
      return;
    }
    if (node.name === "svg" && node !== root) {
      const x = attrNumber(node.attrs, "x", 0);
      const y = attrNumber(node.attrs, "y", 0);
      const w = lengthOf(node.attrs.width, 0);
      const h = lengthOf(node.attrs.height, 0);
      if (needsSubtreeRaster(node, symbols)) {
        paintImage(current, x, y, w, h, serialize({ ...node, attrs: { xmlns: SVG_NS, ...node.attrs } }));
        return;
      }
      const vb = viewBoxOf(node.attrs.viewBox) ?? [0, 0, w || 1, h || 1];
      const scale = Math.min(w / vb[2]!, h / vb[3]!);
      const ox = x + (w - vb[2]! * scale) / 2 - vb[0]! * scale;
      const oy = y + (h - vb[3]! * scale) / 2 - vb[1]! * scale;
      const placed: PaintState = { ...presentation(current, node.attrs), matrix: mul(current.matrix, [scale, 0, 0, scale, ox, oy]) };
      for (const child of node.children) if (typeof child !== "string") paintNode(child, placed);
      return;
    }
    if (node.name === "rect") {
      const x = attrNumber(node.attrs, "x", 0);
      const y = attrNumber(node.attrs, "y", 0);
      const w = lengthOf(node.attrs.width, 0);
      const h = lengthOf(node.attrs.height, 0);
      const rx = lengthOf(node.attrs.rx, lengthOf(node.attrs.ry, 0));
      const ry = lengthOf(node.attrs.ry, rx);
      paintShape(node, current, roundedRect(x, y, w, h, rx, ry));
      return;
    }
    if (node.name === "circle" || node.name === "ellipse") {
      const rx = node.name === "circle" ? attrNumber(node.attrs, "r", 0) : attrNumber(node.attrs, "rx", 0);
      const ry = node.name === "circle" ? rx : attrNumber(node.attrs, "ry", 0);
      paintShape(node, current, ellipseOps(attrNumber(node.attrs, "cx", 0), attrNumber(node.attrs, "cy", 0), rx, ry));
      return;
    }
    if (node.name === "line") {
      paintShape(node, current, [
        { op: "m", args: [attrNumber(node.attrs, "x1", 0), attrNumber(node.attrs, "y1", 0)] },
        { op: "l", args: [attrNumber(node.attrs, "x2", 0), attrNumber(node.attrs, "y2", 0)] },
      ]);
      return;
    }
    if (node.name === "path" && node.attrs.d) {
      paintShape(node, current, pathOps(node.attrs.d));
      return;
    }
    if (node.name === "polygon" || node.name === "polyline") {
      const points = pointsOf(node.attrs.points ?? "");
      if (points.length === 0) return;
      const drawn: DrawOp[] = points.map((point, index) => ({
        op: index === 0 ? "m" : "l",
        args: [point[0], point[1]],
      }));
      if (node.name === "polygon") drawn.push({ op: "h", args: [] });
      paintShape(node, current, drawn);
      return;
    }
    if (node.name === "text") {
      paintText(node, current);
      return;
    }
    if (node.name === "image") {
      // Only inline raster data; a reference to a file or URL is never fetched.
      const href = node.attrs.href ?? node.attrs["xlink:href"] ?? "";
      if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/i.test(href)) return;
      const x = attrNumber(node.attrs, "x", 0);
      const y = attrNumber(node.attrs, "y", 0);
      const w = lengthOf(node.attrs.width, 0);
      const h = lengthOf(node.attrs.height, 0);
      const ratio = node.attrs.preserveAspectRatio ?? "";
      const aspect = /^[a-zA-Z ]+$/.test(ratio) ? ` preserveAspectRatio="${ratio}"` : "";
      paintImage(
        current,
        x,
        y,
        w,
        h,
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" href="${href}"${aspect}/></svg>`,
      );
      return;
    }
    for (const child of node.children) if (typeof child !== "string") paintNode(child, current);
  };

  if (options.raster) {
    const zoom = Math.max(0.25, Math.min(3, Math.sqrt(MAX_RASTER_PIXELS / (box[2]! * box[3]!))));
    paintImage(state, box[0]!, box[1]!, box[2]!, box[3]!, svg, zoom);
  } else {
    try {
      for (const child of root.children) if (typeof child !== "string") paintNode(child, state);
    } catch (error) {
      if (error instanceof PdfConversionError) throw error;
      throw new PdfConversionError(`could not write the SVG as a vector PDF: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }
  return assemblePdf({
    width: pageWidth,
    height: pageHeight,
    content: ops.join("\n"),
    title: decodeXml(title).trim(),
    description: decodeXml(description).trim(),
    faces: [...faces.values()],
    images,
    gs,
    links,
  });
}

function assemblePdf(page: {
  width: number;
  height: number;
  content: string;
  title: string;
  description: string;
  faces: Face[];
  images: ImageX[];
  gs: Map<string, string>;
  links: LinkNote[];
}): Buffer {
  const objects: Buffer[] = [];
  const add = (body: Buffer | string): number => {
    const id = objects.length + 1;
    objects.push(
      Buffer.concat([
        Buffer.from(`${id} 0 obj\n`),
        typeof body === "string" ? Buffer.from(body) : body,
        Buffer.from("\nendobj\n"),
      ]),
    );
    return id;
  };
  const stream = (dict: string, data: Buffer): number => {
    const compressed = deflateSync(data);
    return add(
      Buffer.concat([
        Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
        compressed,
        Buffer.from("\nendstream"),
      ]),
    );
  };
  const catalogId = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  if (catalogId !== 1 || pagesId !== 2) throw new Error("PDF catalog must be the first object");
  const info: string[] = ["/Producer (diagram-kit)"];
  if (page.title) info.push(`/Title ${pdfText(page.title)}`);
  if (page.description) info.push(`/Subject ${pdfText(page.description)}`);
  const infoId = add(`<< ${info.join(" ")} >>`);
  const fontIds = new Map<number, number>();
  for (const face of page.faces) {
    const program = Buffer.from(face.subset.encode());
    const fileId = stream(`/Length1 ${program.length}`, program);
    const bbox = face.font.bbox;
    const descriptor = add(
      `<< /Type /FontDescriptor /FontName /${fontName(face)} /Flags 32 /ItalicAngle 0 ` +
        `/Ascent ${Math.round(face.font.ascent)} /Descent ${Math.round(face.font.descent)} ` +
        `/CapHeight ${Math.round(face.font.capHeight || face.font.ascent)} /StemV 80 ` +
        `/FontBBox [${Math.round(bbox.minX)} ${Math.round(bbox.minY)} ${Math.round(bbox.maxX)} ${Math.round(bbox.maxY)}] ` +
        `/FontFile2 ${fileId} 0 R >>`,
    );
    const widths = [...face.widths.entries()].sort((a, b) => a[0] - b[0]);
    const widthList = widths.map(([cid, width]) => `${cid} [${width}]`).join(" ");
    const chars = [...face.unicode.entries()].sort((a, b) => a[0] - b[0]);
    const blocks: string[] = [];
    for (let at = 0; at < chars.length; at += 100) {
      const slice = chars.slice(at, at + 100);
      blocks.push(
        `${slice.length} beginbfchar\n${slice
          .map(([cid, points]) => `<${cid.toString(16).padStart(4, "0")}> <${points.map((point) => point.toString(16).padStart(4, "0")).join("")}>`)
          .join("\n")}\nendbfchar`,
      );
    }
    const cmap = stream(
      "",
      Buffer.from(
        `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n` +
          `/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n` +
          `/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n` +
          `${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`,
      ),
    );
    const cid = add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${fontName(face)} ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${descriptor} 0 R /DW 1000 /W [${widthList}] /CIDToGIDMap /Identity >>`,
    );
    fontIds.set(
      face.key,
      add(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${fontName(face)} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${cmap} 0 R >>`,
      ),
    );
  }
  const imageIds: number[] = [];
  for (const image of page.images) {
    const mask = image.mask
      ? stream(
          `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceGray /BitsPerComponent 8`,
          image.mask,
        )
      : 0;
    imageIds.push(
      stream(
        `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8${mask ? ` /SMask ${mask} 0 R` : ""}`,
        image.color,
      ),
    );
  }
  const gsIds = new Map<string, number>();
  for (const [alpha, name] of page.gs) gsIds.set(name, add(`<< /Type /ExtGState /ca ${alpha} /CA ${alpha} >>`));
  const contentId = stream("", Buffer.from(page.content));
  const annots = page.links.map((link) =>
    add(
      `<< /Type /Annot /Subtype /Link /Rect [${num(link.minX)} ${num(link.minY)} ${num(link.maxX)} ${num(link.maxY)}] ` +
        `/Border [0 0 0] /A << /Type /Action /S /URI /URI ${pdfLiteral(link.uri)} >> >>`,
    ),
  );
  const fontDict = [...fontIds.entries()].map(([key, id]) => `/F${key} ${id} 0 R`).join(" ");
  const imageDict = imageIds.map((id, index) => `/Im${index} ${id} 0 R`).join(" ");
  const gsDict = [...gsIds.entries()].map(([name, id]) => `/${name} ${id} 0 R`).join(" ");
  const resources = [
    fontDict ? `/Font << ${fontDict} >>` : "",
    imageDict ? `/XObject << ${imageDict} >>` : "",
    gsDict ? `/ExtGState << ${gsDict} >>` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const pageId = add(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] ` +
      `/Contents ${contentId} 0 R /Resources << ${resources} >>` +
      `${annots.length ? ` /Annots [${annots.map((id) => `${id} 0 R`).join(" ")}]` : ""} >>`,
  );
  if (pageId !== 3) {
    objects[1] = Buffer.concat([
      Buffer.from(`2 0 obj\n<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>\nendobj\n`),
    ]);
  }
  const header = Buffer.from("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  let offset = header.length;
  const offsets = [0];
  const chunks: Buffer[] = [header];
  for (const object of objects) {
    offsets.push(offset);
    chunks.push(object);
    offset += object.length;
  }
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index++) xref += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  return Buffer.concat([...chunks, Buffer.from(xref)]);
}

function fontName(face: Face): string {
  const base = face.font.postscriptName.replace(/[^A-Za-z0-9+-]/g, "") || FONT_FAMILY;
  return `DK${String(face.key).padStart(4, "0")}+${base}`;
}
