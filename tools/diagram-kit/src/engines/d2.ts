import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Worker } from "node:worker_threads";

import type { Brand } from "../brand.js";
import { contrastRatio } from "../contrast.js";
import { fontFiles } from "../fonts.js";
import { explainMissingIcon, resolveIcon } from "../icons/registry.js";
import type { ResolvedIcon } from "../icons/types.js";
import { prepareD2Svg } from "./d2Svg.js";
import { type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import { type DiagramEngine, type EngineSource, type EngineStatus, EngineInputError, EngineUnavailableError } from "./types.js";

export const D2_PACKAGE = "@d2lang/d2";
/** The exact release this engine is written and tested against. */
export const D2_VERSION = "0.1.34";
/** D2's layout engines, the default first. All three run offline in the WASM build. */
export const D2_LAYOUTS = ["dagre", "elk", "tala"] as const;
export type D2Layout = (typeof D2_LAYOUTS)[number];

const INSTALL_HINT = `run \`npm run install-d2\` in diagram-kit, which adds ${D2_PACKAGE}@${D2_VERSION} (about 92 MB) without saving it to package.json`;

/** Per compile or render call. D2 is synchronous inside its worker, so a runaway layout is stopped by ending the worker. */
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_IMPORTS = 64;
const MAX_IMPORT_BYTES = 1_000_000;
const DEFAULT_PAD = 40;

export interface LoadedD2 {
  /** `dist/node-cjs` in the package, which holds `d2.wasm` and `wasm_exec.js`. */
  dir: string;
  version: string;
}

function locateInstalledD2(): LoadedD2 {
  const require = createRequire(import.meta.url);
  let entry: string;
  try {
    entry = require.resolve(D2_PACKAGE);
  } catch {
    throw new EngineUnavailableError("d2", `the optional "${D2_PACKAGE}" package is not installed; ${INSTALL_HINT}`);
  }
  const dir = dirname(entry);
  const { version } = JSON.parse(readFileSync(join(dir, "..", "..", "package.json"), "utf8")) as { version?: string };
  return { dir, version: version ?? "unknown" };
}

/**
 * Runs D2's WASM build. Network globals are replaced before D2 loads, so an
 * icon, import, or font D2 might try to fetch fails instead of going out; Go's
 * file system is the ENOSYS stub `wasm_exec.js` installs when none is given.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
const wasmExec = readFileSync(workerData.wasmExec, "utf8");
const wasm = readFileSync(workerData.wasm);
const refuse = () => { throw new Error("the D2 engine runs offline; network access is disabled"); };
globalThis.fetch = async () => refuse();
for (const name of ["XMLHttpRequest", "WebSocket", "EventSource"])
  globalThis[name] = class { constructor() { refuse(); } };
delete globalThis.fs;
new Function(wasmExec).call(globalThis);
const go = new globalThis.Go();
WebAssembly.instantiate(wasm, go.importObject).then(({ instance }) => {
  go.run(instance);
  const d2 = globalThis.d2;
  parentPort.on("message", ({ id, op, payload }) => {
    try {
      const reply = JSON.parse(d2[op](JSON.stringify(payload)));
      if (reply.error) parentPort.postMessage({ id, error: String(reply.error.message ?? reply.error) });
      else parentPort.postMessage({ id, data: op === "render" ? Buffer.from(reply.data, "base64").toString("utf8") : reply.data });
    } catch (error) {
      parentPort.postMessage({ id, error: String(error && error.message || error) });
    }
  });
  parentPort.postMessage({ ready: true });
}, (error) => parentPort.postMessage({ fatal: String(error && error.message || error) }));
`;

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

/** One worker, started on first use and kept while calls are pending. */
class D2Runtime {
  private worker: Worker | undefined;
  private ready: Promise<void> | undefined;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(
    private readonly locate: () => LoadedD2,
    private readonly timeoutMs: number,
  ) {}

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    const { dir } = this.locate();
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { wasmExec: join(dir, "wasm_exec.js"), wasm: join(dir, "d2.wasm") },
      stdout: true,
      stderr: true,
    });
    worker.unref();
    this.worker = worker;
    this.ready = new Promise<void>((resolveReady, rejectReady) => {
      worker.on("message", (message: { ready?: boolean; fatal?: string; id?: number; data?: unknown; error?: string }) => {
        if (message.ready) return resolveReady();
        if (message.fatal) return rejectReady(new Error(`D2 failed to start: ${message.fatal}`));
        const call = message.id === undefined ? undefined : this.pending.get(message.id);
        if (!call) return;
        this.settle(message.id!);
        if (message.error !== undefined) call.reject(new Error(message.error));
        else call.resolve(message.data);
      });
      const fail = (error: Error): void => {
        rejectReady(error);
        this.stop(error);
      };
      worker.on("error", fail);
      worker.on("exit", (code) => fail(new Error(`D2 stopped unexpectedly (exit code ${code})`)));
    });
    return this.ready;
  }

  private settle(id: number): void {
    const call = this.pending.get(id);
    if (call) clearTimeout(call.timer);
    this.pending.delete(id);
    if (this.pending.size === 0) this.worker?.unref();
  }

  async call(op: "compile" | "render", payload: unknown): Promise<unknown> {
    const started = this.start();
    this.worker?.ref();
    try {
      await started;
    } catch (error) {
      this.stop(error as Error);
      throw error;
    }
    const worker = this.worker!;
    const id = this.nextId++;
    return new Promise((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.stop(new Error(`D2 took longer than ${Math.round(this.timeoutMs / 1000)} s and was stopped`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
      worker.postMessage({ id, op, payload });
    });
  }

  /** Ends the worker and fails whatever was waiting on it. */
  stop(reason = new Error("D2 was stopped")): void {
    const worker = this.worker;
    this.worker = undefined;
    this.ready = undefined;
    for (const [id, call] of this.pending) {
      clearTimeout(call.timer);
      this.pending.delete(id);
      call.reject(reason);
    }
    if (worker) {
      worker.removeAllListeners();
      void worker.terminate();
    }
  }
}

/** D2's compiled diagram, only the parts read here. */
interface D2Url {
  Scheme?: string;
  Opaque?: string;
  Host?: string;
  Path?: string;
  RawQuery?: string;
}
interface D2Shape {
  id: string;
  type?: string;
  label?: string;
  icon?: D2Url | null;
}
interface D2Connection {
  src: string;
  dst: string;
  label?: string;
  srcArrow?: string;
  dstArrow?: string;
}
interface D2Diagram {
  shapes?: D2Shape[] | null;
  connections?: D2Connection[] | null;
  layers?: unknown[] | null;
  scenarios?: unknown[] | null;
  steps?: unknown[] | null;
}
interface D2Compiled {
  diagram: D2Diagram;
  renderOptions?: { themeID?: number; sketch?: boolean; pad?: number };
}

const REMOTE_SCHEMES = /^(https?|ftp|wss?|file)$/i;
const ICON_SCHEMES = /^(aws|gcp|azure|brand|lucide|file|data)$/i;

/** The reference D2 writes into `<image href>`, from the URL it parsed. */
function iconReference(url: D2Url): string {
  const scheme = url.Scheme ?? "";
  if (url.Host) return `${scheme ? `${scheme}:` : ""}//${url.Host}${url.Path ?? ""}`;
  if (scheme) return `${scheme}:${url.Opaque || url.Path || ""}`;
  return `${url.Path ?? ""}${url.RawQuery ? `?${url.RawQuery}` : ""}`;
}

type IconLookup =
  | { ok: true; ref: string }
  | { ok: false; reason: string };

/**
 * diagram-kit never fetches an icon. A reference must name a bundled icon
 * (`aws:`, `gcp:`, `azure:`, `brand:`, `lucide:`), a local file (`file:` or a
 * bare relative path), or an inline `data:` image.
 */
export function d2IconReference(reference: string): IconLookup {
  const trimmed = reference.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1];
  if (trimmed.startsWith("//") || (scheme && REMOTE_SCHEMES.test(scheme) && !/^file:(?!\/\/)/i.test(trimmed)))
    return {
      ok: false,
      reason: `icon ${JSON.stringify(trimmed)} is a URL, and diagram-kit does not fetch anything; use a bundled icon such as aws:lambda or lucide:lock, or a local file:./icon.svg`,
    };
  if (!scheme) return { ok: true, ref: `file:${trimmed}` };
  if (!ICON_SCHEMES.test(scheme))
    return {
      ok: false,
      reason: `icon ${JSON.stringify(trimmed)} uses "${scheme}:", which diagram-kit does not read; use aws:, gcp:, azure:, brand:, lucide:, file:, or data:`,
    };
  return { ok: true, ref: trimmed };
}

