import { DATA_CLASS_COLORS } from "./audit.js";
import { resolveColor } from "./colors.js";
import { slug } from "./eraserDsl.js";
import {
  type Audit,
  type DataClass,
  DATA_CLASSES,
  type Diagram,
  type DiagramElement,
  type GroupElement,
  type RelationshipElement,
  type Role,
  ROLES,
  type ShapeElement,
  type TextSpec,
  parseDiagram,
} from "./schema.js";

/**
 * Converts a Structurizr DSL workspace (C4 model as code) into a diagram-kit
 * document, one view at a time. The parser is local and covers the subset most
 * workspaces use: people, software systems, containers, components, groups,
 * tags, properties, relationships, the four static views, and element and
 * relationship styles. Nothing is fetched: themes and icon URLs are ignored,
 * and `!include` reads only through the resolver the caller passes, which the
 * CLI limits to files beside the workspace. No Java is needed.
 */

export type StructurizrSourceFormat = "dot" | "d2" | "plantuml";
export const STRUCTURIZR_SOURCE_FORMATS: readonly StructurizrSourceFormat[] = ["dot", "d2", "plantuml"];

export const MAX_STRUCTURIZR_BYTES = 2 * 1024 * 1024;
export const MAX_STRUCTURIZR_LINES = 20_000;
export const MAX_STRUCTURIZR_LINE_CHARS = 4_000;
export const MAX_STRUCTURIZR_ELEMENTS = 2_000;
export const MAX_STRUCTURIZR_RELATIONSHIPS = 4_000;
export const MAX_STRUCTURIZR_DEPTH = 32;
export const MAX_STRUCTURIZR_INCLUDE_DEPTH = 8;

export interface StructurizrOptions {
  /** Reads an `!include` or `workspace extends` path. Unset refuses both. */
  include?: (path: string) => string;
}

export interface StructurizrImportOptions extends StructurizrOptions {
  title?: string;
  /** View key, or its 1-based number in `structurizrViews`. Default: the first static view. */
  view?: string;
  /** Leave out the workspace's `styles` so the house look or a brand profile applies. */
  ignoreStyles?: boolean;
}

export interface StructurizrSourceOptions extends StructurizrImportOptions {
  /** Receives each note an import would put in `source.notes`, which DOT, D2, and PlantUML have no place for. */
  onNote?: (note: string) => void;
}

export type StructurizrViewKind = "systemLandscape" | "systemContext" | "container" | "component";

export interface StructurizrViewSummary {
  number: number;
  key: string;
  kind: StructurizrViewKind;
  /** Name of the software system or container the view is scoped to. */
  scope?: string;
  title: string;
}

type ElementKind = "person" | "softwareSystem" | "container" | "component" | "element";

interface ModelElement {
  /** Identifier path, or a generated one when the DSL gave none. */
  path: string;
  kind: ElementKind;
  name: string;
  description?: string;
  technology?: string;
  /** Custom elements' metadata line. */
  metadata?: string;
  tags: string[];
  url?: string;
  properties: Record<string, string>;
  parent?: ModelElement;
  group?: ModelGroup;
  children: ModelElement[];
}

interface ModelGroup {
  key: string;
  name: string;
  parent?: ModelGroup;
  /** The element whose block declares the group. Unset at model level. */
  owner?: ModelElement;
}

interface ModelRelationship {
  identifier?: string;
  source: ModelElement;
  destination: ModelElement;
  description?: string;
  technology?: string;
  tags: string[];
  url?: string;
  properties: Record<string, string>;
}

interface PendingRelationship {
  identifier?: string;
  source: string;
  destination: string;
  scope: ModelElement | undefined;
  line: Line;
  rel: Omit<ModelRelationship, "source" | "destination">;
}

interface ViewDef {
  kind: StructurizrViewKind;
  key: string;
  scopeRef?: string;
  scope?: ModelElement;
  title?: string;
  description?: string;
  includes: string[][];
  excludes: string[][];
  direction?: "down" | "up" | "right" | "left";
  line: Line;
}

interface ElementStyle {
  background?: string;
  color?: string;
  stroke?: string;
  shape?: string;
  border?: "solid" | "dashed" | "dotted";
  strokeWidth?: number;
}

interface RelationshipStyle {
  color?: string;
  lineStyle?: "solid" | "dashed" | "dotted";
  thickness?: number;
}

export interface StructurizrWorkspace {
  name?: string;
  description?: string;
  properties: Record<string, string>;
  elements: ModelElement[];
  relationships: ModelRelationship[];
  views: ViewDef[];
  elementStyles: Map<string, ElementStyle>;
  relationshipStyles: Map<string, RelationshipStyle>;
  impliedRelationships: boolean;
  notes: string[];
}

const KIND_TAG: Record<ElementKind, string> = {
  person: "Person",
  softwareSystem: "Software System",
  container: "Container",
  component: "Component",
  element: "Element",
};

/** Lowercased Structurizr type names, as `element.type==` spells them. */
const TYPE_NAMES: Record<ElementKind, string> = {
  person: "person",
  softwareSystem: "softwaresystem",
  container: "container",
  component: "component",
  element: "custom",
};

const KIND_LABEL: Record<ElementKind, string> = {
  person: "Person",
  softwareSystem: "Software System",
  container: "Container",
  component: "Component",
  element: "Element",
};

const VIEW_LABEL: Record<StructurizrViewKind, string> = {
  systemLandscape: "System Landscape",
  systemContext: "System Context",
  container: "Container",
  component: "Component",
};

const VIEW_KEYWORDS: Record<string, StructurizrViewKind> = {
  systemlandscape: "systemLandscape",
  systemcontext: "systemContext",
  container: "container",
  component: "component",
};

const SKIPPED_VIEWS = new Set(["dynamic", "deployment", "filtered", "custom", "image"]);

const DIRECTIONS: Record<string, ViewDef["direction"]> = {
  tb: "down",
  bt: "up",
  lr: "right",
  rl: "left",
};

/** Tags (lowercase) that carry a diagram-kit GRC role. */
const ROLE_TAGS: Record<string, Role> = {
  external: "external",
  "trust boundary": "trust-boundary",
  "authorization boundary": "authorization-boundary",
  inherited: "inherited",
  "out of scope": "out-of-scope",
  unverified: "unverified",
};

const BOUNDARY_ROLES = new Set<Role>(["trust-boundary", "authorization-boundary"]);

const BANNERS: Record<string, string> = {
  public: "PUBLIC",
  "customer-shareable": "CUSTOMER-SHAREABLE",
  internal: "INTERNAL",
  confidential: "CONFIDENTIAL",
};

type Shape = NonNullable<ShapeElement["shape"]>;

const SHAPES: Record<string, Shape> = {
  box: "rectangle",
  roundedbox: "rounded",
  circle: "oval",
  ellipse: "ellipse",
  hexagon: "hexagon",
  diamond: "diamond",
  cylinder: "cylinder",
  pipe: "cylinder",
  person: "rounded",
  robot: "rounded",
  folder: "document",
  webbrowser: "rectangle",
  window: "rectangle",
  terminal: "rectangle",
  shell: "rectangle",
  mobiledevicelandscape: "rounded",
  mobiledeviceportrait: "rounded",
  component: "rectangle",
};

const SHAPE_ICONS: Record<string, string> = {
  person: "lucide:user",
  robot: "lucide:bot",
  webbrowser: "lucide:globe",
  window: "lucide:app-window",
  terminal: "lucide:terminal",
  shell: "lucide:terminal",
  mobiledevicelandscape: "lucide:smartphone",
  mobiledeviceportrait: "lucide:smartphone",
  folder: "lucide:folder",
};

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

interface Line {
  tokens: string[];
  number: number;
  /** File the line came from, for messages about included files. */
  file?: string;
}

function clip(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 80 ? `${one.slice(0, 77)}...` : one;
}

/**
 * `target` as a path from the workspace's directory. Structurizr resolves an
 * include against the file that contains it, and `from` is that file's own path
 * from the workspace's directory, or undefined for the workspace itself.
 */
