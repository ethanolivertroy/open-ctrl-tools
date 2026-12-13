import { createHash } from "node:crypto";

import { FONT_FAMILY } from "../fonts.js";
import { type Box, type Point, bottom, right } from "../geometry.js";
import { scopeIds } from "../icons/svg.js";
import type { ResolvedIcon } from "../icons/types.js";
import { type DividerNode, isTextArrowhead } from "../measure.js";
import {
  type ShapeKind,
  cornerRadius,
  cylinderCapRadius,
  documentWave,
  noteFold,
  shapePolygon,
} from "../outline.js";
import type {
  Arrowhead,
  GroupNode,
  IconNode,
  LaidOutEdge,
  LaidOutNode,
  Layout,
  ShapeNode,
  TextLine,
  TextboxNode,
} from "../layout.js";
import { describeLayout, nodeName } from "./describe.js";
import { assertSvgSize } from "./svgLimit.js";

export interface SvgOptions {
  /** Paint the theme background behind the diagram. Default true. */
  background?: boolean;
  /** CSS font stack on the root element. Layout and PNGs always use the bundled Inter. */
  fontFamily?: string;
  /** The diagram's own description, which leads the `<desc>` written for screen readers. */
  description?: string;
  /** Largest SVG to return, in bytes. Default `MAX_SVG_BYTES`. */
  maxBytes?: number;
}

const n = (value: number): string => String(Math.round(value * 100) / 100);

/**
 * Drops characters XML 1.0 forbids even when escaped: C0 controls other than
 * tab and newlines, unpaired surrogates, and U+FFFE/U+FFFF.
 */
function stripXmlInvalid(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code === 0xfffe || code === 0xffff) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value.slice(i, i + 2);
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    out += value[i];
  }
  return out;
}

