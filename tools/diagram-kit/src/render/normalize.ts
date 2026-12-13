/**
 * Turns another engine's SVG into SVG that resvg (PNG) and diagram-kit's PDF
 * writer draw the same way a browser would, and that is safe to render:
 *
 * 1. Drops scripts, event handlers, animation, `<foreignObject>`, `<metadata>`,
 *    comments, and processing instructions (PlantUML embeds the diagram source
 *    in `<?plantuml-src?>`).
 * 2. Blocks references that would load anything: `href` and `url()` may only
 *    point inside the document or at an inline raster image. Links (`<a>`)
 *    keep http, https, and mailto targets, which are not fetched.
 * 3. Applies `<style>` sheets to elements and removes them; `@font-face` and
 *    `@import` go with them.
 * 4. Substitutes CSS custom properties (`var(--x)`), with caller overrides.
 * 5. Moves presentation properties from `style` into attributes.
 * 6. Maps every font family to the bundled font stack.
 * 7. Expands `<marker>` arrowheads into plain shapes.
 * 8. Gives the root a pixel `width` and `height`.
 */

import { flattenCssVariables } from "./cssVariables.js";
import { expandMarkers } from "./markers.js";
import { applyStylesheet, parseStylesheet, presentationAttributes } from "./stylesheet.js";
import {
  type SvgElement,
  localName,
  parseSvg,
  removeElements,
  serializeSvg,
  styleDeclarations,
  walk,
  writeStyle,
} from "./svgTree.js";

export interface NormalizeOptions {
  /** Values for CSS custom properties, keyed with the leading `--`, used before the SVG's own. */
  variables?: Readonly<Record<string, string>>;
  /** Font stack every proportional font family becomes. */
  fontFamily: string;
  /** Font stack for monospace families. Default `fontFamily`, since only proportional faces are bundled. */
  monoFontFamily?: string;
}

export interface NormalizeResult {
  svg: string;
  width: number;
  height: number;
  /** What changed the picture, worded for the person rendering it. */
  notes: string[];
  /** Counts of what was removed or rewritten, for tests and debugging. */
  stats: {
    blockedReferences: number;
    removedElements: number;
    embeddedSource: number;
    styledElements: number;
    markers: number;
  };
}

const UNSAFE_ELEMENTS = new Set([
  "script",
  "foreignObject",
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "animate",
  "animateMotion",
  "animateTransform",
  "animateColor",
  "set",
  "discard",
  "handler",
  "listener",
]);

/** Elements whose only purpose is a reference; with the reference blocked they are dropped. */
const REFERENCE_ELEMENTS = new Set(["image", "feImage", "use"]);

const RASTER_DATA = /^data:image\/(png|jpeg|jpg|gif|webp)[;,]/i;
const MONOSPACE = /\b(mono|monospace|courier|consolas|menlo|monaco|code)\b/i;

function isLocalReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("#") || RASTER_DATA.test(trimmed);
}

/** `url(...)` targets inside a CSS value. */
function urls(value: string): string[] {
  return [...value.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)].map((match) => match[2]!);
}

