/**
 * Applies an SVG's `<style>` sheets to its elements as `style` attributes, so
 * renderers that only read attributes (the PDF writer) see class-based colors.
 * Supports type, class, id, attribute, `*`, and `:root` selectors joined by
 * descendant or child combinators, with specificity, source order, and
 * `!important`. Rules with any other pseudo-class (`:hover`) or with sibling
 * combinators never match a static picture and are skipped; at-rules
 * (`@font-face`, `@import`, `@media`) are dropped.
 */

import {
  type SvgElement,
  localName,
  parents,
  parseSvg,
  removeElements,
  serializeSvg,
  styleDeclarations,
  walk,
  writeStyle,
} from "./svgTree.js";

interface AttributeTest {
  name: string;
  op?: "=" | "~=" | "^=" | "$=" | "*=" | "|=";
  value?: string;
}

interface Compound {
  tag?: string;
  ids: string[];
  classes: string[];
  attributes: AttributeTest[];
  root: boolean;
}

interface Selector {
  /** Compounds right to left; `combinators[i]` joins `compounds[i]` to `compounds[i + 1]`. */
  compounds: Compound[];
  combinators: (" " | ">")[];
  specificity: number;
}

export interface CssRule {
  selectors: Selector[];
  declarations: { name: string; value: string; important: boolean }[];
  order: number;
}

export interface Stylesheet {
  rules: CssRule[];
  /** At-rules dropped, by name, for example `font-face` and `import`. */
  atRules: string[];
  /** Selectors that can never match a static picture or use unsupported syntax. */
  skippedSelectors: number;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Index just past the block that opens at `open`, skipping strings. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let index = open; index < css.length; index++) {
    const char = css[index]!;
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return index + 1;
  }
  return css.length;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

const IDENT = /^-?[A-Za-z_][\w-]*/;

function parseCompound(text: string): Compound | null {
  const compound: Compound = { ids: [], classes: [], attributes: [], root: false };
  let rest = text;
  const tag = /^(\*|[A-Za-z][\w-]*(?:\|[A-Za-z][\w-]*)?)/.exec(rest);
  if (tag) {
    if (tag[1] !== "*") compound.tag = localName(tag[1]!.replace("|", ":"));
    rest = rest.slice(tag[0].length);
  }
  while (rest) {
    if (rest.startsWith(".") || rest.startsWith("#")) {
      const ident = IDENT.exec(rest.slice(1));
      if (!ident) return null;
      (rest[0] === "." ? compound.classes : compound.ids).push(ident[0]);
      rest = rest.slice(1 + ident[0].length);
    } else if (rest.startsWith("[")) {
      const match = /^\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*)?\]/.exec(rest);
      if (!match) return null;
      compound.attributes.push({
        name: match[1]!,
        ...(match[2] ? { op: match[2] as AttributeTest["op"], value: match[3] ?? match[4] ?? match[5] ?? "" } : {}),
      });
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith(":root")) {
      compound.root = true;
      rest = rest.slice(5);
    } else return null;
  }
  return compound;
}

/** Compounds and combinators, splitting on whitespace, `>`, `+`, and `~` outside brackets and quotes. */
function selectorTokens(text: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let depth = 0;
  let quote = "";
  const flush = (): void => {
    if (current) tokens.push(current);
    current = "";
  };
  for (const char of text.trim()) {
    if (quote) {
      if (char === quote) quote = "";
      current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === "[" || char === "(") {
      depth++;
      current += char;
    } else if (char === "]" || char === ")") {
      depth = Math.max(0, depth - 1);
      current += char;
    } else if (depth === 0 && /\s/.test(char)) flush();
    else if (depth === 0 && (char === ">" || char === "+" || char === "~")) {
      flush();
      tokens.push(char);
    } else current += char;
  }
  flush();
  return tokens;
}

