import { checkAudit } from "./audit.js";
import { buildAuditPack, type AuditPack } from "./auditPack.js";
import { type Brand, applyBrand, checkBrand, loadBrand } from "./brand.js";
import { type Issue, type PrintPage, checkLayout } from "./check.js";
import { type Layout, layoutDiagram } from "./layout.js";
import { describeLayout } from "./render/describe.js";
import { svgToPdf } from "./render/pdf.js";
import { svgToPng } from "./render/png.js";
import { renderSvg } from "./render/svg.js";
import { parseDiagram } from "./schema.js";

export * from "./schema.js";
export {
  CONTROLS_CSV,
  DATA_CLASS_COLORS,
  MAX_REVIEW_DAYS,
  checkAudit,
  controlTagId,
  evidenceFreshness,
  exhibitKey,
  findRepoRoot,
  loadFrameworkMappings,
  staleCitation,
  type AuditOptions,
  type EvidenceFreshness,
} from "./audit.js";
export {
  buildAuditPack,
  formatAuditPack,
  hasAuditContent,
  type AuditElementRecord,
  type AuditPack,
  type AuditPackOptions,
  type ControlCoverageRow,
} from "./auditPack.js";
export {
  COVERAGE_STATUSES,
  STATUS_STYLE,
  buildControlCoverage,
  buildFrameworkCrosswalk,
  coverageStatus,
  type CoverageBuildOptions,
  type CoverageControl,
  type CoverageDocument,
  type CoverageStatus,
  type CoverageTest,
  type StatusStyle,
} from "./controlCoverage.js";
export {
  diffDiagrams,
  diffDrawioDocuments,
  formatDiff,
  formatDiffMarkdown,
  type DiagramDiff,
  type ElementChange,
} from "./diff.js";
export {
  applyBrand,
  brandColor,
  brandIds,
  checkBrand,
  loadBrand,
  nearestMappableColor,
  nearestMappableFill,
  nearestMappableText,
  nearestPaletteColor,
  wordmarkMisspellings,
  type Brand,
} from "./brand.js";
export { checkLayout, type CheckOptions, type Issue, type PrintPage } from "./check.js";
export {
  ERASER_FONT_SCALE,
  ERASER_STROKE_SCALE,
  importEraser,
  importEraserCode,
  type EraserImportOptions,
  type EraserSyntax,
} from "./eraser.js";
export { importEraserDsl, type EraserDslKind, type EraserDslOptions } from "./eraserDsl.js";
export { importEraserSequence } from "./eraserSequence.js";
export { importEraserErd } from "./eraserErd.js";
export { importEraserBpmn } from "./eraserBpmn.js";
export {
  AttackTreeError,
  importAttackTree,
  importAttackTreeValue,
  layoutAttackTree,
  parseAttackTreeDocument,
  parseAttackTreeText,
  pytmDocument,
  threatDragonDocument,
  type AttackCost,
  type AttackDirection,
  type AttackLevel,
  type AttackMitigation,
  type AttackNode,
  type AttackTreeDocument,
  type AttackTreeOptions,
} from "./attackTree.js";
export { importDrawio, type DrawioImportOptions } from "./drawio.js";
export { exportDrawio, placeForDrawio, type DrawioExportOptions } from "./drawioExport.js";
export {
  MAX_MERMAID_BYTES,
  MAX_MERMAID_DEPTH,
  MAX_MERMAID_EDGES,
  MAX_MERMAID_LINE_CHARS,
  MAX_MERMAID_LINES,
  MAX_MERMAID_NODES,
  assertMermaidLimits,
  importMermaid,
  type MermaidImportOptions,
  type MermaidSyntax,
} from "./mermaid.js";
export {
  MermaidError,
  caretSnippet,
  formatMermaidError,
  type MermaidErrorCode,
  type MermaidErrorPosition,
} from "./mermaidError.js";
export { detectMermaidType, isMermaidPath, type MermaidTypeMatch } from "./mermaidTypes.js";
export {
  MAX_STRUCTURIZR_BYTES,
  STRUCTURIZR_SOURCE_FORMATS,
  exportStructurizrSource,
  importStructurizr,
  listStructurizrViews,
  parseStructurizr,
  structurizrViews,
  type StructurizrImportOptions,
  type StructurizrSourceOptions,
  type StructurizrOptions,
  type StructurizrSourceFormat,
  type StructurizrViewKind,
  type StructurizrViewSummary,
  type StructurizrWorkspace,
} from "./structurizr.js";
export {
  exportStructurizrFileSource,
  importStructurizrFile,
  isStructurizrPath,
  listStructurizrFileViews,
  structurizrIncluder,
} from "./structurizrFile.js";
export { IMPORTERS, getImporter, type DiagramImporter } from "./importers.js";
export {
  enginesFor,
  enginesWith,
  enginesWriting,
  getEngine,
  languageFor,
  listEngines,
  registerEngine,
  renderWithEngine,
  requireFeature,
  unregisterEngine,
} from "./engines/registry.js";
export { NATIVE_MERMAID_TYPES, importModelMermaid, nativeEngine, type ImportedMermaid } from "./engines/native.js";
export { DRAWIO_LANGUAGE, drawioEngine } from "./engines/drawio.js";
export {
  DBML_LANGUAGE,
  DBML_RENDERER_VERSION,
  DbmlEngineError,
  dbmlEngine,
  drawDbml,
  piiCategory,
  type DbmlColumn,
  type DbmlDrawing,
  type DbmlDrawOptions,
  type DbmlSummary,
  type PiiColumn,
} from "./engines/dbml.js";
export {
  DEFAULT_FONT_STACK,
  defineSvgEngine,
  type SvgDrawContext,
  type SvgDrawing,
  type SvgEngineDefinition,
} from "./engines/svgEngine.js";
export {
  PELE_MERMAID_TYPES,
  PELE_VERSION,
  createPeleEngine,
  peleEngine,
  peleVariables,
  type LoadedPele,
  type PeleEngineOptions,
  type PeleModule,
} from "./engines/pele.js";
export {
  DOT_LANGUAGE,
  DotSyntaxError,
  GRAPHVIZ_LAYOUTS,
  GRAPHVIZ_VERSION,
  createGraphvizEngine,
  graphvizEngine,
  type GraphvizEngineOptions,
  type GraphvizModule,
  type LoadedGraphviz,
} from "./engines/graphviz.js";
export {
  D2_LAYOUTS,
  D2_VERSION,
  createD2Engine,
  d2Engine,
  type D2Engine,
  type D2EngineOptions,
  type D2Layout,
  type LoadedD2,
} from "./engines/d2.js";
export {
  VEGA_LANGUAGES,
  VEGA_PACKAGES,
  createVegaEngine,
  remoteReferences,
  vegaEngine,
  type LoadedVega,
  type VegaEngineOptions,
} from "./engines/vega.js";
export {
  ENGINE_FEATURES,
  EngineFeatureError,
  EngineInputError,
  EngineUnavailableError,
  UnknownEngineError,
  featureLabel,
  formatLabel,
  type DiagramEngine,
  type EngineFeature,
  type EngineFormat,
  type EngineInputKind,
  type EngineLanguage,
  type EngineRenderOptions,
  type EngineRenderResult,
  type EngineSource,
  type EngineStatus,
} from "./engines/types.js";
export { flattenCssVariables, type FlattenOptions } from "./render/cssVariables.js";
export { normalizeSvg, type NormalizeOptions, type NormalizeResult } from "./render/normalize.js";
export { MAX_SVG_BYTES, SvgTooLargeError, assertSvgSize } from "./render/svgLimit.js";
export {
  deriveDurations,
  detectIncidentKind,
  importIncident,
  importIncidentText,
  importPagerDutyLog,
  importSlackExport,
  layoutIncidentTimeline,
  parseIncidentTimeline,
  parseIncidentTimelineText,
  parseTimestamp,
  RESPONDER_LANES,
  type DerivedDuration,
  type IncidentImportOptions,
  type IncidentTimeline,
  type MilestoneId,
} from "./incidentTimeline.js";
export {
  importPrivacyMap,
  PrivacyMapError,
  type PrivacyMapOptions,
  type PrivacyView,
} from "./privacyMap.js";
export {
  parseRiskRegister,
  riskHeatmap,
  riskHeatmapDiagram,
  RiskHeatmapError,
  type HeatmapRisk,
  type HeatmapScale,
  type RiskHeatmapOptions,
  type RiskRegister,
  type ScorePair,
} from "./riskHeatmap.js";
export {
  AccessGraphError,
  PASSROLE_LAUNCH_ACTIONS,
  buildAccessGraph,
  type AccessFinding,
  type AccessGraphInput,
  type AccessGraphResult,
} from "./accessGraph.js";
export {
  ATTACK_COPYRIGHT,
  ATTACK_LAYER_FORMAT,
  ATTACK_LICENSE,
  AttackDataError,
  attackHeatmap,
  attackUrl,
  bundledAttackMatrix,
  coverageFromDetections,
  coverageFromLayer,
  exportAttackLayer,
  loadAttackMatrix,
  loadDetections,
  parseAttackLayer,
  parseAttackMatrix,
  parseDetections,
  techniqueMatchesPlatform,
  type AttackHeatmapOptions,
  type AttackHeatmapResult,
  type AttackLayer,
  type AttackMatrix,
  type CoverageLevel,
  type DetectionSet,
  type HeatmapFit,
  type SubtechniqueMode,
} from "./attack.js";
export {
  buildInfraDiagram,
  driftAgainstInventory,
  formatDrift,
  formatDriftMarkdown,
  importInfra,
  parseInventory,
  InventoryError,
  type BuildOptions,
  type DriftReport,
  type InfraKind,
  type Inventory,
  type InventorySource,
} from "./infra/index.js";
export { listIcons, resolveIcon, type IconListing } from "./icons/registry.js";
export type { ResolvedIcon } from "./icons/types.js";
export {
  DEFAULT_THEME,
  layoutDiagram,
  type Arrowhead,
  type EdgeLabel,
  type LaidOutEdge,
  type LaidOutNode,
  type Layout,
  type LayoutOptions,
  type Theme,
} from "./layout.js";
export { describeLayout } from "./render/describe.js";
export { PDF_TIME_LIMIT_MS, PdfConversionError, svgToPdf, type PdfOptions } from "./render/pdf.js";
export { svgToPng, type PngOptions } from "./render/png.js";
export { renderSvg, type SvgOptions } from "./render/svg.js";

