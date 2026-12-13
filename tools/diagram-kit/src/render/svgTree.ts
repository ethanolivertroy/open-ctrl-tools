/**
 * A small, faithful SVG reader and writer for normalizing other engines'
 * output. It keeps qualified names and attribute order, reads CDATA as text,
 * and decodes only the predefined and numeric entities: a DOCTYPE, and any
 * entities it declares, is dropped rather than expanded.
 */

export interface SvgElement {
  type: "element";
  /** Qualified name as written, for example `svg`, `path`, or `svg:g`. */
  name: string;
  attrs: Map<string, string>;
  children: SvgNode[];
}

export interface SvgText {
  type: "text";
  value: string;
}

export type SvgNode = SvgElement | SvgText;

export interface ParsedSvg {
  root: SvgElement;
  /** Processing instruction targets that were dropped, for example `plantuml-src`. */
  instructions: string[];
  comments: number;
}

export class SvgParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SvgParseError";
  }
}

/** The name without its namespace prefix. */
export function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon === -1 ? name : name.slice(colon + 1);
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (entity, code: string) => {
    switch (code) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        const point = code.startsWith("#x") ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
        return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
      }
    }
  });
}

const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[\w:.-]/;

export function parseSvg(source: string): ParsedSvg {
  const xml = source;
  const instructions: string[] = [];
  let comments = 0;
  let i = 0;
  const document: SvgElement = { type: "element", name: "#document", attrs: new Map(), children: [] };
  const stack: SvgElement[] = [document];
  const top = (): SvgElement => stack[stack.length - 1]!;
  const text = (value: string): void => {
    if (stack.length === 1) return;
    const children = top().children;
    const last = children[children.length - 1];
    if (last?.type === "text") last.value += value;
    else children.push({ type: "text", value });
  };

  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt === -1) {
      text(decodeEntities(xml.slice(i)));
      break;
    }
    if (lt > i) text(decodeEntities(xml.slice(i, lt)));
    i = lt;
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      comments++;
      i = end === -1 ? xml.length : end + 3;
    } else if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      text(xml.slice(i + 9, end === -1 ? xml.length : end));
      i = end === -1 ? xml.length : end + 3;
    } else if (xml.startsWith("<?", i)) {
      const end = xml.indexOf("?>", i + 2);
      const target = /^<\?([^\s?]+)/.exec(xml.slice(i, i + 64))?.[1] ?? "";
      if (target.toLowerCase() !== "xml") instructions.push(target);
      i = end === -1 ? xml.length : end + 2;
    } else if (xml.startsWith("<!", i)) {
      // DOCTYPE, with an internal subset in brackets when it declares entities.
      let depth = 0;
      let j = i + 2;
      for (; j < xml.length; j++) {
        if (xml[j] === "[") depth++;
        else if (xml[j] === "]") depth--;
        else if (xml[j] === ">" && depth <= 0) break;
      }
      i = j + 1;
    } else if (xml.startsWith("</", i)) {
      const end = xml.indexOf(">", i);
      const name = xml.slice(i + 2, end === -1 ? xml.length : end).trim();
      i = end === -1 ? xml.length : end + 1;
      for (let at = stack.length - 1; at > 0; at--)
        if (stack[at]!.name === name) {
          stack.length = at;
          break;
        }
    } else if (NAME_START.test(xml[i + 1] ?? "")) {
      let j = i + 1;
      while (j < xml.length && NAME_CHAR.test(xml[j]!)) j++;
      const element: SvgElement = { type: "element", name: xml.slice(i + 1, j), attrs: new Map(), children: [] };
      let selfClosing = false;
      for (;;) {
        while (j < xml.length && /\s/.test(xml[j]!)) j++;
        if (j >= xml.length) break;
        if (xml[j] === ">") {
          j++;
          break;
        }
        if (xml.startsWith("/>", j)) {
          selfClosing = true;
          j += 2;
          break;
        }
        const nameStart = j;
        while (j < xml.length && !/[\s=/>]/.test(xml[j]!)) j++;
        const attr = xml.slice(nameStart, j);
        if (!attr) {
          j++;
          continue;
        }
        while (j < xml.length && /\s/.test(xml[j]!)) j++;
        if (xml[j] !== "=") {
          element.attrs.set(attr, "");
          continue;
        }
        j++;
        while (j < xml.length && /\s/.test(xml[j]!)) j++;
        const quote = xml[j];
        let value: string;
        if (quote === '"' || quote === "'") {
          const close = xml.indexOf(quote, j + 1);
          value = xml.slice(j + 1, close === -1 ? xml.length : close);
          j = close === -1 ? xml.length : close + 1;
        } else {
          const valueStart = j;
          while (j < xml.length && !/[\s>]/.test(xml[j]!)) j++;
          value = xml.slice(valueStart, j);
        }
        element.attrs.set(attr, decodeEntities(value));
      }
      i = j;
      if (stack.length === 1 && document.children.some((child) => child.type === "element")) continue;
      top().children.push(element);
      if (!selfClosing) stack.push(element);
    } else {
      text("<");
      i++;
    }
  }

  const root = document.children.find((child): child is SvgElement => child.type === "element");
  if (!root || localName(root.name) !== "svg") throw new SvgParseError("expected an SVG document with an <svg> root");
  return { root, instructions, comments };
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function serializeSvg(node: SvgNode): string {
  if (node.type === "text") return escapeText(node.value);
  let attrs = "";
  for (const [key, value] of node.attrs) attrs += ` ${key}="${escapeAttribute(value)}"`;
  if (node.children.length === 0) return `<${node.name}${attrs}/>`;
  return `<${node.name}${attrs}>${node.children.map(serializeSvg).join("")}</${node.name}>`;
}