function besideFile(from: string | undefined, target: string): string {
  if (!from || /^([\\/]|[a-z]:)/i.test(target)) return target;
  const parts: string[] = [];
  const walk = (segments: string[]): void => {
    for (const part of segments) {
      if (part === "" || part === ".") continue;
      if (part === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
      else parts.push(part);
    }
  };
  walk(from.replace(/\\/g, "/").split("/").slice(0, -1));
  walk(target.replace(/\\/g, "/").split("/"));
  return parts.join("/");
}

function fail(line: Line, message: string): never {
  throw new Error(`${line.file ? `${line.file} ` : ""}line ${line.number}: ${message}`);
}

function assertLimits(code: string, label: string): void {
  if (code.includes("\0")) throw new Error(`${label} contains a NUL byte`);
  if (Buffer.byteLength(code, "utf8") > MAX_STRUCTURIZR_BYTES)
    throw new Error(`${label} is larger than ${MAX_STRUCTURIZR_BYTES / (1024 * 1024)} MiB`);
  const lines = code.split(/\r?\n/);
  if (lines.length > MAX_STRUCTURIZR_LINES)
    throw new Error(`${label} has more than ${MAX_STRUCTURIZR_LINES} lines`);
  for (let i = 0; i < lines.length; i++)
    if (lines[i]!.length > MAX_STRUCTURIZR_LINE_CHARS)
      throw new Error(`${label} line ${i + 1} is longer than ${MAX_STRUCTURIZR_LINE_CHARS} characters`);
}

/**
 * Splits the DSL into token lines. Comments are `//` or `#` lines and `/* *\/`
 * blocks; a trailing `\` joins the next line. Strings are double-quoted with
 * `\"` escapes. `"""` text blocks are read as one string.
 */
function tokenize(code: string, file?: string): Line[] {
  const raw = code.split(/\r?\n/);
  const out: Line[] = [];
  const at = (number: number): Line => ({ tokens: [], number, ...(file ? { file } : {}) });
  let inBlockComment = false;
  let commentStart = 0;
  for (let index = 0; index < raw.length; index++) {
    const number = index + 1;
    let text = raw[index]!;
    if (inBlockComment) {
      const end = text.indexOf("*/");
      if (end < 0) continue;
      text = text.slice(end + 2);
      inBlockComment = false;
    }
    while (/\\\s*$/.test(text) && index + 1 < raw.length) {
      text = text.replace(/\\\s*$/, " ") + raw[++index]!.trim();
    }
    if (text.includes('"""')) {
      const start = text.indexOf('"""');
      let body = text.slice(start + 3);
      let closed = body.indexOf('"""');
      const parts: string[] = [];
      while (closed < 0 && index + 1 < raw.length) {
        parts.push(body);
        body = raw[++index]!;
        closed = body.indexOf('"""');
      }
      if (closed < 0) fail(at(number), "unclosed text block");
      parts.push(body.slice(0, closed));
      const joined = parts.map((part) => part.trim()).filter(Boolean).join(" ");
      text = `${text.slice(0, start)}"${joined.replace(/"/g, '\\"')}"${body.slice(closed + 3)}`;
    }
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#")) continue;
    const tokens: string[] = [];
    let i = 0;
    while (i < text.length) {
      const char = text[i]!;
      if (/\s/.test(char)) {
        i++;
        continue;
      }
      if (char === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        if (end < 0) {
          inBlockComment = true;
          commentStart = number;
          break;
        }
        i = end + 2;
        continue;
      }
      if (char === "/" && text[i + 1] === "/" && (i === 0 || /\s/.test(text[i - 1]!))) break;
      // A lone `#` starts a trailing comment; `#ff0000` and other `#` words stay tokens.
      if (char === "#" && (i + 1 === text.length || /\s/.test(text[i + 1]!))) break;
      if (char === '"') {
        let value = "";
        let j = i + 1;
        for (; j < text.length; j++) {
          if (text[j] === "\\" && j + 1 < text.length && (text[j + 1] === '"' || text[j + 1] === "\\")) {
            value += text[++j];
            continue;
          }
          if (text[j] === '"') break;
          value += text[j];
        }
        if (j >= text.length) fail(at(number), `unclosed string in "${clip(text)}"`);
        tokens.push(`"${value}`);
        i = j + 1;
        continue;
      }
      let j = i;
      while (j < text.length && !/\s/.test(text[j]!) && text[j] !== '"') j++;
      let word = text.slice(i, j);
      if (word.length > 1 && word.endsWith("{")) {
        tokens.push(word.slice(0, -1));
        word = "{";
      }
      tokens.push(word);
      i = j;
    }
    if (tokens.length) out.push({ tokens, number, ...(file ? { file } : {}) });
  }
  if (inBlockComment) fail(at(commentStart), 'unclosed "/*" comment');
  return out;
}

/** A token's text: quoted tokens are stored with a leading `"`. */
function text(token: string | undefined): string | undefined {
  if (token === undefined) return undefined;
  return token.startsWith('"') ? token.slice(1) : token;
}

function isQuoted(token: string | undefined): boolean {
  return token !== undefined && token.startsWith('"');
}

function splitTags(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

type Context =
  | { kind: "root" }
  | { kind: "workspace" }
  | { kind: "model"; element?: ModelElement; group?: ModelGroup }
  | { kind: "relationship"; rel: ModelRelationship | PendingRelationship }
  | { kind: "properties"; target: Record<string, string> }
  | { kind: "views" }
  | { kind: "view"; view: ViewDef }
  | { kind: "styles" }
  | { kind: "elementStyle"; style: ElementStyle }
  | { kind: "relationshipStyle"; style: RelationshipStyle }
  | { kind: "skip" };

class Parser {
  readonly ws: StructurizrWorkspace = {
    properties: {},
    elements: [],
    relationships: [],
    views: [],
    elementStyles: new Map(),
    relationshipStyles: new Map(),
    impliedRelationships: true,
    notes: [],
  };
  private readonly stack: Context[] = [{ kind: "root" }];
  private readonly ids = new Map<string, ModelElement>();
  private readonly pending: PendingRelationship[] = [];
  private readonly constants = new Map<string, string>();
  private readonly viewKeys = new Set<string>();
  private readonly viewCounts = new Map<StructurizrViewKind, number>();
  private hierarchical = false;
  private generated = 0;
  private groupCount = 0;
  private bytes = 0;

  constructor(private readonly options: StructurizrOptions) {}

  note(message: string): void {
    if (!this.ws.notes.includes(message)) this.ws.notes.push(message);
  }

  parse(code: string, file?: string, depth = 0): void {
    this.bytes += Buffer.byteLength(code, "utf8");
    if (this.bytes > MAX_STRUCTURIZR_BYTES)
      throw new Error(`the workspace and its includes are larger than ${MAX_STRUCTURIZR_BYTES / (1024 * 1024)} MiB`);
    assertLimits(code, file ?? "structurizr input");
    for (const line of tokenize(code, file)) this.statement(this.substitute(line), depth);
  }

  finish(): StructurizrWorkspace {
    if (this.stack.length > 1) {
      const open = this.stack[this.stack.length - 1]!;
      throw new Error(`structurizr workspace has an unclosed ${open.kind === "skip" ? "block" : open.kind} block`);
    }
    for (const pending of this.pending) {
      const source = this.resolve(pending.source, pending.scope);
      const destination = this.resolve(pending.destination, pending.scope);
      if (!source) fail(pending.line, `relationship source "${clip(pending.source)}" is not a known element`);
      if (!destination)
        fail(pending.line, `relationship destination "${clip(pending.destination)}" is not a known element`);
      this.ws.relationships.push({
        ...pending.rel,
        ...(pending.identifier ? { identifier: pending.identifier } : {}),
        source,
        destination,
      });
    }
    for (const view of this.ws.views) {
      if (!view.scopeRef) continue;
      const scope = this.resolve(view.scopeRef, undefined);
      if (!scope) fail(view.line, `view ${view.key} is scoped to unknown element "${clip(view.scopeRef)}"`);
      const want = view.kind === "component" ? "container" : "softwareSystem";
      if (scope.kind !== want)
        fail(view.line, `a ${VIEW_LABEL[view.kind]} view needs a ${KIND_LABEL[want]}, not ${scope.name}`);
      view.scope = scope;
    }
    return this.ws;
  }

  private substitute(line: Line): Line {
    if (this.constants.size === 0) return line;
    return {
      ...line,
      tokens: line.tokens.map((token) =>
        token.replace(/\$\{([A-Za-z0-9_-]+)\}/g, (match, name: string) => this.constants.get(name) ?? match),
      ),
    };
  }

  private get top(): Context {
    return this.stack[this.stack.length - 1]!;
  }

  private push(context: Context, line: Line): void {
    if (this.stack.length > MAX_STRUCTURIZR_DEPTH) fail(line, `blocks are nested more than ${MAX_STRUCTURIZR_DEPTH} deep`);
    this.stack.push(context);
  }

  /** Skips a statement, and its block when the line opens one. */
  private skip(line: Line, message?: string): void {
    if (message) this.note(message);
    if (line.tokens[line.tokens.length - 1] === "{") this.push({ kind: "skip" }, line);
  }

  private statement(line: Line, depth: number): void {
    const tokens = line.tokens;
    const first = tokens[0]!;
    const opens = tokens[tokens.length - 1] === "{";
    if (first === "}") {
      if (this.stack.length <= 1) fail(line, '"}" without an open block');
      this.stack.pop();
      if (tokens.length > 1) this.statement({ ...line, tokens: tokens.slice(1) }, depth);
      return;
    }
    const context = this.top;
    if (context.kind === "skip") {
      if (opens) this.push({ kind: "skip" }, line);
      return;
    }
    const keyword = first.toLowerCase();
    if (keyword === "!const" || keyword === "!var") {
      const name = text(tokens[1]);
      const value = text(tokens[2]);
      if (!name || value === undefined) fail(line, `${first} needs a name and a value`);
      this.constants.set(name, value);
      return;
    }
    if (keyword === "!include") {
      this.include(line, text(tokens[1]), depth);
      return;
    }
    if (keyword === "!identifiers") {
      this.hierarchical = text(tokens[1])?.toLowerCase() === "hierarchical";
      return;
    }
    if (keyword === "!impliedrelationships") {
      this.ws.impliedRelationships = text(tokens[1])?.toLowerCase() !== "false";
      return;
    }
    if (keyword === "!docs" || keyword === "!adrs") {
      this.note("!docs and !adrs are not read; documentation is not part of a diagram");
      return;
    }
    if (keyword === "!script" || keyword === "!plugin") {
      this.skip(line, `${first} blocks are not run; diagram-kit does not execute workspace code`);
      return;
    }
    switch (context.kind) {
      case "root":
        return this.rootStatement(line, depth);
      case "workspace":
        return this.workspaceStatement(line);
      case "model":
        return this.modelStatement(line, context);
      case "relationship":
        return this.relationshipStatement(line, context.rel);
      case "properties":
        return this.propertyStatement(line, context.target);
      case "views":
        return this.viewsStatement(line);
      case "view":
        return this.viewStatement(line, context.view);
      case "styles":
        return this.stylesStatement(line);
      case "elementStyle":
        return this.elementStyleStatement(line, context.style);
      case "relationshipStyle":
        return this.relationshipStyleStatement(line, context.style);
      default: {
        const exhaustive: never = context;
        throw new Error(`unknown context ${String(exhaustive)}`);
      }
    }
  }

  private include(line: Line, target: string | undefined, depth: number): void {
    if (!target) fail(line, "!include needs a file path");
    if (/^[a-z][a-z0-9+.-]*:/i.test(target))
      fail(line, `!include ${clip(target)} is a URL; diagram-kit reads local files only, so save it beside the workspace`);
    if (!this.options.include) fail(line, `!include ${clip(target)} needs a file reader; import the workspace from a file`);
    if (depth >= MAX_STRUCTURIZR_INCLUDE_DEPTH)
      fail(line, `includes are nested more than ${MAX_STRUCTURIZR_INCLUDE_DEPTH} deep`);
    if (/\.json$/i.test(target)) fail(line, `!include ${clip(target)} is JSON; diagram-kit reads DSL includes only`);
    const path = besideFile(line.file, target);
    this.parse(this.options.include(path), path, depth + 1);
  }

  private rootStatement(line: Line, depth: number): void {
    const tokens = line.tokens;
    const keyword = tokens[0]!.toLowerCase();
    if (keyword === "workspace") {
      let args = tokens.slice(1, tokens[tokens.length - 1] === "{" ? -1 : undefined);
      if (args[0]?.toLowerCase() === "extends") {
        const base = text(args[1]);
        if (!base) fail(line, "workspace extends needs a file");
        if (/^[a-z][a-z0-9+.-]*:/i.test(base))
          fail(line, `workspace extends ${clip(base)} is a URL; diagram-kit reads local files only`);
        if (/\.json$/i.test(base)) fail(line, `workspace extends ${clip(base)} is JSON; diagram-kit extends DSL only`);
        this.include(line, base, depth);
        args = args.slice(2);
      }
      if (args[0] !== undefined) this.ws.name = text(args[0]);
      if (args[1] !== undefined) this.ws.description = text(args[1]);
      if (tokens[tokens.length - 1] !== "{") fail(line, "workspace needs a { block");
      this.push({ kind: "workspace" }, line);
      return;
    }
    // A bare `model { }` file, as an include usually is.
    this.workspaceStatement(line);
  }

  private workspaceStatement(line: Line): void {
    const tokens = line.tokens;
    const keyword = tokens[0]!.toLowerCase();
    const opens = tokens[tokens.length - 1] === "{";
    switch (keyword) {
      case "name":
        this.ws.name = text(tokens[1]);
        return;
      case "description":
        this.ws.description = text(tokens[1]);
        return;
      case "properties":
        if (opens) this.push({ kind: "properties", target: this.ws.properties }, line);
        return;
      case "model":
        if (!opens) fail(line, "model needs a { block");
        this.push({ kind: "model" }, line);
        return;
      case "views":
        if (!opens) fail(line, "views needs a { block");
        this.push({ kind: "views" }, line);
        return;
      case "configuration":
        this.skip(line);
        return;
      default:
        // An included fragment can hold model statements directly.
        if (this.top.kind === "root") return this.modelStatement(line, {});
        this.skip(line, `workspace statement "${clip(tokens[0]!)}" is not supported and was skipped`);
    }
  }

  private modelStatement(line: Line, context: { element?: ModelElement; group?: ModelGroup }): void {
    let tokens = line.tokens;
    const opens = tokens[tokens.length - 1] === "{";
    if (opens) tokens = tokens.slice(0, -1);
    const keyword = tokens[0]!.toLowerCase();
    const element = context.element;

    if (element) {
      switch (keyword) {
        case "description":
          element.description = text(tokens[1]);
          return;
        case "technology":
          element.technology = text(tokens[1]);
          return;
        case "tags":
        case "tag":
          for (const token of tokens.slice(1)) for (const tag of splitTags(text(token))) addTag(element.tags, tag);
          return;
        case "url":
          element.url = text(tokens[1]);
          return;
        case "properties":
          if (opens) this.push({ kind: "properties", target: element.properties }, line);
          return;
        case "perspectives":
        case "healthcheck":
        case "instances":
          this.skip(line);
          return;
      }
    }
    if (keyword === "group" || keyword === "enterprise") {
      const name = text(tokens[1]);
      if (!name) fail(line, `${tokens[0]} needs a name`);
      if (!opens) fail(line, `${tokens[0]} needs a { block`);
      const group: ModelGroup = {
        key: `group-${++this.groupCount}`,
        name,
        ...(context.group ? { parent: context.group } : {}),
        ...(element ? { owner: element } : {}),
      };
      this.push({ kind: "model", ...(element ? { element } : {}), group }, line);
      return;
    }
    if (keyword === "!element" || keyword === "!ref" || keyword === "!extend") {
      const ref = text(tokens[1]);
      const target = ref ? this.resolve(ref, element) : undefined;
      if (!target) fail(line, `${tokens[0]} names unknown element "${clip(ref ?? "")}"`);
      if (opens) this.push({ kind: "model", element: target }, line);
      return;
    }
    if (keyword === "!relationship" || keyword === "!elements" || keyword === "!relationships") {
      this.skip(line, `${tokens[0]} edits are not supported and were skipped`);
      return;
    }
    if (
      keyword === "deploymentenvironment" ||
      keyword === "deploymentnode" ||
      keyword === "infrastructurenode" ||
      keyword === "softwaresysteminstance" ||
      keyword === "containerinstance" ||
      keyword === "archetypes"
    ) {
      this.skip(line, `${keyword === "archetypes" ? "archetypes" : "deployment"} blocks are not imported; diagram-kit draws the static C4 views`);
      return;
    }
    if (keyword === "properties" || keyword === "perspectives") {
      this.skip(line);
      return;
    }

    let identifier: string | undefined;
    let rest = tokens;
    if (tokens.length >= 3 && tokens[1] === "=" && !isQuoted(tokens[0])) {
      identifier = tokens[0];
      rest = tokens.slice(2);
    }
    const arrow = rest.findIndex((token) => token === "->" || token === "-/>");
    if (arrow >= 0) {
      if (rest[arrow] === "-/>") {
        this.skip(line, "-/> (remove an implied relationship) is not supported; the relationship was skipped");
        return;
      }
      return this.relationship(line, identifier, rest, arrow, element, opens);
    }
    const kind = elementKind(rest[0]!);
    if (!kind) {
      this.skip(line, `model statement "${clip(rest.join(" "))}" is not supported and was skipped`);
      return;
    }
    this.declare(line, identifier, kind, rest.slice(1), context, opens);
  }

  private declare(
    line: Line,
    identifier: string | undefined,
    kind: ElementKind,
    args: string[],
    context: { element?: ModelElement; group?: ModelGroup },
    opens: boolean,
  ): void {
    const parent = context.element;
    const allowed: Record<ElementKind, ElementKind[]> = {
      person: [],
      softwareSystem: ["container"],
      container: ["component"],
      component: [],
      element: ["element"],
    };
    if (parent && !allowed[parent.kind].includes(kind))
      fail(line, `a ${KIND_LABEL[kind]} cannot sit inside ${KIND_LABEL[parent.kind]} "${parent.name}"`);
    if (!parent && (kind === "container" || kind === "component"))
      fail(line, `a ${KIND_LABEL[kind]} must be declared inside its ${kind === "container" ? "software system" : "container"}`);
    if (this.ws.elements.length >= MAX_STRUCTURIZR_ELEMENTS)
      throw new Error(`structurizr model has more than ${MAX_STRUCTURIZR_ELEMENTS} elements`);
    const name = text(args[0]);
    if (!name) fail(line, `${KIND_LABEL[kind]} needs a name`);
    const element: ModelElement = {
      path: "",
      kind,
      name,
      tags: ["Element"],
      properties: {},
      children: [],
      ...(parent ? { parent } : {}),
      ...(context.group ? { group: context.group } : {}),
    };
    if (kind !== "element") element.tags.push(KIND_TAG[kind]);
    const fields = args.slice(1).map(text);
    if (kind === "container" || kind === "component") {
      if (fields[0]) element.description = fields[0];
      if (fields[1]) element.technology = fields[1];
      for (const tag of splitTags(fields[2])) addTag(element.tags, tag);
    } else if (kind === "element") {
      if (fields[0]) element.metadata = fields[0];
      if (fields[1]) element.description = fields[1];
      for (const tag of splitTags(fields[2])) addTag(element.tags, tag);
    } else {
      if (fields[0]) element.description = fields[0];
      for (const tag of splitTags(fields[1])) addTag(element.tags, tag);
    }
    const local = identifier ?? `_${++this.generated}`;
    element.path = parent && (this.hierarchical || !identifier) ? `${parent.path}.${local}` : local;
    if (identifier) {
      const key = (this.hierarchical && parent ? `${parent.path}.${identifier}` : identifier).toLowerCase();
      if (this.ids.has(key)) fail(line, `identifier "${identifier}" is already used`);
      this.ids.set(key, element);
    }
    this.ws.elements.push(element);
    parent?.children.push(element);
    if (opens) this.push({ kind: "model", element }, line);
  }

  private relationship(
    line: Line,
    identifier: string | undefined,
    tokens: string[],
    arrow: number,
    element: ModelElement | undefined,
    opens: boolean,
  ): void {
    if (this.pending.length >= MAX_STRUCTURIZR_RELATIONSHIPS)
      throw new Error(`structurizr model has more than ${MAX_STRUCTURIZR_RELATIONSHIPS} relationships`);
    if (arrow > 1) fail(line, `"${clip(tokens.join(" "))}" is not a relationship`);
    if (arrow === 0 && !element) fail(line, `"${clip(tokens.join(" "))}" has no source outside an element block`);
    const source = arrow === 0 ? "this" : text(tokens[0]);
    const destination = text(tokens[arrow + 1]);
    if (!source || !destination) fail(line, `"${clip(tokens.join(" "))}" is missing an element`);
    // `this` is the enclosing element. `\0` marks a path that needs no lookup.
    const ref = (value: string): string => (value.toLowerCase() === "this" && element ? `\0${element.path}` : value);
    const fields = tokens.slice(arrow + 2).map(text);
    const pending: PendingRelationship = {
      source: ref(source),
      destination: ref(destination),
      scope: element,
      line,
      rel: {
        tags: ["Relationship"],
        properties: {},
        ...(fields[0] ? { description: fields[0] } : {}),
        ...(fields[1] ? { technology: fields[1] } : {}),
      },
      ...(identifier ? { identifier } : {}),
    };
    for (const tag of splitTags(fields[2])) addTag(pending.rel.tags, tag);
    this.pending.push(pending);
    if (opens) this.push({ kind: "relationship", rel: pending }, line);
  }

  private relationshipStatement(line: Line, rel: ModelRelationship | PendingRelationship): void {
    const tokens = line.tokens;
    const target = "rel" in rel ? rel.rel : rel;
    const keyword = tokens[0]!.toLowerCase();
    switch (keyword) {
      case "description":
        target.description = text(tokens[1]);
        return;
      case "technology":
        target.technology = text(tokens[1]);
        return;
      case "tags":
      case "tag":
        for (const token of tokens.slice(1)) for (const tag of splitTags(text(token))) addTag(target.tags, tag);
        return;
      case "url":
        target.url = text(tokens[1]);
        return;
      case "properties":
        if (tokens[tokens.length - 1] === "{") this.push({ kind: "properties", target: target.properties }, line);
        return;
      default:
        this.skip(line);
    }
  }

  private propertyStatement(line: Line, target: Record<string, string>): void {
    const key = text(line.tokens[0]);
    const value = text(line.tokens[1]);
    if (key && value !== undefined) target[key] = value;
    if (line.tokens[line.tokens.length - 1] === "{") this.push({ kind: "skip" }, line);
  }

  private viewsStatement(line: Line): void {
    let tokens = line.tokens;
    const opens = tokens[tokens.length - 1] === "{";
    if (opens) tokens = tokens.slice(0, -1);
    const keyword = tokens[0]!.toLowerCase();
    const kind = VIEW_KEYWORDS[keyword];
    if (kind) {
      const scoped = kind !== "systemLandscape";
      const scopeRef = scoped ? text(tokens[1]) : undefined;
      if (scoped && !scopeRef) fail(line, `${tokens[0]} needs the element it is scoped to`);
      const args = tokens.slice(scoped ? 2 : 1).map(text);
      const count = (this.viewCounts.get(kind) ?? 0) + 1;
      this.viewCounts.set(kind, count);
      const generatedKey = `${VIEW_LABEL[kind].replace(/\s+/g, "")}-${String(count).padStart(3, "0")}`;
      const key = args[0] ?? generatedKey;
      if (this.viewKeys.has(key.toLowerCase())) fail(line, `view key "${key}" is already used`);
      this.viewKeys.add(key.toLowerCase());
      const view: ViewDef = {
        kind,
        key,
        includes: [],
        excludes: [],
        line,
        ...(scopeRef ? { scopeRef } : {}),
        ...(args[1] ? { description: args[1] } : {}),
      };
      this.ws.views.push(view);
      if (opens) this.push({ kind: "view", view }, line);
      return;
    }
    if (SKIPPED_VIEWS.has(keyword)) {
      this.skip(line, `${keyword} views are not imported; diagram-kit imports landscape, context, container, and component views`);
      return;
    }
    if (keyword === "styles" || keyword === "light") {
      if (opens) this.push({ kind: "styles" }, line);
      return;
    }
    if (keyword === "theme" || keyword === "themes") {
      // `default` names Structurizr's built-in look, which needs no fetch.
      if (tokens.slice(1).every((token) => text(token)?.toLowerCase() === "default")) return;
      this.note("themes are not loaded (they are fetched over the network); add the colors to a styles block instead");
      return;
    }
    if (keyword === "dark" || keyword === "branding" || keyword === "terminology" || keyword === "properties") {
      this.skip(line);
      return;
    }
    this.skip(line, `views statement "${clip(tokens[0]!)}" is not supported and was skipped`);
  }

  private viewStatement(line: Line, view: ViewDef): void {
    const tokens = line.tokens;
    const keyword = tokens[0]!.toLowerCase();
    switch (keyword) {
      case "include":
        view.includes.push(tokens.slice(1).map((token) => text(token)!));
        return;
      case "exclude":
        view.excludes.push(tokens.slice(1).map((token) => text(token)!));
        return;
      case "autolayout": {
        const direction = DIRECTIONS[text(tokens[1])?.toLowerCase() ?? "tb"];
        view.direction = direction ?? "down";
        return;
      }
      case "title":
        view.title = text(tokens[1]);
        return;
      case "description":
        view.description = text(tokens[1]);
        return;
      case "default":
        return;
      default:
        this.skip(line);
    }
  }

  private stylesStatement(line: Line): void {
    const tokens = line.tokens;
    const keyword = tokens[0]!.toLowerCase();
    const tag = text(tokens[1]);
    if ((keyword === "element" || keyword === "relationship") && tag) {
      if (tokens[tokens.length - 1] !== "{") fail(line, `${tokens[0]} style needs a { block`);
      if (keyword === "element") {
        const style = this.ws.elementStyles.get(tag) ?? {};
        this.ws.elementStyles.set(tag, style);
        this.push({ kind: "elementStyle", style }, line);
      } else {
        const style = this.ws.relationshipStyles.get(tag) ?? {};
        this.ws.relationshipStyles.set(tag, style);
        this.push({ kind: "relationshipStyle", style }, line);
      }
      return;
    }
    this.skip(line);
  }

  private elementStyleStatement(line: Line, style: ElementStyle): void {
    const keyword = line.tokens[0]!.toLowerCase();
    const value = text(line.tokens[1]);
    switch (keyword) {
      case "background": {
        const color = resolveColor(value);
        if (color) style.background = color;
        return;
      }
      case "color":
      case "colour": {
        const color = resolveColor(value);
        if (color) style.color = color;
        return;
      }
      case "stroke": {
        const color = resolveColor(value);
        if (color) style.stroke = color;
        return;
      }
      case "shape":
        if (value) style.shape = value.toLowerCase();
        return;
      case "border": {
        const border = value?.toLowerCase();
        if (border === "solid" || border === "dashed" || border === "dotted") style.border = border;
        return;
      }
      case "strokewidth": {
        const width = Number(value);
        if (Number.isFinite(width) && width > 0 && width <= 10) style.strokeWidth = width;
        return;
      }
      case "icon":
        this.note("element icons are not loaded; diagram-kit does not fetch images named by a workspace");
        return;
      default:
        this.skip(line);
    }
  }

  private relationshipStyleStatement(line: Line, style: RelationshipStyle): void {
    const keyword = line.tokens[0]!.toLowerCase();
    const value = text(line.tokens[1])?.toLowerCase();
    switch (keyword) {
      case "color":
      case "colour": {
        const color = resolveColor(text(line.tokens[1]));
        if (color) style.color = color;
        return;
      }
      case "dashed":
        style.lineStyle = value === "false" ? "solid" : "dashed";
        return;
      case "style":
        if (value === "solid" || value === "dashed" || value === "dotted") style.lineStyle = value;
        return;
      case "thickness": {
        const width = Number(value);
        if (Number.isFinite(width) && width > 0 && width <= 10) style.thickness = width;
        return;
      }
      default:
        this.skip(line);
    }
  }

  /** Finds an element by identifier, also relative to the enclosing element under hierarchical identifiers. */
  private resolve(ref: string, scope: ModelElement | undefined): ModelElement | undefined {
    if (ref.startsWith("\0")) return this.ws.elements.find((element) => element.path === ref.slice(1));
    const key = ref.toLowerCase();
    if (key === "this") return scope;
    const direct = this.ids.get(key);
    if (direct) return direct;
    for (let at = scope; at; at = at.parent) {
      const nested = this.ids.get(`${at.path.toLowerCase()}.${key}`);
      if (nested) return nested;
      const sibling = at.parent ? this.ids.get(`${at.parent.path.toLowerCase()}.${key}`) : undefined;
      if (sibling) return sibling;
    }
    return undefined;
  }
}

function addTag(tags: string[], tag: string): void {
  if (!tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
}

function elementKind(word: string): ElementKind | undefined {
  switch (word.toLowerCase()) {
    case "person":
      return "person";
    case "softwaresystem":
      return "softwareSystem";
    case "container":
      return "container";
    case "component":
      return "component";
    case "element":
      return "element";
    default:
      return undefined;
  }
}

export function parseStructurizr(code: string, options: StructurizrOptions = {}): StructurizrWorkspace {
  const parser = new Parser(options);
  parser.parse(code);
  return parser.finish();
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

interface ResolvedEdge {
  from: ModelElement;
  to: ModelElement;
  rel: ModelRelationship;
  implied: boolean;
}

interface ResolvedView {
  def: ViewDef;
  title: string;
  boxes: ModelElement[];
  boundaries: ModelElement[];
  groups: ModelGroup[];
  edges: ResolvedEdge[];
}

function viewTitle(view: ViewDef, ws: StructurizrWorkspace): string {
  if (view.title) return view.title;
  if (view.scope) return `${VIEW_LABEL[view.kind]}: ${view.scope.name}`;
  return ws.name ? `${VIEW_LABEL[view.kind]}: ${ws.name}` : VIEW_LABEL[view.kind];
}

function staticViews(ws: StructurizrWorkspace): ViewDef[] {
  if (ws.views.length > 0) return ws.views;
  return [
    {
      kind: "systemLandscape",
      key: "SystemLandscape",
      includes: [["*"]],
      excludes: [],
      line: { tokens: [], number: 0 },
    },
  ];
}

export function structurizrViews(ws: StructurizrWorkspace): StructurizrViewSummary[] {
  return staticViews(ws).map((view, index) => ({
    number: index + 1,
    key: view.key,
    kind: view.kind,
    ...(view.scope ? { scope: view.scope.name } : {}),
    title: viewTitle(view, ws),
  }));
}

function pickView(ws: StructurizrWorkspace, wanted: string | undefined): ViewDef {
  const views = staticViews(ws);
  if (wanted === undefined) return views[0]!;
  const byKey = views.find((view) => view.key.toLowerCase() === wanted.toLowerCase());
  if (byKey) return byKey;
  if (/^\d+$/.test(wanted)) {
    const view = views[Number(wanted) - 1];
    if (view) return view;
  }
  const keys = views.map((view) => view.key).join(", ");
  throw new Error(`no view "${wanted}"; the workspace has ${keys}`);
}

function isAncestor(ancestor: ModelElement, element: ModelElement): boolean {
  for (let at = element.parent; at; at = at.parent) if (at === ancestor) return true;
  return false;
}

/** Nearest element on the view that stands for `element`: itself or an ancestor. */
function project(element: ModelElement, visible: Set<ModelElement>): ModelElement | undefined {
  for (let at: ModelElement | undefined = element; at; at = at.parent) if (visible.has(at)) return at;
  return undefined;
}

function hasTag(element: { tags: string[] }, tag: string): boolean {
  const lower = tag.toLowerCase();
  return element.tags.some((existing) => existing.toLowerCase() === lower);
}

function resolveView(ws: StructurizrWorkspace, def: ViewDef, note: (text: string) => void): ResolvedView {
  const topLevel = ws.elements.filter((element) => !element.parent);
  const scope = def.scope;
  let core: ModelElement[];
  let pool: ModelElement[];
  let boundaries: ModelElement[] = [];
  let levels: Set<ElementKind>;
  switch (def.kind) {
    case "systemLandscape":
      core = topLevel;
      pool = [];
      levels = new Set(["person", "softwareSystem", "element"]);
      break;
    case "systemContext":
      core = [scope!];
      pool = topLevel.filter((element) => element !== scope);
      levels = new Set(["person", "softwareSystem", "element"]);
      break;
    case "container":
      core = scope!.children;
      pool = topLevel.filter((element) => element !== scope);
      boundaries = [scope!];
      levels = new Set(["person", "softwareSystem", "element", "container"]);
      break;
    case "component": {
      const system = scope!.parent!;
      core = scope!.children;
      pool = [...system.children.filter((element) => element !== scope), ...topLevel.filter((element) => element !== system)];
      boundaries = [scope!];
      levels = new Set(["person", "softwareSystem", "element", "container", "component"]);
      break;
    }
    default: {
      const exhaustive: never = def.kind;
      throw new Error(`unknown view kind ${String(exhaustive)}`);
    }
  }
  const candidates = ws.elements.filter(
    (element) => levels.has(element.kind) && !boundaries.includes(element) && !boundaries.some((b) => isAncestor(element, b)),
  );

  const neighbours = (of: Set<ModelElement>, among: ModelElement[]): ModelElement[] => {
    const allowed = new Set([...of, ...among]);
    const found: ModelElement[] = [];
    for (const rel of ws.relationships) {
      const source = project(rel.source, allowed);
      const destination = project(rel.destination, allowed);
      if (!source || !destination || source === destination) continue;
      if (of.has(source) && !of.has(destination) && !found.includes(destination)) found.push(destination);
      if (of.has(destination) && !of.has(source) && !found.includes(source)) found.push(source);
    }
    return found;
  };

  const find = (ref: string): ModelElement | undefined =>
    findElement(ws, ref, scope, (matches) =>
      note(
        `view ${def.key} refers to "${clip(ref)}", which could be ${matches.map((element) => element.path).join(" or ")}; use the full identifier`,
      ),
    );

  const matchExpression = (expression: string): ModelElement[] | undefined => {
    const tagMatch = /^element\.tag(==|!=)(.+)$/i.exec(expression);
    if (tagMatch) {
      const tags = tagMatch[2]!.split(",").map((tag) => tag.trim());
      const want = tagMatch[1] === "==";
      return candidates.filter((element) => tags.some((tag) => hasTag(element, tag)) === want);
    }
    const typeMatch = /^element\.type==(.+)$/i.exec(expression);
    if (typeMatch) {
      const types = typeMatch[1]!.split(",").map((type) => type.trim().toLowerCase());
      return candidates.filter((element) => types.includes(TYPE_NAMES[element.kind]));
    }
    const parentMatch = /^element\.parent==(.+)$/i.exec(expression);
    if (parentMatch) {
      const parent = find(parentMatch[1]!);
      return parent ? candidates.filter((element) => element.parent === parent) : [];
    }
    return undefined;
  };

  const visible = new Set<ModelElement>();
  const add = (element: ModelElement): void => {
    if (boundaries.includes(element)) return;
    visible.add(element);
  };
  const includes = def.includes.length > 0 ? def.includes : [["*"]];
  for (const statement of includes) {
    for (let i = 0; i < statement.length; i++) {
      const token = statement[i]!;
      if (token === "*") {
        for (const element of core) add(element);
        for (const element of neighbours(new Set(core), pool)) add(element);
        continue;
      }
      if (statement[i + 1] === "->" && statement[i + 2] !== undefined) {
        note("relationship includes are not needed; relationships between included elements are drawn");
        i += 2;
        continue;
      }
      const expression = matchExpression(token);
      if (expression) {
        for (const element of expression) add(element);
        continue;
      }
      if (/^relationship[.=]/i.test(token)) {
        note("relationship includes are not needed; relationships between included elements are drawn");
        continue;
      }
      const around = /^(->)?(.+?)(->)?$/.exec(token)!;
      const target = find(around[2]!);
      if (!target) {
        note(`view ${def.key} includes "${clip(token)}", which is not an element in the model; it was skipped`);
        continue;
      }
      add(target);
      if (around[1] || around[3]) {
        const allowed = new Set([...candidates, target]);
        for (const rel of ws.relationships) {
          const source = project(rel.source, allowed);
          const destination = project(rel.destination, allowed);
          if (!source || !destination || source === destination) continue;
          if (around[1] && destination === target) add(source);
          if (around[3] && source === target) add(destination);
        }
      }
    }
  }

  const excludedPairs: [ModelElement, ModelElement][] = [];
  const excludedRelTags: string[] = [];
  for (const statement of def.excludes) {
    for (let i = 0; i < statement.length; i++) {
      const token = statement[i]!;
      if (statement[i + 1] === "->" && statement[i + 2] !== undefined) {
        const toToken = statement[i + 2]!;
        i += 2;
        const from = token === "*" ? [...visible] : [find(token)];
        const to = toToken === "*" ? [...visible] : [find(toToken)];
        if (from.includes(undefined) || to.includes(undefined)) {
          note(`view ${def.key} excludes "${clip(`${token} -> ${toToken}`)}", which names no single element; it was ignored`);
          continue;
        }
        for (const source of from as ModelElement[])
          for (const destination of to as ModelElement[]) excludedPairs.push([source, destination]);
        continue;
      }
      const relTag = /^relationship\.tag==(.+)$/i.exec(token);
      if (relTag) {
        excludedRelTags.push(...relTag[1]!.split(",").map((tag) => tag.trim()));
        continue;
      }
      const quoted = /^(.+?)\s*->\s*(.+)$/.exec(token);
      if (quoted) {
        const from = find(quoted[1]!);
        const to = find(quoted[2]!);
        if (from && to) excludedPairs.push([from, to]);
        continue;
      }
      const expression = matchExpression(token);
      if (expression) {
        for (const element of expression) visible.delete(element);
        continue;
      }
      const target = find(token);
      if (target) visible.delete(target);
      else note(`view ${def.key} excludes "${clip(token)}", which the import does not understand; it was ignored`);
    }
  }

  const boxes = ws.elements.filter((element) => visible.has(element));
  const byPair = new Map<string, ResolvedEdge[]>();
  const pairKey = (a: ModelElement, b: ModelElement): string => `${a.path}\0${b.path}`;
  for (const rel of ws.relationships) {
    if (excludedRelTags.some((tag) => hasTag(rel, tag))) continue;
    const from = project(rel.source, visible);
    const to = project(rel.destination, visible);
    if (!from || !to || from === to || isAncestor(from, to) || isAncestor(to, from)) continue;
    const implied = from !== rel.source || to !== rel.destination;
    if (implied && !ws.impliedRelationships) continue;
    if (excludedPairs.some(([a, b]) => (a === rel.source || a === from) && (b === rel.destination || b === to))) continue;
    const key = pairKey(from, to);
    const list = byPair.get(key) ?? [];
    list.push({ from, to, rel, implied });
    byPair.set(key, list);
  }
  const edges: ResolvedEdge[] = [];
  for (const list of byPair.values()) {
    const explicit = list.filter((edge) => !edge.implied);
    if (explicit.length > 0) edges.push(...explicit);
    else {
      // Structurizr keeps one implied relationship per pair, with the first description.
      edges.push(list[0]!);
    }
  }

  const groups: ModelGroup[] = [];
  const addGroup = (group: ModelGroup | undefined): void => {
    for (let at = group; at; at = at.parent) if (!groups.includes(at)) groups.push(at);
  };
  for (const box of boxes) addGroup(box.group);
  groups.sort((a, b) => depthOf(a) - depthOf(b));

  return { def, title: viewTitle(def, ws), boxes, boundaries, groups, edges };
}

function depthOf(group: ModelGroup): number {
  let depth = 0;
  for (let at = group.parent; at; at = at.parent) depth++;
  return depth;
}

/**
 * Resolves a view reference. A short name that several hierarchical paths end with
 * means the one nearest the view's scope; past that it is ambiguous.
 */
function findElement(
  ws: StructurizrWorkspace,
  ref: string,
  scope: ModelElement | undefined,
  ambiguous: (matches: ModelElement[]) => void,
): ModelElement | undefined {
  const key = ref.toLowerCase();
  const exact = ws.elements.find((element) => element.path.toLowerCase() === key);
  if (exact) return exact;
  const matches = ws.elements.filter((element) => element.path.toLowerCase().endsWith(`.${key}`));
  if (matches.length <= 1) return matches[0];
  for (let at = scope; at; at = at.parent) {
    const inside = matches.filter((element) => element === at || isAncestor(at!, element));
    if (inside.length === 1) return inside[0];
    if (inside.length > 1) break;
  }
  ambiguous(matches);
  return undefined;
}

/* ------------------------------------------------------------------ */
/* diagram-kit JSON                                                    */
/* ------------------------------------------------------------------ */

function elementStyle(ws: StructurizrWorkspace, tags: string[], ignore: boolean): ElementStyle {
  const merged: ElementStyle = {};
  if (ignore) return merged;
  for (const tag of tags) {
    const style = [...ws.elementStyles.entries()].find(([name]) => name.toLowerCase() === tag.toLowerCase())?.[1];
    if (style) Object.assign(merged, style);
  }
  return merged;
}

function relationshipStyle(ws: StructurizrWorkspace, tags: string[], ignore: boolean): RelationshipStyle {
  const merged: RelationshipStyle = {};
  if (ignore) return merged;
  for (const tag of tags) {
    const style = [...ws.relationshipStyles.entries()].find(([name]) => name.toLowerCase() === tag.toLowerCase())?.[1];
    if (style) Object.assign(merged, style);
  }
  return merged;
}

function property(properties: Record<string, string>, ...names: string[]): string | undefined {
  for (const [key, value] of Object.entries(properties))
    if (names.some((name) => name.toLowerCase() === key.toLowerCase())) return value;
  return undefined;
}

function roleOf(item: { tags: string[]; properties: Record<string, string> }): Role | undefined {
  const explicit = property(item.properties, "role", "diagram-kit.role");
  if (explicit && (ROLES as readonly string[]).includes(explicit)) return explicit as Role;
  for (const tag of item.tags) {
    const role = ROLE_TAGS[tag.toLowerCase()];
    if (role) return role;
  }
  return undefined;
}

function groupRole(name: string): Role | undefined {
  if (/\bauthori[sz]ation boundary\b/i.test(name)) return "authorization-boundary";
  if (/\btrust boundary\b/i.test(name)) return "trust-boundary";
  return undefined;
}

function safeLink(url: string | undefined): string | undefined {
  const trimmed = url?.trim();
  return trimmed && /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : undefined;
}

function metaLine(element: ModelElement): string {
  if (element.kind === "element") return element.metadata ? `[${element.metadata}]` : "";
  if ((element.kind === "container" || element.kind === "component") && element.technology)
    return `[${KIND_LABEL[element.kind]}: ${element.technology}]`;
  return `[${KIND_LABEL[element.kind]}]`;
}

function isDatabase(element: ModelElement): boolean {
  return element.tags.some((tag) => /^(database|datastore|data store|db)$/i.test(tag));
}

interface IdTable {
  element: Map<ModelElement, string>;
  group: Map<ModelGroup, string>;
}

const BANNER_ID = "classification";

function buildIds(ws: StructurizrWorkspace): IdTable {
  const used = new Set<string>([BANNER_ID]);
  const unique = (base: string): string => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  const element = new Map<ModelElement, string>();
  for (const item of ws.elements) {
    const named = item.path.split(".").every((part) => !part.startsWith("_"));
    element.set(item, unique(slug(named ? item.path.replace(/\./g, "-") : item.name).slice(0, 60)));
  }
  const group = new Map<ModelGroup, string>();
  const groups = new Set<ModelGroup>();
  for (const item of ws.elements) for (let at = item.group; at; at = at.parent) groups.add(at);
  for (const item of groups) group.set(item, unique(`group-${slug(item.name)}`.slice(0, 60)));
  return { element, group };
}

function audit(ws: StructurizrWorkspace, note: (text: string) => void): { audit: Audit; banner?: string } {
  const props = ws.properties;
  const result: Audit = {};
  const classification = property(props, "classification", "audit.classification")?.toLowerCase();
  if (classification) {
    if (classification in BANNERS) result.classification = classification as Audit["classification"];
    else note(`workspace classification "${classification}" is not public, customer-shareable, internal, or confidential; it was dropped`);
  }
  const type = property(props, "audit.type", "diagramType");
  const types = ["data-flow", "threat-model", "boundary", "network", "process", "attack-tree"];
  if (type && types.includes(type)) result.type = type as Audit["type"];
  const owner = property(props, "owner", "audit.owner");
  if (owner) result.owner = owner;
  const sources = property(props, "sources", "audit.sources");
  if (sources) result.sources = sources.split(/\s*[,;]\s*/).filter(Boolean);
  const verified = property(props, "lastVerified", "audit.lastVerified");
  if (verified && /^\d{4}-\d{2}-\d{2}$/.test(verified)) result.lastVerified = verified;
  const expires = property(props, "expires", "audit.expires");
  if (expires && /^\d{4}-\d{2}-\d{2}$/.test(expires)) result.expires = expires;
  // Approval is a person's call, so an import always starts as a draft.
  result.status = "draft";
  return { audit: result, ...(result.classification ? { banner: `${BANNERS[result.classification]} · DRAFT` } : {}) };
}

function toDiagram(
  ws: StructurizrWorkspace,
  view: ResolvedView,
  options: StructurizrImportOptions,
  notes: string[],
  note: (text: string) => void,
): Diagram {
  const ids = buildIds(ws);
  const ignore = Boolean(options.ignoreStyles);
  const elements: DiagramElement[] = [];
  const { audit: auditMeta, banner } = audit(ws, note);
  if (banner)
    elements.push({ tag: "Textbox", id: BANNER_ID, text: banner, fontWeight: 700, color: "#5c4400", bgColor: "#fff2cc" });

  const boundarySet = new Set(view.boundaries);
  const containerOf = (element: ModelElement): string | undefined => {
    if (element.group && view.groups.includes(element.group)) return ids.group.get(element.group);
    for (let at = element.parent; at; at = at.parent) if (boundarySet.has(at)) return ids.element.get(at);
    return undefined;
  };

  for (const boundary of view.boundaries) {
    const style = elementStyle(ws, boundary.tags, ignore);
    const role = roleOf(boundary);
    const parentBoundary = boundary.parent && boundarySet.has(boundary.parent) ? ids.element.get(boundary.parent) : undefined;
    // A C4 boundary is a scope line, not a trust boundary, so it is dashed only when the model gives it a role.
    const group: GroupElement = {
      tag: "Group",
      id: ids.element.get(boundary)!,
      title: `${boundary.name} ${metaLine(boundary)}`.trim(),
      borderStyle: role ? "dashed" : "solid",
      ...(parentBoundary ? { containerId: parentBoundary } : {}),
      ...(style.stroke ? { color: style.stroke } : {}),
      ...(role ? { role } : {}),
    };
    elements.push(group);
  }

  for (const group of view.groups) {
    const groupStyle = elementStyle(ws, ["Group", `Group:${group.name}`], ignore);
    const role = groupRole(group.name);
    const parent = group.parent
      ? ids.group.get(group.parent)
      : group.owner && boundarySet.has(group.owner)
        ? ids.element.get(group.owner)
        : undefined;
    elements.push({
      tag: "Group",
      id: ids.group.get(group)!,
      title: group.name,
      ...(role ? { role, borderStyle: "dashed" as const } : { borderStyle: "solid" as const }),
      ...(groupStyle.stroke || groupStyle.color ? { color: groupStyle.stroke ?? groupStyle.color } : {}),
      ...(parent ? { containerId: parent } : {}),
    });
  }

  for (const box of view.boxes) {
    const style = elementStyle(ws, box.tags, ignore);
    const shapeName = style.shape ?? (box.kind === "person" ? "person" : isDatabase(box) ? "cylinder" : "roundedbox");
    const shape = SHAPES[shapeName] ?? "rounded";
    const icon = SHAPE_ICONS[shapeName];
    const color = style.color;
    const textSpec = (value: string, extra: Partial<TextSpec> = {}): TextSpec => ({
      text: value,
      ...(color ? { color } : {}),
      ...extra,
    });
    const texts: TextSpec[] = [textSpec(box.name)];
    const meta = metaLine(box);
    if (meta) texts.push(textSpec(meta, { fontSize: 11 }));
    if (box.description) texts.push(textSpec(box.description));
    let role = roleOf(box);
    if (role && BOUNDARY_ROLES.has(role)) {
      note(`${box.name} is tagged as a ${role} but is drawn as a box on view ${view.def.key}; the role applies only when it is a boundary`);
      role = undefined;
    }
    const controls = (property(box.properties, "controlIds", "controls") ?? "")
      .split(/[\s,;]+/)
      .filter(Boolean);
    const validControls = controls.filter((id) => /^[A-Z]{2,4}-\d{3}$/.test(id));
    if (validControls.length < controls.length)
      note(`${box.name} lists control IDs that are not like AM-006; they were dropped`);
    const link = safeLink(box.url);
    if (box.url && !link) note(`${box.name}'s url was dropped because its scheme is not http, https, or mailto`);
    const containerId = containerOf(box);
    const shapeElement: ShapeElement = {
      tag: "Shape",
      id: ids.element.get(box)!,
      shape,
      texts,
      width: box.kind === "person" ? 200 : 220,
      ...(icon ? { icon, ...(color ? { iconColor: color } : {}) } : {}),
      ...(containerId ? { containerId } : {}),
      ...(style.background ? { bgColor: style.background } : {}),
      ...(style.stroke ? { color: style.stroke } : {}),
      ...(style.border && style.border !== "solid" ? { borderStyle: style.border } : {}),
      ...(style.strokeWidth ? { borderWidth: style.strokeWidth } : {}),
      ...(role ? { role } : {}),
      ...(validControls.length ? { controlIds: validControls } : {}),
      ...(link ? { link } : {}),
    };
    elements.push(shapeElement);
  }

  // Structurizr keeps relationship identifiers apart from element identifiers; diagram ids share one namespace.
  const usedRelIds = new Set<string>([BANNER_ID, ...ids.element.values(), ...ids.group.values()]);
  for (const edge of view.edges) {
    const from = ids.element.get(edge.from)!;
    const to = ids.element.get(edge.to)!;
    const base = !edge.implied && edge.rel.identifier ? slug(edge.rel.identifier) : `${from}--${to}`;
    let id = base;
    for (let n = 2; usedRelIds.has(id); n++) id = `${base}-${n}`;
    usedRelIds.add(id);
    const style = relationshipStyle(ws, edge.rel.tags, ignore);
    const tech = edge.rel.technology;
    const label = [edge.rel.description, tech ? `[${tech}]` : undefined].filter(Boolean).join(" ");
    const dataClassRaw = property(edge.rel.properties, "dataClass", "data-class");
    const dataClass = dataClassRaw && (DATA_CLASSES as readonly string[]).includes(dataClassRaw) ? (dataClassRaw as DataClass) : undefined;
    if (dataClassRaw && !dataClass)
      note(`relationship data class "${dataClassRaw}" is not one of ${DATA_CLASSES.join(", ")}; it was dropped`);
    let role = roleOf(edge.rel);
    if (role && BOUNDARY_ROLES.has(role)) role = undefined;
    const protection = property(edge.rel.properties, "protection");
    const protocol = property(edge.rel.properties, "protocol") ?? tech;
    const color = dataClass ? DATA_CLASS_COLORS[dataClass] : style.color;
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id,
      from,
      to,
      ...(label ? { label } : {}),
      ...(color ? { color } : {}),
      ...(style.lineStyle && style.lineStyle !== "solid" ? { lineStyle: style.lineStyle } : {}),
      ...(style.thickness ? { lineWidth: style.thickness } : {}),
      ...(dataClass ? { dataClass } : {}),
      ...(protection ? { protection } : {}),
      ...(protocol ? { protocol } : {}),
      ...(role ? { role } : {}),
    };
    elements.push(relationship);
  }

  const description = view.def.description ?? ws.description;
  return parseDiagram({
    title: options.title ?? view.title,
    ...(description ? { description } : {}),
    layout: { mode: "auto", direction: view.def.direction ?? "down" },
    audit: auditMeta,
    source: {
      tool: "structurizr",
      view: view.def.key,
      viewKind: view.def.kind,
      ...(notes.length ? { notes } : {}),
    },
    elements,
  });
}

function prepare(
  code: string,
  options: StructurizrImportOptions,
): { ws: StructurizrWorkspace; view: ResolvedView; notes: string[]; note: (text: string) => void } {
  const ws = parseStructurizr(code, options);
  const notes = [...ws.notes];
  const note = (message: string): void => {
    if (!notes.includes(message)) notes.push(message);
  };
  if (ws.views.length === 0) note("the workspace defines no views; drew the system landscape");
  if (ws.elements.length === 0) throw new Error("structurizr model has no elements");
  const def = pickView(ws, options.view);
  const view = resolveView(ws, def, note);
  if (view.boxes.length === 0) throw new Error(`view ${def.key} has no elements to draw`);
  return { ws, view, notes, note };
}

export function importStructurizr(code: string, options: StructurizrImportOptions = {}): Diagram {
  const { ws, view, notes, note } = prepare(code, options);
  return toDiagram(ws, view, options, notes, note);
}

/** Lists the static views a workspace defines, in order. */
export function listStructurizrViews(code: string, options: StructurizrOptions = {}): StructurizrViewSummary[] {
  return structurizrViews(parseStructurizr(code, options));
}

/* ------------------------------------------------------------------ */
/* DOT, D2, and C4-PlantUML source                                     */
/* ------------------------------------------------------------------ */

/**
 * Writes one view as source for another engine: Graphviz DOT, D2, or
 * C4-PlantUML (`!include <C4/...>` from PlantUML's bundled stdlib, so it
 * renders offline). Styles carry over where the target has an equivalent.
 */
export function exportStructurizrSource(
  code: string,
  format: StructurizrSourceFormat,
  options: StructurizrSourceOptions = {},
): string {
  const { ws, view, notes } = prepare(code, options);
  for (const note of notes) options.onNote?.(note);
  const ids = buildIds(ws);
  const title = options.title ?? view.title;
  switch (format) {
    case "dot":
      return toDot(ws, view, ids, title, Boolean(options.ignoreStyles));
    case "d2":
      return toD2(ws, view, ids, title, Boolean(options.ignoreStyles));
    case "plantuml":
      return toPlantUml(view, ids, title);
    default: {
      const exhaustive: never = format;
      throw new Error(`unknown source format ${String(exhaustive)}`);
    }
  }
}

function boxLabel(element: ModelElement): string[] {
  return [element.name, metaLine(element), element.description ?? ""].filter(Boolean);
}

function edgeLabel(edge: ResolvedEdge): string {
  return [edge.rel.description, edge.rel.technology ? `[${edge.rel.technology}]` : undefined].filter(Boolean).join("\n");
}

/** Children of each container on the view: groups and boxes keyed by the group or boundary that holds them. */
function nesting(view: ResolvedView, ids: IdTable): Map<string | undefined, ({ group: ModelGroup } | { box: ModelElement } | { boundary: ModelElement })[]> {
  const boundarySet = new Set(view.boundaries);
  const map = new Map<string | undefined, ({ group: ModelGroup } | { box: ModelElement } | { boundary: ModelElement })[]>();
  const put = (key: string | undefined, item: { group: ModelGroup } | { box: ModelElement } | { boundary: ModelElement }): void => {
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  };
  for (const boundary of view.boundaries)
    put(boundary.parent && boundarySet.has(boundary.parent) ? ids.element.get(boundary.parent) : undefined, { boundary });
  for (const group of view.groups) {
    const parent = group.parent
      ? ids.group.get(group.parent)
      : group.owner && boundarySet.has(group.owner)
        ? ids.element.get(group.owner)
        : undefined;
    put(parent, { group });
  }
  for (const box of view.boxes) {
    let parent: string | undefined;
    if (box.group && view.groups.includes(box.group)) parent = ids.group.get(box.group);
    else for (let at = box.parent; at && !parent; at = at.parent) if (boundarySet.has(at)) parent = ids.element.get(at);
    put(parent, { box });
  }
  return map;
}

function dotString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
}

function toDot(ws: StructurizrWorkspace, view: ResolvedView, ids: IdTable, title: string, ignore: boolean): string {
  const rankdir = { down: "TB", up: "BT", right: "LR", left: "RL" }[view.def.direction ?? "down"];
  const out: string[] = [
    `digraph ${dotString(title)} {`,
    `  graph [rankdir=${rankdir}, compound=true, label=${dotString(title)}, labelloc=t, fontname="Inter", fontsize=18, nodesep=0.6, ranksep=0.8];`,
    '  node [shape=box, style="rounded,filled", fillcolor="#ffffff", color="#333333", fontname="Inter", fontsize=12, margin="0.2,0.12"];',
    '  edge [fontname="Inter", fontsize=10, color="#555555"];',
  ];
  const tree = nesting(view, ids);
  const emit = (key: string | undefined, indent: string): void => {
    for (const item of tree.get(key) ?? []) {
      if ("box" in item) {
        const box = item.box;
        const style = elementStyle(ws, box.tags, ignore);
        const shapeName = style.shape ?? (isDatabase(box) ? "cylinder" : "roundedbox");
        const attrs = [`label=${dotString(boxLabel(box).join("\n"))}`];
        if (shapeName === "cylinder" || shapeName === "pipe") attrs.push("shape=cylinder", 'style="filled"');
        else if (shapeName === "ellipse" || shapeName === "circle") attrs.push("shape=ellipse", 'style="filled"');
        else if (shapeName === "hexagon") attrs.push("shape=hexagon", 'style="filled"');
        else if (shapeName === "diamond") attrs.push("shape=diamond", 'style="filled"');
        if (style.border === "dashed" || style.border === "dotted")
          attrs.push(`style="${shapeName === "roundedbox" || shapeName === "person" ? "rounded," : ""}filled,${style.border}"`);
        if (style.background) attrs.push(`fillcolor=${dotString(style.background)}`);
        if (style.stroke) attrs.push(`color=${dotString(style.stroke)}`);
        if (style.color) attrs.push(`fontcolor=${dotString(style.color)}`);
        out.push(`${indent}${dotString(ids.element.get(box)!)} [${attrs.join(", ")}];`);
        continue;
      }
      const isBoundary = "boundary" in item;
      const id = isBoundary ? ids.element.get(item.boundary)! : ids.group.get(item.group)!;
      const label = isBoundary ? `${item.boundary.name}\n${metaLine(item.boundary)}` : item.group.name;
      out.push(`${indent}subgraph ${dotString(`cluster_${id}`)} {`);
      out.push(`${indent}  graph [label=${dotString(label)}, style=${isBoundary ? "rounded" : "dashed"}, color="#888888", fontsize=12, labeljust=l];`);
      emit(id, `${indent}  `);
      out.push(`${indent}}`);
    }
  };
  emit(undefined, "  ");
  for (const edge of view.edges) {
    const style = relationshipStyle(ws, edge.rel.tags, ignore);
    const attrs: string[] = [];
    const label = edgeLabel(edge);
    if (label) attrs.push(`label=${dotString(label)}`);
    if (style.lineStyle && style.lineStyle !== "solid") attrs.push(`style=${style.lineStyle}`);
    if (style.color) attrs.push(`color=${dotString(style.color)}`, `fontcolor=${dotString(style.color)}`);
    if (style.thickness) attrs.push(`penwidth=${style.thickness}`);
    out.push(
      `  ${dotString(ids.element.get(edge.from)!)} -> ${dotString(ids.element.get(edge.to)!)}${attrs.length ? ` [${attrs.join(", ")}]` : ""};`,
    );
  }
  out.push("}");
  return `${out.join("\n")}\n`;
}

function d2String(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
}

function toD2(ws: StructurizrWorkspace, view: ResolvedView, ids: IdTable, title: string, ignore: boolean): string {
  const out: string[] = [`direction: ${view.def.direction ?? "down"}`, "", `title: ${d2String(title)} {`, "  shape: text", "  near: top-center", "  style.font-size: 24", "  style.bold: true", "}", ""];
  const tree = nesting(view, ids);
  const pathOf = new Map<string, string>();
  const emit = (key: string | undefined, indent: string, prefix: string): void => {
    for (const item of tree.get(key) ?? []) {
      if ("box" in item) {
        const box = item.box;
        const id = ids.element.get(box)!;
        pathOf.set(id, `${prefix}${d2String(id)}`);
        const style = elementStyle(ws, box.tags, ignore);
        const shapeName = style.shape ?? (box.kind === "person" ? "person" : isDatabase(box) ? "cylinder" : "roundedbox");
        out.push(`${indent}${d2String(id)}: ${d2String(boxLabel(box).join("\n"))} {`);
        const d2Shape: Record<string, string> = { person: "person", cylinder: "cylinder", pipe: "queue", hexagon: "hexagon", diamond: "diamond", ellipse: "oval", circle: "circle", folder: "page" };
        if (d2Shape[shapeName]) out.push(`${indent}  shape: ${d2Shape[shapeName]}`);
        if (shapeName === "roundedbox") out.push(`${indent}  style.border-radius: 8`);
        if (style.background) out.push(`${indent}  style.fill: ${d2String(style.background)}`);
        if (style.stroke) out.push(`${indent}  style.stroke: ${d2String(style.stroke)}`);
        // D2 sets a person's label below the shape, on the page background, so the color meant for text inside the shape would vanish.
        if (style.color && shapeName !== "person") out.push(`${indent}  style.font-color: ${d2String(style.color)}`);
        if (style.border === "dashed" || style.border === "dotted") out.push(`${indent}  style.stroke-dash: ${style.border === "dashed" ? 5 : 2}`);
        out.push(`${indent}}`);
        continue;
      }
      const isBoundary = "boundary" in item;
      const id = isBoundary ? ids.element.get(item.boundary)! : ids.group.get(item.group)!;
      const label = isBoundary ? `${item.boundary.name}\n${metaLine(item.boundary)}` : item.group.name;
      out.push(`${indent}${d2String(id)}: ${d2String(label)} {`);
      out.push(`${indent}  style.stroke-dash: ${isBoundary ? 0 : 4}`);
      out.push(`${indent}  style.fill: "transparent"`);
      emit(id, `${indent}  `, `${prefix}${d2String(id)}.`);
      out.push(`${indent}}`);
    }
  };
  emit(undefined, "", "");
  if (view.edges.length) out.push("");
  for (const edge of view.edges) {
    const style = relationshipStyle(ws, edge.rel.tags, ignore);
    const from = pathOf.get(ids.element.get(edge.from)!)!;
    const to = pathOf.get(ids.element.get(edge.to)!)!;
    const label = edgeLabel(edge);
    const attrs: string[] = [];
    if (style.color) attrs.push(`style.stroke: ${d2String(style.color)}`);
    if (style.lineStyle && style.lineStyle !== "solid") attrs.push(`style.stroke-dash: ${style.lineStyle === "dashed" ? 5 : 2}`);
    if (style.thickness) attrs.push(`style.stroke-width: ${Math.min(15, Math.max(1, Math.round(style.thickness)))}`);
    const head = `${from} -> ${to}${label ? `: ${d2String(label)}` : ""}`;
    if (attrs.length) {
      out.push(`${head} {`);
      for (const attr of attrs) out.push(`  ${attr}`);
      out.push("}");
    } else out.push(head);
  }
  return `${out.join("\n")}\n`;
}

function pumlId(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
}

function pumlString(value: string | undefined): string {
  return `"${(value ?? "").replace(/"/g, "'").replace(/\r?\n/g, "\\n")}"`;
}

function toPlantUml(view: ResolvedView, ids: IdTable, title: string): string {
  const library = { systemLandscape: "C4_Context", systemContext: "C4_Context", container: "C4_Container", component: "C4_Component" }[
    view.def.kind
  ];
  const layout = { down: "LAYOUT_TOP_DOWN()", up: "LAYOUT_TOP_DOWN()", right: "LAYOUT_LEFT_RIGHT()", left: "LAYOUT_LEFT_RIGHT()" }[
    view.def.direction ?? "down"
  ];
  const out = ["@startuml", `!include <C4/${library}>`, "", `title ${title.replace(/\r?\n/g, " ")}`, layout, ""];
  const tree = nesting(view, ids);
  const emit = (key: string | undefined, indent: string): void => {
    for (const item of tree.get(key) ?? []) {
      if ("box" in item) {
        const box = item.box;
        const id = pumlId(ids.element.get(box)!);
        const external = roleOf(box) === "external" ? "_Ext" : "";
        const db = isDatabase(box) ? "Db" : "";
        switch (box.kind) {
          case "person":
            out.push(`${indent}Person${external}(${id}, ${pumlString(box.name)}, ${pumlString(box.description)})`);
            break;
          case "softwareSystem":
          case "element":
            out.push(`${indent}System${db}${external}(${id}, ${pumlString(box.name)}, ${pumlString(box.description)})`);
            break;
          case "container":
            out.push(`${indent}Container${db}${external}(${id}, ${pumlString(box.name)}, ${pumlString(box.technology)}, ${pumlString(box.description)})`);
            break;
          case "component":
            out.push(`${indent}Component${db}${external}(${id}, ${pumlString(box.name)}, ${pumlString(box.technology)}, ${pumlString(box.description)})`);
            break;
          default: {
            const exhaustive: never = box.kind;
            throw new Error(`unknown element kind ${String(exhaustive)}`);
          }
        }
        continue;
      }
      if ("boundary" in item) {
        const macro = item.boundary.kind === "container" ? "Container_Boundary" : "System_Boundary";
        out.push(`${indent}${macro}(${pumlId(ids.element.get(item.boundary)!)}, ${pumlString(item.boundary.name)}) {`);
        emit(ids.element.get(item.boundary)!, `${indent}  `);
      } else {
        out.push(`${indent}Boundary(${pumlId(ids.group.get(item.group)!)}, ${pumlString(item.group.name)}) {`);
        emit(ids.group.get(item.group)!, `${indent}  `);
      }
      out.push(`${indent}}`);
    }
  };
  emit(undefined, "");
  if (view.edges.length) out.push("");
  for (const edge of view.edges) {
    const tech = edge.rel.technology ? `, ${pumlString(edge.rel.technology)}` : "";
    out.push(
      `Rel(${pumlId(ids.element.get(edge.from)!)}, ${pumlId(ids.element.get(edge.to)!)}, ${pumlString(edge.rel.description)}${tech})`,
    );
  }
  out.push("", "@enduml");
  return `${out.join("\n")}\n`;
}
