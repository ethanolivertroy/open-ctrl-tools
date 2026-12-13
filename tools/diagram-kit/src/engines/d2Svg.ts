import { measureText } from "../fonts.js";
import { scopeIds } from "../icons/svg.js";
import type { ResolvedIcon } from "../icons/types.js";
import { applyStylesheet, parseStylesheet, presentationAttributes } from "../render/stylesheet.js";
import {
  type SvgElement,
  type SvgNode,
  localName,
  parseSvg,
  removeElements,
  serializeSvg,
  walk,
} from "../render/svgTree.js";

/**
 * What D2's SVG needs before the shared `normalizeSvg` step:
 *
 * - The drawing sits in an `<svg class="d2-svg">` inside a sizing wrapper;
 *   it becomes the root.
 * - Text weight and style are named only by the `@font-face` family
 *   (`d2-123-font-bold`), which normalize maps to Inter; they become
 *   `font-weight` and `font-style`.
 * - Connection labels are cut out of their lines with a `<mask>`, which the
 *   PDF writer can only draw as a page-image island. Each cut-out becomes a
 *   chip in the color behind it, drawn above the lines, with the label on top.
 * - Icons are `<image href="aws:lambda">` (D2 writes the reference as is);
 *   they are inlined from diagram-kit's icon registry, or removed.
 */

export interface D2SvgOptions {
  /** Inline markup for an icon reference, or null to drop it. */
  resolveIcon: (reference: string) => ResolvedIcon | null;
  /** Paint for monochrome icons. */
  iconColor: string;
  /** Keep D2's canvas rectangle. Default true. */
  background?: boolean;
}

export interface D2SvgResult {
  svg: string;
  notes: string[];
}

const FONT_FACE = /-font-(regular|bold|semibold|italic|mono(?:-bold|-italic|-semibold)?)\b/;

function element(name: string, attrs: Record<string, string>, children: SvgNode[] = []): SvgElement {
  return { type: "element", name, attrs: new Map(Object.entries(attrs)), children };
}

function elementsOf(node: SvgElement): SvgElement[] {
  return node.children.filter((child): child is SvgElement => child.type === "element");
}

function classesOf(node: SvgElement): string[] {
  return (node.attrs.get("class") ?? "").split(/\s+/).filter(Boolean);
}

