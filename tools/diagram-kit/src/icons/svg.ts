import type { VendoredIcon } from "./types.js";

function attribute(attrs: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return match ? (match[1] ?? match[2]) : undefined;
}

/** Elements an icon may draw with. Anything else is dropped along with its content. */
const ELEMENTS = new Set([
  "circle",
  "clipPath",
  "defs",
  "ellipse",
  "feBlend",
  "feColorMatrix",
  "feComponentTransfer",
  "feComposite",
  "feDropShadow",
  "feFlood",
  "feFuncA",
  "feFuncB",
  "feFuncG",
  "feFuncR",
  "feGaussianBlur",
  "feMerge",
  "feMergeNode",
  "feMorphology",
  "feOffset",
  "filter",
  "g",
  "image",
  "line",
  "linearGradient",
  "marker",
  "mask",
  "path",
  "pattern",
  "polygon",
  "polyline",
  "radialGradient",
  "rect",
  "stop",
  "style",
  "svg",
  "symbol",
  "text",
  "textPath",
  "tspan",
  "use",
]);

/** Elements whose tags are dropped but whose content is kept, such as a link around a shape. */
const UNWRAPPED = new Set(["a"]);

/** Geometry and presentation attributes. Event handlers, `src`, and `data` are never on it. */
const ATTRIBUTES = new Set([
  "alignment-baseline",
  "baseline-shift",
  "class",
  "clip-path",
  "clip-rule",
  "clipPathUnits",
  "color",
  "color-interpolation",
  "color-interpolation-filters",
  "cx",
  "cy",
  "d",
  "display",
  "dominant-baseline",
  "dx",
  "dy",
  "edgeMode",
  "enable-background",
  "fill",
  "fill-opacity",
  "fill-rule",
  "filter",
  "filterUnits",
  "flood-color",
  "flood-opacity",
  "font-family",
  "font-size",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-weight",
  "fr",
  "fx",
  "fy",
  "gradientTransform",
  "gradientUnits",
  "height",
  "href",
  "id",
  "image-rendering",
  "in",
  "in2",
  "isolation",
  "k1",
  "k2",
  "k3",
  "k4",
  "lengthAdjust",
  "letter-spacing",
  "marker-end",
  "marker-mid",
  "marker-start",
  "markerHeight",
  "markerUnits",
  "markerWidth",
  "mask",
  "maskContentUnits",
  "maskUnits",
  "mix-blend-mode",
  "mode",
  "offset",
  "opacity",
  "operator",
  "orient",
  "overflow",
  "paint-order",
  "pathLength",
  "patternContentUnits",
  "patternTransform",
  "patternUnits",
  "points",
  "preserveAspectRatio",
  "primitiveUnits",
  "r",
  "radius",
  "refX",
  "refY",
  "result",
  "rotate",
  "rx",
  "ry",
  "shape-rendering",
  "spreadMethod",
  "startOffset",
  "stdDeviation",
  "stop-color",
  "stop-opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "style",
  "text-anchor",
  "text-decoration",
  "text-rendering",
  "textLength",
  "transform",
  "type",
  "values",
  "vector-effect",
  "viewBox",
  "visibility",
  "width",
  "word-spacing",
  "x",
  "x1",
  "x2",
  "xlink:href",
  "xml:space",
  "y",
  "y1",
  "y2",
]);

/** CSS functions a paint, length, or transform may use. `url()` is further limited to `#id`. */
const CSS_FUNCTIONS = new Set([
  "calc",
  "hsl",
  "hsla",
  "matrix",
  "rgb",
  "rgba",
  "rotate",
  "scale",
  "scalex",
  "scaley",
  "skewx",
  "skewy",
  "translate",
  "translatex",
  "translatey",
  "url",
  "var",
]);

