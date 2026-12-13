import {
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { Command, InvalidArgumentError, Option } from "commander";

import type { HeatmapFit, SubtechniqueMode } from "./attack.js";
import type { Brand } from "./brand.js";
import type { Issue, PrintPage } from "./check.js";
import type {
  DiagramEngine,
  EngineFeature,
  EngineFormat,
  EngineInputKind,
  EngineLanguage,
  EngineRenderResult,
  EngineSource,
} from "./engines/types.js";
import type { EraserSyntax } from "./eraser.js";
import type { IncidentImportOptions } from "./incidentTimeline.js";
import type { InfraKind } from "./infra/index.js";
import type { MermaidSyntax } from "./mermaid.js";
import type { PrivacyView } from "./privacyMap.js";
import type { HeatmapScale } from "./riskHeatmap.js";
import type { Diagram } from "./schema.js";
import type { StructurizrSourceFormat } from "./structurizr.js";

const STRUCTURIZR_SOURCE_FORMATS: readonly StructurizrSourceFormat[] = ["dot", "d2", "plantuml"];
const KNOWN_LANGUAGE_EXTENSIONS: readonly string[] = [
  ".vl.json",
  ".vg.json",
  ".plantuml",
  ".drawio",
  ".dbml",
  ".puml",
  ".dot",
  ".dio",
  ".gv",
  ".d2",
];

function isStructurizrPath(path: string): boolean {
  return /\.dsl$/i.test(path);
}

function isDrawioPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".drawio") || lower.endsWith(".dio");
}

function isMermaidPath(path: string): boolean {
  return /\.(mmd|mermaid)$/i.test(path);
}

function readJson(path: string): unknown {
  return parseJsonText(path, readFileSync(path, "utf8"));
}

function parseJsonText(path: string, text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
}

/** IAM and Okta exports are metadata. A key file is not an export, and the message must not quote it. */
function readExport(path: string): unknown {
  const text = readFileSync(path, "utf8");
  if (/"SecretAccessKey"\s*:/.test(text) || /BEGIN PRIVATE KEY/.test(text))
    throw new Error(`${path} contains credential material. Pass an IAM authorization-details or Okta export, not a key file.`);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
}

function repeat(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

/** Diagram-type headers. `graph` and `flowchart` need a direction, so a node named `graph` is not Mermaid. */
const MERMAID_HEADER =
  /^(?:sequenceDiagram|erDiagram|classDiagram|stateDiagram(?:-v2)?|C4Context|C4Container|(?:graph|flowchart)\s+(?:TD|TB|BT|LR|RL))\b/;

/** First non-empty, non-comment line, so a Mermaid header is visible under a comment. */
function firstStatement(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("%%") || trimmed.startsWith("//")) continue;
    return trimmed;
  }
  return "";
}

/**
 * True when the file opens as Mermaid. A bare word (`actor`, `graph`, `pie`) is a
 * legal Eraser node name, and `name [icon: ...]` is an Eraser property list.
 */
function looksLikeMermaid(text: string): boolean {
  const line = firstStatement(text);
  if (!line || /[[{]/.test(line)) return false;
  if (MERMAID_HEADER.test(line)) return true;
  // `participant Alice` / `actor Alice as Bob`. Not a node declared by name alone.
  if (/^(?:participant|actor)\s+\S/.test(line)) return true;
  // Mermaid sequence messages have no space around the arrow. Eraser requires spaces (`A --> B`).
  if (/\S(?:->>|-->>|->|-->)\S/.test(line)) return true;
  if (/^pie(?:\s+showData|\s+title\b)/.test(line)) return true;
  if (/^(?:gantt|mindmap|timeline)$/.test(line)) {
    return text.split(/\r?\n/).some((row) => /^\s*(?:title|dateFormat|section|axisFormat)\b/.test(row) || /^\s{2,}\S/.test(row));
  }
  return false;
}

/** `import-eraser --syntax` is Eraser diagram-as-code and rejects Mermaid. */
function mermaidHint(path: string): string {
  return (
    `${path} is Mermaid, not Eraser. Import it with ` +
    `${launcherCommand()} import-mermaid ${shellWord(path)} --render --strict. ` +
    "import-eraser --syntax is Eraser diagram-as-code only and rejects Mermaid."
  );
}

/** Reads an Eraser JSON export, pointing diagram-as-code text at `--syntax`. */
function readEraserJson(path: string): unknown {
  const text = readFileSync(path, "utf8").trim();
  if (text && !text.startsWith("{") && !text.startsWith("[")) {
    if (looksLikeMermaid(text)) throw new Error(mermaidHint(path));
    throw new Error(
      `${path} is not JSON; it looks like diagram-as-code, so pass --syntax cloud-architecture|flowchart|sequence|erd|bpmn`,
    );
  }
  return readJson(path);
}

/** Prints what an importer could not carry over. */
function printNotes(diagram: { source?: Record<string, unknown> }): void {
  const notes = diagram.source?.notes;
  if (Array.isArray(notes)) for (const note of notes) console.error(`note: ${String(note)}`);
}

function stem(path: string, lookupLanguage?: (path: string) => EngineLanguage | undefined): string {
  const lower = path.toLowerCase();
  const language = lookupLanguage?.(path);
  const matched =
    language?.extensions.find((candidate) => lower.endsWith(candidate)) ??
    KNOWN_LANGUAGE_EXTENSIONS.find((candidate) => lower.endsWith(candidate));
  if (matched) return basename(path).slice(0, -matched.length);
  return basename(path)
    .replace(/\.(json|mmd|mermaid|dsl)$/i, "")
    .replace(/\.(diagram|eraser)$/i, "");
}

/** A render input, and what its importer could not carry over. */
interface RenderInput {
  source: EngineSource;
  notes: string[];
}

function sourceNotes(diagram: Diagram): string[] {
  const notes = diagram.source?.notes;
  return Array.isArray(notes) ? notes.map(String) : [];
}

/**
 * Reads a render input. A Structurizr `.dsl` file is imported (one view); an
 * extension a registered engine claims (`.dot`) is that language; JSON (by
 * extension or a leading brace) is diagram JSON; a `.mmd`/`.mermaid` file or
 * text that opens with a Mermaid header is Mermaid.
 */
async function readSource(
  path: string,
  engine: DiagramEngine,
  view?: string,
  brand?: string,
): Promise<RenderInput> {
  if (isStructurizrPath(path)) return readStructurizrSource(path, engine, view, brand);
  const { languageFor } = await import("./engines/registry.js");
  const text = readFileSync(path, "utf8");
  const language = languageFor(path);
  if (language) return { source: { kind: "text", language: language.id, text }, notes: [] };
  const trimmed = text.trimStart();
  if (/\.json$/i.test(path) || trimmed.startsWith("{") || trimmed.startsWith("["))
    return { source: { kind: "diagram", value: parseJsonText(path, text) }, notes: [] };
  const { detectMermaidType } = await import("./mermaidTypes.js");
  if (isMermaidPath(path) || detectMermaidType(text)) return { source: { kind: "mermaid", text }, notes: [] };
  throw new Error(
    `${path} is neither diagram JSON, Structurizr DSL (.dsl), nor Mermaid (no diagram header such as flowchart, sequenceDiagram, or C4Context)`,
  );
}

/** `--view` picks a Structurizr view, so it needs at least one `.dsl` input; other inputs ignore it. */
function refuseViewWithoutStructurizr(inputs: string[], view: string | undefined): void {
  if (view !== undefined && !inputs.some(isStructurizrPath))
    throw new Error("--view picks a view of a Structurizr .dsl workspace; none of the inputs is a .dsl file");
}

/**
 * A Structurizr workspace goes to the engine as diagram JSON, or, for an engine
 * that reads DOT, D2, or PlantUML instead, as that language. A brand profile
 * replaces the workspace's own styles, whose colors are outside its palette.
 */
async function readStructurizrSource(
  path: string,
  engine: DiagramEngine,
  view?: string,
  brand?: string,
): Promise<RenderInput> {
  const { exportStructurizrFileSource, importStructurizrFile } = await import("./structurizrFile.js");
  const ignoreStyles = brand !== undefined && brand !== "none";
  const language = engine.inputs.includes("diagram")
    ? undefined
    : engine.languages.find((candidate) => STRUCTURIZR_SOURCE_FORMATS.includes(candidate.id as StructurizrSourceFormat));
  if (language) {
    const notes: string[] = [];
    const text = exportStructurizrFileSource(path, language.id as StructurizrSourceFormat, {
      view,
      ignoreStyles,
      onNote: (note) => notes.push(note),
    });
    if (ignoreStyles) notes.push(`the workspace's styles were left out so the ${brand} brand profile applies`);
    return { source: { kind: "text", language: language.id, text }, notes };
  }
  const diagram = importStructurizrFile(path, { view, ignoreStyles });
  const notes = sourceNotes(diagram);
  if (ignoreStyles) notes.push(`the workspace's styles were left out so the ${brand} brand profile applies`);
  return { source: { kind: "diagram", value: diagram }, notes };
}

/** Refuses a model-only flag on an engine that does not build the model, naming the flag. */
async function refuseUnless(engine: DiagramEngine, feature: EngineFeature, used: boolean | undefined): Promise<void> {
  if (!used) return;
  const { requireFeature } = await import("./engines/registry.js");
  requireFeature(engine, feature);
}

function canonicalPath(path: string): string {
  let current = resolve(path);
  const trailing: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(current), ...trailing);
    } catch {
      const parent = dirname(current);
      if (parent === current) return resolve(path);
      trailing.unshift(basename(current));
      current = parent;
    }
  }
}

