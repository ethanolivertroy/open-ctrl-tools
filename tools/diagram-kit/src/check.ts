import {
  GRAPHIC_CONTRAST,
  backdropOf,
  contrastRatio,
  formatRatio,
  opaqueHex,
  textBackdrop,
  textContrastMinimum,
} from "./contrast.js";
import { missingGlyphs } from "./fonts.js";
import {
  type Box,
  bottom,
  contains,
  inflate,
  lineUnderLabel,
  MIN_VISIBLE_LINE,
  overlapArea,
  right,
  segmentCrossesBox,
  polylineLength,
  sharedLength,
} from "./geometry.js";
import type { LaidOutNode, Layout, TextLine } from "./layout.js";
import { textLineBox } from "./measure.js";
import { lengthInside, nodeOutline } from "./outline.js";
import type { Diagram, DiagramElement } from "./schema.js";

export interface Issue {
  level: "error" | "warning";
  code:
    | "duplicate-id"
    | "missing-container"
    | "missing-icon"
    | "dangling-edge"
    | "outside-container"
    | "overlap"
    | "text-overflow"
    | "missing-glyph"
    | "title-overlap"
    | "edge-through-node"
    | "edge-through-title"
    | "edge-overlap"
    | "divider-through-node"
    | "label-overlap"
    | "label-hides-edge"
    | "fallback-route"
    | "too-wide"
    | "too-tall"
    | "print-too-small"
    | "lanes-not-stacked"
    | "low-contrast"
    | "brand-off-palette"
    | "brand-contrast"
    | "brand-indistinct"
    | "brand-wordmark"
    | "brand-logo"
    | "invalid-diagram"
    | "chart-warning"
    | "audit-metadata"
    | "audit-not-approved"
    | "dashed-without-role"
    | "role-conflict"
    | "data-class-color"
    | "boundary-scope"
    | "unknown-control"
    | "framework-mapping"
    | "stale-citation"
    | "evidence-mismatch"
    | "missing-host"
    | "unbound-tag"
    | "tag-control"
    | "stale-evidence";
  message: string;
  ids: string[];
}

/** Area below which two boxes count as touching rather than overlapping. */
const OVERLAP_SLACK = 6;
/** Length two connectors may share, such as where they meet at a corner, before they read as one line. */
const SHARED_RUN_SLACK = 10;

/** Width of a typical doc or wiki column that a diagram is scaled down to fit. */
export const DISPLAY_WIDTH = 1600;
/** Height of a slide, or of the screen a reader sees a doc diagram on without scrolling. */
export const DISPLAY_HEIGHT = 900;
/** Smallest text size, in px, that stays readable once the diagram is scaled to a slide. */
export const MIN_SHOWN_TEXT = 8;
/**
 * Width warns above that slide floor. A row that scales to 8.1 px used to pass,
 * which let a 12 px process near 2400 px wide through.
 */
export const MIN_SHOWN_WIDE = 8.2;

/** Printable area at 96 px per inch, inside 0.75 inch margins, portrait. */
const PRINT_AREAS = {
  letter: { width: 7 * 96, height: 9.5 * 96 },
  a4: { width: (210 / 25.4 - 1.5) * 96, height: (297 / 25.4 - 1.5) * 96 },
} as const;
/** Smallest printed text, in px at 96 dpi, that stays readable on paper (6 pt). */
const MIN_PRINTED_TEXT = 8;

export type PrintPage = keyof typeof PRINT_AREAS;

export interface CheckOptions {
  /** Also warn when the diagram, fitted to this paper size in either orientation, prints its text too small. */
  page?: PrintPage;
}

/** Most missing characters to list in one warning. */
const MISSING_GLYPHS_SHOWN = 12;
/** Largest share of a shape's area that a tag pinned to one of its corners may take up. */
const TAG_AREA_SHARE = 0.25;

