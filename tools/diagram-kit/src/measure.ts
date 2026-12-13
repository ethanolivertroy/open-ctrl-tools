import {
  contrastRatio,
  mostContrasting,
  opaqueHex,
  textBackdrop,
  textContrastMinimum,
} from "./contrast.js";
import {
  baselineOffset,
  lineHeight,
  measureText,
  substituteMissingGlyphs,
  wrapText,
} from "./fonts.js";
import { type Box, bottom, right, union } from "./geometry.js";
import { resolveIcon } from "./icons/registry.js";
import type { ResolvedIcon } from "./icons/types.js";
import type {
  DiagramElement,
  DividerElement,
  GroupElement,
  IconElement,
  NodeElement,
  ShapeElement,
  TextSpec,
  TextboxElement,
} from "./schema.js";

export interface Theme {
  background: string;
  textColor: string;
  mutedTextColor: string;
  lineColor: string;
  groupColor: string;
  fontScale: number;
}

export const DEFAULT_THEME: Theme = {
  background: "#FFFFFF",
  textColor: "#232F3E",
  mutedTextColor: "#545B64",
  lineColor: "#545B64",
  groupColor: "#232F3E",
  fontScale: 1,
};

/** Text, line, and frame colors for a dark background, the light ends of the default palette. */
export const DARK_THEME_COLORS: Pick<Theme, "textColor" | "mutedTextColor" | "lineColor" | "groupColor"> = {
  textColor: "#FFFFFF",
  mutedTextColor: "#D5DBDB",
  lineColor: "#AAB7B8",
  groupColor: "#D5DBDB",
};

/**
 * Fills in the theme colors a document leaves unset. On a background that
 * light text reads better on, those defaults come from `DARK_THEME_COLORS`, so
 * setting only `background` to a dark color does not leave dark text on it.
 * Colors the document sets are kept.
 */
export function resolveTheme(input: Partial<Theme>): Theme {
  const theme = { ...DEFAULT_THEME, ...input };
  const background = opaqueHex(theme.background);
  const dark =
    background !== undefined &&
    contrastRatio(DARK_THEME_COLORS.textColor, background) >
      contrastRatio(DEFAULT_THEME.textColor, background);
  if (!dark) return theme;
  return { ...DEFAULT_THEME, ...DARK_THEME_COLORS, ...input };
}

export interface TextLine {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  fontSize: number;
  fontWeight: number;
  color: string;
  anchor: "start" | "middle" | "end";
  /** Turned a quarter counterclockwise about (x, y), so it reads bottom to top, as a lane title does. */
  vertical?: boolean;
  /** The theme color the line fell back to for want of its own, settled against its backdrop after layout. */
  themeColor?: ThemeTextRole;
}

type ThemeTextRole = "text" | "muted";

/** How far a line reaches back from (x, y) against its reading direction. */
function anchorOffset(line: TextLine): number {
  switch (line.anchor) {
    case "start":
      return 0;
    case "middle":
      return line.width / 2;
    case "end":
      return line.width;
    default: {
      const exhaustive: never = line.anchor;
      throw new Error(`unknown text anchor ${String(exhaustive)}`);
    }
  }
}

/** The area a line of text takes up, from the top of its line box to the bottom. */
export function textLineBox(line: TextLine): Box {
  const back = anchorOffset(line);
  const ascent = baselineOffset(line.fontSize);
  const height = lineHeight(line.fontSize);
  return line.vertical
    ? { x: line.x - ascent, y: line.y + back - line.width, width: height, height: line.width }
    : { x: line.x - back, y: line.y - ascent, width: line.width, height };
}

interface NodeBase {
  id: string;
  containerId: string | undefined;
  depth: number;
  /** The drawn shape: icon square, group frame, shape outline, or text block. */
  box: Box;
  /** Everything the node paints, including labels. */
  bbox: Box;
  /** Areas connectors must route around. */
  obstacles: Box[];
}

export interface IconNode extends NodeBase {
  kind: "icon";
  element: IconElement;
  icon: ResolvedIcon | null;
  lines: TextLine[];
  labelBox: Box | null;
}

export interface GroupNode extends NodeBase {
  kind: "group";
  element: GroupElement;
  icon: ResolvedIcon | null;
  iconBox: Box | null;
  titleLines: TextLine[];
  titleBox: Box | null;
}

export interface TextboxNode extends NodeBase {
  kind: "textbox";
  element: TextboxElement;
  lines: TextLine[];
}

export interface ShapeNode extends NodeBase {
  kind: "shape";
  element: ShapeElement;
  icon: ResolvedIcon | null;
  iconBox: Box | null;
  lines: TextLine[];
  /** The text block under the outline when `textPosition` is `below`. */
  labelBox: Box | null;
  /** Approximate size that holds the text, when the element's own size is too small. */
  overflow: { width: number; height: number } | null;
}