function shorten(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 57)}...` : flat;
}

interface Blocked {
  count: number;
  sample?: string;
}

function block(blocked: Blocked, value: string): void {
  blocked.count++;
  blocked.sample ??= shorten(value);
}

/** Removes every reference that would load a file or a URL. Returns false when the element should go. */
function secureElement(element: SvgElement, blocked: Blocked): boolean {
  const name = localName(element.name);
  for (const [key, value] of [...element.attrs]) {
    const attr = localName(key);
    if (/^on/i.test(attr) || key === "xml:base") {
      element.attrs.delete(key);
      continue;
    }
    if (attr === "href" || attr === "src") {
      if (name === "a") {
        if (!/^(https?:|mailto:|#)/i.test(value.trim())) {
          block(blocked, value);
          element.attrs.delete(key);
        }
        continue;
      }
      if (isLocalReference(value)) continue;
      block(blocked, value);
      if (REFERENCE_ELEMENTS.has(name)) return false;
      element.attrs.delete(key);
      continue;
    }
    if (attr === "style") {
      const declarations = styleDeclarations(value);
      const kept = declarations.filter(([, declared]) => {
        const external = urls(declared).find((target) => !isLocalReference(target));
        if (external === undefined) return true;
        block(blocked, external);
        return false;
      });
      if (kept.length !== declarations.length) writeStyle(element, kept);
      continue;
    }
    const external = urls(value).find((target) => !isLocalReference(target));
    if (external !== undefined) {
      block(blocked, external);
      element.attrs.delete(key);
    }
  }
  return true;
}

function lengthOf(value: string | undefined): number | undefined {
  if (!value || value.trim().endsWith("%")) return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** Sets pixel `width` and `height` on the root and drops CSS sizing meant for a web page. */
function sizeRoot(root: SvgElement): { width: number; height: number } {
  const box = (root.attrs.get("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const viewBox = box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0 ? box : undefined;
  let width = lengthOf(root.attrs.get("width"));
  let height = lengthOf(root.attrs.get("height"));
  if (viewBox) {
    if (width === undefined && height !== undefined) width = (height * viewBox[2]!) / viewBox[3]!;
    if (height === undefined && width !== undefined) height = (width * viewBox[3]!) / viewBox[2]!;
    width ??= viewBox[2]!;
    height ??= viewBox[3]!;
  }
  if (width === undefined || height === undefined) throw new Error("the engine's SVG has no width, height, or viewBox");
  root.attrs.set("width", String(Math.round(width * 100) / 100));
  root.attrs.set("height", String(Math.round(height * 100) / 100));
  const style = styleDeclarations(root.attrs.get("style")).filter(
    ([name]) => !["width", "height", "max-width", "max-height"].includes(name),
  );
  writeStyle(root, style);
  return { width, height };
}

export function normalizeSvg(svg: string, options: NormalizeOptions): NormalizeResult {
  const notes: string[] = [];
  const parsed = parseSvg(svg);
  let root = parsed.root;
  if (!root.attrs.has("xmlns")) root.attrs.set("xmlns", "http://www.w3.org/2000/svg");

  let foreign = 0;
  const removedElements = removeElements(root, (element) => {
    const name = localName(element.name);
    if (name === "foreignObject") foreign++;
    return UNSAFE_ELEMENTS.has(name) || name === "metadata";
  });
  if (foreign) notes.push(`dropped ${foreign} HTML label${foreign === 1 ? "" : "s"} (foreignObject), which PNG and PDF cannot draw`);

  const sheets: string[] = [];
  removeElements(root, (element) => {
    if (localName(element.name) !== "style") return false;
    sheets.push(element.children.map((child) => (child.type === "text" ? child.value : "")).join(""));
    return true;
  });
  const sheet = parseStylesheet(sheets.join("\n"));
  const styledElements = applyStylesheet(root, sheet);

  // After variables are substituted, so a `url()` held in a custom property is checked too.
  root = parseSvg(flattenCssVariables(serializeSvg(root), { overrides: options.variables ?? {} })).root;

  const blocked: Blocked = { count: 0 };
  const external = sheet.atRules.filter((name) => name === "import").length;
  for (let index = 0; index < external; index++) block(blocked, "@import");
  secureElement(root, blocked);
  removeElements(root, (element) => !secureElement(element, blocked));
  if (blocked.count)
    notes.push(
      `blocked ${blocked.count} reference${blocked.count === 1 ? "" : "s"} to files or URLs (${blocked.sample}); engines may only use inline images`,
    );

  const mono = options.monoFontFamily ?? options.fontFamily;
  for (const element of walk(root)) {
    presentationAttributes(element);
    const family = element.attrs.get("font-family");
    if (family !== undefined) element.attrs.set("font-family", MONOSPACE.test(family) ? mono : options.fontFamily);
  }
  const { placed } = expandMarkers(root);
  const { width, height } = sizeRoot(root);

  return {
    svg: serializeSvg(root),
    width,
    height,
    notes,
    stats: {
      blockedReferences: blocked.count,
      removedElements,
      embeddedSource: parsed.instructions.length,
      styledElements,
      markers: placed,
    },
  };
}