function checkIcons(diagram: D2Diagram, baseDir: string | undefined): void {
  const problems: string[] = [];
  for (const shape of diagram.shapes ?? []) {
    if (!shape.icon) continue;
    const reference = iconReference(shape.icon);
    const lookup = d2IconReference(reference);
    if (!lookup.ok) problems.push(`${shape.id}: ${lookup.reason}`);
    else if (!resolveIcon(lookup.ref, baseDir ? { baseDir } : {}))
      problems.push(`${shape.id}: ${explainMissingIcon(lookup.ref, baseDir ? { baseDir } : {})}`);
  }
  if (problems.length) throw new EngineInputError("d2", problems.join("\n"));
}

const ENTRY = "index.d2";

/** D2's errors arrive as a JSON list of `{ errmsg }`; the entry file's name is the CLI's input, so it is dropped. */
function d2Errors(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as { errmsg?: string }[];
    return Array.isArray(parsed) ? parsed.map((entry) => entry.errmsg ?? JSON.stringify(entry)) : [raw];
  } catch {
    return [raw];
  }
}

export function d2ErrorMessage(raw: string): string {
  return d2Errors(raw)
    .map((message) => message.replace(new RegExp(`^${ENTRY.replace(".", "\\.")}:(\\d+):(\\d+):\\s*`), "line $1, column $2: "))
    .join("\n");
}