export function escapeXml(value: string): string {
  return stripXmlInvalid(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isTransparent(color: string | undefined): boolean {
  return !color || color === "transparent" || color === "none";
}

function dashFor(style: string | undefined, width: number): string | null {
  if (style === "dashed") return `${n(width * 5)} ${n(width * 3.5)}`;
  if (style === "dotted") return `${n(width)} ${n(width * 2.5)}`;
  return null;
}

/** The classification banner's outline, at the banner's own stroke width. */
function chipDash(pattern: "solid" | "dashed" | "dotted" | "double" | undefined): string | null {
  switch (pattern) {
    case "dashed":
      return "8 3.5";
    case "dotted":
      return "1.2 2.2";
    case "solid":
    case "double":
    case undefined:
      return null;
    default: {
      const exhaustive: never = pattern;
      return exhaustive;
    }
  }
}

function text(line: TextLine): string {
  const turn = line.vertical ? ` transform="rotate(-90 ${n(line.x)} ${n(line.y)})"` : "";
  // Layout measured the bundled Inter; a viewer that substitutes another face is held to that width.
  const length =
    line.width > 0 && line.text.trim()
      ? ` textLength="${n(line.width)}" lengthAdjust="spacingAndGlyphs"`
      : "";
  return (
    `<text x="${n(line.x)}" y="${n(line.y)}" font-size="${n(line.fontSize)}" font-weight="${line.fontWeight}" ` +
    `fill="${escapeXml(line.color)}" text-anchor="${line.anchor}"${length}${turn} xml:space="preserve">${escapeXml(line.text)}</text>`
  );
}

interface IconSymbol {
  id: string;
  key: string;
  viewBox: string;
  attrs: string;
  body: string;
  uses: number;
}

/** Symbols gathered while drawing one diagram, so a repeated icon is stored once. */
let iconSymbols: IconSymbol[] | null = null;

function iconPaint(icon: ResolvedIcon, color: string | undefined, fallbackColor: string): string {
  const paint =
    icon.paint.mode === "fill" ? (color ?? icon.paint.defaultColor) : (color ?? fallbackColor);
  const value = escapeXml(paint);
  switch (icon.paint.mode) {
    case "native":
      return `color="${value}"`;
    case "stroke":
      return `fill="none" stroke="${value}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"`;
    case "fill":
      return `fill="${value}"`;
    default: {
      const exhaustive: never = icon.paint;
      throw new Error(`unknown paint ${JSON.stringify(exhaustive)}`);
    }
  }
}

function iconMarkup(
  icon: ResolvedIcon | null,
  box: Box,
  color: string | undefined,
  fallbackColor: string,
): string {
  const frame = `x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}"`;
  if (!icon) {
    return (
      `<g><rect ${frame} rx="6" fill="#FFF4E5" stroke="#D13212" stroke-dasharray="4 3"/>` +
      `<text x="${n(box.x + box.width / 2)}" y="${n(box.y + box.height / 2 + 6)}" font-size="16" font-weight="700" ` +
      `fill="#D13212" text-anchor="middle">?</text></g>`
    );
  }
  const attrs = iconPaint(icon, color, fallbackColor);
  const viewBox = escapeXml(icon.viewBox);
  const symbols = iconSymbols;
  if (!symbols) {
    return `<svg ${frame} viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet" overflow="visible" ${attrs}>${scopeIds(icon.body, "i0")}</svg>`;
  }
  const key = `${attrs}\0${icon.viewBox}\0${icon.body}`;
  let symbol = symbols.find((entry) => entry.key === key);
  if (!symbol) {
    const id = `dk-icon-${symbols.length + 1}`;
    symbol = { id, key, viewBox, attrs, body: scopeIds(icon.body, id), uses: 0 };
    symbols.push(symbol);
  }
  symbol.uses += 1;
  const inline =
    `<svg ${frame} viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet" overflow="visible" ${attrs}>` +
    `${scopeIds(icon.body, symbol.id)}</svg>`;
  const use = `<use href="#${symbol.id}" xlink:href="#${symbol.id}" ${frame}/>`;
  // The count is only known after the whole diagram is drawn, so the choice is deferred.
  return `\u0001${symbol.id}\u0001${use}\u0001${inline}\u0001`;
}

/** A one-off icon stays inline. Only an icon that actually repeats becomes a symbol. */
function shareIcons(markup: string): string {
  const shared = new Set(
    (iconSymbols ?? []).filter((symbol) => symbol.uses > 1).map((symbol) => symbol.id),
  );
  return markup.replace(
    /\u0001(dk-icon-\d+)\u0001([\s\S]*?)\u0001([\s\S]*?)\u0001/g,
    (_match, id: string, use: string, inline: string) => (shared.has(id) ? use : inline),
  );
}

function iconDefs(): string {
  const symbols = (iconSymbols ?? []).filter((symbol) => symbol.uses > 1);
  if (symbols.length === 0) return "";
  const body = symbols
    .map(
      (symbol) =>
        `<symbol id="${symbol.id}" viewBox="${escapeXml(symbol.viewBox)}" overflow="visible">` +
        `<g ${symbol.attrs}>${symbol.body}</g></symbol>`,
    )
    .join("");
  return `<defs>${body}</defs>`;
}

function renderGroup(node: GroupNode, layout: Layout): string {
  const element = node.element;
  const box = node.box;
  const stroke =
    element.borderStyle === "none" ? "none" : (element.color ?? layout.theme.groupColor);
  const width = element.borderWidth ?? 1.5;
  const dash = dashFor(element.borderStyle, width);
  const line = `stroke="${escapeXml(stroke)}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash}"` : ""}`;
  const frame = `x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}"`;
  const parts: string[] = [];
  if (element.titleStyle === "lane" && node.titleBox) {
    // Strip and body are filled side by side, and the outline goes on top, unbroken.
    const strip = node.titleBox;
    const divider = right(strip);
    const area = (x: number, width: number, color: string | undefined): void => {
      if (isTransparent(color) || width <= 0) return;
      parts.push(
        `<rect x="${n(x)}" y="${n(box.y)}" width="${n(width)}" height="${n(box.height)}" ` +
          `fill="${escapeXml(color!)}" stroke="none"/>`,
      );
    };
    area(strip.x, strip.width, element.titleBgColor ?? element.bgColor);
    area(divider, right(box) - divider, element.bgColor);
    parts.push(
      `<line x1="${n(divider)}" y1="${n(box.y)}" x2="${n(divider)}" y2="${n(bottom(box))}" ${line}/>`,
      `<rect ${frame} fill="none" ${line}/>`,
    );
  } else {
    const fill = isTransparent(element.bgColor) ? "none" : escapeXml(element.bgColor!);
    parts.push(`<rect ${frame} rx="8" fill="${fill}" ${line}/>`);
  }
  if (element.titleStyle !== "tab") {
    if (node.iconBox)
      parts.push(iconMarkup(node.icon, node.iconBox, element.color, layout.theme.groupColor));
    parts.push(...node.titleLines.map(text));
  }
  return `<g data-id="${escapeXml(node.id)}">${parts.join("")}</g>`;
}