function parseSelector(text: string): Selector | null {
  const tokens = selectorTokens(text);
  if (!tokens.length) return null;
  const compounds: Compound[] = [];
  const combinators: (" " | ">")[] = [];
  let pending: " " | ">" = " ";
  for (const token of tokens) {
    if (token === ">") {
      pending = ">";
      continue;
    }
    if (token === "+" || token === "~") return null;
    const compound = parseCompound(token);
    if (!compound) return null;
    if (compounds.length) combinators.unshift(pending);
    compounds.unshift(compound);
    pending = " ";
  }
  let ids = 0;
  let classes = 0;
  let tags = 0;
  for (const compound of compounds) {
    ids += compound.ids.length;
    classes += compound.classes.length + compound.attributes.length + (compound.root ? 1 : 0);
    tags += compound.tag ? 1 : 0;
  }
  return { compounds, combinators, specificity: ids * 1_000_000 + classes * 1_000 + tags };
}

function parseDeclarations(block: string): CssRule["declarations"] {
  return styleDeclarations(block).map(([name, raw]) => {
    const important = /!\s*important\s*$/i.test(raw);
    return { name, value: important ? raw.replace(/!\s*important\s*$/i, "").trim() : raw, important };
  });
}

export function parseStylesheet(source: string, firstOrder = 0): Stylesheet {
  const css = stripComments(source);
  const rules: CssRule[] = [];
  const atRules: string[] = [];
  let skippedSelectors = 0;
  let order = firstOrder;
  let index = 0;
  while (index < css.length) {
    while (index < css.length && /[\s;]/.test(css[index]!)) index++;
    if (index >= css.length) break;
    if (css[index] === "@") {
      const name = /^@([\w-]+)/.exec(css.slice(index))?.[1] ?? "";
      atRules.push(name);
      const brace = css.indexOf("{", index);
      const semicolon = css.indexOf(";", index);
      index = semicolon !== -1 && (brace === -1 || semicolon < brace) ? semicolon + 1 : blockEnd(css, brace);
      continue;
    }
    const brace = css.indexOf("{", index);
    if (brace === -1) break;
    const end = blockEnd(css, brace);
    const selectorText = css.slice(index, brace);
    const declarations = parseDeclarations(css.slice(brace + 1, end - 1));
    index = end;
    const selectors: Selector[] = [];
    for (const part of splitTopLevel(selectorText, ",")) {
      const selector = parseSelector(part);
      if (selector) selectors.push(selector);
      else skippedSelectors++;
    }
    if (selectors.length && declarations.length) rules.push({ selectors, declarations, order: order++ });
  }
  return { rules, atRules, skippedSelectors };
}

function matchesAttribute(element: SvgElement, test: AttributeTest): boolean {
  const actual = element.attrs.get(test.name);
  if (actual === undefined) return false;
  const value = test.value ?? "";
  switch (test.op) {
    case undefined:
      return true;
    case "=":
      return actual === value;
    case "~=":
      return actual.split(/\s+/).includes(value);
    case "^=":
      return value !== "" && actual.startsWith(value);
    case "$=":
      return value !== "" && actual.endsWith(value);
    case "*=":
      return value !== "" && actual.includes(value);
    case "|=":
      return actual === value || actual.startsWith(`${value}-`);
    default: {
      const exhaustive: never = test.op;
      return Boolean(exhaustive);
    }
  }
}

function matchesCompound(element: SvgElement, compound: Compound, root: SvgElement): boolean {
  if (compound.root && element !== root) return false;
  if (compound.tag && localName(element.name) !== compound.tag) return false;
  if (compound.ids.length && !compound.ids.every((id) => element.attrs.get("id") === id)) return false;
  if (compound.classes.length) {
    const classes = (element.attrs.get("class") ?? "").split(/\s+/);
    if (!compound.classes.every((name) => classes.includes(name))) return false;
  }
  return compound.attributes.every((test) => matchesAttribute(element, test));
}