const MISSING_IMPORT = /failed to import "([^"]+)": file does not exist/g;

/** Reads one imported file, refusing anything outside the entry's directory or that is not D2. */
function readImport(name: string, baseDir: string | undefined): string {
  if (!baseDir) throw new EngineInputError("d2", `D2 import "${name}" needs the diagram to be read from a file`);
  if (!name.endsWith(".d2") || isAbsolute(name))
    throw new EngineInputError("d2", `D2 import "${name}" must be a relative path to a .d2 file`);
  const root = realpathSync(baseDir);
  const wanted = resolve(root, name);
  const outside = (path: string): boolean => {
    const rel = relative(root, path);
    return rel === "" || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel);
  };
  if (outside(wanted)) throw new EngineInputError("d2", `D2 import "${name}" is outside the diagram's directory`);
  let real: string;
  try {
    real = realpathSync(wanted);
  } catch {
    throw new EngineInputError("d2", `D2 import "${name}" does not exist next to the diagram`);
  }
  if (outside(real)) throw new EngineInputError("d2", `D2 import "${name}" links outside the diagram's directory`);
  if (statSync(real).size > MAX_IMPORT_BYTES)
    throw new EngineInputError("d2", `D2 import "${name}" is over ${MAX_IMPORT_BYTES / 1_000_000} MB`);
  return readFileSync(real, "utf8");
}

const FONT_FILES: Record<string, RegExp> = {
  fontRegular: /Inter-Regular\.ttf$/,
  fontItalic: /Inter-Regular\.ttf$/,
  fontSemibold: /Inter-SemiBold\.ttf$/,
  fontBold: /Inter-Bold\.ttf$/,
};

let interFonts: Record<string, string> | undefined;

/** The bundled Inter faces, so D2 sizes boxes with the font PNG and PDF draw. Inter has no italic; regular stands in. */
function d2Fonts(): Record<string, string> {
  if (interFonts) return interFonts;
  const files = fontFiles();
  const fonts: Record<string, string> = {};
  for (const [key, pattern] of Object.entries(FONT_FILES)) {
    const file = files.find((path) => pattern.test(path));
    if (file) fonts[key] = readFileSync(file).toString("base64");
  }
  interFonts = fonts;
  return fonts;
}

/** D2's default theme (0), whose slots a brand profile replaces. */
const D2_THEME: Record<string, string> = {
  N1: "#0A0F25",
  N2: "#676C7E",
  N3: "#9499AB",
  N4: "#CFD2DD",
  N5: "#DEE1EB",
  N6: "#EEF1F8",
  N7: "#FFFFFF",
  B1: "#0D32B2",
  B2: "#0D32B2",
  B3: "#E3E9FD",
  B4: "#E3E9FD",
  B5: "#EDF0FD",
  B6: "#F7F8FE",
  AA2: "#4A6FF3",
  AA4: "#EDF0FD",
  AA5: "#F7F8FE",
  AB4: "#EDF0FD",
  AB5: "#F7F8FE",
};