/** Drawn after everything else so lines crossing the frame pass under the tab. */
function renderGroupTab(node: GroupNode, layout: Layout): string {
  if (node.element.titleStyle !== "tab" || !node.titleBox) return "";
  const box = node.titleBox;
  const color = node.element.color ?? layout.theme.groupColor;
  const parts = [
    `<path d="M${n(box.x)} ${n(box.y + 8)} Q${n(box.x)} ${n(box.y)} ${n(box.x + 8)} ${n(box.y)} ` +
      `H${n(box.x + box.width)} V${n(box.y + box.height - 6)} Q${n(box.x + box.width)} ${n(box.y + box.height)} ` +
      `${n(box.x + box.width - 6)} ${n(box.y + box.height)} H${n(box.x)} Z" ` +
      `fill="${escapeXml(node.element.titleBgColor ?? layout.theme.background)}" ` +
      `stroke="${escapeXml(color)}" stroke-width="${n(node.element.borderWidth ?? 1.5)}"/>`,
  ];
  if (node.iconBox)
    parts.push(iconMarkup(node.icon, node.iconBox, node.element.color, layout.theme.groupColor));
  parts.push(...node.titleLines.map(text));
  return `<g data-tab-for="${escapeXml(node.id)}">${parts.join("")}</g>`;
}

function renderIcon(node: IconNode, layout: Layout): string {
  const parts = [
    iconMarkup(node.icon, node.box, node.element.color, layout.theme.textColor),
    ...node.lines.map(text),
  ];
  return `<g data-id="${escapeXml(node.id)}">${parts.join("")}</g>`;
}

type Classification = "public" | "customer-shareable" | "internal" | "confidential";

/**
 * A classification banner is the chip whose whole text is the level, with an
 * optional draft mark. Anything longer is ordinary text and stays a plain chip.
 */
function classificationOf(text: string): Classification | null {
  const match =
    /^(PUBLIC|CUSTOMER-SHAREABLE|INTERNAL|CONFIDENTIAL)(?:\s*[·•|-]\s*DRAFT)?$/.exec(
      text.replace(/\s+/g, " ").trim().toUpperCase(),
    );
  switch (match?.[1]) {
    case "PUBLIC":
      return "public";
    case "CUSTOMER-SHAREABLE":
      return "customer-shareable";
    case "INTERNAL":
      return "internal";
    case "CONFIDENTIAL":
      return "confidential";
    default:
      return null;
  }
}

/**
 * The four banner levels share the near-white fills a brand palette can spare,
 * and a text box draws no border of its own. The outline's pattern tells them
 * apart: solid, dashed, dotted, or a double rule, all in the text color.
 */
