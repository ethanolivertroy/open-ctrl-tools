/**
 * Replaces CSS custom properties in an SVG with their values, so renderers
 * without CSS variable support (resvg, the PDF writer) draw the intended colors
 * instead of black. Declarations are read from every `style` attribute and
 * treated as one document-wide scope, which matches SVGs that declare their
 * variables once on the root element.
 */

const MAX_DEPTH = 16;

/** Font weights resvg and the PDF writer read as numbers. */
const WEIGHT_KEYWORDS: Record<string, string> = {
  normal: "400",
  bold: "700",
  bolder: "700",
  lighter: "300",
};

/** CSS properties that renderers only read as attributes. */
const GEOMETRY = new Set(["rx", "ry"]);

/** Splits `text` at top-level occurrences of `separator`, ignoring separators inside parentheses. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "(") depth++;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function declarations(style: string): [string, string][] {
  const out: [string, string][] = [];
  for (const part of splitTopLevel(style, ";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const name = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim();
    if (name) out.push([name, value]);
  }
  return out;
}

function decodeAttribute(value: string): string {
  return value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

function encodeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/**
 * Resolves every `var(...)` in `value`. An override wins over the document's
 * declaration, which wins over the fallback. An unknown variable with no
 * fallback resolves to an empty string.
 */
function resolveValue(value: string, lookup: (name: string, depth: number) => string | undefined, depth: number): string {
  if (depth > MAX_DEPTH || !value.includes("var(")) return value;
  let out = "";
  let i = 0;
  while (i < value.length) {
    const at = value.indexOf("var(", i);
    if (at < 0) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, at);
    let depthParen = 1;
    let j = at + 4;
    for (; j < value.length && depthParen > 0; j++) {
      if (value[j] === "(") depthParen++;
      else if (value[j] === ")") depthParen--;
    }
    const inner = value.slice(at + 4, j - 1);
    const [rawName, ...rest] = splitTopLevel(inner, ",");
    const name = rawName!.trim();
    const fallback = rest.length ? rest.join(",").trim() : undefined;
    const found = lookup(name, depth + 1);
    out += found ?? (fallback !== undefined ? resolveValue(fallback, lookup, depth + 1) : "");
    i = j;
  }
  return out.trim();
}

/** `16px sans-serif` or `bold 14px/1.2 Inter, sans-serif` into longhand declarations. */
function expandFont(value: string): [string, string][] {
  const match = /^(?:(italic|oblique|normal)\s+)?(?:(bold|bolder|lighter|normal|\d{3})\s+)?([\d.]+(?:px|pt|em|rem|%))(?:\/\S+)?\s+(.+)$/.exec(value);
  if (!match) return [];
  const out: [string, string][] = [];
  if (match[1] && match[1] !== "normal") out.push(["font-style", match[1]]);
  if (match[2]) out.push(["font-weight", WEIGHT_KEYWORDS[match[2]] ?? match[2]]);
  out.push(["font-size", match[3]!], ["font-family", match[4]!]);
  return out;
}

function lengthAttribute(value: string): string {
  return value.replace(/px$/, "");
}

export interface FlattenOptions {
  /** Values for custom properties, keyed by name with the leading `--`, used before the SVG's own. */
  overrides?: Readonly<Record<string, string>>;
}

/**
 * Returns `svg` with every custom property substituted, custom property
 * declarations removed, the `font` shorthand expanded, `rx`/`ry` moved from
 * `style` into attributes, and font-weight keywords made numeric.
 */
export function flattenCssVariables(svg: string, options: FlattenOptions = {}): string {
  const overrides = options.overrides ?? {};
  const declared = new Map<string, string>();
  for (const match of svg.matchAll(/\sstyle="([^"]*)"/g))
    for (const [name, value] of declarations(decodeAttribute(match[1]!)))
      if (name.startsWith("--")) declared.set(name, value);

  const cache = new Map<string, string | undefined>();
  const lookup = (name: string, depth: number): string | undefined => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (cache.has(name)) return cache.get(name);
    const raw = declared.get(name);
    const resolved = raw === undefined ? undefined : resolveValue(raw, lookup, depth);
    if (depth <= 1) cache.set(name, resolved);
    return resolved;
  };
  const resolve = (value: string): string => resolveValue(value, lookup, 0);

  return svg.replace(/<([A-Za-z][\w:-]*)(\s[^<>]*?)?(\/?)>/g, (tag, name: string, attrText: string | undefined, selfClose: string) => {
    if (!attrText || (!attrText.includes("var(") && !attrText.includes("style=") && !/font-weight="[a-z]/.test(attrText)))
      return tag;
    const attrs: [string, string][] = [];
    for (const match of attrText.matchAll(/\s([\w:-]+)="([^"]*)"/g)) attrs.push([match[1]!, decodeAttribute(match[2]!)]);
    const out = new Map<string, string>();
    const hoisted = new Map<string, string>();
    for (const [key, raw] of attrs) {
      if (key !== "style") {
        let value = resolve(raw);
        if (key === "font-weight") value = WEIGHT_KEYWORDS[value] ?? value;
        if (value !== "") out.set(key, value);
        continue;
      }
      const kept = new Map<string, string>();
      for (const [prop, rawValue] of declarations(raw)) {
        if (prop.startsWith("--")) continue;
        const value = resolve(rawValue);
        if (value === "") continue;
        if (prop === "font") {
          for (const [longProp, longValue] of expandFont(value)) kept.set(longProp, longValue);
          continue;
        }
        if (GEOMETRY.has(prop)) {
          hoisted.set(prop, lengthAttribute(value));
          continue;
        }
        kept.set(prop, prop === "font-weight" ? (WEIGHT_KEYWORDS[value] ?? value) : value);
      }
      if (kept.size) out.set("style", [...kept].map(([prop, value]) => `${prop}:${value}`).join(";"));
    }
    for (const [key, value] of hoisted) if (!out.has(key)) out.set(key, value);
    const rendered = [...out].map(([key, value]) => ` ${key}="${encodeAttribute(value)}"`).join("");
    return `<${name}${rendered}${selfClose}>`;
  });
}