const TEXT_SLOTS = new Set(["N3", "AA2"]);

function hexDistance(a: string, b: string): number {
  const channels = (hex: string): number[] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
}

/**
 * D2 theme slots from a brand profile: text, lines, frames, and the canvas from
 * the brand theme; every other slot the nearest palette color that keeps text
 * readable (4.5:1 against the canvas for text slots, against the text color for fills).
 */
export function d2ThemeOverrides(brand: Brand): Record<string, string> {
  const palette = [...new Set(Object.values(brand.palette).map((entry) => entry.hex))];
  const { theme } = brand;
  const overrides: Record<string, string> = {
    N1: theme.textColor,
    N2: theme.mutedTextColor,
    N7: theme.background,
    B1: theme.lineColor,
    B2: theme.groupColor,
  };
  for (const [slot, color] of Object.entries(D2_THEME)) {
    if (overrides[slot]) continue;
    const against = TEXT_SLOTS.has(slot) ? theme.background : theme.textColor;
    const readable = palette.filter((hex) => contrastRatio(hex, against) >= 4.5);
    const pool = readable.length ? readable : palette;
    overrides[slot] = pool.reduce((best, hex) => (hexDistance(hex, color) < hexDistance(best, color) ? hex : best));
  }
  return overrides;
}

/** Fill and stroke colors in the drawing that are not in the brand palette. */
function offPalette(svg: string, brand: Brand): string[] {
  const palette = new Set(Object.values(brand.palette).map((entry) => entry.hex));
  const found = new Set<string>();
  for (const match of svg.matchAll(/\s(?:fill|stroke)="(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})"/g)) {
    let hex = match[1]!.toUpperCase();
    if (hex.length === 4) hex = `#${[...hex.slice(1)].map((c) => c + c).join("")}`;
    if (!palette.has(hex)) found.add(hex);
  }
  return [...found].sort();
}

/** Plain-language description for PNG and PDF metadata: what is drawn and what connects to what. */
export function describeD2(diagram: D2Diagram): string {
  const shapes = diagram.shapes ?? [];
  const names = new Map(shapes.map((shape) => [shape.id, (shape.label || shape.id).replace(/\s+/g, " ").trim()]));
  const parts: string[] = [];
  if (shapes.length) parts.push(`${shapes.length} shape${shapes.length === 1 ? "" : "s"}: ${shapes.map((shape) => names.get(shape.id)).join(", ")}.`);
  const links = (diagram.connections ?? []).map((link) => {
    const label = link.label?.replace(/\s+/g, " ").trim();
    return `${names.get(link.src) ?? link.src} to ${names.get(link.dst) ?? link.dst}${label ? ` (${label})` : ""}`;
  });
  if (links.length) parts.push(`Connections: ${links.join("; ")}.`);
  const text = parts.join(" ");
  return text.length > 2000 ? `${text.slice(0, 1997)}...` : text;
}

export interface D2EngineOptions {
  /** Finds the installed package. Tests pass a stand-in. */
  locate?: () => LoadedD2;
  timeoutMs?: number;
}

export interface D2Engine extends DiagramEngine {
  /** Ends D2's worker. It is unref'd between calls, so a script exits without this. */
  dispose(): void;
}