function matches(
  element: SvgElement,
  selector: Selector,
  parentOf: Map<SvgElement, SvgElement>,
  root: SvgElement,
): boolean {
  const step = (at: SvgElement, index: number): boolean => {
    if (!matchesCompound(at, selector.compounds[index]!, root)) return false;
    if (index === selector.compounds.length - 1) return true;
    let ancestor = parentOf.get(at);
    if (selector.combinators[index] === ">") return ancestor !== undefined && step(ancestor, index + 1);
    while (ancestor) {
      if (step(ancestor, index + 1)) return true;
      ancestor = parentOf.get(ancestor);
    }
    return false;
  };
  return step(element, 0);
}

/**
 * Writes each element's matching declarations into its `style` attribute. The
 * element's own `style` wins over the sheet, except over `!important` rules.
 * Returns how many elements changed.
 */
export function applyStylesheet(root: SvgElement, sheet: Stylesheet): number {
  if (!sheet.rules.length) return 0;
  const parentOf = parents(root);
  let changed = 0;
  for (const element of walk(root)) {
    const hits: { specificity: number; order: number; declarations: CssRule["declarations"] }[] = [];
    for (const rule of sheet.rules) {
      let best = -1;
      for (const selector of rule.selectors)
        if (selector.specificity > best && matches(element, selector, parentOf, root)) best = selector.specificity;
      if (best >= 0) hits.push({ specificity: best, order: rule.order, declarations: rule.declarations });
    }
    if (!hits.length) continue;
    hits.sort((a, b) => a.specificity - b.specificity || a.order - b.order);
    const merged = new Map<string, string>();
    for (const hit of hits) for (const { name, value, important } of hit.declarations) if (!important) merged.set(name, value);
    for (const [name, value] of styleDeclarations(element.attrs.get("style"))) {
      merged.delete(name);
      merged.set(name, value.replace(/!\s*important\s*$/i, "").trim());
    }
    for (const hit of hits) for (const { name, value, important } of hit.declarations) if (important) merged.set(name, value);
    writeStyle(element, merged);
    changed++;
  }
  return changed;
}

/** Properties renderers read as attributes. The PDF writer reads only these. */
export const PRESENTATION = new Set([
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "opacity",
  "color",
  "display",
  "visibility",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "baseline-shift",
  "letter-spacing",
  "text-decoration",
  "clip-path",
  "clip-rule",
  "mask",
  "filter",
  "stop-color",
  "stop-opacity",
  "marker-start",
  "marker-mid",
  "marker-end",
  "rx",
  "ry",
]);

/** Moves presentation properties from `style` into attributes, which every renderer reads. */
export function presentationAttributes(element: SvgElement): void {
  const declarations = styleDeclarations(element.attrs.get("style"));
  if (!declarations.length) return;
  const kept: [string, string][] = [];
  for (const [name, value] of declarations) {
    if (!PRESENTATION.has(name) || value === "") {
      kept.push([name, value]);
      continue;
    }
    element.attrs.set(name, name === "font-size" || name === "stroke-width" || name === "rx" || name === "ry" ? value.replace(/px$/, "") : value);
  }
  writeStyle(element, kept);
}

/**
 * Applies every `<style>` sheet to the elements it selects, removes the
 * sheets, and moves presentation properties into attributes. SVG with no
 * `<style>` comes back unchanged.
 */
export function inlineStylesheets(svg: string): string {
  if (!/<style\b/i.test(svg)) return svg;
  const { root } = parseSvg(svg);
  const sheets: string[] = [];
  removeElements(root, (element) => {
    if (localName(element.name) !== "style") return false;
    sheets.push(element.children.map((child) => (child.type === "text" ? child.value : "")).join(""));
    return true;
  });
  applyStylesheet(root, parseStylesheet(sheets.join("\n")));
  for (const element of walk(root)) presentationAttributes(element);
  return serializeSvg(root);
}