/**
 * Decides where each input renders. `--out` names a file for one input and a
 * directory for several (created if needed); two inputs that would write the
 * same file, a target or audit sidecar that would overwrite an input file, or a
 * format that contradicts the file's extension, are an error rather than a
 * silent overwrite or a mislabeled file.
 */
function outputPaths(
  inputs: string[],
  out: string | undefined,
  format: EngineFormat,
  auditSidecar = false,
  lookupLanguage?: (path: string) => EngineLanguage | undefined,
): string[] {
  const many = inputs.length > 1;
  const existingDirectory = out !== undefined && existsSync(out) && statSync(out).isDirectory();
  if (out && many && !existingDirectory && /\.(png|svg|pdf|drawio)$/i.test(out))
    throw new Error(`--out must be a directory when rendering several inputs, not ${out}`);
  const intoDirectory = out !== undefined && (existingDirectory || many || /[\\/]$/.test(out));
  if (out && !intoDirectory) {
    const extension = extname(out).slice(1).toLowerCase();
    if (isFormat(extension) && extension !== format)
      throw new Error(
        `--format ${format} does not match --out ${out}; drop --format or use --out ${out.slice(0, -extension.length)}${format}`,
      );
  }
  const targets = inputs.map((input) =>
    out && !intoDirectory ? out : join(out ?? dirname(input), `${stem(input, lookupLanguage)}.${format}`),
  );
  const inputByCanonical = new Map<string, string>();
  for (const input of inputs) inputByCanonical.set(canonicalPath(input), input);
  const writers = new Map<string, string>();
  const claim = (destination: string, input: string): void => {
    const resolved = canonicalPath(destination);
    const source = inputByCanonical.get(resolved);
    if (source)
      throw new Error(
        `refusing to overwrite input file ${source}; pass -o <path> or --format png|svg|pdf to write elsewhere`,
      );
    const other = writers.get(resolved);
    if (other)
      throw new Error(
        `${other} and ${input} would both write ${destination}; render them to different directories`,
      );
    writers.set(resolved, input);
  };
  targets.forEach((target, index) => {
    const input = inputs[index]!;
    claim(target, input);
    if (auditSidecar) claim(auditSidecarPath(target), input);
  });
  return targets;
}

const WRITE_NO_FOLLOW =
  constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0);

function writeOutput(target: string, data: string | Buffer): void {
  mkdirSync(dirname(resolve(target)), { recursive: true });
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error(`${target} is a symbolic link; refusing to write through it`);
  const fd = openSync(target, WRITE_NO_FOLLOW, 0o666);
  try {
    writeFileSync(fd, data);
  } finally {
    closeSync(fd);
  }
}

const LAUNCHER = fileURLToPath(new URL("../bin/diagram-kit", import.meta.url));

function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * The launcher as a command that runs from the current directory. `diagram-kit`
 * alone is usually not on PATH, so a hint that prints it fails when pasted.
 */
function launcherCommand(): string {
  const path = relative(process.cwd(), LAUNCHER);
  if (path.startsWith("..")) return shellWord(LAUNCHER);
  return shellWord(path.includes(sep) ? path : `.${sep}${path}`);
}

async function describeError(error: unknown): Promise<string> {
  if (error instanceof Error && error.name === "MermaidError") {
    const { MermaidError, formatMermaidError } = await import("./mermaidError.js");
    if (error instanceof MermaidError) return formatMermaidError(error);
  }
  return error instanceof Error ? error.message : String(error);
}

function formatIssue(issue: Issue): string {
  return `  ${issue.level === "error" ? "error  " : "warning"} ${issue.code.padEnd(18)} ${issue.message}`;
}

function report(path: string, issues: Issue[], quiet: boolean): void {
  if (quiet && issues.every((issue) => issue.level !== "error")) return;
  if (issues.length === 0) {
    console.error(`${path}: no issues`);
    return;
  }
  console.error(`${path}:`);
  for (const issue of issues)
    if (!quiet || issue.level === "error") console.error(formatIssue(issue));
}

const notedBrands = new Set<string>();

/** Says once per run that a brand profile is not confirmed yet. */
function noteBrand(brand: Brand | undefined): void {
  if (!brand || brand.status === "confirmed" || notedBrands.has(brand.id)) return;
  notedBrands.add(brand.id);
  console.error(`note: the ${brand.name} brand profile is ${brand.status}. ${brand.statusNote}`);
}

function failed(issues: Issue[], strict: boolean): boolean {
  return issues.some((issue) => issue.level === "error" || (strict && issue.level === "warning"));
}

function parseScale(value: string): number {
  const scale = Number(value);
  if (!Number.isFinite(scale) || scale <= 0 || scale > 8)
    throw new InvalidArgumentError("scale must be greater than 0 and at most 8");
  return scale;
}

function parseLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit <= 0)
    throw new InvalidArgumentError("limit must be a positive whole number");
  return limit;
}

const FORMATS: readonly EngineFormat[] = ["png", "svg", "pdf", "drawio"];

function isFormat(value: string | undefined): value is EngineFormat {
  return FORMATS.includes(value as EngineFormat);
}

/** `--format`, else the `--out` extension, else the engine's default format. */
function inferFormat(out: string | undefined, explicit: string | undefined, engine: DiagramEngine): EngineFormat {
  if (isFormat(explicit)) return explicit;
  const extension = out ? extname(out).slice(1).toLowerCase() : "";
  if (isFormat(extension)) return extension;
  return engine.formats[0] ?? "png";
}