export interface DividerNode extends NodeBase {
  kind: "divider";
  element: DividerElement;
  start: { x: number; y: number };
  end: { x: number; y: number };
  startArrow: Arrowhead | null;
  endArrow: Arrowhead | null;
  label: { lines: TextLine[]; box: Box } | null;
}

export type LaidOutNode = IconNode | GroupNode | TextboxNode | ShapeNode | DividerNode;

/** A short text drawn beside a connector's end, such as a cardinality. */
export type TextArrowhead = `text:${string}`;

export type Arrowhead = "triangle" | "open" | "one" | "many" | "dot" | TextArrowhead;

export function isTextArrowhead(kind: Arrowhead): kind is TextArrowhead {
  return kind.startsWith("text:");
}

/** Eraser freeform head names for the crow's-foot ends. */
const ARROWHEAD_ALIASES: Record<string, Arrowhead> = {
  bar: "one",
  crowFootSingle: "one",
  crowFootMany: "many",
};

/**
 * `open` draws a chevron, `one` (or Eraser's `bar` and `crowFootSingle`) a
 * crow's-foot bar, `many` (or `crowFootMany`) a crow's foot, `dot` a filled
 * circle, `text:<label>` the label beside the end, `none` nothing, and any
 * other value, such as `arrow`, a filled triangle.
 */
export function arrowheadOf(value: string | undefined, fallback: Arrowhead | null): Arrowhead | null {
  if (value === undefined) return fallback;
  if (value === "none") return null;
  if (value === "open" || value === "one" || value === "many" || value === "dot") return value;
  const alias = ARROWHEAD_ALIASES[value];
  if (alias) return alias;
  if (value.startsWith("text:") && value.length > 5) return value as TextArrowhead;
  return "triangle";
}

/**
 * Icons, and shapes with their text below, draw a label under the shape.
 * Connectors meet the shape's sides at its middle and leave the bottom from
 * under the label.
 */
export function hangsLabel(node: LaidOutNode): node is IconNode | ShapeNode {
  return node.kind === "icon" || (node.kind === "shape" && node.labelBox !== null);
}

function textSpec(value: string | TextSpec | undefined): TextSpec | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? { text: value } : value;
}

function layoutLines(
  text: string,
  options: { fontSize: number; fontWeight: number; color: string; maxWidth?: number },
): { text: string; width: number }[] {
  return wrapText(text, options.fontSize, options.fontWeight, options.maxWidth).map((line) => ({
    text: line,
    width: measureText(line, options.fontSize, options.fontWeight),
  }));
}

function measureIcon(element: IconElement, theme: Theme, baseDir: string | undefined): IconNode {
  const size = element.size ?? 48;
  const x = element.x ?? 0;
  const y = element.y ?? 0;
  const iconBox: Box = { x, y, width: size, height: size };
  const labelWidth = element.labelWidth ?? Math.max(160, size * 2.5);
  const cx = x + size / 2;
  const labelTop = y + size + 6;
  let top = labelTop;
  const lines: TextLine[] = [];
  (element.texts ?? []).forEach((spec, index) => {
    const isTitle = index === 0;
    const fontSize = (spec.fontSize ?? (isTitle ? 14 : 12)) * theme.fontScale;
    const fontWeight = spec.fontWeight ?? (isTitle ? 600 : 400);
    const color = spec.color ?? (isTitle ? theme.textColor : theme.mutedTextColor);
    const themeColor = inheritedRole(spec.color, isTitle);
    if (index > 0) top += 2;
    for (const line of layoutLines(spec.text, {
      fontSize,
      fontWeight,
      color,
      maxWidth: labelWidth,
    })) {
      lines.push({
        ...line,
        x: cx,
        y: top + baselineOffset(fontSize),
        fontSize,
        fontWeight,
        color,
        ...(themeColor ? { themeColor } : {}),
        anchor: "middle",
      });
      top += lineHeight(fontSize);
    }
  });
  const labelWidthUsed = Math.max(0, ...lines.map((line) => line.width));
  const labelBox = lines.length
    ? { x: cx - labelWidthUsed / 2, y: labelTop, width: labelWidthUsed, height: top - labelTop }
    : null;
  const bbox = labelBox ? union([iconBox, labelBox]) : iconBox;
  return {
    kind: "icon",
    id: element.id,
    containerId: element.containerId,
    depth: 0,
    element,
    icon: resolveIcon(element.icon, { baseDir }),
    box: iconBox,
    bbox,
    obstacles: labelBox ? [iconBox, labelBox] : [iconBox],
    lines,
    labelBox,
  };
}

export function groupIconRef(element: GroupElement): string | undefined {
  return element.icon ?? (typeof element.title === "object" ? element.title.icon : undefined);
}

