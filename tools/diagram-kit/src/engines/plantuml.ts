import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Brand } from "../brand.js";
import { GRAPHIC_CONTRAST, contrastRatio } from "../contrast.js";
import { FONT_FAMILY } from "../fonts.js";
import { escapeXml } from "../render/svg.js";
import { type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import {
  type DiagramEngine,
  type EngineLanguage,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
  EngineUnavailableError,
} from "./types.js";

/**
 * PlantUML engine: draws `.puml` / `.plantuml` source with the MIT-licensed
 * PlantUML jar on a local JVM. The jar is fetched once by `npm run
 * fetch-plantuml`, pinned by version and SHA-256, and runs with
 * PLANTUML_SECURITY_PROFILE=SANDBOX so it reads no files, URLs, or environment
 * variables. The standard library (C4-PlantUML, AWS, Azure, Kubernetes, ...)
 * is inside the jar, so `!include <C4/C4_Container>` works offline.
 */

export const PLANTUML_VERSION = "1.2026.9";
export const PLANTUML_JAR_SHA256 = "e84e45b37ad3030cf802e7be18a687d209eca55733a5679b1f1f1a515f7f70dd";
export const PLANTUML_JAR_URL =
  `https://repo1.maven.org/maven2/net/sourceforge/plantuml/plantuml-mit/${PLANTUML_VERSION}/` +
  `plantuml-mit-${PLANTUML_VERSION}.jar`;
/** Points at a copy of the pinned jar kept somewhere else; it must still match the checksum. */
export const PLANTUML_JAR_ENV = "DIAGRAM_KIT_PLANTUML_JAR";
export const DEFAULT_PLANTUML_JAR = fileURLToPath(
  new URL(`../../vendor/plantuml/plantuml-mit-${PLANTUML_VERSION}.jar`, import.meta.url),
);

export const PLANTUML_LANGUAGE: EngineLanguage = {
  id: "plantuml",
  name: "PlantUML",
  extensions: [".puml", ".plantuml"],
};

/** Source larger than this is refused before a JVM starts. */
export const MAX_PLANTUML_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;

/** PlantUML reported a problem with the source, or the source asks for something the sandbox forbids. */
export class PlantumlSourceError extends Error {
  override name = "PlantumlSourceError";
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** First `java` on PATH. JAVA_HOME alone does not turn the engine on. */
export function findJava(path = process.env.PATH ?? ""): string | undefined {
  const names = process.platform === "win32" ? ["java.exe", "java"] : ["java"];
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return undefined;
}

const verifiedJars = new Map<string, boolean>();

/** True when `path` is the pinned jar, by SHA-256. */
export function isPinnedJar(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return false;
  const key = `${path}:${stat.size}:${stat.mtimeMs}`;
  let ok = verifiedJars.get(key);
  if (ok === undefined) {
    ok = createHash("sha256").update(readFileSync(path)).digest("hex") === PLANTUML_JAR_SHA256;
    verifiedJars.set(key, ok);
  }
  return ok;
}

const FETCH_HINT = "run `npm run fetch-plantuml` in diagram-kit to download it from Maven Central";

export interface PlantumlSetup {
  java: string;
  jar: string;
}

export interface PlantumlLocateOptions {
  /** PATH to search for `java`. Default `process.env.PATH`. */
  path?: string;
  /** Jar to use. Default `$DIAGRAM_KIT_PLANTUML_JAR`, else vendor/plantuml/. */
  jar?: string;
}

/** Finds `java` and the pinned jar, or says what is missing and how to get it. */
export function locatePlantuml(options: PlantumlLocateOptions = {}): PlantumlSetup | { reason: string } {
  const java = findJava(options.path ?? process.env.PATH);
  if (!java)
    return {
      reason:
        "it needs a Java runtime (11 or newer) and no `java` was found on PATH; install one " +
        "(for example `sudo apt-get install -y default-jre-headless` or `brew install openjdk`) and put `java` on PATH",
    };
  const jar = options.jar ?? (process.env[PLANTUML_JAR_ENV] || DEFAULT_PLANTUML_JAR);
  if (!statSync(jar, { throwIfNoEntry: false })?.isFile())
    return { reason: `plantuml-mit-${PLANTUML_VERSION}.jar is missing from ${jar}; ${FETCH_HINT}` };
  if (!isPinnedJar(jar))
    return {
      reason: `${jar} is not plantuml-mit-${PLANTUML_VERSION}.jar (SHA-256 mismatch) and diagram-kit runs only the pinned MIT jar; ${FETCH_HINT}`,
    };
  return { java, jar };
}

const START = /^\s*@start([a-z]+)\b/i;
const END = /^\s*@end([a-z]+)\b/i;

/** Directives that would read a file or URL. The sandbox blocks them; this says why up front. */
function blockedReason(line: string): string | undefined {
  const text = line.trim();
  if (text.startsWith("'")) return undefined;
  if (/^!include(?:url)?\s+https?:/i.test(text) || /^!includeurl\b/i.test(text)) return "includes a URL";
  if (/^!(?:include(?:_many|_once|sub)?|import)\s+(?!<)/i.test(text))
    return "includes a local file; only the bundled standard library (for example `!include <C4/C4_Container>`) is available";
  if (/^!theme\s+\S+\s+from\b/i.test(text))
    return "loads a theme from a folder or URL; bundled themes load with `!theme <name>` and no `from` (`from stdlib` names a folder too)";
  if (/<img:\s*(?!data:)[^>]+>/i.test(text) || /^sprite\s+\S+\s+(?:https?:|file:|\/)/i.test(text))
    return "references an external image";
  return undefined;
}

export interface PreparedPlantuml {
  source: string;
  /** Lines added in front of the author's first line, to map PlantUML's error lines back. */
  offset: number;
  /** Diagram kind from the `@start` line, for example `uml` or `mindmap`. */
  kind: string;
}

/**
 * Checks the source and returns what is piped to PlantUML. A file with no
 * `@start` line is wrapped in `@startuml` / `@enduml`. One diagram per file:
 * PlantUML would otherwise write several SVG documents to stdout.
 */
export function preparePlantuml(source: string): PreparedPlantuml {
  if (Buffer.byteLength(source, "utf8") > MAX_PLANTUML_BYTES)
    throw new PlantumlSourceError(`PlantUML source is over ${MAX_PLANTUML_BYTES / 1024 / 1024} MB`);
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const starts: { index: number; kind: string }[] = [];
  lines.forEach((line, index) => {
    const reason = blockedReason(line);
    if (reason)
      throw new PlantumlSourceError(
        `line ${index + 1} ${reason}. The PlantUML engine runs offline in PlantUML's sandbox and cannot read files or URLs; paste the content inline.`,
      );
    const start = START.exec(line);
    if (start) starts.push({ index, kind: start[1]!.toLowerCase() });
  });
  if (starts.length > 1)
    throw new PlantumlSourceError(
      `found ${starts.length} @start blocks (lines ${starts.map((start) => start.index + 1).join(", ")}); put one diagram in each file`,
    );
  const kind = starts[0]?.kind ?? "uml";
  if (kind === "ditaa") throw new PlantumlSourceError("@startditaa draws PNG only; PlantUML cannot write it as SVG");
  if (starts.length === 0) {
    if (!text.trim()) throw new PlantumlSourceError("PlantUML source is empty");
    return { source: `@startuml\n${text}\n@enduml\n`, offset: 1, kind };
  }
  const start = starts[0]!;
  if (!lines.some((line, index) => index > start.index && END.exec(line)?.[1]!.toLowerCase() === kind))
    throw new PlantumlSourceError(`@start${kind} on line ${start.index + 1} has no matching @end${kind}`);
  return { source: text, offset: 0, kind };
}

/** PlantUML writes `ERROR`, a zero-based line number, then a message to stderr. */
export function describePlantumlError(stderr: string, offset: number): string {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim());
  const at = lines.indexOf("ERROR");
  if (at >= 0 && /^\d+$/.test(lines[at + 1] ?? "")) {
    const line = Math.max(Number(lines[at + 1]) + 1 - offset, 1);
    const message = (lines[at + 2] || "syntax error").replace(/\s*\(Assumed diagram type: [^)]*\)/, "");
    return `PlantUML error on line ${line}: ${message}`;
  }
  const first = lines.find((line) => line.length > 0);
  return first ? `PlantUML failed: ${first}` : "PlantUML failed without a message";
}