function drawnText(node: LaidOutNode): TextLine[] {
  switch (node.kind) {
    case "group":
      return node.titleLines;
    case "divider":
      return node.label?.lines ?? [];
    case "icon":
    case "shape":
    case "textbox":
      return node.lines;
    default: {
      const exhaustive: never = node;
      throw new Error(`unknown node ${JSON.stringify(exhaustive)}`);
    }
  }
}

function sizeIssues(layout: Layout, options: CheckOptions): Issue[] {
  const sizes = [
    ...layout.nodes.flatMap((node) => drawnText(node).map((line) => line.fontSize)),
    ...layout.edges.flatMap((edge) => edge.label?.lines.map((line) => line.fontSize) ?? []),
  ];
  const smallest = sizes.length ? Math.min(...sizes) : 0;
  if (smallest <= 0) return [];
  const { width, height } = layout.bounds;
  const size = `${Math.round(width)}x${Math.round(height)} px`;
  const text = `${Math.round(smallest)} px text`;
  const issues: Issue[] = [];
  const shownWide = (smallest * DISPLAY_WIDTH) / width;
  if (width > DISPLAY_WIDTH && shownWide < MIN_SHOWN_WIDE) {
    issues.push({
      level: "warning",
      code: "too-wide",
      message: `diagram is ${size}, so in a ${DISPLAY_WIDTH} px page column its ${text} shows at ${shownWide.toFixed(1)} px; keep it under ${Math.floor((smallest * DISPLAY_WIDTH) / MIN_SHOWN_WIDE)} px wide by wrapping onto more rows or splitting it into parts`,
      ids: [],
    });
  }
  const shownTall = (smallest * DISPLAY_HEIGHT) / height;
  if (height > DISPLAY_HEIGHT && shownTall < MIN_SHOWN_TEXT) {
    issues.push({
      level: "warning",
      code: "too-tall",
      message: `diagram is ${size}, so on a ${DISPLAY_WIDTH}x${DISPLAY_HEIGHT} px slide or screen its ${text} shows at ${shownTall.toFixed(1)} px; keep it under ${Math.floor((smallest * DISPLAY_HEIGHT) / MIN_SHOWN_TEXT)} px tall by wrapping onto more columns or splitting it into parts`,
      ids: [],
    });
  }
  if (options.page) {
    const area = PRINT_AREAS[options.page];
    const fit = (w: number, h: number): number => Math.min(1, w / width, h / height);
    const portrait = fit(area.width, area.height);
    const landscape = fit(area.height, area.width);
    const printed = smallest * Math.max(portrait, landscape);
    if (printed < MIN_PRINTED_TEXT) {
      const orientation = landscape > portrait ? "landscape" : "portrait";
      issues.push({
        level: "warning",
        code: "print-too-small",
        message: `diagram is ${size}, so fitted to a ${options.page} page (${orientation}, 0.75 in margins) its ${text} prints at ${printed.toFixed(1)} px (${((printed * 72) / 96).toFixed(1)} pt); wrap it into a squarer shape, enlarge the text, or split it into parts`,
        ids: [],
      });
    }
  }
  return issues;
}

/**
 * A lane draws its title in a strip down its left side, so lanes read as rows.
 * Two lanes in the same pool that sit side by side read as one lane cut in two.
 */
function laneIssues(layout: Layout): Issue[] {
  const lanesIn = new Map<string | undefined, LaidOutNode[]>();
  for (const node of layout.nodes) {
    if (node.kind !== "group" || node.element.titleStyle !== "lane") continue;
    lanesIn.set(node.containerId, [...(lanesIn.get(node.containerId) ?? []), node]);
  }
  const issues: Issue[] = [];
  for (const lanes of lanesIn.values()) {
    for (let i = 0; i < lanes.length; i++) {
      for (let j = i + 1; j < lanes.length; j++) {
        const a = lanes[i]!.box;
        const b = lanes[j]!.box;
        const sharedRows = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
        if (sharedRows <= Math.min(a.height, b.height) / 2) continue;
        issues.push({
          level: "warning",
          code: "lanes-not-stacked",
          message: `lanes "${lanes[i]!.id}" and "${lanes[j]!.id}" sit side by side; stack lanes as rows, one under another, so each reads across its own band`,
          ids: [lanes[i]!.id, lanes[j]!.id],
        });
      }
    }
  }
  return issues;
}