interface GroupHeader {
  iconBox: Box | null;
  titleLines: TextLine[];
  titleBox: Box | null;
}

interface TitleFont {
  fontSize: number;
  fontWeight: number;
  color: string;
}

function titleFont(element: GroupElement, title: TextSpec, theme: Theme): TitleFont {
  const fontSize = (title.fontSize ?? 14) * theme.fontScale;
  const fontWeight = title.fontWeight ?? 600;
  return {
    fontSize,
    fontWeight,
    color: title.color ?? inheritedTitleColor(element, fontSize, fontWeight, theme),
  };
}

function inheritedRole(color: string | undefined, isTitle: boolean): ThemeTextRole | undefined {
  if (color !== undefined) return undefined;
  return isTitle ? "text" : "muted";
}

/**
 * The first of `candidates` that reads as text of this size on `backdrop`,
 * else the one that comes closest.
 */
function readableColor(
  candidates: readonly (string | undefined)[],
  backdrop: string,
  fontSize: number,
  fontWeight: number,
): string | undefined {
  const parsed = candidates.flatMap((color) => {
    const hex = color === undefined ? undefined : opaqueHex(color);
    return color !== undefined && hex ? [{ color, hex }] : [];
  });
  const needed = textContrastMinimum(fontSize, fontWeight);
  const readable = parsed.find(({ hex }) => contrastRatio(hex, backdrop) >= needed);
  if (readable) return readable.color;
  if (parsed.length === 0) return undefined;
  const best = mostContrasting(
    backdrop,
    parsed.map(({ hex }) => hex),
  );
  return parsed.find(({ hex }) => hex === best)?.color;
}

/**
 * A title without a color of its own takes its frame's color when that color
 * reads as text on the title's backdrop, so a light frame such as a red trust
 * boundary or a tinted lane does not leave its title below the WCAG minimum.
 * Otherwise it takes the first theme color that reads there; the page color
 * is last, for a light container on a dark page or the reverse.
 */
function inheritedTitleColor(
  element: GroupElement,
  fontSize: number,
  fontWeight: number,
  theme: Theme,
  containers: ReadonlyMap<string, DiagramElement> = new Map(),
): string {
  const page = opaqueHex(theme.background);
  const backdrop = page ? textBackdrop(element, containers, page) : undefined;
  if (!backdrop) return element.color ?? theme.groupColor;
  return (
    readableColor(
      [element.color, theme.groupColor, theme.textColor, theme.background],
      backdrop,
      fontSize,
      fontWeight,
    ) ?? theme.groupColor
  );
}

/**
 * Settles every color a node inherits from the theme against what its text
 * is painted on, which measuring a node on its own cannot see: a group title
 * against the container behind it, and shape, textbox, and icon text against
 * its own fill or the container behind it. A light fill on a dark page then
 * gets dark text rather than the page's light text, and the reverse.
 */
export function settleInheritedColors(nodes: readonly LaidOutNode[], theme: Theme): LaidOutNode[] {
  const containers = new Map<string, DiagramElement>(nodes.map((node) => [node.id, node.element]));
  const page = opaqueHex(theme.background);
  const candidates: Record<ThemeTextRole, readonly string[]> = {
    text: [theme.textColor, theme.background],
    muted: [theme.mutedTextColor, theme.textColor, theme.background],
  };
  return nodes.map((node) => {
    switch (node.kind) {
      case "group": {
        if (node.titleLines.length === 0) return node;
        const title = textSpec(node.element.title);
        if (!title || title.color !== undefined) return node;
        const { fontSize, fontWeight } = node.titleLines[0]!;
        const color = inheritedTitleColor(node.element, fontSize, fontWeight, theme, containers);
        return { ...node, titleLines: node.titleLines.map((line) => ({ ...line, color })) };
      }
      case "shape":
      case "textbox":
      case "icon": {
        if (!page || !node.lines.some((line) => line.themeColor)) return node;
        const backdrop = textBackdrop(node.element, containers, page);
        const lines = node.lines.map((line) => {
          if (!line.themeColor) return line;
          const color = readableColor(
            candidates[line.themeColor],
            backdrop,
            line.fontSize,
            line.fontWeight,
          );
          return color ? { ...line, color } : line;
        });
        return { ...node, lines };
      }
      case "divider":
        return node;
      default: {
        const exhaustive: never = node;
        throw new Error(`unknown node ${JSON.stringify(exhaustive)}`);
      }
    }
  });
}

