import type { LaidOutEdge, LaidOutNode, Layout } from "../layout.js";

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What a screen reader should call a node: its first line of text, else its id. */
export function nodeName(node: LaidOutNode): string {
  const element = node.element;
  let name: string | undefined;
  switch (element.tag) {
    case "Shape":
      name = element.texts?.[0]?.text ?? element.text;
      break;
    case "Icon":
      name = element.texts?.[0]?.text;
      break;
    case "Textbox":
      name = element.text.replace(/^#{1,6}\s+/, "");
      break;
    case "Group":
      name = typeof element.title === "object" ? element.title.text : element.title;
      break;
    case "Divider":
      name = element.label;
      break;
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
  return oneLine(name ?? "") || node.id;
}

function edgeSentence(edge: LaidOutEdge, name: (id: string) => string): string {
  const from = name(edge.from);
  const to = name(edge.to);
  const route =
    edge.endArrow && !edge.startArrow
      ? `${from} to ${to}`
      : edge.startArrow && !edge.endArrow
        ? `${to} to ${from}`
        : `Between ${from} and ${to}`;
  const label = oneLine(edge.element.label ?? "");
  return label ? `${route}: ${label}.` : `${route}.`;
}

/** Top to bottom, then left to right. Id breaks the remaining ties so the text is stable. */
function byReadingOrder(a: LaidOutNode, b: LaidOutNode): number {
  return a.box.y - b.box.y || a.box.x - b.box.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function edgeTop(layout: Layout, edge: LaidOutEdge): { y: number; x: number } {
  const from = layout.nodeById.get(edge.from)?.box;
  const to = layout.nodeById.get(edge.to)?.box;
  return {
    y: Math.min(from?.y ?? 0, to?.y ?? 0),
    x: Math.min(from?.x ?? 0, to?.x ?? 0),
  };
}

function byEdgeOrder(layout: Layout, a: LaidOutEdge, b: LaidOutEdge): number {
  const at = edgeTop(layout, a);
  const bt = edgeTop(layout, b);
  return at.y - bt.y || at.x - bt.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * A plain-text description of the diagram for assistive technology and image
 * metadata, in reading order: the document's description, one sentence per
 * connector, what each group holds, and the elements no connector reaches.
 * Connectors, groups, and those elements are ordered top to bottom, then left
 * to right, rather than in the order they appear in the file.
 */
export function describeLayout(layout: Layout, description?: string): string {
  const name = (id: string): string => {
    const node = layout.nodeById.get(id);
    return node ? nodeName(node) : id;
  };
  const lines: string[] = [];
  if (description?.trim()) lines.push(oneLine(description));
  const edges = [...layout.edges].sort((a, b) => byEdgeOrder(layout, a, b));
  for (const edge of edges) lines.push(edgeSentence(edge, name));
  const groups = layout.nodes.filter((node) => node.kind === "group").sort(byReadingOrder);
  for (const group of groups) {
    const members = layout.nodes
      .filter((node) => node.containerId === group.id)
      .sort(byReadingOrder)
      .map(nodeName);
    lines.push(
      members.length ? `${nodeName(group)} contains ${members.join(", ")}.` : `${nodeName(group)}.`,
    );
  }
  const connected = new Set(layout.edges.flatMap((edge) => [edge.from, edge.to]));
  const loose = layout.nodes
    .filter((node) => node.kind !== "group" && !node.containerId && !connected.has(node.id))
    .sort(byReadingOrder);
  if (loose.length) lines.push(`Also shown: ${loose.map(nodeName).join(", ")}.`);
  return lines.join("\n");
}