export interface RenderOptions {
  /** Directory that relative `file:` icons resolve against. */
  baseDir?: string;
  /** Ignore stored routes and route every connector. */
  reroute?: boolean;
  format?: "svg" | "png" | "pdf";
  /** PNG pixel density. */
  scale?: number;
  /** Paint the theme background. Default true. */
  background?: boolean;
  /** Brand profile id, overriding the diagram's `brand`. `none` renders the house look. */
  brand?: string;
  /** Fail drafts, missing approvers, and expired reviews. See `checkAudit`. */
  forAudit?: boolean;
  /** Overrides the current date for review and evidence freshness checks. */
  today?: Date;
  /** Also check how small the text prints when fitted to this paper size. */
  page?: PrintPage;
  /** Largest SVG to return, in bytes. Default `MAX_SVG_BYTES`. */
  maxSvgBytes?: number;
}

export interface RenderResult {
  layout: Layout;
  issues: Issue[];
  svg: string;
  png?: Buffer;
  /** Vector PDF of the same drawing, with the title and description in the document info. */
  pdf?: Buffer;
  /** The brand profile applied, if any. */
  brand?: Brand;
  /** Controls, evidence, citations, and roles, for an evidence pack. */
  auditPack: AuditPack;
}

/** Validates, lays out, checks, and renders a diagram document in one call. */
export async function renderDiagram(
  input: unknown,
  options: RenderOptions = {},
): Promise<RenderResult> {
  const parsed = parseDiagram(input);
  const brandId = options.brand ?? parsed.brand;
  const brand = brandId && brandId !== "none" ? loadBrand(brandId) : undefined;
  const diagram = brand ? applyBrand(parsed, brand) : parsed;
  const layout = await layoutDiagram(diagram, {
    baseDir: options.baseDir,
    reroute: options.reroute,
  });
  const issues = checkLayout(diagram, layout, { page: options.page });
  if (brand) issues.push(...checkBrand(diagram, brand));
  issues.push(
    ...checkAudit(parsed, {
      baseDir: options.baseDir,
      forAudit: options.forAudit,
      today: options.today,
    }),
  );
  const auditPack = buildAuditPack(parsed, { baseDir: options.baseDir, today: options.today });
  const svg = renderSvg(layout, {
    background: options.background,
    fontFamily: brand?.fonts.stack,
    description: diagram.description,
    ...(options.maxSvgBytes !== undefined ? { maxBytes: options.maxSvgBytes } : {}),
  });
  const described = describeLayout(layout, diagram.description);
  const png =
    options.format === "png"
      ? svgToPng(svg, {
          scale: options.scale,
          title: layout.title,
          description: described,
        })
      : undefined;
  const pdf =
    options.format === "pdf"
      ? svgToPdf(svg, { title: layout.title, description: described })
      : undefined;
  return {
    layout,
    issues,
    svg,
    ...(png ? { png } : {}),
    ...(pdf ? { pdf } : {}),
    ...(brand ? { brand } : {}),
    auditPack,
  };
}