interface RenderFlags {
  out?: string;
  format?: string;
  scale: number;
  transparent?: boolean;
  reroute?: boolean;
  strict?: boolean;
  quiet?: boolean;
  brand?: string;
  /** Write `<picture>.audit.json` beside each render. */
  auditSidecar?: boolean;
  /** Registered engine id. Default `native`. */
  engine?: string;
  /** Layout algorithm, for an engine with several. */
  layout?: string;
  /** Structurizr view key or number, for `.dsl` inputs. */
  view?: string;
}

async function renderFile(input: string, target: string, flags: RenderFlags): Promise<boolean> {
  const { getEngine, renderWithEngine } = await import("./engines/registry.js");
  const engine = getEngine(flags.engine ?? "native");
  const format = inferFormat(target, flags.format, engine);
  await refuseUnless(engine, "audit", flags.auditSidecar);
  const { source, notes } = await readSource(input, engine, flags.view, flags.brand);
  const result = await renderWithEngine(engine.id, source, {
    baseDir: dirname(resolve(input)),
    reroute: flags.reroute,
    format,
    scale: flags.scale,
    background: !flags.transparent,
    brand: flags.brand,
    ...(flags.layout ? { layout: flags.layout } : {}),
  });
  const payload = await outputOf(result, format, engine.id);
  writeOutput(target, payload);
  const sidecar = flags.auditSidecar ? auditSidecarPath(target) : undefined;
  if (sidecar) {
    if (!result.model) throw new Error(`the ${engine.id} engine returned no audit pack for ${input}`);
    writeOutput(sidecar, `${JSON.stringify(result.model.auditPack, null, 2)}\n`);
  }
  if (!flags.quiet) {
    noteBrand(result.brand);
    for (const note of [...notes, ...result.notes]) console.error(`note: ${note}`);
  }
  report(input, result.issues, Boolean(flags.quiet));
  if (!flags.quiet) console.error(`wrote ${target}`);
  if (sidecar && !flags.quiet) console.error(`wrote ${sidecar}`);
  return !failed(result.issues, Boolean(flags.strict));
}

async function outputOf(result: EngineRenderResult, format: EngineFormat, engine: string): Promise<string | Buffer> {
  const payload = ((): string | Buffer | undefined => {
    switch (format) {
      case "svg":
        return result.svg;
      case "png":
        return result.png;
      case "pdf":
        return result.pdf;
      case "drawio":
        return result.drawio;
      default: {
        const exhaustive: never = format;
        return exhaustive;
      }
    }
  })();
  if (payload === undefined) {
    const { formatLabel } = await import("./engines/types.js");
    throw new Error(`the ${engine} engine returned no ${formatLabel(format)}`);
  }
  return payload;
}

/**
 * Sidecar beside the picture. A target with no picture suffix (for example
 * `-o review`) does not match the extension swap, so the JSON is appended
 * rather than written over the picture.
 */
function auditSidecarPath(target: string): string {
  const swapped = target.replace(/\.(png|svg|pdf|drawio)$/i, ".audit.json");
  return swapped === target ? `${target}.audit.json` : swapped;
}

/** Renders every input, reporting a bad file and moving on to the rest. */
async function renderAll(inputs: string[], flags: RenderFlags): Promise<boolean> {
  const { getEngine, languageFor } = await import("./engines/registry.js");
  const engine = getEngine(flags.engine ?? "native");
  await refuseUnless(engine, "audit", flags.auditSidecar);
  await refuseUnless(engine, "reroute", flags.reroute);
  refuseViewWithoutStructurizr(inputs, flags.view);
  const targets = outputPaths(
    inputs,
    flags.out,
    inferFormat(flags.out, flags.format, engine),
    Boolean(flags.auditSidecar),
    languageFor,
  );
  let ok = true;
  for (const [index, input] of inputs.entries()) {
    try {
      ok = (await renderFile(input, targets[index]!, flags)) && ok;
    } catch (error) {
      console.error(`${input}: ${await describeError(error)}`);
      ok = false;
    }
  }
  return ok;
}

const BRAND_HELP =
  "apply a brand profile from brands/ (see `diagram-kit brands`), overriding the file's `brand`; `none` for the house look";

const ENGINE_HELP = "engine that draws the picture (see `diagram-kit engines`)";

const LAYOUT_HELP =
  "layout algorithm, for an engine that offers several (d2: dagre, elk, tala)";
const VIEW_HELP = "for Structurizr .dsl inputs, the view to draw, by key or number (default: the first; see import-structurizr --list-views)";

function addRenderOptions(command: Command): Command {
  return command
    .option("-o, --out <path>", "output file, or a directory when rendering several inputs")
    .addOption(
      new Option(
        "-f, --format <format>",
        "output format (default from --out extension, else the engine's default: png, or .drawio for --engine drawio)",
      ).choices([...FORMATS]),
    )
    .option("-s, --scale <n>", "PNG pixel density", parseScale, 2)
    .option("--transparent", "leave the background transparent")
    .option("--reroute", "ignore stored connector routes and route everything")
    .option("--brand <id>", BRAND_HELP)
    .option("--engine <name>", ENGINE_HELP, "native")
    .option("--layout <name>", LAYOUT_HELP)
    .option("--view <key>", VIEW_HELP)
    .option("-q, --quiet", "only print errors");
}

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

const program = new Command()
  .name("diagram-kit")
  .description(
    "Render architecture and data-flow diagrams from JSON, Structurizr DSL, or Mermaid source to SVG, PNG, or PDF, with a choice of engines.",
  )
  .showHelpAfterError();

addRenderOptions(
  program
    .command("render")
    .description("render one or more diagram files")
    .argument("<inputs...>", "diagram JSON, Structurizr DSL (.dsl), or Mermaid (.mmd) files"),
)
  .option("--strict", "exit non-zero on warnings as well as errors")
  .option(
    "--audit-sidecar",
    "write <picture>.audit.json beside each render: controls, evidence, citations, and roles",
  )
  .action(async (inputs: string[], flags: RenderFlags) => {
    process.exitCode = (await renderAll(inputs, flags)) ? 0 : 1;
  });

program
  .command("check")
  .description("lay out diagrams and report problems without writing output")
  .argument("<inputs...>", "diagram JSON, Structurizr DSL (.dsl), or Mermaid (.mmd) files")
  .option("--json", "print issues as JSON")
  .option("--reroute", "check with every connector re-routed")
  .option("--brand <id>", BRAND_HELP)
  .option("--engine <name>", ENGINE_HELP, "native")
  .option("--layout <name>", LAYOUT_HELP)
  .option("--view <key>", VIEW_HELP)
  .option("--strict", "exit non-zero on warnings as well as errors")
  .option("--for-audit", "also fail drafts, missing approvers, and expired reviews")
  .addOption(
    new Option("--page <size>", "also warn when the text prints too small on this paper").choices([
      "letter",
      "a4",
    ]),
  )
  .action(
    async (
      inputs: string[],
      flags: {
        json?: boolean;
        reroute?: boolean;
        strict?: boolean;
        brand?: string;
        engine: string;
        layout?: string;
        view?: string;
        forAudit?: boolean;
        page?: PrintPage;
      },
    ) => {
      const { getEngine, renderWithEngine } = await import("./engines/registry.js");
      const engine = getEngine(flags.engine);
      await refuseUnless(engine, "audit", flags.forAudit);
      await refuseUnless(engine, "reroute", flags.reroute);
      await refuseUnless(engine, "layout-check", flags.page !== undefined);
      refuseViewWithoutStructurizr(inputs, flags.view);
      if (!engine.features.includes("layout-check") && !flags.json)
        console.error(
          `note: the ${engine.id} engine has no layout checks; check reports only whether each file compiles`,
        );
      let ok = true;
      const all: Record<string, Issue[]> = {};
      for (const input of inputs) {
        let issues: Issue[];
        try {
          const { source, notes } = await readSource(input, engine, flags.view, flags.brand);
          if (!flags.json) for (const note of notes) console.error(`note: ${note}`);
          const result = await renderWithEngine(engine.id, source, {
            baseDir: dirname(resolve(input)),
            reroute: flags.reroute,
            brand: flags.brand,
            forAudit: flags.forAudit,
            page: flags.page,
            ...(flags.layout ? { layout: flags.layout } : {}),
          });
          noteBrand(result.brand);
          issues = result.issues;
        } catch (error) {
          issues = [
            {
              level: "error",
              code: "invalid-diagram",
              message: await describeError(error),
              ids: [],
            },
          ];
        }
        all[input] = issues;
        if (!flags.json) report(input, issues, false);
        ok = !failed(issues, Boolean(flags.strict)) && ok;
      }
      if (flags.json) console.log(JSON.stringify(all, null, 2));
      process.exitCode = ok ? 0 : 1;
    },
  );

