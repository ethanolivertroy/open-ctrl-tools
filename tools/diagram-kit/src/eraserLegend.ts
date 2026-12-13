import { resolveColor, tint } from "./colors.js";
import type { Legend, LegendPosition, Props } from "./eraserDsl.js";
import { lineHeight, wrapText } from "./fonts.js";
import type { DiagramElement, GroupElement, ShapeElement } from "./schema.js";
import { SHAPES } from "./schema.js";

/** Legend outline. #94A3B8 is 2.56:1 on white, under the 3:1 a border needs. */
const LEGEND_STROKE = "#64748B";

/**
 * Places Eraser legends on fixed-layout diagrams (sequence, ERD, BPMN): the
 * legend goes beside the content on the side its `position` names.
 */

/** Ids for a legend group and its items that no other element already uses. */
export function legendIds(
  taken: Iterable<string>,
  count: number,
): { group: string; items: string[] } {
  const used = new Set(taken);
  const claim = (base: string): string => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  const group = claim("legend");
  return { group, items: Array.from({ length: count }, (_, index) => claim(`${group}-${index + 1}`)) };
}

function legendSwatch(item: Props, id: string, group: string): ShapeElement {
  const color = resolveColor(item.color) ?? "#64748B";
  return {
    tag: "Shape",
    id,
    containerId: group,
    shape: (SHAPES as readonly string[]).includes(item.shape ?? "")
      ? (item.shape as ShapeElement["shape"])
      : "pill",
    color,
    bgColor: tint(color, 0.88),
    ...(item.icon ? { icon: item.icon, iconColor: color } : {}),
    ...(item.connection?.includes("--") ? { borderStyle: "dashed" as const } : {}),
    texts: [{ text: item.label ?? "", fontSize: 12, fontWeight: 500 }],
  };
}

const ITEM_WIDTH = 240;
const PAD = 16;
const GAP = 40;