function bannerChip(kind: Classification, color: string, fill: string, box: Box): string {
  const x = box.x - 6;
  const y = box.y - 4;
  const w = box.width + 12;
  const h = box.height + 8;
  const dash =
    kind === "customer-shareable"
      ? ' stroke-dasharray="8 3.5"'
      : kind === "internal"
        ? ' stroke-dasharray="1.2 2.2"'
        : "";
  const parts = [
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="6" fill="${fill}" ` +
      `stroke="${escapeXml(color)}" stroke-width="1.5"${dash}/>`,
  ];
  if (kind === "confidential" && w > 8 && h > 8) {
    parts.push(
      `<rect x="${n(x + 3.5)}" y="${n(y + 3.5)}" width="${n(w - 7)}" height="${n(h - 7)}" rx="4" ` +
        `fill="none" stroke="${escapeXml(color)}" stroke-width="1.25"/>`,
    );
  }
  return parts.join("");
}

function renderTextbox(node: TextboxNode): string {
  const kind = classificationOf(node.element.text);
  const parts: string[] = [];
  const box = node.bbox;
  if (kind) {
    const fill = isTransparent(node.element.bgColor) ? "none" : escapeXml(node.element.bgColor!);
    parts.push(bannerChip(kind, node.lines[0]?.color ?? "#181716", fill, box));
  } else if (!isTransparent(node.element.bgColor)) {
    parts.push(
      `<rect x="${n(box.x - 6)}" y="${n(box.y - 4)}" width="${n(box.width + 12)}" height="${n(box.height + 8)}" rx="6" ` +
        `fill="${escapeXml(node.element.bgColor!)}"/>`,
    );
  }
  parts.push(...node.lines.map(text));
  const mark = kind ? ` data-classification="${kind}"` : "";
  return `<g data-id="${escapeXml(node.id)}"${mark}>${parts.join("")}</g>`;
}

function renderShape(node: ShapeNode, layout: Layout): string {
  const element = node.element;
  const box = node.box;
  const fill = isTransparent(element.bgColor) ? "none" : escapeXml(element.bgColor!);
  const strokeColor =
    element.borderStyle === "none" ? "none" : escapeXml(element.color ?? layout.theme.groupColor);
  const pattern = element.outlinePattern;
  const width = pattern ? 1.5 : (element.borderWidth ?? 1.5);
  const dash = pattern ? chipDash(pattern) : dashFor(element.borderStyle, width);
  const stroke = `fill="${fill}" stroke="${strokeColor}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash}"` : ""}`;
  const shape = element.shape ?? "rounded";
  const outline = shapeOutline(shape, box, stroke) + doubleRule(pattern, shape, box, strokeColor);
  const icon = node.iconBox
    ? iconMarkup(
        node.icon,
        node.iconBox,
        element.iconColor ?? element.color,
        layout.theme.textColor,
      )
    : "";
  const mark = pattern ? ` data-outline="${pattern}"` : "";
  return `<g data-id="${escapeXml(node.id)}"${mark}>${outline}${icon}${node.lines.map(text).join("")}</g>`;
}

/** A second rule inside a rectangle, the confidential banner's double outline. */
function doubleRule(
  pattern: "solid" | "dashed" | "dotted" | "double" | undefined,
  shape: ShapeKind,
  box: Box,
  color: string,
): string {
  if (pattern !== "double") return "";
  if (shape !== "rectangle" && shape !== "rounded" && shape !== "pill") return "";
  const inset = 3.5;
  if (box.width <= inset * 2 + 4 || box.height <= inset * 2 + 4) return "";
  const radius = Math.max(0, cornerRadius(shape, box) - inset);
  return (
    `<rect x="${n(box.x + inset)}" y="${n(box.y + inset)}" width="${n(box.width - inset * 2)}" ` +
    `height="${n(box.height - inset * 2)}" rx="${n(radius)}" fill="none" stroke="${color}" stroke-width="1.25"/>`
  );
}

function polygon(points: readonly Point[], stroke: string): string {
  return `<polygon points="${points.map((p) => `${n(p.x)},${n(p.y)}`).join(" ")}" ${stroke}/>`;
}

function withoutFill(stroke: string): string {
  return stroke.replace(/fill="[^"]*"/, 'fill="none"');
}

function withoutStroke(stroke: string): string {
  return stroke.replace(/stroke="[^"]*"/, 'stroke="none"');
}

function shapeOutline(shape: ShapeKind, box: Box, stroke: string): string {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case "rectangle":
    case "rounded":
    case "pill":
      return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(cornerRadius(shape, box))}" ${stroke}/>`;
    case "oval":
    case "ellipse":
      return `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${stroke}/>`;
    case "diamond":
    case "hexagon":
    case "parallelogram":
    case "trapezoid":
    case "triangle":
    case "star":
      return polygon(shapePolygon(shape, box)!, stroke);
    case "cylinder": {
      const ry = cylinderCapRadius(box);
      const rx = w / 2;
      const body =
        `M${n(x)} ${n(y + ry)} A${n(rx)} ${n(ry)} 0 0 1 ${n(x + w)} ${n(y + ry)} V${n(y + h - ry)} ` +
        `A${n(rx)} ${n(ry)} 0 0 1 ${n(x)} ${n(y + h - ry)} Z`;
      const lip = `M${n(x)} ${n(y + ry)} A${n(rx)} ${n(ry)} 0 0 0 ${n(x + w)} ${n(y + ry)}`;
      return `<path d="${body}" ${stroke}/><path d="${lip}" ${withoutFill(stroke)}/>`;
    }
    case "note": {
      const fold = noteFold(box);
      const crease = `M${n(x + w - fold)} ${n(y)} V${n(y + fold)} H${n(x + w)}`;
      return `${polygon(shapePolygon(shape, box)!, stroke)}<path d="${crease}" ${withoutFill(stroke)}/>`;
    }
    case "datastore": {
      const rules = `M${n(x)} ${n(y)} H${n(x + w)} M${n(x)} ${n(y + h)} H${n(x + w)}`;
      return (
        `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" ${withoutStroke(stroke)}/>` +
        `<path d="${rules}" ${withoutFill(stroke)}/>`
      );
    }
    case "document": {
      const wave = documentWave(box);
      const d =
        `M${n(x)} ${n(y)} H${n(x + w)} V${n(y + h - wave)} ` +
        `Q${n(x + w * 0.75)} ${n(y + h - wave * 3)} ${n(cx)} ${n(y + h - wave)} ` +
        `T${n(x)} ${n(y + h - wave)} Z`;
      return `<path d="${d}" ${stroke}/>`;
    }
    default: {
      const exhaustive: never = shape;
      throw new Error(`unknown shape ${String(exhaustive)}`);
    }
  }
}