function measureGroup(element: GroupElement, theme: Theme, baseDir: string | undefined): GroupNode {
  const box: Box = {
    x: element.x ?? 0,
    y: element.y ?? 0,
    width: element.width ?? 200,
    height: element.height ?? 120,
  };
  const iconRef = groupIconRef(element);
  const icon = iconRef ? resolveIcon(iconRef, { baseDir }) : null;
  const title = textSpec(element.title);
  const header =
    element.titleStyle === "lane"
      ? laneHeader(element, box, title, iconRef !== undefined, theme)
      : frameHeader(element, box, title, iconRef !== undefined, theme);
  return {
    kind: "group",
    id: element.id,
    containerId: element.containerId,
    depth: 0,
    element,
    icon,
    box,
    bbox: box,
    ...header,
    obstacles: headerObstacles(header),
  };
}

function headerObstacles({ titleBox, iconBox }: GroupHeader): Box[] {
  return [titleBox, iconBox].filter((value): value is Box => value !== null);
}

/** Narrowest header strip a lane gets, as wide as draw.io's house style makes it. */
const LANE_HEADER_WIDTH = 40;
/** Room a lane title leaves at the top and bottom of its strip. */
const LANE_TITLE_MARGIN = 12;
/** Room a lane title leaves on either side, so two lines of 12 px text fit the narrowest strip. */
const LANE_TITLE_SIDE = 4;
const GROUP_ICON_SIZE = 22;
const LANE_ICON_TOP = 9;
const LANE_ICON_GAP = 6;

/**
 * A lane's header strip runs down its left edge. The title reads bottom to top,
 * centered in the strip below the icon, and wraps at the lane's height.
 */
function laneHeader(
  element: GroupElement,
  box: Box,
  title: TextSpec | undefined,
  hasIcon: boolean,
  theme: Theme,
  minWidth = LANE_HEADER_WIDTH,
): GroupHeader {
  const start =
    box.y + (hasIcon ? LANE_ICON_TOP + GROUP_ICON_SIZE + LANE_ICON_GAP : LANE_TITLE_MARGIN);
  const end = bottom(box) - LANE_TITLE_MARGIN;
  const font = title?.text ? titleFont(element, title, theme) : null;
  const lines =
    title?.text && font ? layoutLines(title.text, { ...font, maxWidth: end - start }) : [];
  const blockWidth = font ? lines.length * lineHeight(font.fontSize) : 0;
  const width = Math.max(minWidth, blockWidth + 2 * LANE_TITLE_SIDE);
  const iconBox = hasIcon
    ? {
        x: box.x + (width - GROUP_ICON_SIZE) / 2,
        y: box.y + LANE_ICON_TOP,
        width: GROUP_ICON_SIZE,
        height: GROUP_ICON_SIZE,
      }
    : null;
  const titleLines: TextLine[] = [];
  if (font) {
    let left = box.x + (width - blockWidth) / 2;
    for (const line of lines) {
      titleLines.push({
        ...line,
        ...font,
        x: left + baselineOffset(font.fontSize),
        y: (start + end) / 2,
        anchor: "middle",
        vertical: true,
      });
      left += lineHeight(font.fontSize);
    }
  }
  return { iconBox, titleLines, titleBox: { x: box.x, y: box.y, width, height: box.height } };
}

/**
 * Widens each lane's header strip to the widest among the lanes in its
 * container, so a title that wraps onto more lines than its neighbours' does
 * not put a jog in the pool's divider.
 */
export function alignLaneHeaders(nodes: readonly LaidOutNode[], theme: Theme): LaidOutNode[] {
  const lane = (node: LaidOutNode): node is GroupNode & { titleBox: Box } =>
    node.kind === "group" && node.element.titleStyle === "lane" && node.titleBox !== null;
  const widest = new Map<string | undefined, number>();
  for (const node of nodes) {
    if (!lane(node)) continue;
    widest.set(node.containerId, Math.max(widest.get(node.containerId) ?? 0, node.titleBox.width));
  }
  return nodes.map((node) => {
    if (!lane(node)) return node;
    const width = widest.get(node.containerId) ?? 0;
    if (width <= node.titleBox.width) return node;
    const { element, box, iconBox } = node;
    const header = laneHeader(element, box, textSpec(element.title), iconBox !== null, theme, width);
    return { ...node, ...header, obstacles: headerObstacles(header) };
  });
}

/**
 * Moves everything inside a lane right by the width its strip gains in
 * `alignLaneHeaders`, when the wider strip would cover one of the lane's
 * children, and widens the lanes and their frames when that pushes a child past
 * the lane's right edge. Takes nodes measured before the strips are aligned. A stored route
 * or pinned label moves too when both of its ends moved; a stored route with
 * only one end moved no longer meets that end, so it is dropped and rerouted.
 */