/** Every element under `root`, root first, in document order. */
export function* walk(root: SvgElement): Generator<SvgElement> {
  const pending: SvgElement[] = [root];
  while (pending.length) {
    const element = pending.pop()!;
    yield element;
    for (let index = element.children.length - 1; index >= 0; index--) {
      const child = element.children[index]!;
      if (child.type === "element") pending.push(child);
    }
  }
}

/** Child to parent links, for selector matching and inheritance. */
export function parents(root: SvgElement): Map<SvgElement, SvgElement> {
  const map = new Map<SvgElement, SvgElement>();
  for (const element of walk(root))
    for (const child of element.children) if (child.type === "element") map.set(child, element);
  return map;
}

/** Removes every element for which `drop` is true, with its subtree. Returns how many were removed. */
export function removeElements(root: SvgElement, drop: (element: SvgElement) => boolean): number {
  let removed = 0;
  for (const element of walk(root)) {
    const kept = element.children.filter((child) => child.type !== "element" || !drop(child));
    removed += element.children.length - kept.length;
    element.children = kept;
  }
  return removed;
}

export function cloneElement(element: SvgElement): SvgElement {
  return {
    type: "element",
    name: element.name,
    attrs: new Map(element.attrs),
    children: element.children.map((child) =>
      child.type === "text" ? { type: "text", value: child.value } : cloneElement(child),
    ),
  };
}

/** `style` attribute declarations, in order. Splits on `;` outside parentheses and quotes. */
export function styleDeclarations(style: string | undefined): [string, string][] {
  const out: [string, string][] = [];
  if (!style) return out;
  let depth = 0;
  let quote = "";
  let start = 0;
  const push = (part: string): void => {
    const colon = part.indexOf(":");
    if (colon < 0) return;
    const name = part.slice(0, colon).trim().toLowerCase();
    const value = part.slice(colon + 1).trim();
    if (name) out.push([name, value]);
  };
  for (let index = 0; index < style.length; index++) {
    const char = style[index]!;
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === ";" && depth === 0) {
      push(style.slice(start, index));
      start = index + 1;
    }
  }
  push(style.slice(start));
  return out;
}

export function writeStyle(element: SvgElement, declarations: Iterable<[string, string]>): void {
  const text = [...declarations].map(([name, value]) => `${name}:${value}`).join(";");
  if (text) element.attrs.set("style", text);
  else element.attrs.delete("style");
}