function drawioPage(value: string): number | string {
  return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * `diff` and `export-drawio` work on diagram-kit's model. A Mermaid file has to
 * be imported into it first, which only the native engine does.
 */
async function refuseMermaidModelInput(path: string, feature: EngineFeature): Promise<void> {
  if (/\.json$/i.test(path) || isDrawioPath(path) || isStructurizrPath(path)) return;
  const [{ languageFor }, { featureLabel }] = await Promise.all([
    import("./engines/registry.js"),
    import("./engines/types.js"),
  ]);
  const language = languageFor(path);
  if (language)
    throw new Error(
      `${path} is ${language.name}. ${featureLabel(feature)} works on diagram-kit's JSON model, which only the native engine reads; ` +
        `${language.name} files render as pictures only. Redraw it as diagram JSON to use ${featureLabel(feature)}.`,
    );
  const { detectMermaidType } = await import("./mermaidTypes.js");
  if (!isMermaidPath(path) && !detectMermaidType(readFileSync(path, "utf8"))) return;
  throw new Error(
    `${path} is Mermaid. ${featureLabel(feature)} works on diagram-kit's JSON model, so import it with the native engine first: ` +
      `${launcherCommand()} import-mermaid ${shellWord(path)} (flowchart and sequence diagrams only)`,
  );
}

async function loadDiagram(path: string, page?: number | string, view?: string): Promise<Diagram> {
  if (isStructurizrPath(path)) {
    const { importStructurizrFile } = await import("./structurizrFile.js");
    return importStructurizrFile(path, { view });
  }
  if (isDrawioPath(path)) {
    const { importDrawio } = await import("./drawio.js");
    return importDrawio(readFileSync(path, "utf8"), page !== undefined ? { page } : {});
  }
  const { parseDiagram } = await import("./schema.js");
  return parseDiagram(readJson(path));
}

program
  .command("diff")
  .description(
    "list what changed between two versions of a diagram, matching elements by id and ignoring layout",
  )
  .argument("<old>", "diagram JSON, .drawio, or Structurizr .dsl file")
  .argument("<new>", "diagram JSON, .drawio, or Structurizr .dsl file")
  .option("--json", "print the changes as JSON")
  .option("--markdown", "print a markdown change log")
  .option("--exit-code", "exit 1 when the diagrams differ")
  .option("--page <page>", "draw.io page to compare, by number (from 1) or name; default compares every page")
  .option("--view <key>", "Structurizr view to compare, by key or number (default: the first)")
  .option("--engine <name>", "only the native engine compares diagrams; another engine is refused", "native")
  .action(
    async (
      before: string,
      after: string,
      flags: { json?: boolean; markdown?: boolean; exitCode?: boolean; page?: string; view?: string; engine: string },
    ) => {
    const { getEngine, requireFeature } = await import("./engines/registry.js");
    requireFeature(getEngine(flags.engine), "diff");
    for (const path of [before, after]) await refuseMermaidModelInput(path, "diff");
    refuseViewWithoutStructurizr([before, after], flags.view);
    const page = flags.page !== undefined ? drawioPage(flags.page) : undefined;
    if (page !== undefined && !isDrawioPath(before) && !isDrawioPath(after))
      throw new Error("--page applies to .drawio files");
    const { diffDiagrams, diffDrawioDocuments, formatDiff, formatDiffMarkdown } = await import("./diff.js");
    const diff =
      isDrawioPath(before) && isDrawioPath(after)
        ? diffDrawioDocuments(readFileSync(before, "utf8"), readFileSync(after, "utf8"), page)
        : diffDiagrams(await loadDiagram(before, page, flags.view), await loadDiagram(after, page, flags.view));
    const text = flags.json
      ? JSON.stringify(diff, null, 2)
      : flags.markdown
        ? formatDiffMarkdown(diff)
        : formatDiff(diff);
    console.log(text);
    const changed = [diff.diagram, diff.added, diff.removed, diff.changed].some(
      (list) => list.length > 0,
    );
    process.exitCode = flags.exitCode && changed ? 1 : 0;
  },
  );

function infraKind(value: string): InfraKind {
  if (value === "boundary" || value === "network") return value;
  throw new InvalidArgumentError("kind must be boundary or network");
}

program
  .command("import-infra")
  .description(
    "build a boundary or network diagram from a Terraform state, an AWS Config export, or a Cartography node export",
  )
  .argument("<inventory>", "terraform show -json, AWS Config JSON, or a Cartography nodes export")
  .option("-o, --out <path>", "where to write the diagram JSON (default: <inventory>.diagram.json)")
  .addOption(
    new Option("--kind <kind>", "boundary groups subnets into public and private bands; network draws each subnet")
      .choices(["boundary", "network"])
      .argParser(infraKind),
  )
  .option("--name <name>", "name written on the authorization boundary")
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      inventory: string,
      flags: { out?: string; kind?: InfraKind; name?: string; render?: boolean; strict?: boolean },
    ) => {
      const { importInfra } = await import("./infra/index.js");
      const diagram = importInfra(readJson(inventory), {
        kind: flags.kind,
        name: flags.name,
        sourcePath: inventory,
      });
      const target = flags.out ?? join(dirname(inventory), `${stem(inventory)}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      console.error(`wrote ${target}`);
      if (diagram.description) console.error(diagram.description);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("drift")
  .description(
    "compare a diagram with an infrastructure inventory and report added, removed, and changed components",
  )
  .argument("<diagram>", "diagram JSON, usually written by import-infra")
  .argument("<inventory>", "terraform show -json, AWS Config JSON, or a Cartography nodes export")
  .option("--json", "print the drift report as JSON")
  .option("--markdown", "print a markdown change log")
  .addOption(
    new Option("--kind <kind>", "override the diagram kind stored by import-infra")
      .choices(["boundary", "network"])
      .argParser(infraKind),
  )
  .option("--name <name>", "override the boundary name stored by import-infra")
  .action(
    async (
      diagramPath: string,
      inventoryPath: string,
      flags: { json?: boolean; markdown?: boolean; kind?: InfraKind; name?: string },
    ) => {
      const [{ driftAgainstInventory, formatDrift, formatDriftMarkdown }, { parseDiagram }] =
        await Promise.all([import("./infra/index.js"), import("./schema.js")]);
      const report = driftAgainstInventory(parseDiagram(readJson(diagramPath)), readJson(inventoryPath), {
        kind: flags.kind,
        name: flags.name,
        sourcePath: inventoryPath,
      });
      const text = flags.json
        ? JSON.stringify(report, null, 2)
        : flags.markdown
          ? formatDriftMarkdown(report, { diagram: diagramPath, inventory: inventoryPath })
          : formatDrift(report);
      console.log(text);
      process.exitCode = report.drifted ? 1 : 0;
    },
  );

program
  .command("import-eraser")
  .description(
    "convert an Eraser diagram (get_diagram JSON, or diagram-as-code text with --syntax) into a diagram-kit file",
  )
  .argument("<input>", "Eraser JSON, or a text file of Eraser diagram-as-code")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .addOption(
    new Option("--syntax <kind>", "treat the input as Eraser diagram-as-code of this kind").choices(
      ["cloud-architecture", "flowchart", "sequence", "erd", "bpmn", "attack-tree"],
    ),
  )
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        title?: string;
        syntax?: EraserSyntax;
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const { importEraser, importEraserCode } = await import("./eraser.js");
      const diagram = flags.syntax
        ? importEraserCode(readFileSync(input, "utf8"), flags.syntax, { title: flags.title })
        : importEraser(readEraserJson(input), { title: flags.title });
      const target = flags.out ?? join(dirname(input), `${stem(input)}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("import-attack-tree")
  .description(
    "convert an attack tree (indented text, a JSON document, pytm --json, or an OWASP Threat Dragon model) into a diagram-kit file",
  )
  .argument("<input>", "attack tree text or JSON file")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .addOption(
    new Option("--direction <direction>", "top to bottom, left to right, or whichever fits").choices([
      "auto",
      "down",
      "right",
    ]),
  )
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        title?: string;
        direction?: "auto" | "down" | "right";
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const { importAttackTree } = await import("./attackTree.js");
      const diagram = importAttackTree(readFileSync(input, "utf8"), {
        title: flags.title,
        direction: flags.direction,
      });
      const target = flags.out ?? join(dirname(input), `${stem(input)}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("icons")
  .description("search the bundled icons (AWS, Google Cloud, Azure, lucide, brand marks)")
  .argument("[query...]", "words to match")
  .option("-n, --limit <n>", "maximum results", parseLimit, 50)
  .option("--json", "print as JSON")
  .action(async (query: string[], flags: { limit: number; json?: boolean }) => {
    const words = query.join(" ");
    if (!words.trim()) {
      console.error(
        `pass words to search, for example: ${launcherCommand()} icons okta\n` +
          "an empty query is not a search. Icons are listed only for the words you pass, and every word must appear in the name or description.",
      );
      process.exitCode = 1;
      return;
    }
    const { didYouMean, listIcons, suggestIcons } = await import("./icons/registry.js");
    const matches = listIcons(words);
    const results = matches.slice(0, flags.limit);
    if (flags.json) console.log(JSON.stringify(results, null, 2));
    else
      for (const icon of results)
        console.log(icon.detail ? `${icon.ref.padEnd(64)} ${icon.detail}` : icon.ref);
    if (matches.length > results.length)
      console.error(
        `showing ${results.length} of ${matches.length} icons; pass -n ${matches.length} to list them all`,
      );
    if (matches.length === 0) {
      const close = suggestIcons(words);
      let hint = `no icons match "${words}"`;
      if (close.length > 0) hint += `; ${didYouMean(close)}`;
      else if (query.length > 1) {
        const perWord = query
          .map((word) => {
            const hits = listIcons(word)
              .slice(0, 3)
              .map((icon) => icon.ref);
            return `${word}: ${hits.length > 0 ? hits.join(", ") : "no matches"}`;
          })
          .join("; ");
        hint += `; a query matches only when every word appears. Try one word (${perWord})`;
      }
      console.error(hint);
      process.exitCode = 1;
    }
  });

program
  .command("engines")
  .description("list the drawing engines, or show what one engine draws and supports")
  .argument("[id]", "engine to show")
  .option("--json", "print as JSON")
  .action(async (id: string | undefined, flags: { json?: boolean }) => {
    const [{ getEngine, listEngines }, { ENGINE_FEATURES, featureLabel, formatLabel }, { IMPORTERS }] =
      await Promise.all([
        import("./engines/registry.js"),
        import("./engines/types.js"),
        import("./importers.js"),
      ]);
    const chosen = id ? [getEngine(id)] : listEngines();
    const rows = await Promise.all(
      chosen.map(async (engine) => ({
        id: engine.id,
        name: engine.name,
        summary: engine.summary,
        inputs: [...engine.inputs],
        formats: [...engine.formats],
        mermaidTypes: [...engine.mermaidTypes],
        languages: engine.languages.map((language) => ({ ...language, extensions: [...language.extensions] })),
        features: [...engine.features],
        layouts: [...(engine.layouts ?? [])],
        status: await engine.status(),
      })),
    );
    if (flags.json) {
      console.log(JSON.stringify(id ? rows[0] : rows, null, 2));
      return;
    }
    if (!id) {
      for (const row of rows) {
        const state = row.status.available
          ? `available${row.status.version ? ` (${row.status.version})` : ""}`
          : "not installed";
        console.log(`${row.id.padEnd(10)} ${state.padEnd(20)} ${row.summary}`);
      }
      console.log(`\nShow one engine with: ${launcherCommand()} engines <id>`);
      console.log(
        `Structurizr DSL (.dsl) and other formats are imported into these engines' inputs; list them with: ${launcherCommand()} importers`,
      );
      return;
    }
    const row = rows[0]!;
    console.log(`${row.id}: ${row.name}`);
    console.log(row.summary);
    console.log(
      `\nStatus: ${row.status.available ? `available${row.status.version ? `, version ${row.status.version}` : ""}` : `not available. ${row.status.reason}`}`,
    );
    const inputLabel = (kind: EngineInputKind): string => {
      switch (kind) {
        case "diagram":
          return "diagram JSON";
        case "mermaid":
          return "Mermaid";
        case "text":
          return row.languages.map((language) => `${language.name} (${language.extensions.join(", ")})`).join(", ");
        default: {
          const exhaustive: never = kind;
          return String(exhaustive);
        }
      }
    };
    console.log(`Inputs: ${row.inputs.map(inputLabel).join(", ")}`);
    console.log(`Writes: ${row.formats.map(formatLabel).join(", ")} (default ${formatLabel(row.formats[0]!)})`);
    if (row.inputs.includes("mermaid")) console.log(`Mermaid types: ${row.mermaidTypes.join(", ")}`);
    if (row.layouts.length) console.log(`Layouts (--layout): ${row.layouts.join(", ")} (default ${row.layouts[0]})`);
    const fed = IMPORTERS.filter(
      (importer) =>
        importer.direct &&
        (row.inputs.includes("diagram") || importer.emits.some((id) => row.languages.some((language) => language.id === id))),
    );
    if (fed.length)
      console.log(`Also reads: ${fed.map((importer) => `${importer.name} (${importer.extensions.join(", ")})`).join(", ")}`);
    console.log("\nFeatures:");
    for (const feature of ENGINE_FEATURES)
      console.log(`  ${row.features.includes(feature) ? "yes" : "no "}  ${featureLabel(feature)}`);
  });