/** JVM and PlantUML arguments for one sandboxed SVG render read from stdin. */
export function plantumlArgs(jar: string): string[] {
  return [
    "-Djava.awt.headless=true",
    "-DPLANTUML_SECURITY_PROFILE=SANDBOX",
    "-Dfile.encoding=UTF-8",
    "-jar",
    jar,
    "--svg",
    "-pipe",
    "-nometadata",
    "--no-error-image",
    "--charset",
    "UTF-8",
    // Smetana is PlantUML's built-in port of Graphviz dot, so no `dot` binary is needed.
    "-Playout=smetana",
    `-SdefaultFontName=${FONT_FAMILY}`,
    "-Sshadowing=false",
  ];
}

interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

function runJava(setup: PlantumlSetup, input: string, timeoutMs: number, maxBytes: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(setup.java, plantumlArgs(setup.jar), {
      stdio: ["pipe", "pipe", "pipe"],
      // A clean environment: JAVA_TOOL_OPTIONS or _JAVA_OPTIONS could otherwise widen the sandbox or add agents.
      env: {
        PATH: process.env.PATH ?? "",
        LANG: "C.UTF-8",
        PLANTUML_SECURITY_PROFILE: "SANDBOX",
        ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
        ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      },
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failure: Error | undefined;
    const stop = (error: Error): void => {
      failure ??= error;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(
      () => stop(new Error(`PlantUML did not finish within ${Math.round(timeoutMs / 1000)} s`)),
      timeoutMs,
    );
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) stop(new Error(`PlantUML wrote more than ${Math.round(maxBytes / 1024 / 1024)} MB of SVG`));
      else out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (err.length < 64) err.push(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else
        resolve({
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
          code,
        });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input, "utf8");
  });
}