function isDescendant(layout: Layout, node: LaidOutNode, ancestorId: string): boolean {
  let current = node.containerId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = layout.nodeById.get(current)?.containerId;
  }
  return false;
}

/**
 * A small shape sitting across a corner of a bigger one, such as a control ID
 * tag on a task, is pinned there on purpose. It only hides something when it
 * covers the bigger shape's text or icon.
 */
function pinnedToCorner(tag: LaidOutNode, host: LaidOutNode): boolean {
  if (tag.kind !== "shape" || host.kind !== "shape") return false;
  const { box } = tag;
  const hostBox = host.box;
  if (box.width * box.height > hostBox.width * hostBox.height * TAG_AREA_SHARE) return false;
  if (contains(hostBox, box)) return false;
  const corners = [hostBox.x, right(hostBox)].flatMap((x) =>
    [hostBox.y, bottom(hostBox)].map((y) => ({ x, y, width: 0, height: 0 })),
  );
  if (!corners.some((corner) => contains(box, corner))) return false;
  const content = [...host.lines.map(textLineBox), ...(host.iconBox ? [host.iconBox] : [])];
  return !tag.obstacles.some((covering) =>
    content.some((item) => overlapArea(covering, item) > OVERLAP_SLACK),
  );
}

/**
 * Finds the problems that make a rendered diagram wrong or hard to read:
 * broken references, unknown icons, children spilling out of their group,
 * overlapping elements, connectors drawn through other elements, and labels
 * sitting on top of things.
 */
