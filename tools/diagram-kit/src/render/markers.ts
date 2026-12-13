/**
 * Replaces `marker-start`, `marker-mid`, and `marker-end` with copies of the
 * marker's drawing placed at each vertex, then removes the `<marker>`
 * definitions, so the PDF writer (which has no marker support) draws
 * arrowheads. Marker clipping to its viewport is not applied; arrowheads are
 * drawn whole.
 */

import { pathOps } from "./pdf.js";
import {
  type SvgElement,
  cloneElement,
  localName,
  parents,
  removeElements,
  styleDeclarations,
  walk,
  writeStyle,
} from "./svgTree.js";

interface Vertex {
  x: number;
  y: number;
  /** Direction of travel into the vertex, in degrees. */
  in?: number;
  /** Direction of travel out of the vertex, in degrees. */
  out?: number;
}

const MARKER_PROPERTIES = ["marker-start", "marker-mid", "marker-end"] as const;
type MarkerProperty = (typeof MARKER_PROPERTIES)[number];

/** Presentation attributes on a `<marker>` that its drawing inherits. */
const INHERITED = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "opacity",
  "color",
];

function angle(fromX: number, fromY: number, toX: number, toY: number): number | undefined {
  if (fromX === toX && fromY === toY) return undefined;
  return (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI;
}

function numbers(value: string | undefined): number[] {
  return (value ?? "")
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter((part) => Number.isFinite(part));
}

function attr(element: SvgElement, name: string, fallback: number): number {
  const parsed = Number.parseFloat(element.attrs.get(name) ?? "");
  return Number.isFinite(parsed) ? parsed : fallback;
}

function polylineVertices(points: number[], closed: boolean): Vertex[] {
  const vertices: Vertex[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const x = points[index]!;
    const y = points[index + 1]!;
    const previous = vertices[vertices.length - 1];
    const direction = previous ? angle(previous.x, previous.y, x, y) : undefined;
    if (previous) previous.out ??= direction;
    vertices.push({ x, y, ...(direction !== undefined ? { in: direction } : {}) });
  }
  if (closed && vertices.length > 1) {
    const first = vertices[0]!;
    const last = vertices[vertices.length - 1]!;
    const direction = angle(last.x, last.y, first.x, first.y);
    last.out ??= direction;
    vertices.push({ x: first.x, y: first.y, ...(direction !== undefined ? { in: direction } : {}) });
  }
  return vertices;
}

function pathVertices(d: string): Vertex[] {
  const vertices: Vertex[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const arrive = (toX: number, toY: number, leave: number | undefined, enter: number | undefined): void => {
    const previous = vertices[vertices.length - 1];
    if (previous) previous.out ??= leave;
    vertices.push({ x: toX, y: toY, ...(enter !== undefined ? { in: enter } : {}) });
    x = toX;
    y = toY;
  };
  for (const op of pathOps(d)) {
    const a = op.args;
    switch (op.op) {
      case "m":
        vertices.push({ x: a[0]!, y: a[1]! });
        x = startX = a[0]!;
        y = startY = a[1]!;
        break;
      case "l": {
        const direction = angle(x, y, a[0]!, a[1]!);
        arrive(a[0]!, a[1]!, direction, direction);
        break;
      }
      case "c": {
        const leave = angle(x, y, a[0]!, a[1]!) ?? angle(x, y, a[2]!, a[3]!) ?? angle(x, y, a[4]!, a[5]!);
        const enter =
          angle(a[2]!, a[3]!, a[4]!, a[5]!) ?? angle(a[0]!, a[1]!, a[4]!, a[5]!) ?? angle(x, y, a[4]!, a[5]!);
        arrive(a[4]!, a[5]!, leave, enter);
        break;
      }
      case "h": {
        const direction = angle(x, y, startX, startY);
        if (direction !== undefined) arrive(startX, startY, direction, direction);
        break;
      }
      default: {
        const exhaustive: never = op.op;
        throw new Error(`unknown path op ${String(exhaustive)}`);
      }
    }
  }
  return vertices;
}

function verticesOf(element: SvgElement): Vertex[] {
  switch (localName(element.name)) {
    case "line":
      return polylineVertices(
        [attr(element, "x1", 0), attr(element, "y1", 0), attr(element, "x2", 0), attr(element, "y2", 0)],
        false,
      );
    case "polyline":
      return polylineVertices(numbers(element.attrs.get("points")), false);
    case "polygon":
      return polylineVertices(numbers(element.attrs.get("points")), true);
    case "path":
      return pathVertices(element.attrs.get("d") ?? "");
    default:
      return [];
  }
}

function bisect(into: number | undefined, out: number | undefined): number {
  if (into === undefined) return out ?? 0;
  if (out === undefined) return into;
  let delta = out - into;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return into + delta / 2;
}

function markerId(value: string | undefined): string | undefined {
  return /^url\(\s*["']?#([^"')]+)["']?\s*\)$/.exec(value?.trim() ?? "")?.[1];
}

/** The stroke width the element draws with, from itself or the nearest ancestor that sets one. */
function strokeWidth(element: SvgElement, parentOf: Map<SvgElement, SvgElement>): number {
  for (let at: SvgElement | undefined = element; at; at = parentOf.get(at)) {
    const value = Number.parseFloat(at.attrs.get("stroke-width") ?? "");
    if (Number.isFinite(value)) return value;
  }
  return 1;
}

/** Marker references from attributes and from `style`, which is removed from both. */
function takeMarkerReferences(element: SvgElement): Map<MarkerProperty, string> {
  const found = new Map<MarkerProperty, string>();
  const declarations = styleDeclarations(element.attrs.get("style"));
  const kept: [string, string][] = [];
  for (const [name, value] of declarations) {
    if (name === "marker") for (const property of MARKER_PROPERTIES) found.set(property, value);
    else if ((MARKER_PROPERTIES as readonly string[]).includes(name)) found.set(name as MarkerProperty, value);
    else kept.push([name, value]);
  }
  for (const property of MARKER_PROPERTIES) {
    const value = element.attrs.get(property);
    if (value !== undefined && !found.has(property)) found.set(property, value);
    element.attrs.delete(property);
  }
  if (kept.length !== declarations.length) writeStyle(element, kept);
  return found;
}

function placement(marker: SvgElement, vertex: Vertex, rotation: number, width: number): string {
  const units = marker.attrs.get("markerUnits") === "userSpaceOnUse" ? 1 : width;
  const box = numbers(marker.attrs.get("viewBox"));
  let fit = 1;
  if (box.length === 4 && box[2]! > 0 && box[3]! > 0) {
    const markerWidth = attr(marker, "markerWidth", 3);
    const markerHeight = attr(marker, "markerHeight", 3);
    fit = Math.min(markerWidth / box[2]!, markerHeight / box[3]!);
  }
  const refX = attr(marker, "refX", 0);
  const refY = attr(marker, "refY", 0);
  const round = (value: number): number => Math.round(value * 10000) / 10000;
  return (
    `translate(${round(vertex.x)} ${round(vertex.y)}) rotate(${round(rotation)}) ` +
    `scale(${round(units * fit)}) translate(${round(-refX)} ${round(-refY)})`
  );
}

/** Copies the marker drawing, resolving SVG 2 `context-stroke` and `context-fill` to the element's paint. */
function markerDrawing(marker: SvgElement, element: SvgElement): SvgElement[] {
  const context = (value: string): string =>
    value === "context-stroke"
      ? (element.attrs.get("stroke") ?? "none")
      : value === "context-fill"
        ? (element.attrs.get("fill") ?? "black")
        : value;
  const drawing = marker.children
    .filter((child): child is SvgElement => child.type === "element")
    .map(cloneElement);
  for (const top of drawing)
    for (const node of walk(top)) {
      for (const [key, value] of node.attrs) if (value.startsWith("context-")) node.attrs.set(key, context(value));
      node.attrs.delete("id");
    }
  return drawing;
}

export interface MarkerResult {
  /** Marker copies drawn. */
  placed: number;
  /** References to markers that do not exist. */
  missing: number;
}

/** Expands every marker reference in place and removes the `<marker>` elements. */
export function expandMarkers(root: SvgElement): MarkerResult {
  const markers = new Map<string, SvgElement>();
  for (const element of walk(root))
    if (localName(element.name) === "marker" && element.attrs.get("id")) markers.set(element.attrs.get("id")!, element);
  const parentOf = parents(root);
  const insertions: { parent: SvgElement; after: SvgElement; groups: SvgElement[] }[] = [];
  let placed = 0;
  let missing = 0;
  for (const element of walk(root)) {
    if (localName(element.name) === "marker") continue;
    const references = takeMarkerReferences(element);
    if (!references.size) continue;
    const vertices = verticesOf(element);
    const parent = parentOf.get(element);
    if (!vertices.length || !parent) continue;
    const width = strokeWidth(element, parentOf);
    const groups: SvgElement[] = [];
    for (const [property, value] of references) {
      const id = markerId(value);
      if (!id) continue;
      const marker = markers.get(id);
      if (!marker) {
        missing++;
        continue;
      }
      const orient = marker.attrs.get("orient") ?? "0";
      const chosen: { vertex: Vertex; direction: number; start: boolean }[] =
        property === "marker-start"
          ? [{ vertex: vertices[0]!, direction: vertices[0]!.out ?? vertices[0]!.in ?? 0, start: true }]
          : property === "marker-end"
            ? [
                {
                  vertex: vertices[vertices.length - 1]!,
                  direction: vertices[vertices.length - 1]!.in ?? vertices[vertices.length - 1]!.out ?? 0,
                  start: false,
                },
              ]
            : vertices.slice(1, -1).map((vertex) => ({ vertex, direction: bisect(vertex.in, vertex.out), start: false }));
      for (const { vertex, direction, start } of chosen) {
        const rotation =
          orient === "auto"
            ? direction
            : orient === "auto-start-reverse"
              ? direction + (start ? 180 : 0)
              : Number.parseFloat(orient) || 0;
        const group: SvgElement = { type: "element", name: "g", attrs: new Map(), children: markerDrawing(marker, element) };
        for (const name of INHERITED) {
          const value = marker.attrs.get(name);
          if (value !== undefined) group.attrs.set(name, value);
        }
        const own = element.attrs.get("transform");
        group.attrs.set("transform", `${own ? `${own} ` : ""}${placement(marker, vertex, rotation, width)}`);
        groups.push(group);
        placed++;
      }
    }
    if (groups.length) insertions.push({ parent, after: element, groups });
  }
  for (const { parent, after, groups } of insertions) {
    const at = parent.children.indexOf(after);
    parent.children.splice(at + 1, 0, ...groups);
  }
  removeElements(root, (element) => localName(element.name) === "marker");
  return { placed, missing };
}