program
  .command("importers")
  .description("list the importers that turn other tools' files into diagram-kit's JSON model")
  .argument("[id]", "importer to show")
  .option("--json", "print as JSON")
  .action(async (id: string | undefined, flags: { json?: boolean }) => {
    const { IMPORTERS, getImporter } = await import("./importers.js");
    const chosen = id ? [getImporter(id)] : [...IMPORTERS];
    if (flags.json) {
      console.log(JSON.stringify(id ? chosen[0] : chosen, null, 2));
      return;
    }
    for (const importer of chosen) {
      const extensions = importer.extensions.length ? ` (${importer.extensions.join(", ")})` : "";
      console.log(`${importer.id.padEnd(12)} ${importer.command.padEnd(20)} ${importer.name}${extensions}`);
      console.log(`${" ".repeat(34)}${importer.summary}`);
      if (importer.direct)
        console.log(`${" ".repeat(34)}render, check, diff, and export-drawio read it directly.`);
      if (importer.emits.length)
        console.log(`${" ".repeat(34)}Also writes text for engines that read: ${importer.emits.join(", ")}.`);
    }
  });

program
  .command("brands")
  .description("list the brand profiles, or show one profile's palette, fonts, and rules")
  .argument("[id]", "brand profile to show")
  .option("--json", "print as JSON")
  .action(async (id: string | undefined, flags: { json?: boolean }) => {
    const { brandIds, loadBrand } = await import("./brand.js");
    if (!id) {
      const brands = brandIds().map(loadBrand);
      if (flags.json) {
        console.log(JSON.stringify(brands, null, 2));
        return;
      }
      for (const brand of brands) console.log(`${brand.id.padEnd(16)} ${brand.name} (${brand.status})`);
      return;
    }
    const brand = loadBrand(id);
    if (flags.json) {
      console.log(JSON.stringify(brand, null, 2));
      return;
    }
    console.log(`${brand.name} (${brand.status})`);
    if (brand.status !== "confirmed") console.log(brand.statusNote);
    console.log("\nPalette:");
    for (const [name, color] of Object.entries(brand.palette))
      console.log(`  ${name.padEnd(10)} ${color.hex}  ${color.use}`);
    console.log(`\nFonts: ${brand.fonts.stack}\n  ${brand.fonts.note}`);
    console.log(`\nName: ${brand.naming.preferred}. ${brand.naming.note}`);
    console.log(`\nLogo: ${brand.logo.note}`);
    console.log("\nSources:");
    for (const source of brand.sources)
      console.log(`  ${source.name}: ${source.url}\n    ${source.used}`);
  });