export function clearWidenedLaneStrips(
  elements: readonly DiagramElement[],
  nodes: readonly LaidOutNode[],
): readonly DiagramElement[] {
  const lanes = nodes.filter(
    (node): node is GroupNode & { titleBox: Box } =>
      node.kind === "group" && node.element.titleStyle === "lane" && node.titleBox !== null,
  );
  const widest = new Map<string | undefined, number>();
  for (const lane of lanes) {
    widest.set(lane.containerId, Math.max(widest.get(lane.containerId) ?? 0, lane.titleBox.width));
  }
  const added = new Map<string, number>();
  for (const lane of lanes) {
    const width = widest.get(lane.containerId)!;
    if (width <= lane.titleBox.width) continue;
    const strip = lane.box.x + width;
    if (nodes.some((node) => node.containerId === lane.id && node.bbox.x < strip)) {
      added.set(lane.id, width - lane.titleBox.width);
    }
  }
  if (added.size === 0) return elements;

  const containerOf = new Map(nodes.map((node) => [node.id, node.containerId]));
  // A child pushed past its lane's right edge widens that lane, every lane beside it
  // so their right edges stay level, and each frame around them by as much.
  const grow = new Map<string, number>();
  for (const [laneId, dx] of added) {
    const lane = lanes.find((node) => node.id === laneId)!;
    const reach = Math.max(
      ...nodes
        .filter((node) => node.containerId === laneId)
        .map((node) => node.bbox.x + node.bbox.width + dx + GROUP_PADDING),
    );
    const over = reach - (lane.box.x + lane.box.width);
    if (over <= 0) continue;
    const growBy = (id: string) => grow.set(id, Math.max(grow.get(id) ?? 0, over));
    for (const sibling of lanes) if (sibling.containerId === lane.containerId) growBy(sibling.id);
    const seen = new Set<string>();
    for (let at = lane.containerId; at && !seen.has(at); at = containerOf.get(at)) {
      seen.add(at);
      growBy(at);
    }
  }
  const widthOf = new Map(nodes.map((node) => [node.id, node.box.width]));
  const shiftOf = (id: string): number => {
    let dx = 0;
    const seen = new Set<string>();
    for (let at = containerOf.get(id); at && !seen.has(at); at = containerOf.get(at)) {
      seen.add(at);
      dx += added.get(at) ?? 0;
    }
    return dx;
  };
  return elements.map((element): DiagramElement => {
    if (element.tag === "Relationship") {
      const from = shiftOf(element.from);
      const to = shiftOf(element.to);
      if (from === 0 && to === 0) return element;
      if (from !== to) {
        const { points: _points, labelPosition: _label, ...rest } = element;
        return rest;
      }
      return {
        ...element,
        ...(element.points && element.x === undefined
          ? {
              points: element.points.map((point) =>
                Array.isArray(point)
                  ? ([point[0] + from, point[1]] as [number, number])
                  : { ...point, x: point.x + from },
              ),
            }
          : {}),
        ...(element.x !== undefined ? { x: element.x + from } : {}),
        ...(element.labelPosition
          ? {
              labelPosition: {
                ...element.labelPosition,
                x: element.labelPosition.x + from,
              },
            }
          : {}),
      };
    }
    const dx = shiftOf(element.id);
    const extra = grow.get(element.id) ?? 0;
    if (extra > 0 && element.tag === "Group") {
      return {
        ...element,
        x: (element.x ?? 0) + dx,
        width: (element.width ?? widthOf.get(element.id) ?? 0) + extra,
      };
    }
    if (dx === 0) return element;
    if (element.tag === "Divider") {
      return {
        ...element,
        start: [element.start[0] + dx, element.start[1]],
        end: [element.end[0] + dx, element.end[1]],
      };
    }
    return { ...element, x: (element.x ?? 0) + dx };
  });
}

/** A plain title or a tab sits in the frame's top-left corner, after the icon. */
function frameHeader(
  element: GroupElement,
  box: Box,
  title: TextSpec | undefined,
  hasIcon: boolean,
  theme: Theme,
): GroupHeader {
  const tab = element.titleStyle === "tab";
  const iconBox = hasIcon
    ? { x: box.x + 8, y: box.y + (tab ? 4 : 8), width: GROUP_ICON_SIZE, height: GROUP_ICON_SIZE }
    : null;
  const titleLines: TextLine[] = [];
  let titleBox: Box | null = null;
  if (title?.text) {
    const { fontSize, fontWeight, color } = titleFont(element, title, theme);
    const textX = box.x + (iconBox ? 36 : tab ? 10 : 12);
    const lines = layoutLines(title.text, {
      fontSize,
      fontWeight,
      color,
      maxWidth: box.width - (textX - box.x) - 12,
    });
    const blockHeight = lines.length * lineHeight(fontSize);
    let top =
      iconBox && lines.length === 1
        ? iconBox.y + (iconBox.height - blockHeight) / 2
        : box.y + (tab ? 4 : 9);
    const titleTop = top;
    for (const line of lines) {
      titleLines.push({
        ...line,
        x: textX,
        y: top + baselineOffset(fontSize),
        fontSize,
        fontWeight,
        color,
        anchor: "start",
      });
      top += lineHeight(fontSize);
    }
    const textWidth = Math.max(...lines.map((line) => line.width));
    titleBox = tab
      ? // The tab hangs from the frame's top-left corner and covers whatever runs under it.
        {
          x: box.x,
          y: box.y,
          width: textX - box.x + textWidth + 10,
          height: titleTop - box.y + blockHeight + 4,
        }
      : { x: textX, y: titleTop, width: textWidth, height: blockHeight };
  }
  return { iconBox, titleLines, titleBox };
}