export function createD2Engine(engineOptions: D2EngineOptions = {}): D2Engine {
  const locate = engineOptions.locate ?? locateInstalledD2;
  const checked = (): LoadedD2 => {
    const found = locate();
    if (found.version !== D2_VERSION)
      throw new EngineUnavailableError(
        "d2",
        `diagram-kit is pinned to ${D2_PACKAGE} ${D2_VERSION} but ${found.version} is installed; ${INSTALL_HINT}`,
      );
    return found;
  };
  const runtime = new D2Runtime(checked, engineOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const compile = async (text: string, baseDir: string | undefined, options: Record<string, unknown>): Promise<D2Compiled> => {
    const fs: Record<string, string> = { [ENTRY]: text };
    for (let round = 0; ; round++) {
      try {
        return (await runtime.call("compile", { fs, inputPath: ENTRY, options })) as D2Compiled;
      } catch (error) {
        const message = (error as Error).message;
        if (error instanceof EngineUnavailableError || !message.trimStart().startsWith("[")) throw error;
        const missing = [
          ...new Set(
            d2Errors(message)
              .flatMap((line) => [...line.matchAll(MISSING_IMPORT)])
              .map((match) => match[1]!)
              .filter((name) => !(name in fs)),
          ),
        ];
        if (!missing.length || round >= MAX_IMPORTS) throw new EngineInputError("d2", d2ErrorMessage(message));
        if (Object.keys(fs).length + missing.length > MAX_IMPORTS + 1)
          throw new EngineInputError("d2", `a D2 diagram may import at most ${MAX_IMPORTS} files`);
        for (const name of missing) fs[name] = readImport(name, baseDir);
      }
    }
  };

  const engine = defineSvgEngine({
    id: "d2",
    name: "D2",
    summary: `D2 ${D2_VERSION} (MPL-2.0), run offline from its WASM build. Reads .d2 text with dagre, ELK, or TALA layout; good for architecture and network diagrams with nested containers, sequence diagrams, and SQL tables (ERDs). Optional ~92 MB install: npm run install-d2.`,
    inputs: ["text"],
    languages: [{ id: "d2", name: "D2", extensions: [".d2"] }],
    layouts: D2_LAYOUTS,

    async status(): Promise<EngineStatus> {
      try {
        const found = checked();
        return { available: true, version: found.version };
      } catch (error) {
        return {
          available: false,
          reason:
            error instanceof EngineUnavailableError
              ? error.message.replace(/^the d2 engine is not available: /, "")
              : String(error),
        };
      }
    },

    async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
      if (source.kind !== "text" || source.language !== "d2")
        throw new EngineInputError("d2", "the d2 engine draws D2 text only");
      if (Buffer.byteLength(source.text) > MAX_IMPORT_BYTES)
        throw new EngineInputError("d2", `the D2 source is over ${MAX_IMPORT_BYTES / 1_000_000} MB`);
      const notes: string[] = [];
      const themeOverrides = context.brand ? d2ThemeOverrides(context.brand) : undefined;
      const compiled = await compile(source.text, context.baseDir, {
        ...d2Fonts(),
        ...(context.layout ? { layout: context.layout } : {}),
      });
      const { diagram } = compiled;
      checkIcons(diagram, context.baseDir);
      const boards = ["layers", "scenarios", "steps"].filter((key) => (diagram[key as keyof D2Diagram] as unknown[] | null)?.length);
      if (boards.length) notes.push(`drew the root board only; D2 ${boards.join(", ")} are not drawn`);
      const fileOptions = compiled.renderOptions ?? {};
      if (fileOptions.sketch) notes.push("D2 sketch mode is off: its hand-drawn strokes use filters PDF cannot draw");
      const padSet = /\bpad\s*:/.test(source.text);
      const raw = (await runtime.call("render", {
        diagram,
        options: {
          ...fileOptions,
          sketch: false,
          pad: padSet ? fileOptions.pad : DEFAULT_PAD,
          noXMLTag: true,
          center: false,
          ...(themeOverrides ? { themeID: 0, darkThemeID: null, themeOverrides } : { darkThemeID: null }),
        },
      })) as string;
      if (Buffer.byteLength(raw) > context.maxSvgBytes)
        throw new EngineInputError("d2", `D2 drew more than ${Math.round(context.maxSvgBytes / 1_000_000)} MB of SVG`);
      const icons = new Map<string, ResolvedIcon | null>();
      const prepared = prepareD2Svg(raw, {
        background: context.background,
        iconColor: context.theme.textColor,
        resolveIcon: (reference) => {
          if (!icons.has(reference)) {
            const lookup = d2IconReference(reference);
            icons.set(reference, lookup.ok ? resolveIcon(lookup.ref, context.baseDir ? { baseDir: context.baseDir } : {}) : null);
          }
          return icons.get(reference) ?? null;
        },
      });
      notes.push(...prepared.notes);
      if (context.brand) {
        const stray = offPalette(prepared.svg, context.brand);
        if (stray.length)
          notes.push(`${stray.length} color${stray.length === 1 ? " is" : "s are"} not in the ${context.brand.name} palette: ${stray.join(", ")}`);
      }
      const description = describeD2(diagram);
      return {
        svg: prepared.svg,
        ...(description ? { description } : {}),
        notes,
      };
    },
  });
  return Object.assign(engine, { dispose: () => runtime.stop() });
}

export const d2Engine = createD2Engine();