program
  .command("import-drawio")
  .description("convert a draw.io / diagrams.net file into a diagram-kit file")
  .argument("<input>", ".drawio file")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .option(
    "--font-scale <n>",
    "scale for every font size (default 0.9, or Eraser's scale for Eraser exports)",
    parseScale,
  )
  .option("--page <page>", "page to import, by number (from 1) or name (default: the first)")
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        title?: string;
        fontScale?: number;
        page?: string;
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const { importDrawio } = await import("./drawio.js");
      const diagram = importDrawio(readFileSync(input, "utf8"), {
        title: flags.title,
        fontScale: flags.fontScale,
        ...(flags.page !== undefined
          ? { page: /^\d+$/.test(flags.page) ? Number(flags.page) : flags.page }
          : {}),
      });
      const target =
        flags.out ?? join(dirname(input), `${stem(input).replace(/\.drawio$/i, "")}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("import-incident")
  .description(
    "convert an incident timeline (YAML or JSON) or a Slack export or PagerDuty log into a diagram-kit timeline",
  )
  .argument("<input>", "timeline YAML/JSON, a Slack channel export, or a PagerDuty log_entries payload")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .option(
    "--timezone <zone>",
    "IANA zone for Slack and PagerDuty instants (default UTC, printed on the axis)",
  )
  .addOption(
    new Option("--kind <kind>", "which file shape this is, when it is not obvious").choices([
      "timeline",
      "slack",
      "pagerduty",
    ]),
  )
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        title?: string;
        timezone?: string;
        kind?: IncidentImportOptions["kind"];
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const { importIncidentText, layoutIncidentTimeline } = await import("./incidentTimeline.js");
      const diagram = layoutIncidentTimeline(
        importIncidentText(readFileSync(input, "utf8"), {
          title: flags.title,
          timezone: flags.timezone,
          kind: flags.kind,
        }),
      );
      const target =
        flags.out ??
        join(dirname(input), `${stem(input).replace(/\.(ya?ml|json)$/i, "")}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("import-mermaid")
  .description("convert a Mermaid flowchart or sequence diagram into a diagram-kit file")
  .argument("<input>", "Mermaid text file")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .addOption(
    new Option("--syntax <kind>", "used when the file has no flowchart or sequenceDiagram header").choices([
      "flowchart",
      "sequence",
    ]),
  )
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: { out?: string; title?: string; syntax?: MermaidSyntax; render?: boolean; strict?: boolean },
    ) => {
      const { importMermaid } = await import("./mermaid.js");
      const diagram = importMermaid(readFileSync(input, "utf8"), {
        title: flags.title,
        syntax: flags.syntax,
      });
      const target =
        flags.out ??
        join(dirname(input), `${stem(input).replace(/\.(mmd|mermaid|md)$/i, "")}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("import-structurizr")
  .description("convert one view of a Structurizr DSL (C4) workspace into a diagram-kit file, without Java")
  .argument("<input>", "Structurizr DSL workspace (.dsl)")
  .option("-o, --out <path>", "where to write the output (default: <input>.diagram.json, or <input>.<ext> with --emit)")
  .option("--view <key>", "view to import, by key or number (default: the first)")
  .option("--list-views", "print the workspace's views and exit")
  .option("--title <title>", "diagram title (default: the view's title)")
  .option("--ignore-styles", "leave out the workspace's styles so the house look or --brand applies")
  .addOption(
    new Option("--emit <language>", "write DOT, D2, or C4-PlantUML text for that engine instead of diagram JSON").choices([
      ...STRUCTURIZR_SOURCE_FORMATS,
    ]),
  )
  .option("--render", "also render a PNG next to the output (diagram JSON only)")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        view?: string;
        listViews?: boolean;
        title?: string;
        ignoreStyles?: boolean;
        emit?: StructurizrSourceFormat;
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const { exportStructurizrFileSource, importStructurizrFile, listStructurizrFileViews } =
        await import("./structurizrFile.js");
      if (flags.listViews) {
        for (const view of listStructurizrFileViews(input))
          console.log(`${String(view.number).padStart(2)}  ${view.key.padEnd(24)} ${view.title}`);
        return;
      }
      const options = { view: flags.view, title: flags.title, ignoreStyles: flags.ignoreStyles };
      if (flags.emit) {
        if (flags.render) throw new Error("--render draws diagram JSON; render the --emit output with its engine instead");
        const extension = flags.emit === "plantuml" ? "puml" : flags.emit;
        const target = flags.out ?? join(dirname(input), `${stem(input)}.${extension}`);
        writeOutput(
          target,
          exportStructurizrFileSource(input, flags.emit, { ...options, onNote: (note) => console.error(`note: ${note}`) }),
        );
        console.error(`wrote ${target}`);
        return;
      }
      const diagram = importStructurizrFile(input, options);
      const target = flags.out ?? join(dirname(input), `${stem(input)}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("import-privacy-map")
  .description("turn a data-inventory export into a privacy map or a subprocessor view")
  .argument("<input>", "JSON export shaped like a Vanta data inventory")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .addOption(new Option("--view <view>", "which picture to draw").choices(["map", "subprocessors"]).default("map"))
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: { out?: string; title?: string; view?: PrivacyView; render?: boolean; strict?: boolean },
    ) => {
      const { importPrivacyMap } = await import("./privacyMap.js");
      const diagram = importPrivacyMap(readJson(input), { title: flags.title, view: flags.view });
      const target =
        flags.out ?? join(dirname(input), `${stem(input).replace(/\.diagram$/i, "")}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("access-graph")
  .description("who can reach a resource, from Okta app assignments and IAM get-account-authorization-details JSON")
  .option("--aws <file>", "get-account-authorization-details JSON, once per account", repeat, [])
  .option("--okta <file>", "Okta groups, users, and AWS app assignments")
  .option("--target <arn>", "resource ARN or name to focus on (repeat for several)", repeat, [])
  .option("--expand-users", "draw every user instead of collapsing a shared path")
  .option("--include-service-linked", "include service-linked roles")
  .option("--title <title>", "diagram title")
  .option("-o, --out <path>", "where to write the diagram JSON")
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (flags: {
      aws: string[];
      okta?: string;
      target: string[];
      expandUsers?: boolean;
      includeServiceLinked?: boolean;
      title?: string;
      out?: string;
      render?: boolean;
      strict?: boolean;
    }) => {
      if (flags.aws.length === 0 && !flags.okta)
        throw new Error("pass --aws with get-account-authorization-details JSON, --okta with a groups bundle, or both");
      const { buildAccessGraph } = await import("./accessGraph.js");
      const sources = [...flags.aws, ...(flags.okta ? [flags.okta] : [])];
      const { diagram, findings, omitted } = buildAccessGraph({
        aws: flags.aws.map(readExport),
        ...(flags.okta ? { okta: readExport(flags.okta) } : {}),
        targets: flags.target,
        expandUsers: flags.expandUsers,
        includeServiceLinked: flags.includeServiceLinked,
        title: flags.title,
        sources: sources.map((path) => basename(path)),
      });
      const first = sources[0]!;
      const target = flags.out ?? join(dirname(first), "access-graph.diagram.json");
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      for (const finding of findings)
        console.error(`finding: ${finding.kind} ${finding.who} ${finding.detail}`);
      console.error(`${findings.length} findings, ${omitted} omitted`);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

program
  .command("export-drawio")
  .description("write a diagram-kit file as draw.io XML so it can be edited and imported back")
  .argument("<input>", "diagram JSON or Structurizr .dsl file")
  .option("-o, --out <path>", "where to write the .drawio file (default: <input>.drawio)")
  .option("--view <key>", VIEW_HELP)
  .option("--engine <name>", "native or drawio; an engine without .drawio export is refused", "native")
  .action(async (input: string, flags: { out?: string; view?: string; engine: string }) => {
    const { getEngine, requireFeature } = await import("./engines/registry.js");
    requireFeature(getEngine(flags.engine), "drawio-export");
    await refuseMermaidModelInput(input, "drawio-export");
    refuseViewWithoutStructurizr([input], flags.view);
    const diagram = await loadDiagram(input, undefined, flags.view);
    if (isStructurizrPath(input)) printNotes(diagram);
    const [{ layoutDiagram }, { exportDrawio, placeForDrawio }] = await Promise.all([
      import("./layout.js"),
      import("./drawioExport.js"),
    ]);
    const layout = await layoutDiagram(diagram, { baseDir: dirname(resolve(input)) });
    const xml = exportDrawio(placeForDrawio(diagram, layout), { title: diagram.title });
    const target = flags.out ?? join(dirname(input), `${stem(input)}.drawio`);
    writeOutput(target, xml);
    console.error(`wrote ${target}`);
  });

function parseHeatmapScale(value: string): HeatmapScale {
  if (value === "3" || value === "5") return Number(value) as HeatmapScale;
  throw new InvalidArgumentError("scale must be 3 or 5");
}

program
  .command("risk-heatmap")
  .description(
    "draw a likelihood-by-impact heatmap from a Vanta-shaped risk scenario export (JSON in, diagram JSON out)",
  )
  .argument("<input>", "risk scenario JSON: a Vanta list response, or an array of scenarios")
  .option("-o, --out <path>", "where to write the diagram-kit JSON (default: <input>.diagram.json)")
  .option("--title <title>", "diagram title")
  .addOption(new Option("--scale <n>", "grid size").choices(["3", "5"]).argParser(parseHeatmapScale))
  .option("--include-archived", "draw scenarios marked archived")
  .option("--render", "also render a PNG next to the output")
  .option("--strict", "with --render, exit non-zero on warnings as well as errors")
  .action(
    async (
      input: string,
      flags: {
        out?: string;
        title?: string;
        scale?: HeatmapScale;
        includeArchived?: boolean;
        render?: boolean;
        strict?: boolean;
      },
    ) => {
      const text = readFileSync(input, "utf8").trim();
      if (!text.startsWith("{") && !text.startsWith("["))
        throw new Error(
          `${input} is not a JSON risk export. Vanta's API and the listRiskScenarios tool return JSON; save that response and pass the file here.`,
        );
      const { riskHeatmap } = await import("./riskHeatmap.js");
      const diagram = riskHeatmap(readJson(input), {
        title: flags.title,
        scale: flags.scale,
        includeArchived: flags.includeArchived,
      });
      const target = flags.out ?? join(dirname(input), `${stem(input)}.diagram.json`);
      writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
      printNotes(diagram);
      console.error(`wrote ${target}`);
      if (flags.render) {
        const ok = await renderFile(target, outputPaths([target], undefined, "png")[0]!, {
          scale: 2,
          strict: flags.strict,
        });
        process.exitCode = ok ? 0 : 1;
      }
    },
  );

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