const HEX = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
/** WCAG 2.1 minimum for body text. */
const TEXT_CONTRAST = 4.5;
/** A fill this dark carries light text in PlantUML's themes (C4 boxes, dark headers). */
const DARK_FILL_CONTRAST = 2.5;

function expandHex(hex: string): string {
  const upper = hex.toUpperCase();
  return upper.length === 4 ? `#${[...upper.slice(1)].map((c) => c + c).join("")}` : upper;
}

function nearest(hex: string, pool: readonly string[]): string {
  const rgb = (value: string): number[] => [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
  const from = rgb(hex);
  let best = pool[0]!;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of pool) {
    const to = rgb(candidate);
    const distance = Math.hypot(from[0]! - to[0]!, from[1]! - to[1]!, from[2]! - to[2]!);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

type Role = "fill" | "text" | "stroke";

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Tag {
  name: string;
  attrs: string;
  close: string;
  fill?: string;
  role: Role;
  box?: Box;
  /** For text: the topmost filled shape drawn under it, by index into the tag list. */
  backdrop?: number;
  /** For a filled shape: whether the text drawn on it is dark, light, or both. */
  textSides?: Set<boolean>;
  mappedFill?: string;
}

const TAG = /<([a-zA-Z][\w:-]*)(\s[^>]*?)?(\/?)>/g;

function numberAttr(attrs: string, name: string): number | undefined {
  const value = new RegExp(`\\s${name}="(-?[\\d.]+)"`).exec(attrs)?.[1];
  return value === undefined ? undefined : Number(value);
}

function boxOf(points: number[]): Box | undefined {
  if (points.length < 4) return undefined;
  const xs = points.filter((_, i) => i % 2 === 0);
  const ys = points.filter((_, i) => i % 2 === 1);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Bounding box of an absolute-coordinate path, which is what PlantUML writes. */
function pathBox(d: string): Box | undefined {
  const points: number[] = [];
  for (const [, command, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const values = (args!.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
    const x = points.at(-2);
    const y = points.at(-1);
    switch (command) {
      case "M":
      case "L":
      case "C":
      case "Q":
      case "S":
      case "T":
        points.push(...values.slice(0, values.length - (values.length % 2)));
        break;
      case "H":
        if (y === undefined) return undefined;
        for (const value of values) points.push(value, y);
        break;
      case "V":
        if (x === undefined) return undefined;
        for (const value of values) points.push(x, value);
        break;
      case "A":
        for (let i = 0; i + 7 <= values.length; i += 7) points.push(values[i + 5]!, values[i + 6]!);
        break;
      case "Z":
      case "z":
        break;
      default:
        return undefined;
    }
  }
  return boxOf(points);
}

function shapeBox(name: string, attrs: string): Box | undefined {
  switch (name) {
    case "rect": {
      const x = numberAttr(attrs, "x") ?? 0;
      const y = numberAttr(attrs, "y") ?? 0;
      const width = numberAttr(attrs, "width");
      const height = numberAttr(attrs, "height");
      return width === undefined || height === undefined ? undefined : { minX: x, minY: y, maxX: x + width, maxY: y + height };
    }
    case "ellipse":
    case "circle": {
      const cx = numberAttr(attrs, "cx") ?? 0;
      const cy = numberAttr(attrs, "cy") ?? 0;
      const rx = numberAttr(attrs, "rx") ?? numberAttr(attrs, "r");
      const ry = numberAttr(attrs, "ry") ?? numberAttr(attrs, "r");
      return rx === undefined || ry === undefined ? undefined : { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry };
    }
    case "polygon":
      return boxOf((/\spoints="([^"]*)"/.exec(attrs)?.[1]?.match(/-?[\d.]+/g) ?? []).map(Number));
    case "path": {
      const d = /\sd="([^"]*)"/.exec(attrs)?.[1];
      return d ? pathBox(d) : undefined;
    }
    default:
      return undefined;
  }
}

function isDarkText(hex: string): boolean {
  return contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, "#000000");
}

/**
 * Moves every color onto the brand palette while keeping text readable. Each
 * text is paired with the topmost filled shape under it: a shape carrying
 * light text becomes a palette color light text clears 4.5:1 on, one carrying
 * dark text a color dark text clears 4.5:1 on, and a shape with no text is
 * judged by its own darkness. Text keeps its light or dark side, and any text
 * still under 4.5:1 on its recolored backdrop moves to the nearest palette
 * color that clears it. Strokes keep 3:1 on the background. A shape whose fill
 * matches its stroke (an arrowhead) follows the stroke.
 */
export function recolorForBrand(svg: string, brand: Brand): string {
  const palette = [...new Set(Object.values(brand.palette).map((color) => color.hex))];
  const pick = (test: (hex: string) => boolean): string[] => {
    const found = palette.filter(test);
    return found.length > 0 ? found : palette;
  };
  const darkInk = pick((hex) => contrastRatio(hex, brand.theme.background) >= TEXT_CONTRAST);
  const lightInk = pick((hex) => contrastRatio(hex, brand.theme.textColor) >= TEXT_CONTRAST);
  const strokes = pick((hex) => contrastRatio(hex, brand.theme.background) >= GRAPHIC_CONTRAST);

  const tags: Tag[] = [];
  for (const [, name, attrs = "", close] of svg.matchAll(TAG)) {
    const style = /\sstyle="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const fill = /\sfill="(#[0-9a-fA-F]{3,6})"/.exec(attrs)?.[1] ?? /(?:^|;)\s*fill:\s*(#[0-9a-fA-F]{3,6})/.exec(style)?.[1];
    const stroke =
      /\sstroke="(#[0-9a-fA-F]{3,6})"/.exec(attrs)?.[1] ?? /(?:^|;)\s*stroke:\s*(#[0-9a-fA-F]{3,6})/.exec(style)?.[1];
    const role: Role =
      name === "text" ? "text" : fill && stroke && expandHex(fill) === expandHex(stroke) ? "stroke" : "fill";
    const tag: Tag = { name: name!, attrs, close: close!, role, ...(fill ? { fill: expandHex(fill) } : {}) };
    if (role === "fill" && fill) {
      const box = shapeBox(name!, attrs);
      if (box) tag.box = box;
    }
    if (role === "text" && fill) {
      const x = numberAttr(attrs, "x");
      const y = numberAttr(attrs, "y");
      if (x !== undefined && y !== undefined) {
        for (let i = tags.length - 1; i >= 0; i--) {
          const box = tags[i]!.box;
          if (box && x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
            tag.backdrop = i;
            (tags[i]!.textSides ??= new Set()).add(isDarkText(tag.fill!));
            break;
          }
        }
      }
    }
    tags.push(tag);
  }

  const readableOn = (backdrop: string, text: string, original: string): string => {
    if (contrastRatio(text, backdrop) >= TEXT_CONTRAST) return text;
    const passing = palette.filter((hex) => contrastRatio(hex, backdrop) >= TEXT_CONTRAST);
    if (passing.length > 0) return nearest(original, passing);
    return palette.reduce((best, hex) => (contrastRatio(hex, backdrop) > contrastRatio(best, backdrop) ? hex : best));
  };

  const fillFor = (tag: Tag, hex: string, role: Role): string => {
    const color = expandHex(hex);
    if (role === "stroke") return nearest(color, strokes);
    if (role === "text") {
      const mapped = nearest(color, isDarkText(color) ? darkInk : lightInk);
      const backdrop = tag.backdrop === undefined ? undefined : tags[tag.backdrop]!.mappedFill;
      return backdrop ? readableOn(backdrop, mapped, color) : mapped;
    }
    const sides = tag.textSides;
    const dark = sides?.size === 1 ? !sides.has(true) : contrastRatio(color, "#FFFFFF") >= DARK_FILL_CONTRAST;
    return nearest(color, dark ? darkInk : lightInk);
  };

  let index = 0;
  return svg.replace(TAG, (raw) => {
    const tag = tags[index++]!;
    if (!/#[0-9a-fA-F]{3}/.test(tag.attrs)) return raw;
    const swap = (value: string, role: Role): string =>
      value.replace(HEX, (hex) => {
        const mapped = fillFor(tag, hex, role);
        if (role === "fill" && tag.fill === expandHex(hex)) tag.mappedFill = mapped;
        return mapped;
      });
    const next = tag.attrs
      .replace(/(\sfill=")([^"]*)"/g, (_, head: string, value: string) => `${head}${swap(value, tag.role)}"`)
      .replace(/(\s(?:stroke|stop-color|flood-color)=")([^"]*)"/g, (_, head: string, value: string) => `${head}${swap(value, "stroke")}"`)
      .replace(/(\sstyle=")([^"]*)"/g, (_, head: string, value: string) => {
        const styled = value
          .replace(/(fill:\s*)([^;]*)/g, (__, key: string, color: string) => `${key}${swap(color, tag.role)}`)
          .replace(/(stroke:\s*)([^;]*)/g, (__, key: string, color: string) => `${key}${swap(color, "stroke")}`);
        return `${head}${styled}"`;
      });
    return `<${tag.name}${next}${tag.close}>`;
  });
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

/** Text of PlantUML's `title`, which it draws as a group of `<text>` lines. */
export function plantumlTitle(svg: string): string | undefined {
  const group = /<g class="title"[^>]*>([\s\S]*?)<\/g>/.exec(svg);
  if (!group) return undefined;
  const lines = [...group[1]!.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => decodeXml(match[1]!));
  const title = lines.join(" ").replace(/\s+/g, " ").trim();
  return title || undefined;
}

/**
 * What the shared normalize step does not already cover for PlantUML: source
 * line numbers on every element, the root's CSS size and background (the
 * engine paints its own background), a `<title>` for screen readers and the
 * PDF, and brand colors.
 */
export function preparePlantumlSvg(raw: string, brand?: Brand): { svg: string; title?: string } {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new PlantumlSourceError("PlantUML did not return an SVG document");
  let svg = raw.slice(start, end + "</svg>".length);
  if (svg.indexOf("<svg", 1) >= 0) throw new PlantumlSourceError("PlantUML returned more than one SVG document");
  svg = svg
    .replace(/<\?plantuml[\s\S]*?\?>/g, "")
    .replace(/\sdata-source-line="[^"]*"/g, "")
    .replace(/^(<svg\b[^>]*?)\sstyle="[^"]*"/, "$1");
  const title = plantumlTitle(svg);
  if (title) svg = svg.replace(/^<svg\b[^>]*>/, (root) => `${root}<title>${escapeXml(title)}</title>`);
  if (brand) svg = recolorForBrand(svg, brand);
  return { svg, ...(title ? { title } : {}) };
}

export interface PlantumlEngineOptions {
  /** Finds `java` and the jar. Tests pass a stand-in. */
  locate?: () => PlantumlSetup | { reason: string };
  timeoutMs?: number;
}

export function createPlantumlEngine(engineOptions: PlantumlEngineOptions = {}): DiagramEngine {
  const locate = engineOptions.locate ?? (() => locatePlantuml());
  const timeoutMs = engineOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const setup = (): PlantumlSetup => {
    const found = locate();
    if ("reason" in found) throw new EngineUnavailableError("plantuml", found.reason);
    return found;
  };

  return defineSvgEngine({
    id: "plantuml",
    name: "PlantUML",
    summary:
      `PlantUML ${PLANTUML_VERSION} (MIT jar) on a local JVM in PlantUML's sandbox. Best for sequence diagrams and ` +
      "C4 (bundled C4-PlantUML, offline); also use case, activity, state, component, deployment, timing, Gantt, and mind maps. Needs `java` on PATH.",
    inputs: ["text"],
    languages: [PLANTUML_LANGUAGE],

    async status(): Promise<EngineStatus> {
      const found = locate();
      return "reason" in found ? { available: false, reason: found.reason } : { available: true, version: PLANTUML_VERSION };
    },

    async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
      if (source.kind !== "text" || source.language !== PLANTUML_LANGUAGE.id)
        throw new EngineInputError("plantuml", "the plantuml engine draws PlantUML text only");
      const prepared = preparePlantuml(source.text);
      const result = await runJava(setup(), prepared.source, timeoutMs, context.maxSvgBytes);
      if (result.code !== 0 || !result.stdout.includes("<svg"))
        throw new PlantumlSourceError(describePlantumlError(result.stderr, prepared.offset));
      const { svg, title } = preparePlantumlSvg(result.stdout, context.brand);
      return { svg, ...(title ? { title } : {}) };
    },
  });
}

export const plantumlEngine = createPlantumlEngine();