function renderDivider(node: DividerNode, layout: Layout): string {
  const element = node.element;
  const width = element.lineWidth ?? 1.5;
  const parts = [
    strokeWithHeads([node.start, node.end], {
      color: element.color ?? layout.theme.lineColor,
      width,
      dash: dashFor(element.lineStyle, width),
      startArrow: node.startArrow,
      endArrow: node.endArrow,
    }),
  ];
  if (node.label) {
    const box = node.label.box;
    parts.push(
      `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" rx="4" ` +
        `fill="${escapeXml(layout.theme.background)}"/>`,
      ...node.label.lines.map(text),
    );
  }
  return `<g data-id="${escapeXml(node.id)}">${parts.join("")}</g>`;
}

/** The element's `link` when it is an http, https, or mailto URL; no other scheme is linked. */
function safeLink(node: LaidOutNode): string | null {
  const link = "link" in node.element ? node.element.link : undefined;
  if (typeof link !== "string") return null;
  const trimmed = link.trim();
  return /^(https?:\/\/|mailto:)[^\s]+$/i.test(trimmed) ? trimmed : null;
}

function withLink(node: LaidOutNode, markup: string): string {
  const link = safeLink(node);
  if (!link || !markup) return markup;
  const href = escapeXml(link);
  const label = escapeXml(nodeName(node));
  return `<a href="${href}" xlink:href="${href}" tabindex="0" focusable="true" aria-label="${label}">${markup}</a>`;
}

function renderNode(node: LaidOutNode, layout: Layout): string {
  return withLink(node, renderNodeBody(node, layout));
}

function renderNodeBody(node: LaidOutNode, layout: Layout): string {
  switch (node.kind) {
    case "group":
      return renderGroup(node, layout);
    case "icon":
      return renderIcon(node, layout);
    case "textbox":
      return renderTextbox(node);
    case "shape":
      return renderShape(node, layout);
    case "divider":
      return renderDivider(node, layout);
    default: {
      const exhaustive: never = node;
      throw new Error(`unknown node ${JSON.stringify(exhaustive)}`);
    }
  }
}