/** Room a group frame leaves beside and below its children. */
export const GROUP_PADDING = 24;

export interface GroupInsets {
  /** Room above the children for a title and icon. */
  top: number;
  /** Room left of the children: the padding, plus a lane's header strip. */
  left: number;
  /** Smallest frame that keeps the title on the lines it was measured with. */
  minWidth: number;
  minHeight: number;
}

export function groupInsets(node: GroupNode): GroupInsets {
  if (node.element.titleStyle === "lane" && node.titleBox) {
    const longest = Math.max(0, ...node.titleLines.map((line) => line.width));
    const start = node.iconBox
      ? bottom(node.iconBox) - node.box.y + LANE_ICON_GAP
      : LANE_TITLE_MARGIN;
    return {
      top: GROUP_PADDING,
      left: node.titleBox.width + GROUP_PADDING,
      minWidth: 0,
      minHeight: start + longest + LANE_TITLE_MARGIN,
    };
  }
  const header = [node.titleBox, node.iconBox].map((box) => (box ? bottom(box) - node.box.y : 0));
  const widest = node.titleBox ?? node.iconBox;
  return {
    top: Math.max(20, ...header.map((height) => height + 18)),
    left: GROUP_PADDING,
    minWidth: widest ? right(widest) - node.box.x + 12 : 0,
    minHeight: 0,
  };
}

/**
 * Sizes each group that has no width or height to hold its children, innermost
 * group first. A given x or y stays the frame's top-left corner unless a child
 * sits above or left of it. Groups without children keep the default size.
 */
export function fitGroups(
  elements: readonly DiagramElement[],
  theme: Theme,
  baseDir: string | undefined,
): DiagramElement[] {
  const childrenOf = new Map<string, NodeElement[]>();
  for (const element of elements) {
    if (element.tag === "Relationship" || !element.containerId) continue;
    const list = childrenOf.get(element.containerId) ?? [];
    list.push(element);
    childrenOf.set(element.containerId, list);
  }
  const fitted = new Map<string, GroupElement>();
  const visiting = new Set<string>();
  const fit = (group: GroupElement): GroupElement => {
    const done = fitted.get(group.id);
    if (done) return done;
    const sized = group.width !== undefined && group.height !== undefined;
    if (sized || visiting.has(group.id)) return group;
    visiting.add(group.id);
    const children = (childrenOf.get(group.id) ?? []).map((child) =>
      child.tag === "Group" ? fit(child) : child,
    );
    visiting.delete(group.id);
    let result = group;
    if (children.length > 0) {
      const content = union(children.map((child) => measureNode(child, theme, baseDir).bbox));
      // An unset side does not wrap the title: a frame's across its width, a lane's along its height.
      const free = groupInsets(
        measureGroup(
          { ...group, x: 0, y: 0, width: group.width ?? 100_000, height: group.height ?? 100_000 },
          theme,
          baseDir,
        ),
      );
      let x = group.x ?? 0;
      let width = group.width;
      if (width === undefined) {
        x = Math.min(group.x ?? Infinity, content.x - free.left);
        width = Math.max(right(content) + GROUP_PADDING - x, free.minWidth);
      }
      let y = group.y ?? 0;
      let height = group.height;
      if (height === undefined) {
        const { top } = groupInsets(measureGroup({ ...group, x, y: 0, width }, theme, baseDir));
        y = Math.min(group.y ?? Infinity, content.y - top);
        height = Math.max(bottom(content) + GROUP_PADDING - y, free.minHeight);
      }
      result = { ...group, x, y, width, height };
    }
    fitted.set(group.id, result);
    return result;
  };
  return elements.map((element) => (element.tag === "Group" ? fit(element) : element));
}