function num(value: string | undefined, fallback = 0): number {
  if (value === undefined) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function fmt(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function urlId(value: string | undefined): string | null {
  const match = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)$/.exec((value ?? "").trim());
  return match ? match[1]! : null;
}

/** Lifts the inner `<svg class="d2-svg">` out of D2's sizing wrapper. */
function flattenRoot(outer: SvgElement): SvgElement {
  const inner = elementsOf(outer);
  const only = inner.length === 1 && localName(inner[0]!.name) === "svg" ? inner[0]! : null;
  if (!only) return outer;
  const root = element("svg", {
    xmlns: "http://www.w3.org/2000/svg",
    "xmlns:xlink": "http://www.w3.org/1999/xlink",
  });
  for (const key of ["data-d2-version"]) {
    const value = outer.attrs.get(key);
    if (value) root.attrs.set(key, value);
  }
  for (const key of ["class", "width", "height", "viewBox"]) {
    const value = only.attrs.get(key) ?? outer.attrs.get(key);
    if (value) root.attrs.set(key, value);
  }
  root.children = only.children;
  return root;
}

/** Applies D2's stylesheets and writes the weight and style its font-face names carry. */
function inlineStyles(root: SvgElement): void {
  const sheets: string[] = [];
  removeElements(root, (node) => {
    if (localName(node.name) !== "style") return false;
    sheets.push(node.children.map((child) => (child.type === "text" ? child.value : "")).join(""));
    return true;
  });
  applyStylesheet(root, parseStylesheet(sheets.join("\n")));
  for (const node of walk(root)) {
    presentationAttributes(node);
    const face = FONT_FACE.exec(node.attrs.get("font-family") ?? "")?.[1];
    if (!face) continue;
    if (!node.attrs.has("font-weight")) {
      if (face.endsWith("semibold")) node.attrs.set("font-weight", "600");
      else if (face.endsWith("bold")) node.attrs.set("font-weight", "700");
    }
    if (face.endsWith("italic") && !node.attrs.has("font-style")) node.attrs.set("font-style", "italic");
  }
}

function solidColor(value: string | undefined): string | null {
  const raw = (value ?? "").trim().toLowerCase();
  if (raw === "white") return "#FFFFFF";
  if (raw === "black") return "#000000";
  const short = /^#([0-9a-f]{3})$/.exec(raw);
  if (short) return `#${[...short[1]!].map((c) => c + c).join("")}`.toUpperCase();
  return /^#[0-9a-f]{6}$/.test(raw) ? raw.toUpperCase() : null;
}

function blend(under: string, over: string, alpha: number): string {
  const channel = (hex: string, at: number): number => Number.parseInt(hex.slice(at, at + 2), 16);
  const mixed = [1, 3, 5].map((at) => Math.round(channel(over, at) * alpha + channel(under, at) * (1 - alpha)));
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

interface Backdrop {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  alpha: number;
}

/** How much of what is under a mask rectangle it hides: 1 for black, the alpha for TALA's `rgba(0,0,0,0.75)`, else null. */
function holeStrength(fill: string | undefined): number | null {
  if (solidColor(fill) === "#000000") return 1;
  const rgba = /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([\d.]+)\s*\)$/i.exec((fill ?? "").trim());
  if (!rgba) return null;
  const alpha = Number(rgba[1]);
  return Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : null;
}

/** A white full-canvas rectangle with black rectangles over it: the mask D2 cuts label boxes with. */
function labelHoles(mask: SvgElement): SvgElement[] | null {
  const rects = elementsOf(mask);
  if (rects.length === 0 || rects.some((rect) => localName(rect.name) !== "rect")) return null;
  if (solidColor(rects[0]!.attrs.get("fill")) !== "#FFFFFF") return null;
  const holes = rects.slice(1);
  return holes.every((rect) => holeStrength(rect.attrs.get("fill")) !== null) ? holes : null;
}

function replaceLabelMasks(root: SvgElement, notes: string[]): void {
  const masks = new Map<string, SvgElement>();
  for (const node of walk(root)) {
    const id = node.attrs.get("id");
    if (localName(node.name) === "mask" && id) masks.set(id, node);
  }
  if (masks.size === 0) return;
  // Each masked element, with the root child it sits under.
  const masked: { node: SvgElement; branch: SvgElement }[] = [];
  for (const branch of elementsOf(root))
    for (const node of walk(branch)) if (node.attrs.has("mask")) masked.push({ node, branch });

  const holes = new Set<SvgElement>();
  for (const { node } of masked) {
    const mask = masks.get(urlId(node.attrs.get("mask")) ?? "");
    const found = mask ? labelHoles(mask) : null;
    if (!found) {
      notes.push("D2 drew a mask other than a label cut-out; the PDF draws that part as an image");
      return;
    }
    for (const hole of found) holes.add(hole);
  }
  for (const { node } of masked) node.attrs.delete("mask");
  removeElements(root, (node) => localName(node.name) === "mask");
  if (holes.size === 0 || masked.length === 0) return;

  const lastBranch = masked[masked.length - 1]!.branch;
  const insertAt = root.children.indexOf(lastBranch);

  // Filled rectangles under the chips, bottom to top: the canvas and D2's shape boxes.
  const backdrops: Backdrop[] = [];
  const collect = (node: SvgElement, opacity: number, inShape: boolean, depth: number): void => {
    const name = localName(node.name);
    if (["defs", "pattern", "svg", "marker", "mask", "clipPath"].includes(name)) return;
    const alpha = opacity * num(node.attrs.get("opacity"), 1);
    const shape = inShape || classesOf(node).includes("shape");
    if (name === "rect" && (shape || depth === 1) && node.attrs.get("display") !== "none") {
      const color = solidColor(node.attrs.get("fill"));
      if (color)
        backdrops.push({
          x: num(node.attrs.get("x")),
          y: num(node.attrs.get("y")),
          width: num(node.attrs.get("width")),
          height: num(node.attrs.get("height")),
          color,
          alpha: alpha * num(node.attrs.get("fill-opacity"), 1),
        });
    }
    for (const child of elementsOf(node)) collect(child, alpha, shape, depth + 1);
  };
  for (const child of root.children.slice(0, insertAt + 1)) if (child.type === "element") collect(child, 1, false, 1);
  const colorAt = (x: number, y: number): string =>
    backdrops
      .filter((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
      .reduce((under, box) => blend(under, box.color, Math.min(1, Math.max(0, box.alpha))), "#FFFFFF");

  const labels: { text: SvgElement; parent: SvgElement }[] = [];
  for (const branch of new Set(masked.map((entry) => entry.branch)))
    for (const parent of walk(branch))
      for (const child of elementsOf(parent)) if (localName(child.name) === "text") labels.push({ text: child, parent });

  const chips: SvgNode[] = [];
  const moved = new Set<SvgElement>();
  for (const hole of holes) {
    const x = num(hole.attrs.get("x"));
    const y = num(hole.attrs.get("y"));
    const width = num(hole.attrs.get("width"));
    const height = num(hole.attrs.get("height"));
    const strength = holeStrength(hole.attrs.get("fill")) ?? 1;
    chips.push(
      element("rect", {
        x: fmt(x),
        y: fmt(y),
        width: fmt(width),
        height: fmt(height),
        fill: colorAt(x + width / 2, y + height / 2),
        ...(strength < 1 ? { "fill-opacity": fmt(strength) } : {}),
      }),
    );
    for (const label of labels) {
      if (moved.has(label.text)) continue;
      const size = num(label.text.attrs.get("font-size"), 16);
      const anchorX = num(label.text.attrs.get("x"));
      const middleY = num(label.text.attrs.get("y")) - size * 0.35;
      if (anchorX < x - 1 || anchorX > x + width + 1 || middleY < y - 1 || middleY > y + height + 1) continue;
      moved.add(label.text);
      label.parent.children = label.parent.children.filter((child) => child !== label.text);
      chips.push(label.text);
    }
  }
  root.children.splice(insertAt + 1, 0, element("g", { class: "d2-label-chips" }, chips));
}

function iconElement(icon: ResolvedIcon, frame: SvgElement, color: string, index: number): SvgElement {
  const paint: Record<string, string> =
    icon.paint.mode === "stroke"
      ? { fill: "none", stroke: color, "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round" }
      : icon.paint.mode === "fill"
        ? { fill: icon.paint.defaultColor }
        : { color };
  const parsed = parseSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.viewBox.replace(/["<>&]/g, "")}">${scopeIds(icon.body, `d2i${index}`)}</svg>`,
  ).root;
  return element(
    "svg",
    {
      x: frame.attrs.get("x") ?? "0",
      y: frame.attrs.get("y") ?? "0",
      width: frame.attrs.get("width") ?? "0",
      height: frame.attrs.get("height") ?? "0",
      viewBox: parsed.attrs.get("viewBox") ?? icon.viewBox,
      preserveAspectRatio: "xMidYMid meet",
      ...paint,
    },
    parsed.children,
  );
}

function inlineIcons(root: SvgElement, options: D2SvgOptions, notes: string[]): void {
  // Collected first, so the `<image>` inside an inlined raster icon is not resolved again.
  const parents = [...walk(root)].filter((parent) =>
    parent.children.some((child) => child.type === "element" && localName(child.name) === "image"),
  );
  let count = 0;
  const dropped: string[] = [];
  for (const parent of parents)
    parent.children = parent.children.flatMap((child): SvgNode[] => {
      if (child.type !== "element" || localName(child.name) !== "image") return [child];
      const href = child.attrs.get("href") ?? child.attrs.get("xlink:href") ?? "";
      const icon = href ? options.resolveIcon(href) : null;
      if (icon) return [iconElement(icon, child, options.iconColor, count++)];
      dropped.push(JSON.stringify(href.length > 60 ? `${href.slice(0, 57)}...` : href));
      return [];
    });
  if (dropped.length) notes.push(`removed icon${dropped.length === 1 ? "" : "s"} ${dropped.join(", ")} that could not be inlined`);
}

/**
 * D2 places markdown runs one `<text>` each, with the space between words at
 * the start of the next run under `xml:space="preserve"`. The renderers drop
 * that space, so the run moves right by its width instead.
 */
function shiftLeadingSpaces(root: SvgElement): void {
  for (const node of walk(root)) {
    if (localName(node.name) !== "text" || node.children.length !== 1) continue;
    const only = node.children[0]!;
    if (only.type !== "text") continue;
    const lead = /^[ \u00a0]+/.exec(only.value)?.[0];
    const anchor = node.attrs.get("text-anchor") ?? "start";
    if (!lead || anchor !== "start" || !node.attrs.has("x")) continue;
    const weight = Number.parseInt(node.attrs.get("font-weight") ?? "400", 10) || 400;
    const width = measureText(lead, num(node.attrs.get("font-size"), 16), weight);
    node.attrs.set("x", fmt(num(node.attrs.get("x")) + width));
    only.value = only.value.slice(lead.length);
  }
}

/** The first child when it is D2's full-canvas rectangle. */
function dropCanvas(root: SvgElement): void {
  const box = (root.attrs.get("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const index = root.children.findIndex((child) => child.type === "element");
  const first = root.children[index];
  if (!first || first.type !== "element" || localName(first.name) !== "rect") return;
  const [x, y, width, height] = ["x", "y", "width", "height"].map((key) => num(first.attrs.get(key)));
  if (x === box[0] && y === box[1] && width === box[2] && height === box[3]) root.children.splice(index, 1);
}

export function prepareD2Svg(svg: string, options: D2SvgOptions): D2SvgResult {
  const notes: string[] = [];
  const root = flattenRoot(parseSvg(svg).root);
  inlineStyles(root);
  shiftLeadingSpaces(root);
  replaceLabelMasks(root, notes);
  inlineIcons(root, options, notes);
  if (options.background === false) dropCanvas(root);
  return { svg: serializeSvg(root), notes };
}