export function checkLayout(diagram: Diagram, layout: Layout, options: CheckOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const seen = new Map<string, number>();
  for (const element of diagram.elements) seen.set(element.id, (seen.get(element.id) ?? 0) + 1);
  for (const [id, count] of seen) {
    if (count > 1)
      issues.push({
        level: "error",
        code: "duplicate-id",
        message: `id "${id}" is used ${count} times`,
        ids: [id],
      });
  }

  for (const node of layout.nodes) {
    if (!node.containerId) continue;
    const container = layout.nodeById.get(node.containerId);
    if (!container || container.kind !== "group") {
      issues.push({
        level: "error",
        code: "missing-container",
        message: `"${node.id}" has containerId "${node.containerId}", which is not a group`,
        ids: [node.id],
      });
      continue;
    }
    if (!contains(container.box, node.bbox, 2)) {
      issues.push({
        level: "warning",
        code: "outside-container",
        message: `"${node.id}" extends outside its group "${container.id}"`,
        ids: [node.id, container.id],
      });
    }
  }

  issues.push(...sizeIssues(layout, options));
  issues.push(...laneIssues(layout));

  for (const missing of layout.missingIcons) {
    issues.push({
      level: "error",
      code: "missing-icon",
      message: `"${missing.id}" uses ${missing.problem}`,
      ids: [missing.id],
    });
  }
  for (const dangling of layout.danglingEdges) {
    issues.push({
      level: "error",
      code: "dangling-edge",
      message: `relationship "${dangling.id}" points at missing element(s): ${dangling.missing.join(", ")}`,
      ids: [dangling.id, ...dangling.missing],
    });
  }

  const leaves = layout.nodes.filter((node) => node.kind !== "group");
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i]!;
      const b = leaves[j]!;
      if (a.id === b.id) continue;
      let area = 0;
      for (const boxA of a.obstacles)
        for (const boxB of b.obstacles) area += overlapArea(boxA, boxB);
      if (area <= OVERLAP_SLACK) continue;
      const textOnShape =
        (a.kind === "textbox" && b.kind === "shape" && contains(b.box, a.bbox, 1)) ||
        (b.kind === "textbox" && a.kind === "shape" && contains(a.box, b.bbox, 1));
      if (textOnShape || pinnedToCorner(a, b) || pinnedToCorner(b, a)) continue;
      issues.push({
        level: "warning",
        code: "overlap",
        message: `"${a.id}" overlaps "${b.id}"`,
        ids: [a.id, b.id],
      });
    }
  }

  const texts = [
    ...layout.nodes.map((node) => ({ id: node.id, lines: drawnText(node) })),
    ...layout.edges.map((edge) => ({ id: edge.id, lines: edge.label?.lines ?? [] })),
  ];
  for (const { id, lines } of texts) {
    const missing = missingGlyphs(lines.map((line) => line.text).join(""));
    if (missing.length === 0) continue;
    const more = missing.length - MISSING_GLYPHS_SHOWN;
    issues.push({
      level: "warning",
      code: "missing-glyph",
      message:
        `"${id}" uses characters the bundled font cannot draw, which render as empty boxes in a PNG: ` +
        `${missing.slice(0, MISSING_GLYPHS_SHOWN).join(" ")}${more > 0 ? ` and ${more} more` : ""}`,
      ids: [id],
    });
  }

  for (const node of leaves) {
    if (node.kind !== "shape" || !node.overflow) continue;
    const size = (width: number, height: number) => `${Math.round(width)}x${Math.round(height)}`;
    issues.push({
      level: "warning",
      code: "text-overflow",
      message:
        `the text of "${node.id}" does not fit its ${size(node.box.width, node.box.height)} shape; ` +
        `make it about ${size(node.overflow.width, node.overflow.height)} or shorten the text`,
      ids: [node.id],
    });
  }

  for (const group of layout.nodes) {
    if (group.kind !== "group" || !group.titleBox) continue;
    for (const node of layout.nodes) {
      if (node === group || !isDescendant(layout, node, group.id)) continue;
      const boxes = node.kind === "group" ? [node.box] : node.obstacles;
      if (boxes.some((box) => overlapArea(box, group.titleBox!) > OVERLAP_SLACK)) {
        issues.push({
          level: "warning",
          code: "title-overlap",
          message: `"${node.id}" covers the title of group "${group.id}"`,
          ids: [node.id, group.id],
        });
      }
    }
  }

  for (const edge of layout.edges) {
    if (edge.route === "fallback") {
      issues.push({
        level: "warning",
        code: "fallback-route",
        message: `no clear route for "${edge.id}"; drew a direct connector instead`,
        ids: [edge.id],
      });
    }
    const crossed = new Set<string>();
    const crossedTitles = new Set<string>();
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1]!;
      const b = edge.points[i]!;
      for (const node of leaves) {
        if (crossed.has(node.id)) continue;
        // A route that doubles back through its own node is still wrong, but the run that
        // attaches to an endpoint may graze that node's label, whose height depends on fonts.
        const attached =
          (node.id === edge.from && i === 1) ||
          (node.id === edge.to && i === edge.points.length - 1);
        const endpoint = node.id === edge.from || node.id === edge.to;
        if (endpoint && attached) {
          // That run ends on the outline, which for a diamond or an oval lies inside its box.
          const outline = nodeOutline(node);
          const through = outline
            ? lengthInside(a, b, outline) > 2
            : segmentCrossesBox(a, b, inflate(node.box, -2));
          if (through) crossed.add(node.id);
        } else if (node.obstacles.some((box) => segmentCrossesBox(a, b, inflate(box, -2)))) {
          crossed.add(node.id);
        }
      }
      for (const node of layout.nodes) {
        if (node.kind !== "group" || !node.titleBox || node.id === edge.from || node.id === edge.to)
          continue;
        if (segmentCrossesBox(a, b, inflate(node.titleBox, -1))) crossedTitles.add(node.id);
      }
    }
    for (const id of crossed) {
      issues.push({
        level: "warning",
        code: "edge-through-node",
        message: `"${edge.id}" is drawn through "${id}"`,
        ids: [edge.id, id],
      });
    }
    for (const id of crossedTitles) {
      issues.push({
        level: "warning",
        code: "edge-through-title",
        message: `"${edge.id}" is drawn through the title of group "${id}"`,
        ids: [edge.id, id],
      });
    }
  }

  for (let i = 0; i < layout.edges.length; i++) {
    for (let j = i + 1; j < layout.edges.length; j++) {
      const a = layout.edges[i]!;
      const b = layout.edges[j]!;
      const shared = sharedLength(a.points, b.points);
      if (shared > SHARED_RUN_SLACK) {
        issues.push({
          level: "warning",
          code: "edge-overlap",
          message: `"${a.id}" and "${b.id}" are drawn on top of each other for ${Math.round(shared)} px`,
          ids: [a.id, b.id],
        });
      }
    }
  }

  for (const divider of layout.nodes) {
    if (divider.kind !== "divider") continue;
    for (const node of leaves) {
      if (node === divider) continue;
      const crosses = (box: Box) => segmentCrossesBox(divider.start, divider.end, inflate(box, -2));
      if (node.obstacles.some(crosses)) {
        issues.push({
          level: "warning",
          code: "divider-through-node",
          message: `divider "${divider.id}" is drawn through "${node.id}"; move it into a gap between nodes`,
          ids: [divider.id, node.id],
        });
      }
    }
  }

  const labeled = layout.edges.filter((edge) => edge.label);
  const titleBoxes: { id: string; box: Box }[] = layout.nodes.flatMap((node) =>
    node.kind === "group" && node.titleBox ? [{ id: node.id, box: node.titleBox }] : [],
  );
  for (let i = 0; i < labeled.length; i++) {
    const edge = labeled[i]!;
    const box = edge.label!.box;
    for (const node of leaves) {
      if (node.obstacles.some((obstacle) => overlapArea(obstacle, box) > OVERLAP_SLACK)) {
        issues.push({
          level: "warning",
          code: "label-overlap",
          message: `label of "${edge.id}" overlaps "${node.id}"`,
          ids: [edge.id, node.id],
        });
      }
    }
    for (const title of titleBoxes) {
      if (overlapArea(title.box, box) > OVERLAP_SLACK) {
        issues.push({
          level: "warning",
          code: "label-overlap",
          message: `label of "${edge.id}" overlaps the title of group "${title.id}"`,
          ids: [edge.id, title.id],
        });
      }
    }
    const own = lineUnderLabel(edge.points, box, {
      start: edge.startArrow !== null,
      end: edge.endArrow !== null,
    });
    const wanted = Math.min(MIN_VISIBLE_LINE, polylineLength(edge.points) / 2);
    if (own.hidesArrow || (own.covered > 0 && own.visible < wanted)) {
      issues.push({
        level: "warning",
        code: "label-hides-edge",
        message: own.hidesArrow
          ? `label of "${edge.id}" covers its arrowhead; move the label or lengthen the connector`
          : `label of "${edge.id}" leaves ${Math.round(own.visible)} px of its connector showing; move the label or lengthen the connector`,
        ids: [edge.id],
      });
    }
    const inner = inflate(box, -2);
    for (const other of layout.edges) {
      if (other === edge) continue;
      const covers = other.points.some(
        (point, k) => k > 0 && segmentCrossesBox(other.points[k - 1]!, point, inner),
      );
      if (covers) {
        issues.push({
          level: "warning",
          code: "label-overlap",
          message: `label of "${edge.id}" covers connector "${other.id}"`,
          ids: [edge.id, other.id],
        });
      }
    }
    for (let j = i + 1; j < labeled.length; j++) {
      const other = labeled[j]!;
      if (overlapArea(box, other.label!.box) > OVERLAP_SLACK) {
        issues.push({
          level: "warning",
          code: "label-overlap",
          message: `labels of "${edge.id}" and "${other.id}" overlap`,
          ids: [edge.id, other.id],
        });
      }
    }
  }
  issues.push(...contrastIssues(layout));
  return issues;
}