const CLASSIFICATIONS = ["public", "customer-shareable", "internal", "confidential"] as const;

async function writeAttackHeatmap(
  label: string,
  flags: {
    detections?: string;
    layer?: string;
    matrix?: string;
    platform?: string[];
    subtechniques?: SubtechniqueMode;
    fit?: HeatmapFit;
    title?: string;
    classification?: (typeof CLASSIFICATIONS)[number];
    out?: string;
    png?: string;
    svg?: string;
    pdf?: string;
    page?: PrintPage;
  },
): Promise<void> {
  if (flags.detections && flags.layer) throw new Error("pass --detections or --layer, not both");
  const { attackHeatmap, bundledAttackMatrix, loadAttackMatrix, loadDetections } = await import("./attack.js");
  const matrix = flags.matrix ? loadAttackMatrix(flags.matrix) : bundledAttackMatrix();
  const detections = flags.detections ? loadDetections(flags.detections) : undefined;
  const layer = flags.layer ? readJson(flags.layer) : undefined;
  const result = attackHeatmap({
    matrix,
    detections,
    layer,
    platforms: flags.platform,
    subtechniques: flags.subtechniques,
    fit: flags.fit,
    title: flags.title,
    classification: flags.classification,
  });
  for (const note of result.notes) console.error(`note: ${note}`);
  const json = `${JSON.stringify(result.diagram, null, 2)}\n`;
  if (flags.out) writeOutput(flags.out, json);
  else if (!flags.png && !flags.svg && !flags.pdf) process.stdout.write(json);
  if (!flags.png && !flags.svg && !flags.pdf) return;
  const { renderDiagram } = await import("./renderDiagram.js");
  const rendered = await renderDiagram(result.diagram, { scale: 2, page: flags.page });
  report(label, rendered.issues, false);
  if (failed(rendered.issues, true)) {
    process.exitCode = 1;
    return;
  }
  if (flags.svg) {
    writeOutput(flags.svg, rendered.svg);
    console.error(`wrote ${flags.svg}`);
  }
  if (flags.png || flags.pdf) {
    const { describeLayout } = await import("./render/describe.js");
    const description = describeLayout(rendered.layout, result.diagram.description);
    if (flags.png) {
      const { svgToPng } = await import("./render/png.js");
      writeOutput(flags.png, svgToPng(rendered.svg, { scale: 2, title: rendered.layout.title, description }));
      console.error(`wrote ${flags.png}`);
    }
    if (flags.pdf) {
      const { svgToPdf } = await import("./render/pdf.js");
      writeOutput(flags.pdf, svgToPdf(rendered.svg, { title: rendered.layout.title, description }));
      console.error(`wrote ${flags.pdf}`);
    }
  }
}