function measureTextbox(element: TextboxElement, theme: Theme): TextboxNode {
  const fontSize = (element.fontSize ?? 14) * theme.fontScale;
  const baseWeight = element.fontWeight ?? 400;
  const color = element.color ?? theme.textColor;
  const themeColor = inheritedRole(element.color, true);
  // A leading Markdown heading marker ("# ", "## ") makes that paragraph bold, as in Eraser.
  const lines = element.text.split("\n").flatMap((paragraph) => {
    const heading = /^#{1,6}\s+/.exec(paragraph);
    const fontWeight = heading ? Math.max(700, baseWeight) : baseWeight;
    const text = heading ? paragraph.slice(heading[0].length) : paragraph;
    return layoutLines(text, {
      fontSize,
      fontWeight,
      color,
      maxWidth: element.wrap ? element.width : undefined,
    }).map((line) => ({ ...line, fontWeight }));
  });
  const x = element.x ?? 0;
  const y = element.y ?? 0;
  const textWidth = Math.max(0, ...lines.map((line) => line.width));
  const width = element.width ?? textWidth;
  const align = element.hAlign ?? "left";
  const anchorX = align === "center" ? x + width / 2 : align === "right" ? x + width : x;
  const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
  let top = y;
  const laidOut: TextLine[] = [];
  for (const line of lines) {
    laidOut.push({
      ...line,
      x: anchorX,
      y: top + baselineOffset(fontSize),
      fontSize,
      color,
      ...(themeColor ? { themeColor } : {}),
      anchor,
    });
    top += lineHeight(fontSize);
  }
  const height = top - y;
  const textLeft =
    align === "center" ? anchorX - textWidth / 2 : align === "right" ? anchorX - textWidth : x;
  const textBox: Box = { x: textLeft, y, width: textWidth, height };
  const box: Box = { x, y, width, height };
  return {
    kind: "textbox",
    id: element.id,
    containerId: element.containerId,
    depth: 0,
    element,
    box,
    bbox: union([box, textBox]),
    obstacles: [textBox],
    lines: laidOut,
  };
}

/** Fraction of the bounding box that is usable for text, per outline. */
const SHAPE_TEXT_AREA: Partial<
  Record<NonNullable<ShapeElement["shape"]>, { width: number; height: number }>
> = {
  diamond: { width: 0.62, height: 0.62 },
  oval: { width: 0.78, height: 0.8 },
  ellipse: { width: 0.78, height: 0.8 },
  hexagon: { width: 0.8, height: 1 },
  parallelogram: { width: 0.8, height: 1 },
  trapezoid: { width: 0.75, height: 1 },
  triangle: { width: 0.5, height: 0.5 },
  star: { width: 0.45, height: 0.45 },
  cylinder: { width: 1, height: 0.8 },
  document: { width: 1, height: 0.85 },
};

function measureShape(element: ShapeElement, theme: Theme, baseDir: string | undefined): ShapeNode {
  const specs: TextSpec[] = element.texts ?? (element.text ? [{ text: element.text }] : []);
  const below = element.textPosition === "below";
  const area = SHAPE_TEXT_AREA[element.shape ?? "rounded"] ?? { width: 1, height: 1 };
  const iconSize = element.icon ? 20 : 0;
  const iconGap = element.icon && specs.length && !below ? 8 : 0;
  // A shape whose text hangs below it is a marker, such as an event circle.
  const markerSize = Math.max(40, iconSize + 20);
  const maxTextWidth = below
    ? (element.labelWidth ?? element.width ?? markerSize)
    : element.width
      ? element.width * area.width - 20 - iconSize - iconGap
      : 240;
  const blocks = specs.map((spec, index) => {
    const isTitle = index === 0;
    const fontSize = (spec.fontSize ?? (isTitle ? 14 : 12)) * theme.fontScale;
    const fontWeight = spec.fontWeight ?? (isTitle && specs.length > 1 ? 600 : 400);
    const color = spec.color ?? (isTitle ? theme.textColor : theme.mutedTextColor);
    const themeColor = inheritedRole(spec.color, isTitle);
    const lines = layoutLines(spec.text, {
      fontSize,
      fontWeight,
      color,
      maxWidth: Math.max(40, maxTextWidth),
    });
    return { fontSize, fontWeight, color, themeColor, lines, hAlign: spec.hAlign };
  });
  const textWidth = Math.max(
    0,
    ...blocks.flatMap((block) => block.lines.map((line) => line.width)),
  );
  const textHeight = blocks.reduce(
    (sum, block, index) =>
      sum + block.lines.length * lineHeight(block.fontSize) + (index > 0 ? 2 : 0),
    0,
  );
  const contentWidth = below ? iconSize : textWidth + iconSize + iconGap;
  const contentHeight = below ? iconSize : Math.max(textHeight, iconSize);
  const fitWidth = below ? markerSize : (contentWidth + 28) / area.width;
  const fitHeight = below ? markerSize : Math.max(40, (contentHeight + 18) / area.height);
  const width = element.width ?? fitWidth;
  const height = element.height ?? fitHeight;
  const widthOverflows = contentWidth > width * area.width + 1;
  const overflow =
    !below && (widthOverflows || contentHeight > height * area.height + 1)
      ? {
          width: Math.ceil(widthOverflows ? fitWidth : width),
          height: Math.ceil(Math.max(height, fitHeight)),
        }
      : null;
  const box: Box = { x: element.x ?? 0, y: element.y ?? 0, width, height };
  const cx = box.x + width / 2;
  const padding = 10;
  const contentTop =
    element.vAlign === "top" && !below
      ? box.y + padding
      : element.vAlign === "bottom" && !below
        ? box.y + height - padding - contentHeight
        : box.y + (height - contentHeight) / 2;
  const contentLeft = cx - contentWidth / 2;
  const iconBox = element.icon
    ? {
        x: contentLeft,
        y: contentTop + (contentHeight - iconSize) / 2,
        width: iconSize,
        height: iconSize,
      }
    : null;
  const textLeft = element.icon ? contentLeft + iconSize + iconGap : box.x + padding;
  const textRight = box.x + width - padding;
  const labelTop = bottom(box) + 6;
  let top = below ? labelTop : contentTop + (contentHeight - textHeight) / 2;
  const lines: TextLine[] = [];
  blocks.forEach((block, index) => {
    if (index > 0) top += 2;
    const align = below ? "center" : element.icon ? "left" : (block.hAlign ?? "center");
    const anchor = align === "left" ? "start" : align === "right" ? "end" : "middle";
    const x = align === "left" ? textLeft : align === "right" ? textRight : cx;
    for (const line of block.lines) {
      lines.push({
        ...line,
        x,
        y: top + baselineOffset(block.fontSize),
        fontSize: block.fontSize,
        fontWeight: block.fontWeight,
        color: block.color,
        ...(block.themeColor ? { themeColor: block.themeColor } : {}),
        anchor,
      });
      top += lineHeight(block.fontSize);
    }
  });
  const labelBox =
    below && lines.length
      ? { x: cx - textWidth / 2, y: labelTop, width: textWidth, height: top - labelTop }
      : null;
  return {
    kind: "shape",
    id: element.id,
    containerId: element.containerId,
    depth: 0,
    element,
    icon: element.icon ? resolveIcon(element.icon, { baseDir }) : null,
    iconBox,
    box,
    bbox: labelBox ? union([box, labelBox]) : box,
    obstacles: labelBox ? [box, labelBox] : [box],
    lines,
    labelBox,
    overflow,
  };
}

