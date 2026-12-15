import type { DiagramElement, DividerElement, GroupElement, NodeElement } from "./schema.js";

/** House-style control tag, 64 by 20, sitting across the host's top-right corner. */
const TAG_WIDTH = 64;
const TAG_HEIGHT = 20;
const TAG_OVERHANG = 8;
const TAG_GAP = 4;
const GROUP_PAD = 8;

type Hostable = Exclude<NodeElement, DividerElement>;

/** A node bound to another shape with `hostId`, such as a control ID tag. */
export function isHostedTag(element: DiagramElement): element is Hostable & { hostId: string } {
  if (element.tag === "Relationship" || element.tag === "Divider") return false;
  return element.hostId !== undefined;
}

/** Drops hosted tags so auto layout places their hosts without treating the tags as nodes. */
export function diagramWithoutHostedTags(
  elements: readonly DiagramElement[],
): readonly DiagramElement[] {
  return elements.some(isHostedTag) ? elements.filter((element) => !isHostedTag(element)) : elements;
}

export interface HostBox {
  width: number;
  height: number;
}

function span(
  element: Hostable,
  boxes?: ReadonlyMap<string, HostBox>,
): { x?: number; y?: number; width: number; height: number } {
  const known = boxes?.get(element.id);
  switch (element.tag) {
    case "Icon": {
      const size = element.size ?? 48;
      return { x: element.x, y: element.y, width: known?.width ?? size, height: known?.height ?? size };
    }
    case "Textbox":
      return {
        x: element.x,
        y: element.y,
        width: known?.width ?? element.width ?? TAG_WIDTH,
        height: known?.height ?? TAG_HEIGHT,
      };
    case "Group":
      return {
        x: element.x,
        y: element.y,
        width: known?.width ?? element.width ?? 200,
        height: known?.height ?? element.height ?? 120,
      };
    case "Shape":
      return {
        x: element.x,
        y: element.y,
        width: known?.width ?? element.width ?? 160,
        height: known?.height ?? element.height ?? 60,
      };
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
}

function tagSize(element: Hostable): { width: number; height: number } {
  const box = span(element);
  if (element.tag === "Shape")
    return {
      width: element.width ?? TAG_WIDTH,
      height: element.height ?? TAG_HEIGHT,
    };
  return { width: box.width, height: box.height };
}

function withSize(element: Hostable, width: number, height: number): Hostable {
  if (element.tag === "Shape")
    return {
      ...element,
      ...(element.width === undefined ? { width } : {}),
      ...(element.height === undefined ? { height } : {}),
    };
  if (element.tag === "Textbox" && element.width === undefined) return { ...element, width };
  return element;
}

function expandGroup(
  group: GroupElement,
  box: { x: number; y: number; width: number; height: number },
): GroupElement {
  if (
    group.x === undefined ||
    group.y === undefined ||
    group.width === undefined ||
    group.height === undefined
  )
    return group;
  const x = Math.min(group.x, box.x - GROUP_PAD);
  const y = Math.min(group.y, box.y - GROUP_PAD);
  const width = Math.max(group.x + group.width, box.x + box.width + GROUP_PAD) - x;
  const height = Math.max(group.y + group.height, box.y + box.height + GROUP_PAD) - y;
  if (x === group.x && y === group.y && width === group.width && height === group.height)
    return group;
  return { ...group, x, y, width, height };
}

/**
 * Puts each hosted tag back at its offset from the host's placed position.
 * A tag with no coordinates of its own, or whose host had none, is pinned to
 * the host's top-right corner. Tags are painted after their hosts. A group
 * grows to keep a tag that hangs over its edge inside the frame.
 */
export function placeHostedTags(
  placed: readonly DiagramElement[],
  source: readonly DiagramElement[],
  /** Laid-out size of a host whose element does not store width and height. */
  hostBoxes?: ReadonlyMap<string, HostBox>,
): readonly DiagramElement[] {
  const hosted = source.filter(isHostedTag);
  if (hosted.length === 0) return placed;
  const hostedIds = new Set(hosted.map((element) => element.id));
  const base = placed.filter((element) => !hostedIds.has(element.id));
  const sourceById = new Map(source.map((element) => [element.id, element]));
  const placedById = new Map(base.map((element) => [element.id, element]));
  const cornerOffset = new Map<string, number>();

  const tags: Hostable[] = hosted.map((tag) => {
    const hostPlaced = placedById.get(tag.hostId);
    const hostSource = sourceById.get(tag.hostId);
    if (
      !hostPlaced ||
      hostPlaced.tag === "Relationship" ||
      hostPlaced.tag === "Divider" ||
      !hostSource ||
      hostSource.tag === "Relationship" ||
      hostSource.tag === "Divider" ||
      isHostedTag(hostSource)
    )
      return tag;
    const hostBox = span(hostPlaced, hostBoxes);
    const sourceBox = span(hostSource);
    const size = tagSize(tag);
    let dx: number;
    let dy: number;
    if (
      tag.x !== undefined &&
      tag.y !== undefined &&
      sourceBox.x !== undefined &&
      sourceBox.y !== undefined
    ) {
      dx = tag.x - sourceBox.x;
      dy = tag.y - sourceBox.y;
    } else {
      const offset = cornerOffset.get(tag.hostId) ?? 0;
      dx = hostBox.width - size.width + TAG_OVERHANG - offset;
      dy = -TAG_OVERHANG;
      cornerOffset.set(tag.hostId, offset + size.width + TAG_GAP);
    }
    const containerId = tag.containerId ?? hostPlaced.containerId;
    return {
      ...withSize(tag, size.width, size.height),
      x: (hostBox.x ?? 0) + dx,
      y: (hostBox.y ?? 0) + dy,
      ...(containerId ? { containerId } : {}),
    };
  });

  for (const tag of tags) {
    if (tag.x === undefined || tag.y === undefined || !tag.containerId) continue;
    const size = tagSize(tag);
    let box = { x: tag.x, y: tag.y, width: size.width, height: size.height };
    const seen = new Set<string>();
    for (let current: string | undefined = tag.containerId; current && !seen.has(current); ) {
      seen.add(current);
      const group = placedById.get(current);
      if (!group || group.tag !== "Group") break;
      const expanded = expandGroup(group, box);
      placedById.set(group.id, expanded);
      if (
        expanded !== group &&
        expanded.x !== undefined &&
        expanded.y !== undefined &&
        expanded.width !== undefined &&
        expanded.height !== undefined
      ) {
        box = { x: expanded.x, y: expanded.y, width: expanded.width, height: expanded.height };
      }
      current = expanded.containerId;
    }
  }

  return [...base.map((element) => placedById.get(element.id) ?? element), ...tags];
}