const IN_DOCUMENT_URL = /^\s*(['"]?)#[^'"()\s]+\1\s*$/;
const RASTER_DATA_URI = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]*$/;

/**
 * CSS with every function on the allowlist and every `url()` pointing inside
 * the document, or undefined. Escapes, comments, and at-rules are refused
 * outright: they are how `@import`, `u\72l(`, and similar spellings slip past a
 * pattern, and `/*` is literal text inside an unquoted `url()`, so stripping
 * comments would check a different value than the browser reads.
 */
function safeCss(css: string): string | undefined {
  if (/[\\@<]|\/\*|javascript:|expression|behavior|binding/i.test(css)) return undefined;
  for (const call of css.matchAll(/([\w-]*)\s*\(([^)]*)/g)) {
    const name = (call[1] ?? "").toLowerCase();
    if (!CSS_FUNCTIONS.has(name)) return undefined;
    if (name === "url" && !IN_DOCUMENT_URL.test(call[2] ?? "")) return undefined;
  }
  return css;
}

/** The attribute's value if the allowlist keeps it on this element. */
function safeAttribute(element: string, name: string, value: string): string | undefined {
  if (!ATTRIBUTES.has(name)) return undefined;
  if (/^\s*j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i.test(value)) return undefined;
  if (name === "href" || name === "xlink:href") {
    if (value.startsWith("#")) return value;
    return element === "image" && RASTER_DATA_URI.test(value) ? value : undefined;
  }
  if (name === "style") return safeCss(value);
  if (name === "viewBox") return /^[\d\s.,eE+-]+$/.test(value) ? value : undefined;
  return /[\\@<]|\/\*|url\s*\(|javascript:/i.test(value) ? safeCss(value) : value;
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Decodes XML character references, throwing on anything a strict XML parser would. */
function decodeXml(value: string): string {
  return value.replace(/&([^;&\s]*);|&/g, (match, name: string | undefined) => {
    if (name === undefined) throw new Error("bare & in svg markup");
    const named = XML_ENTITIES[name];
    if (named) return named;
    const numeric = /^#(?:x([0-9a-f]+)|(\d+))$/i.exec(name);
    const code = numeric
      ? Number.parseInt(numeric[1] ?? numeric[2]!, numeric[1] ? 16 : 10)
      : Number.NaN;
    if (
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    )
      return String.fromCodePoint(code);
    throw new Error(`unknown entity ${match} in svg markup`);
  });
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

const NAME = String.raw`[A-Za-z_][\w.:-]*`;
const OPEN_TAG = new RegExp(
  `<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>`,
  "y",
);
const CLOSE_TAG = new RegExp(`</(${NAME})\\s*>`, "y");
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "g");

/**
 * Re-emits SVG markup keeping only allowlisted elements and attributes, so an
 * icon cannot run script, follow a link, animate an attribute to a
 * `javascript:` URL, embed another document, or load anything from outside
 * the page. Markup that is not well-formed XML throws instead of being
 * guessed at, since a browser and this parser could read it differently.
 */
export function sanitizeSvgMarkup(markup: string): string {
  const out: string[] = [];
  // Open elements, each with whether it was emitted or is inside dropped content.
  const stack: { name: string; emitted: boolean; dropped: boolean }[] = [];
  const dropped = (): boolean => stack.at(-1)?.dropped ?? false;
  const parent = (): string | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.emitted) return stack[i]!.name;
    return undefined;
  };
  let position = 0;
  while (position < markup.length) {
    const next = markup.indexOf("<", position);
    const text = markup.slice(position, next < 0 ? markup.length : next);
    if (text && !dropped()) {
      if (text.includes("]]>")) throw new Error("]]> outside CDATA in svg markup");
      const decoded = decodeXml(text);
      out.push(escapeText(parent() === "style" ? (safeCss(decoded) ?? "") : decoded));
    }
    if (next < 0) break;
    position = next;
    if (markup.startsWith("<!--", position)) {
      const end = markup.indexOf("-->", position + 4);
      if (end < 0) throw new Error("unterminated comment in svg markup");
      position = end + 3;
      continue;
    }
    if (markup.startsWith("<![CDATA[", position)) {
      const end = markup.indexOf("]]>", position + 9);
      if (end < 0) throw new Error("unterminated CDATA in svg markup");
      const cdata = markup.slice(position + 9, end);
      if (!dropped()) out.push(escapeText(parent() === "style" ? (safeCss(cdata) ?? "") : cdata));
      position = end + 3;
      continue;
    }
    if (markup.startsWith("<?", position)) {
      const end = markup.indexOf("?>", position + 2);
      if (end < 0) throw new Error("unterminated processing instruction in svg markup");
      position = end + 2;
      continue;
    }
    CLOSE_TAG.lastIndex = position;
    const close = CLOSE_TAG.exec(markup);
    if (close) {
      const open = stack.pop();
      if (!open || open.name !== close[1])
        throw new Error(`</${close[1]}> does not close an open element`);
      if (open.emitted) out.push(`</${open.name}>`);
      position = CLOSE_TAG.lastIndex;
      continue;
    }
    OPEN_TAG.lastIndex = position;
    const tag = OPEN_TAG.exec(markup);
    if (!tag) throw new Error("svg markup is not well formed");
    position = OPEN_TAG.lastIndex;
    const name = tag[1]!;
    const selfClosing = tag[3] === "/";
    const keep = !dropped() && ELEMENTS.has(name);
    const unwrap = !dropped() && UNWRAPPED.has(name);
    if (keep) {
      const seen = new Set<string>();
      const attrs: string[] = [];
      for (const [, attrName, double, single] of (tag[2] ?? "").matchAll(ATTRIBUTE)) {
        if (seen.has(attrName!)) throw new Error(`${attrName} repeats on <${name}> in svg markup`);
        seen.add(attrName!);
        const value = safeAttribute(name, attrName!, decodeXml(double ?? single ?? ""));
        if (value !== undefined) attrs.push(` ${attrName}="${escapeAttribute(value)}"`);
      }
      out.push(`<${name}${attrs.join("")}${selfClosing ? "/" : ""}>`);
    }
    if (!selfClosing) stack.push({ name, emitted: keep, dropped: !keep && !unwrap });
  }
  if (stack.length > 0) throw new Error(`<${stack.at(-1)!.name}> is never closed in svg markup`);
  return out.join("");
}

/** Strips an SVG document down to its viewBox and inner markup so it can be nested. */
export function extractSvg(
  source: string,
  options: { keepRootPaint?: boolean } = {},
): VendoredIcon {
  const cleaned = source
    .replace(/<\?xml[^>]*\?>/g, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/g, "")
    .replace(/<desc\b[^>]*>[\s\S]*?<\/desc>/g, "")
    .trim();
  const root = /<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(cleaned);
  if (!root) throw new Error("not an svg document");
  const attrs = root[1] ?? "";
  const inner = sanitizeSvgMarkup(root[2] ?? "");
  const viewBox = attribute(attrs, "viewBox");
  if (viewBox !== undefined && safeAttribute("svg", "viewBox", viewBox) === undefined)
    throw new Error("svg viewBox is not a list of numbers");
  const width = /^[\d.]+/.exec(attribute(attrs, "width") ?? "")?.[0];
  const height = /^[\d.]+/.exec(attribute(attrs, "height") ?? "")?.[0];
  const resolvedViewBox = viewBox ?? (width && height ? `0 0 ${width} ${height}` : undefined);
  if (!resolvedViewBox) throw new Error("svg has no viewBox or width/height");
  const referencesIds = /url\(\s*['"]?#|href\s*=\s*['"]#/.test(inner);
  const body = inner
    .replace(/\s+id\s*=\s*(?:"[^"]*"|'[^']*')/g, (match) => (referencesIds ? match : ""))
    .replace(/>\s+</g, "><")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!options.keepRootPaint) return { viewBox: resolvedViewBox, body };
  // Outline icons (lucide, feather) set fill="none" and stroke on the root; keep them or paths fill black.
  const presentation = [
    "fill",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "fill-rule",
    "clip-rule",
    "opacity",
  ]
    .flatMap((name) => {
      const raw = attribute(attrs, name);
      let value: string | undefined;
      try {
        value = raw === undefined ? undefined : safeAttribute("svg", name, decodeXml(raw));
      } catch {
        value = undefined;
      }
      return value === undefined ? [] : [`${name}="${escapeAttribute(value)}"`];
    })
    .join(" ");
  return { viewBox: resolvedViewBox, body: presentation ? `<g ${presentation}>${body}</g>` : body };
}

/**
 * Rewrites ids inside an icon body so several copies of the same icon can live
 * in one document without their gradients or clip paths colliding.
 */
export function scopeIds(body: string, prefix: string): string {
  if (!/\sid\s*=\s*["']/.test(body)) return body;
  return body
    .replace(
      /\sid\s*=\s*(?:"([^"]+)"|'([^']+)')/g,
      (_m, double: string | undefined, single: string | undefined) =>
        ` id="${prefix}-${double ?? single}"`,
    )
    .replace(/url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g, (_m, _q, id: string) => `url(#${prefix}-${id})`)
    .replace(
      /href\s*=\s*(?:"#([^"]+)"|'#([^']+)')/g,
      (_m, double: string | undefined, single: string | undefined) =>
        `href="#${prefix}-${double ?? single}"`,
    );
}