function measureDivider(element: DividerElement, theme: Theme): DividerNode {
  const start = { x: element.start[0], y: element.start[1] };
  const end = { x: element.end[0], y: element.end[1] };
  const width = element.lineWidth ?? 1.5;
  const lineBox: Box = {
    x: Math.min(start.x, end.x) - width,
    y: Math.min(start.y, end.y) - width,
    width: Math.abs(end.x - start.x) + width * 2,
    height: Math.abs(end.y - start.y) + width * 2,
  };
  let label: DividerNode["label"] = null;
  if (element.label) {
    const fontSize =
      { small: 12, medium: 14, large: 16 }[element.textSize ?? "small"] * theme.fontScale;
    const fontWeight = 500;
    const raw = substituteMissingGlyphs(element.label).split("\n");
    const widths = raw.map((line) => measureText(line, fontSize, fontWeight));
    const boxWidth = Math.max(...widths) + 10;
    const boxHeight = raw.length * lineHeight(fontSize) + 4;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const box = {
      x: mid.x - boxWidth / 2,
      y: mid.y - boxHeight / 2,
      width: boxWidth,
      height: boxHeight,
    };
    // The label shares the line's color, which a brand may map to a palette color too light for text.
    const chip = opaqueHex(theme.background);
    const color =
      (chip && readableColor([element.color, theme.textColor, theme.background], chip, fontSize, fontWeight)) ??
      element.color ??
      theme.textColor;
    label = {
      box,
      lines: raw.map((text, index) => ({
        text,
        x: mid.x,
        y: box.y + 2 + index * lineHeight(fontSize) + baselineOffset(fontSize),
        width: widths[index]!,
        fontSize,
        fontWeight,
        color,
        anchor: "middle" as const,
      })),
    };
  }
  return {
    kind: "divider",
    id: element.id,
    containerId: element.containerId,
    depth: 0,
    element,
    start,
    end,
    startArrow: arrowheadOf(element.startArrowhead, null),
    endArrow: arrowheadOf(element.endArrowhead, null),
    label,
    box: lineBox,
    bbox: label ? union([lineBox, label.box]) : lineBox,
    obstacles: label ? [label.box] : [],
  };
}

export function measureNode(
  element: NodeElement,
  theme: Theme,
  baseDir: string | undefined,
): LaidOutNode {
  switch (element.tag) {
    case "Divider":
      return measureDivider(element, theme);
    case "Icon":
      return measureIcon(element, theme, baseDir);
    case "Group":
      return measureGroup(element, theme, baseDir);
    case "Textbox":
      return measureTextbox(element, theme);
    case "Shape":
      return measureShape(element, theme, baseDir);
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
}