function unit(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function roundedPath(points: readonly Point[], radius: number): string {
  const first = points[0]!;
  let d = `M${n(first.x)} ${n(first.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const current = points[i]!;
    const next = points[i + 1]!;
    const r = Math.min(
      radius,
      Math.hypot(current.x - prev.x, current.y - prev.y) / 2,
      Math.hypot(next.x - current.x, next.y - current.y) / 2,
    );
    const into = unit(prev, current);
    const out = unit(current, next);
    d +=
      ` L${n(current.x - into.x * r)} ${n(current.y - into.y * r)}` +
      ` Q${n(current.x)} ${n(current.y)} ${n(current.x + out.x * r)} ${n(current.y + out.y * r)}`;
  }
  const last = points[points.length - 1]!;
  return `${d} L${n(last.x)} ${n(last.y)}`;
}

/** Draws a head whose tip is at `tip`; the line should stop `inset` short of it. */
function arrowhead(
  kind: Arrowhead,
  tip: Point,
  from: Point,
  width: number,
  color: string,
): { markup: string; inset: number } {
  const length = 7 + width * 1.6;
  const u = unit(from, tip);
  const normal = { x: -u.y, y: u.x };
  const wings = (apex: Point, half: number): [Point, Point] => {
    const base = { x: apex.x - u.x * length, y: apex.y - u.y * length };
    return [
      { x: base.x + normal.x * half, y: base.y + normal.y * half },
      { x: base.x - normal.x * half, y: base.y - normal.y * half },
    ];
  };
  const list = (points: Point[]): string => points.map((p) => `${n(p.x)},${n(p.y)}`).join(" ");
  const line = (points: Point[]): string =>
    `<polyline points="${list(points)}" fill="none" stroke="${escapeXml(color)}" ` +
    `stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const back = (distance: number): Point => ({
    x: tip.x - u.x * distance,
    y: tip.y - u.y * distance,
  });
  const across = (point: Point, half: number): [Point, Point] => [
    { x: point.x + normal.x * half, y: point.y + normal.y * half },
    { x: point.x - normal.x * half, y: point.y - normal.y * half },
  ];
  if (isTextArrowhead(kind)) {
    const at = back(15);
    const fontSize = 12;
    return {
      markup:
        `<text x="${n(at.x + normal.x * 10)}" y="${n(at.y + normal.y * 10 + fontSize * 0.35)}" ` +
        `font-size="${fontSize}" font-weight="600" fill="${escapeXml(color)}" text-anchor="middle">` +
        `${escapeXml(kind.slice("text:".length))}</text>`,
      inset: 0,
    };
  }
  switch (kind) {
    case "one":
      return { markup: line(across(back(9), 7)), inset: 0 };
    case "many": {
      const [left, right] = across(tip, 7);
      return { markup: line([left, back(13), right]) + line([back(13), tip]), inset: 0 };
    }
    case "triangle":
      return {
        markup: `<polygon points="${list([tip, ...wings(tip, length * 0.42)])}" fill="${escapeXml(color)}"/>`,
        inset: length * 0.8,
      };
    case "dot": {
      const radius = 3 + width;
      const at = back(radius);
      return {
        markup: `<circle cx="${n(at.x)}" cy="${n(at.y)}" r="${n(radius)}" fill="${escapeXml(color)}"/>`,
        inset: radius,
      };
    }
    case "open": {
      // A round join reaches half the stroke past its point, so the apex sits
      // that far short of the tip.
      const apex = { x: tip.x - (u.x * width) / 2, y: tip.y - (u.y * width) / 2 };
      const [left, right] = wings(apex, length * 0.5);
      return {
        markup:
          `<polyline points="${list([left, apex, right])}" fill="none" ` +
          `stroke="${escapeXml(color)}" stroke-width="${n(width)}" ` +
          `stroke-linecap="round" stroke-linejoin="round"/>`,
        inset: width / 2,
      };
    }
    default: {
      const exhaustive: never = kind;
      throw new Error(`unknown arrowhead ${String(exhaustive)}`);
    }
  }
}

interface Stroke {
  color: string;
  width: number;
  dash: string | null;
  startArrow: Arrowhead | null;
  endArrow: Arrowhead | null;
}

/** A rounded polyline with its heads, stopped short of each head's tip. */
function strokeWithHeads(original: readonly Point[], stroke: Stroke): string {
  const { color, width, dash } = stroke;
  const points = original.map((point) => ({ ...point }));
  const heads: string[] = [];
  if (stroke.endArrow) {
    const tip = points[points.length - 1]!;
    const head = arrowhead(stroke.endArrow, tip, points[points.length - 2]!, width, color);
    heads.push(head.markup);
    const u = unit(points[points.length - 2]!, tip);
    points[points.length - 1] = { x: tip.x - u.x * head.inset, y: tip.y - u.y * head.inset };
  }
  if (stroke.startArrow) {
    const tip = points[0]!;
    const head = arrowhead(stroke.startArrow, tip, points[1]!, width, color);
    heads.push(head.markup);
    const u = unit(points[1]!, tip);
    points[0] = { x: tip.x - u.x * head.inset, y: tip.y - u.y * head.inset };
  }
  const path =
    `<path d="${roundedPath(points, 8)}" fill="none" stroke="${escapeXml(color)}" stroke-width="${n(width)}" ` +
    `stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
  return path + heads.join("");
}

function renderEdge(edge: LaidOutEdge): string {
  if (edge.points.length < 2) return "";
  return `<g data-id="${escapeXml(edge.id)}">${strokeWithHeads(edge.points, edge)}</g>`;
}

function renderEdgeLabel(edge: LaidOutEdge, layout: Layout): string {
  if (!edge.label) return "";
  const box = edge.label.box;
  return (
    `<g data-label-for="${escapeXml(edge.id)}"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" ` +
    `rx="4" fill="${escapeXml(layout.theme.background)}"/>${edge.label.lines.map(text).join("")}</g>`
  );
}