function addAttackView(command: Command): Command {
  return command
    .option("--detections <file>", "rules JSON mapping technique IDs to none, partial, or full")
    .option("--layer <file>", "MITRE ATT&CK Navigator layer JSON (v4.x) to color from")
    .option("--matrix <file>", "ATT&CK matrix JSON or a STIX bundle (default: the bundled Enterprise subset)")
    .option("--platform <name>", "keep techniques for this platform; repeat to combine", collect, [])
    .addOption(
      new Option("--subtechniques <mode>", "expanded, collapsed, or auto").choices([
        "expanded",
        "collapsed",
        "auto",
      ]),
    )
    .addOption(new Option("--fit <fit>", "screen (doc column) or print (US Letter)").choices(["screen", "print"]))
    .option("--title <text>", "diagram title")
    .addOption(new Option("--classification <level>", "banner and audit classification").choices(CLASSIFICATIONS))
    .option("-o, --out <path>", "write the diagram JSON here (default: stdout)")
    .option("--png <path>", "also render a PNG")
    .option("--svg <path>", "also render an SVG")
    .option("--pdf <path>", "also render a PDF")
    .addOption(new Option("--page <size>", "also warn when text prints too small").choices(["letter", "a4"]));
}

addAttackView(
  program
    .command("attack-heatmap")
    .description(
      "draw an ATT&CK tactic heatmap colored by detection coverage (none, partial, full)",
    ),
).action(async (flags) => {
  await writeAttackHeatmap("attack-heatmap", flags);
});

addAttackView(
  program
    .command("import-attack-layer")
    .description("read a MITRE ATT&CK Navigator layer JSON file and draw it as a coverage heatmap")
    .argument("<layer>", "Navigator layer JSON"),
).action(async (layer: string, flags) => {
  await writeAttackHeatmap(layer, { ...flags, layer: flags.layer ?? layer });
});

program
  .command("export-attack-layer")
  .description("write detection coverage as a MITRE ATT&CK Navigator layer JSON file (format 4.5)")
  .option("--detections <file>", "rules JSON mapping technique IDs to coverage")
  .option("--matrix <file>", "ATT&CK matrix JSON or a STIX bundle (default: the bundled Enterprise subset)")
  .option("--platform <name>", "only include techniques for this platform; repeat to combine", collect, [])
  .option("--name <text>", "layer name")
  .option("-o, --out <path>", "where to write the layer JSON (default: stdout)")
  .action(
    async (flags: { detections?: string; matrix?: string; platform?: string[]; name?: string; out?: string }) => {
      const { bundledAttackMatrix, exportAttackLayer, loadAttackMatrix, loadDetections } =
        await import("./attack.js");
      const matrix = flags.matrix ? loadAttackMatrix(flags.matrix) : bundledAttackMatrix();
      const detections = flags.detections ? loadDetections(flags.detections) : undefined;
      const layer = exportAttackLayer({
        matrix,
        detections,
        platforms: flags.platform,
        name: flags.name,
      });
      const json = `${JSON.stringify(layer, null, 2)}\n`;
      if (flags.out) {
        writeOutput(flags.out, json);
        console.error(`wrote ${flags.out}`);
      } else process.stdout.write(json);
    },
  );

async function writeBuiltDiagram(
  input: string,
  out: string | undefined,
  suffix: string,
  build: (data: unknown, sourceName: string) => Diagram,
): Promise<void> {
  const { readStructuredFile } = await import("./structuredFile.js");
  const diagram = build(readStructuredFile(input), input);
  const target = out ?? join(dirname(input), `${stem(input)}.${suffix}.json`);
  writeOutput(target, `${JSON.stringify(diagram, null, 2)}\n`);
  console.error(`wrote ${target}; render it with: ${launcherCommand()} render ${shellWord(target)} --strict`);
}

program
  .command("control-coverage")
  .description("build a control coverage heatmap from a Vanta-shaped controls export (JSON or YAML)")
  .argument("<file>", "controls, tests, and evidence export")
  .option("-o, --out <path>", "where to write the diagram JSON")
  .action(async (input: string, flags: { out?: string }) => {
    const { buildControlCoverage } = await import("./controlCoverage.js");
    await writeBuiltDiagram(input, flags.out, "coverage", (data, sourceName) =>
      buildControlCoverage(data, { sourceName }),
    );
  });

program
  .command("framework-crosswalk")
  .description("build a SOC 2, ISO 27001, and NIST 800-53 crosswalk from a mappings file (JSON or YAML)")
  .argument("<file>", "control to requirement mappings")
  .option("-o, --out <path>", "where to write the diagram JSON")
  .action(async (input: string, flags: { out?: string }) => {
    const { buildFrameworkCrosswalk } = await import("./controlCoverage.js");
    await writeBuiltDiagram(input, flags.out, "crosswalk", (data, sourceName) =>
      buildFrameworkCrosswalk(data, { sourceName }),
    );
  });

program
  .command("schema")
  .description("print the JSON Schema for diagram files")
  .action(async () => {
    const { diagramJsonSchema } = await import("./schema.js");
    console.log(JSON.stringify(diagramJsonSchema(), null, 2));
  });

program
  .command("init")
  .description("write a starter diagram to edit")
  .argument("<path>", "file to create")
  .action(async (path: string) => {
    if (existsSync(path)) throw new Error(`${path} already exists`);
    const { STARTER_DIAGRAM } = await import("./starter.js");
    writeOutput(path, `${JSON.stringify(STARTER_DIAGRAM, null, 2)}\n`);
    console.error(
      `${path} is a fictional example (a web app on AWS). Replace every element before it stands for a real system. ` +
        "diagram-kit check --for-audit fails a draft on purpose; do not set audit.status to approved yourself.",
    );
    console.error(
      `wrote ${path}; render it with: ${launcherCommand()} render ${shellWord(path)} --strict`,
    );
  });

addRenderOptions(
  program
    .command("watch")
    .description(
      "re-render a diagram every time the file changes, until Ctrl-C; exits 1 if the first render fails",
    )
    .argument("<input>", "diagram JSON, Structurizr DSL (.dsl), or Mermaid (.mmd) file"),
).action(async (input: string, flags: RenderFlags) => {
  const { getEngine, languageFor } = await import("./engines/registry.js");
  const engine = getEngine(flags.engine ?? "native");
  await refuseUnless(engine, "reroute", flags.reroute);
  refuseViewWithoutStructurizr([input], flags.view);
  const target = outputPaths([input], flags.out, inferFormat(flags.out, flags.format, engine), false, languageFor)[0]!;
  const run = async (): Promise<boolean> => {
    try {
      await renderFile(input, target, flags);
      return true;
    } catch (error) {
      console.error(`${input}: ${await describeError(error)}`);
      return false;
    }
  };
  if (!(await run())) {
    process.exitCode = 1;
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  // Editors often save by renaming a new file over the old one, which ends a watch on the
  // file itself, so watch its directory instead. A .dsl workspace also reads its includes,
  // which stay inside that directory tree, so watch the tree and the files the last render read.
  const dir = realpathSync(dirname(resolve(input)));
  const structurizr = isStructurizrPath(input);
  const structurizrDeps = structurizr
    ? (await import("./structurizrFile.js")).structurizrFileDependencies
    : undefined;
  let names = new Set([basename(input)]);
  const track = (): void => {
    if (structurizrDeps)
      names = new Set([basename(input), ...structurizrDeps(input).map((path) => relative(dir, path))]);
  };
  track();
  watch(dir, { recursive: structurizr }, (_event, changed) => {
    if (changed !== null && !names.has(changed)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run().then(track), 150);
  });
  if (!flags.quiet) console.error(`watching ${input}`);
});

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