/** The legend group and its items with the group's top-left corner at (x, y). */
function legendAt(
  items: readonly Props[],
  x: number,
  y: number,
  ids: { group: string; items: string[] },
): DiagramElement[] {
  let itemTop = y + 40;
  const swatches = items.map((item, index): ShapeElement => {
    const swatch = legendSwatch(item, ids.items[index]!, ids.group);
    const textWidth = ITEM_WIDTH - 28 - (item.icon ? 28 : 0);
    const lines = wrapText(item.label ?? "", 12, 500, textWidth).length;
    const height = Math.max(30, lines * lineHeight(12) + 14);
    const placed = {
      ...swatch,
      ...(lines > 1 && swatch.shape === "pill" ? { shape: "rounded" as const } : {}),
      x: x + PAD,
      y: itemTop,
      width: ITEM_WIDTH,
      height,
    };
    itemTop += height + 10;
    return placed;
  });
  return [
    {
      tag: "Group",
      id: ids.group,
      title: "Legend",
      x,
      y,
      width: ITEM_WIDTH + PAD * 2,
      height: itemTop - y + 6,
      color: LEGEND_STROKE,
      bgColor: "#FFFFFF",
      borderStyle: "solid",
    },
    ...swatches,
  ];
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Extent of fixed-layout elements, leaving out the diagram title. */
export function contentBounds(elements: readonly DiagramElement[]): Bounds {
  const bounds: Bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const add = (x: number, y: number, width = 0, height = 0): void => {
    bounds.left = Math.min(bounds.left, x);
    bounds.top = Math.min(bounds.top, y);
    bounds.right = Math.max(bounds.right, x + width);
    bounds.bottom = Math.max(bounds.bottom, y + height);
  };
  for (const element of elements) {
    switch (element.tag) {
      case "Textbox":
        if (element.id !== "title" && element.x !== undefined && element.y !== undefined)
          add(element.x, element.y, element.width ?? 0);
        break;
      case "Shape":
      case "Group":
        if (element.x !== undefined && element.y !== undefined)
          add(element.x, element.y, element.width ?? 0, element.height ?? 0);
        break;
      case "Icon":
        if (element.x !== undefined && element.y !== undefined)
          add(element.x, element.y, element.size ?? 0, element.size ?? 0);
        break;
      case "Divider":
        add(element.start[0], element.start[1]);
        add(element.end[0], element.end[1]);
        break;
      case "Relationship":
        for (const point of element.points ?? []) {
          const [px, py] = Array.isArray(point) ? point : [point.x, point.y];
          add((element.x ?? 0) + px, (element.y ?? 0) + py);
        }
        break;
      default: {
        const exhaustive: never = element;
        throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
      }
    }
  }
  return bounds;
}

function translate(element: DiagramElement, dx: number, dy: number): DiagramElement {
  switch (element.tag) {
    case "Divider":
      return {
        ...element,
        start: [element.start[0] + dx, element.start[1] + dy],
        end: [element.end[0] + dx, element.end[1] + dy],
      };
    case "Relationship": {
      const moved = { ...element };
      if (moved.labelPosition)
        moved.labelPosition = { x: moved.labelPosition.x + dx, y: moved.labelPosition.y + dy };
      if (moved.x !== undefined || moved.y !== undefined) {
        moved.x = (moved.x ?? 0) + dx;
        moved.y = (moved.y ?? 0) + dy;
      } else if (moved.points) {
        moved.points = moved.points.map((point) =>
          Array.isArray(point) ? [point[0] + dx, point[1] + dy] : { x: point.x + dx, y: point.y + dy },
        );
      }
      return moved;
    }
    case "Textbox":
    case "Shape":
    case "Group":
    case "Icon":
      return element.x !== undefined && element.y !== undefined
        ? { ...element, x: element.x + dx, y: element.y + dy }
        : element;
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
}

/** Where a legend of `width` by `height` sits relative to `bounds`. */
function legendOrigin(
  position: LegendPosition,
  bounds: Bounds,
  width: number,
  height: number,
): [number, number] {
  const midX = (bounds.left + bounds.right - width) / 2;
  const midY = (bounds.top + bounds.bottom - height) / 2;
  const beside = { left: bounds.left - GAP - width, right: bounds.right + GAP };
  switch (position) {
    case "top-left":
      return [beside.left, bounds.top];
    case "top-right":
      return [beside.right, bounds.top];
    case "bottom-left":
      return [beside.left, bounds.bottom - height];
    case "bottom-right":
      return [beside.right, bounds.bottom - height];
    case "left":
      return [beside.left, midY];
    case "right":
      return [beside.right, midY];
    case "top":
      return [midX, bounds.top - GAP - height];
    case "bottom":
      return [midX, bounds.bottom + GAP];
    default: {
      const exhaustive: never = position;
      throw new Error(`unknown legend position ${String(exhaustive)}`);
    }
  }
}

/**
 * Adds the legend beside fixed-layout content on its requested side: corners
 * sit beside the content against that edge, `left` and `right` beside it
 * centered, `top` and `bottom` above or below it centered. When the legend
 * would cross the margin or the title, everything but the title moves to
 * make room.
 */
export function placeLegend(
  elements: readonly DiagramElement[],
  legend: Legend,
  options: { bounds?: Bounds; margin: { left: number; top: number } },
): DiagramElement[] {
  if (legend.items.length === 0) return [...elements];
  const bounds = options.bounds ?? contentBounds(elements);
  if (!Number.isFinite(bounds.left)) {
    bounds.left = bounds.right = options.margin.left;
    bounds.top = bounds.bottom = options.margin.top;
  }
  const ids = legendIds(
    elements.map((element) => element.id),
    legend.items.length,
  );
  const probe = legendAt(legend.items, 0, 0, ids)[0]!;
  const width = probe.tag === "Group" ? probe.width! : 0;
  const height = probe.tag === "Group" ? probe.height! : 0;
  const [x, y] = legendOrigin(legend.position, bounds, width, height);
  const dx = Math.max(0, options.margin.left - x);
  const dy = Math.max(0, options.margin.top - y);
  const moved =
    dx || dy
      ? elements.map((element) =>
          element.tag === "Textbox" && element.id === "title" ? element : translate(element, dx, dy),
        )
      : [...elements];
  return [...moved, ...legendAt(legend.items, x + dx, y + dy, ids)];
}

/** A legend group that automatic layout left unplaced, with its swatches, or null. */
function unplacedLegend(
  elements: readonly DiagramElement[],
  id: string,
): { group: GroupElement; items: ShapeElement[] } | null {
  const group = elements.find(
    (element): element is GroupElement => element.tag === "Group" && element.id === id,
  );
  if (!group || group.x !== undefined) return null;
  const items = elements.filter(
    (element): element is ShapeElement => element.tag === "Shape" && element.containerId === id,
  );
  return items.length > 0 ? { group, items } : null;
}

/** Sizes an unplaced legend's swatches and stacks them from the group's top-left corner. */
function stackLegendItems(items: readonly ShapeElement[]) {
  let cursor = 40;
  const sized = items.map((item) => {
    const text = item.texts?.map((line) => line.text).join("\n") ?? "";
    const fontSize = item.texts?.[0]?.fontSize ?? 12;
    const weight = item.texts?.[0]?.fontWeight ?? 500;
    const lines = wrapText(text, fontSize, weight, ITEM_WIDTH - 28 - (item.icon ? 28 : 0)).length;
    const height = Math.max(30, lines * lineHeight(fontSize) + 14);
    const relativeY = cursor;
    cursor += height + 10;
    return {
      ...item,
      ...(lines > 1 && item.shape === "pill" ? { shape: "rounded" as const } : {}),
      relativeY,
      width: ITEM_WIDTH,
      height,
    };
  });
  return { sized, width: ITEM_WIDTH + PAD * 2, height: cursor + 6 };
}

/**
 * The size of content `extent` once `pinAutoLegend` adds the unplaced legend
 * beside it, so automatic layout can budget for a legend it does not place.
 */
export function extentWithAutoLegend(
  elements: readonly DiagramElement[],
  anchor: { id: string; position: LegendPosition },
  extent: { width: number; height: number },
): { width: number; height: number } {
  const unplaced = unplacedLegend(elements, anchor.id);
  if (!unplaced) return extent;
  const legend = stackLegendItems(unplaced.items);
  switch (anchor.position) {
    case "top":
    case "bottom":
      return {
        width: Math.max(extent.width, legend.width),
        height: extent.height + GAP + legend.height,
      };
    case "top-left":
    case "top-right":
    case "bottom-left":
    case "bottom-right":
    case "left":
    case "right":
      return {
        width: extent.width + GAP + legend.width,
        height: Math.max(extent.height, legend.height),
      };
    default: {
      const exhaustive: never = anchor.position;
      throw new Error(`unknown legend position ${String(exhaustive)}`);
    }
  }
}

/**
 * Pins a legend that automatic layout left unplaced. The group and its swatches
 * already exist; this gives them the same side of the content a fixed-layout
 * legend would get, and moves the diagram when that side crosses the margin.
 */
export function pinAutoLegend(
  elements: readonly DiagramElement[],
  anchor: { id: string; position: LegendPosition },
  margin: { left: number; top: number },
  bounds: Bounds = contentBounds(elements.filter((element) => element.id !== anchor.id)),
): DiagramElement[] {
  const unplaced = unplacedLegend(elements, anchor.id);
  if (!unplaced) return [...elements];
  const { group, items } = unplaced;
  const members = new Set([anchor.id, ...items.map((item) => item.id)]);
  const rest = elements.filter((element) => !members.has(element.id));
  if (!Number.isFinite(bounds.left)) {
    bounds.left = bounds.right = margin.left;
    bounds.top = bounds.bottom = margin.top;
  }
  const { sized, width, height } = stackLegendItems(items);
  const [x, y] = legendOrigin(anchor.position, bounds, width, height);
  const dx = Math.max(0, margin.left - x);
  const dy = Math.max(0, margin.top - y);
  const moved =
    dx || dy
      ? rest.map((element) =>
          element.tag === "Textbox" && element.id === "title" ? element : translate(element, dx, dy),
        )
      : [...rest];
  const originX = x + dx;
  const originY = y + dy;
  return [
    ...moved,
    { ...group, x: originX, y: originY, width, height, color: group.color ?? LEGEND_STROKE },
    ...sized.map(({ relativeY, ...item }) => ({
      ...item,
      x: originX + PAD,
      y: originY + relativeY,
    })),
  ];
}