/** Single quotes stay as they are: font stacks quote family names with them inside a double-quoted attribute. */
function fontStack(custom: string | undefined): string {
  const stack = custom ?? `${FONT_FAMILY}, 'Helvetica Neue', Arial, sans-serif`;
  return stack.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

export function renderSvg(layout: Layout, options: SvgOptions = {}): string {
  iconSymbols = [];
  const { bounds } = layout;
  const order = new Map(layout.nodes.map((node, index) => [node.id, index]));
  const byDepth = (a: LaidOutNode, b: LaidOutNode): number =>
    a.depth - b.depth || order.get(a.id)! - order.get(b.id)!;
  const groups = layout.nodes
    .filter((node): node is GroupNode => node.kind === "group")
    .sort(byDepth);
  const dividers = layout.nodes.filter((node) => node.kind === "divider").sort(byDepth);
  const leaves = layout.nodes
    .filter((node) => node.kind !== "group" && node.kind !== "divider")
    .sort(byDepth);
  const description = describeLayout(layout, options.description);
  const ids = `dk-${createHash("sha256")
    .update(`${layout.title ?? ""}\n${description}`)
    .digest("hex")
    .slice(0, 8)}`;
  const titleId = `${ids}-title`;
  const descId = `${ids}-desc`;
  // role="img" hides inner text and links. A diagram with a link is a group, so the link can be focused.
  const linked = layout.nodes.some((node) => safeLink(node) !== null);
  const role = linked ? "group" : "img";
  const aria = layout.title
    ? [`role="${role}" aria-labelledby="${titleId}"`, ...(description ? [`aria-describedby="${descId}"`] : [])]
    : description
      ? [`role="${role}" aria-labelledby="${descId}"`]
      : [];
  const drawn = [
    ...groups.map((node) => renderNode(node, layout)),
    ...dividers.map((node) => renderNode(node, layout)),
    ...layout.edges.map(renderEdge),
    ...leaves.map((node) => renderNode(node, layout)),
    ...layout.edges.map((edge) => renderEdgeLabel(edge, layout)),
    ...groups.map((node) => renderGroupTab(node, layout)),
  ];
  const defs = iconDefs();
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${n(bounds.width)}" height="${n(bounds.height)}" ` +
      `viewBox="${n(bounds.x)} ${n(bounds.y)} ${n(bounds.width)} ${n(bounds.height)}" ` +
      `font-family="${fontStack(options.fontFamily)}"${aria.map((attribute) => ` ${attribute}`).join("")}>`,
  ];
  if (layout.title) parts.push(`<title id="${titleId}">${escapeXml(layout.title)}</title>`);
  if (description) parts.push(`<desc id="${descId}">${escapeXml(description)}</desc>`);
  if (linked) parts.push("<style>a:focus { outline: 2px solid currentColor; }</style>");
  if (defs) parts.push(defs);
  if (options.background !== false) {
    parts.push(
      `<rect x="${n(bounds.x)}" y="${n(bounds.y)}" width="${n(bounds.width)}" height="${n(bounds.height)}" fill="${escapeXml(layout.theme.background)}"/>`,
    );
  }
  parts.push(...drawn);
  parts.push("</svg>");
  const markup = shareIcons(parts.join("\n"));
  iconSymbols = null;
  return assertSvgSize(markup, options.maxBytes);
}
