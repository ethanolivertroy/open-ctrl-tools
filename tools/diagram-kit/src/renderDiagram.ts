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