function clip(text: string): string {
  return text.length > 30 ? `${text.slice(0, 29)}…` : text;
}

/**
 * Text below the WCAG 2.1 text minimum against what it is painted on, and
 * shapes and frames whose edge is below 3:1 against what surrounds them, where
 * either the outline or the fill may carry that edge.
 */
function contrastIssues(layout: Layout): Issue[] {
  const page = opaqueHex(layout.theme.background);
  if (!page) return [];
  const byId = new Map<string, DiagramElement>(layout.nodes.map((node) => [node.id, node.element]));
  const issues: Issue[] = [];

  const checkText = (id: string, lines: TextLine[], backdrop: string): void => {
    let worst: { text: string; color: string; ratio: number; needed: number } | undefined;
    for (const line of lines) {
      const color = opaqueHex(line.color);
      if (!color || !line.text.trim()) continue;
      const ratio = contrastRatio(color, backdrop);
      const needed = textContrastMinimum(line.fontSize, line.fontWeight);
      if (ratio < needed && (!worst || ratio / needed < worst.ratio / worst.needed))
        worst = { text: line.text, color, ratio, needed };
    }
    if (worst)
      issues.push({
        level: "warning",
        code: "low-contrast",
        message:
          `"${id}" text "${clip(worst.text)}" is ${worst.color} on ${backdrop}, ${formatRatio(worst.ratio)}; ` +
          `text this size needs ${worst.needed}:1. Darken the text, or lighten what is behind it, until it meets that ratio`,
        ids: [id],
      });
  };

  for (const node of layout.nodes) {
    const lines = drawnText(node);
    checkText(node.id, lines, textBackdrop(node.element, byId, page));
    if (node.kind !== "shape" && node.kind !== "group") continue;
    // WCAG 1.4.11 does not need a boundary that text already identifies; a group's edge marks what it contains.
    if (node.kind === "shape" && lines.some((line) => line.text.trim())) continue;
    const { element } = node;
    const behind = backdropOf(element, byId, page);
    const fill = opaqueHex(element.bgColor);
    if (element.borderStyle === "none") {
      // Without an outline the fill is the edge; a fill identical to its backdrop draws nothing to see.
      if (!fill || fill === behind) continue;
      const fillRatio = contrastRatio(fill, behind);
      if (fillRatio >= GRAPHIC_CONTRAST) continue;
      issues.push({
        level: "warning",
        code: "low-contrast",
        message:
          `"${node.id}" has no outline and its fill ${fill} is ${formatRatio(fillRatio)} against ${behind}; ` +
          `the fill needs ${GRAPHIC_CONTRAST}:1 for the shape's edge to show. Darken the fill until it meets that ratio`,
        ids: [node.id],
      });
      continue;
    }
    const stroke = opaqueHex(element.color ?? layout.theme.groupColor);
    if (!stroke) continue;
    const strokeRatio = contrastRatio(stroke, behind);
    const fillRatio = fill ? contrastRatio(fill, behind) : 1;
    if (strokeRatio >= GRAPHIC_CONTRAST || fillRatio >= GRAPHIC_CONTRAST) continue;
    issues.push({
      level: "warning",
      code: "low-contrast",
      message:
        `"${node.id}" outline ${stroke} is ${formatRatio(strokeRatio)} against ${behind}` +
        `${fill ? ` and its fill ${fill} is ${formatRatio(fillRatio)}` : ""}; ` +
        `the outline or the fill needs ${GRAPHIC_CONTRAST}:1 for the shape's edge to show. Darken the outline or the fill until one of them meets that ratio`,
      ids: [node.id],
    });
  }
  for (const edge of layout.edges) if (edge.label) checkText(edge.id, edge.label.lines, page);
  return issues;
}
