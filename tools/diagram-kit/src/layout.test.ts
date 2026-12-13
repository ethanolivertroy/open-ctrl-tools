import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { type Box, contains, inflate, overlapArea, right, segmentCrossesBox, union } from "./geometry.js";
import { type GroupNode, type Layout, layoutDiagram } from "./layout.js";
import { textLineBox } from "./measure.js";
import { parseDiagram } from "./schema.js";
import { autoDiagram, fixedDiagram } from "./testFixtures.js";

describe("layoutDiagram (fixed)", () => {
  it("puts icon labels under the icon, centered", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const api = layout.nodeById.get("api");
    expect(api?.kind).toBe("icon");
    if (api?.kind !== "icon") return;
    expect(api.lines.map((line) => line.text)).toEqual(["API", "containers"]);
    expect(api.lines[0]!.fontWeight).toBe(600);
    expect(api.labelBox!.y).toBeGreaterThan(api.box.y + api.box.height);
    expect(api.lines[0]!.x).toBe(api.box.x + api.box.width / 2);
  });

  it("hangs a shape's text under it, wrapped at its width, when asked", async () => {
    const diagram = parseDiagram({
      elements: [
        {
          tag: "Shape",
          id: "start",
          shape: "oval",
          x: 0,
          y: 0,
          width: 40,
          height: 40,
          text: "Review due",
          textPosition: "below",
        },
        { tag: "Shape", id: "task", shape: "rounded", x: -60, y: 160, width: 160, height: 60 },
        { tag: "Relationship", id: "r", from: "start", to: "task" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const start = layout.nodeById.get("start")!;
    if (start.kind !== "shape") throw new Error("expected a shape");
    expect(start.lines.map((line) => line.text)).toEqual(["Review", "due"]);
    for (const line of start.lines) expect(line).toMatchObject({ x: 20, anchor: "middle" });
    expect(start.labelBox!.y).toBeGreaterThan(40);
    expect(start.bbox).toEqual(union([start.box, start.labelBox!]));
    // The connector leaves from under the label instead of through it.
    expect(layout.edges[0]!.points[0]!.y).toBeCloseTo(start.bbox.y + start.bbox.height, 3);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("wraps text below a shape at its labelWidth", async () => {
    const marker = (labelWidth?: number) => ({
      tag: "Shape" as const,
      id: "start",
      shape: "oval",
      x: 0,
      y: 0,
      width: 40,
      height: 40,
      text: "Customer data affected?",
      textPosition: "below" as const,
      ...(labelWidth ? { labelWidth } : {}),
    });
    const linesOf = async (labelWidth?: number): Promise<string[]> => {
      const layout = await layoutDiagram(parseDiagram({ elements: [marker(labelWidth)] }));
      const node = layout.nodeById.get("start")!;
      if (node.kind !== "shape") throw new Error("expected a shape");
      return node.lines.map((line) => line.text);
    };
    expect((await linesOf()).length).toBeGreaterThan(2);
    expect(await linesOf(240)).toEqual(["Customer data affected?"]);
  });

  it("routes connectors around icons that sit between the endpoints", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const edge = layout.edges.find((candidate) => candidate.id === "api-db")!;
    const blocker = layout.nodeById.get("blocker")!;
    expect(edge.route).toBe("auto");
    expect(edge.points[0]!.x).toBe(layout.nodeById.get("api")!.box.x + 48);
    for (let i = 1; i < edge.points.length; i++) {
      for (const box of blocker.obstacles)
        expect(segmentCrossesBox(edge.points[i - 1]!, edge.points[i]!, box)).toBe(false);
    }
    expect(edge.label?.lines[0]!.text).toBe("SQL over TLS");
  });

  it("routes straight across nodes that are not obstacles", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", text: "A", x: 0, y: 0, width: 80, height: 40 },
          { tag: "Shape", id: "band", x: 160, y: -40, width: 40, height: 120, obstacle: false },
          { tag: "Shape", id: "b", text: "B", x: 280, y: 0, width: 80, height: 40 },
          { tag: "Relationship", id: "ab", from: "a", to: "b" },
        ],
      }),
    );
    expect(layout.nodeById.get("band")!.obstacles).toEqual([]);
    expect(layout.edges[0]!.points).toEqual([
      { x: 80, y: 20 },
      { x: 280, y: 20 },
    ]);
  });

  it("keeps stored routes and pinned labels in preserve mode", async () => {
    const input = fixedDiagram();
    input.routing = { mode: "preserve" };
    input.elements[5] = {
      tag: "Relationship",
      id: "api-db",
      from: "api",
      to: "db",
      x: 128,
      y: 174,
      points: [
        [0, 0],
        [0, -90],
        [392, -90],
        [392, 0],
      ],
      label: "pinned",
      labelPosition: { x: 300, y: 84 },
    };
    const layout = await layoutDiagram(parseDiagram(input));
    const edge = layout.edges[0]!;
    expect(edge.route).toBe("preserved");
    expect(edge.points).toEqual([
      { x: 128, y: 174 },
      { x: 128, y: 84 },
      { x: 520, y: 84 },
      { x: 520, y: 174 },
    ]);
    expect(edge.label!.box.x + edge.label!.box.width / 2).toBe(300);
    const rerouted = await layoutDiagram(parseDiagram(input), { reroute: true });
    expect(rerouted.edges[0]!.route).toBe("auto");
  });

  it("spreads connectors that share a port", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Icon", id: "hub", icon: "server", x: 0, y: 100 },
          { tag: "Icon", id: "a", icon: "database", x: 300, y: 0 },
          { tag: "Icon", id: "b", icon: "database", x: 300, y: 200 },
          {
            tag: "Relationship",
            id: "ra",
            from: "hub",
            to: "a",
            fromPort: "right",
            toPort: "left",
          },
          {
            tag: "Relationship",
            id: "rb",
            from: "hub",
            to: "b",
            fromPort: "right",
            toPort: "left",
          },
        ],
      }),
    );
    const [ra, rb] = layout.edges;
    expect(ra!.points[0]!.x).toBe(rb!.points[0]!.x);
    expect(ra!.points[0]!.y).toBeLessThan(rb!.points[0]!.y);
  });

  it("routes connectors around their own endpoints", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "b", shape: "rectangle", x: 300, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "loop", from: "a", to: "a" },
          {
            tag: "Relationship",
            id: "outward",
            from: "a",
            to: "b",
            fromPort: "left",
            toPort: "right",
          },
        ],
      }),
    );
    for (const edge of layout.edges) {
      expect(edge.route).toBe("auto");
      for (const id of [edge.from, edge.to]) {
        const box = inflate(layout.nodeById.get(id)!.box, -1);
        for (let i = 1; i < edge.points.length; i++)
          expect(segmentCrossesBox(edge.points[i - 1]!, edge.points[i]!, box)).toBe(false);
      }
    }
  });

  it("joins close facing ports with a straight connector", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "b", shape: "rectangle", x: 110, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "r", from: "a", to: "b" },
        ],
      }),
    );
    expect(layout.edges[0]!.points).toEqual([
      { x: 100, y: 30 },
      { x: 110, y: 30 },
    ]);
  });

  it("ends connectors on the outline of shapes that do not fill their box", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", shape: "rectangle", x: 150, y: 0, width: 60, height: 30 },
          { tag: "Shape", id: "b", shape: "rectangle", x: 350, y: 0, width: 60, height: 30 },
          { tag: "Shape", id: "d", shape: "diamond", x: 200, y: 150, width: 160, height: 100 },
          { tag: "Relationship", id: "ra", from: "a", to: "d", toPort: "top" },
          { tag: "Relationship", id: "rb", from: "b", to: "d", toPort: "top" },
        ],
      }),
    );
    for (const edge of layout.edges) {
      const end = edge.points[edge.points.length - 1]!;
      expect(end.y).toBeGreaterThan(150);
      expect(Math.abs(end.x - 280) / 80 + Math.abs(end.y - 200) / 50).toBeCloseTo(1, 6);
    }
  });

  it("leaves a stored route that runs along a shape's side where it ends", async () => {
    const points = [
      { x: 200, y: 45 },
      { x: 200, y: 42 },
      { x: 60, y: 42 },
    ];
    const layout = await layoutDiagram(
      parseDiagram({
        routing: { mode: "preserve" },
        elements: [
          { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 20, width: 60, height: 40 },
          { tag: "Shape", id: "b", shape: "rounded", x: 200, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "r", from: "b", to: "a", points },
        ],
      }),
    );
    expect(layout.edges[0]!.points).toEqual(points);
  });

  it("fits a group without a size around its children", async () => {
    const diagram = parseDiagram({
      layout: { mode: "fixed" },
      elements: [
        { tag: "Group", id: "vpc", title: "Production VPC", x: 40, y: 40 },
        { tag: "Icon", id: "api", icon: "server", containerId: "vpc", x: 120, y: 120 },
        { tag: "Icon", id: "db", icon: "database", containerId: "vpc", x: 360, y: 120 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const vpc = layout.nodeById.get("vpc")!.box;
    const content = union(["api", "db"].map((id) => layout.nodeById.get(id)!.bbox));
    expect(vpc.x).toBe(40);
    expect(vpc.y).toBe(40);
    expect(vpc.x + vpc.width).toBe(content.x + content.width + 24);
    expect(vpc.y + vpc.height).toBe(content.y + content.height + 24);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps placed children where they are inside groups that have no geometry", async () => {
    const diagram = parseDiagram({
      elements: [
        { tag: "Group", id: "account", title: "A group title wider than what it holds" },
        { tag: "Group", id: "vpc", title: "VPC", containerId: "account" },
        { tag: "Icon", id: "api", icon: "server", containerId: "vpc", x: 120, y: 160 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    expect(layout.nodeById.get("api")!.box.x).toBe(120);
    const vpc = layout.nodeById.get("vpc")!.box;
    const account = layout.nodeById.get("account")!;
    expect(contains(vpc, layout.nodeById.get("api")!.bbox)).toBe(true);
    expect(contains(account.box, vpc)).toBe(true);
    if (account.kind !== "group") throw new Error("expected a group");
    expect(account.titleLines).toHaveLength(1);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("reaches a node's own group from inside the group", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Group", id: "g", x: 0, y: 0, width: 400, height: 240, title: "Group" },
          { tag: "Icon", id: "child", icon: "server", x: 60, y: 100, containerId: "g" },
          { tag: "Relationship", id: "up", from: "child", to: "g" },
        ],
      }),
    );
    const group = layout.nodeById.get("g")!.box;
    for (const point of layout.edges[0]!.points)
      expect(contains(group, { ...point, width: 0, height: 0 }, 0.5)).toBe(true);
  });

  it("makes Markdown headings in text boxes bold", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [{ tag: "Textbox", id: "t", text: "## Heading\nbody", x: 0, y: 0 }],
      }),
    );
    const node = layout.nodeById.get("t");
    if (node?.kind !== "textbox") throw new Error("expected a textbox");
    expect(node.lines.map((line) => [line.text, line.fontWeight])).toEqual([
      ["Heading", 700],
      ["body", 400],
    ]);
  });
});

describe("connector labels", () => {
  const pair = (gap: number, label: string) =>
    parseDiagram({
      elements: [
        { tag: "Shape", id: "a", shape: "rounded", text: "A", x: 0, y: 0, width: 90, height: 48 },
        { tag: "Shape", id: "b", shape: "rounded", text: "B", x: 90 + gap, y: 0, width: 90, height: 48 },
        { tag: "Relationship", id: "e", from: "a", to: "b", label },
      ],
    });

  it("moves a label wider than its gap off the line and clear of both shapes", async () => {
    const diagram = pair(40, "customer personally identifiable information");
    const layout = await layoutDiagram(diagram);
    const label = layout.edges[0]!.label!.box;
    for (const id of ["a", "b"]) expect(overlapArea(label, layout.nodeById.get(id)!.box)).toBe(0);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps a label off a divider's rule that its connector crosses", async () => {
    const diagram = parseDiagram({
      elements: [
        { tag: "Shape", id: "a", shape: "rounded", text: "A", x: 0, y: 0, width: 90, height: 48 },
        { tag: "Shape", id: "b", shape: "rounded", text: "B", x: 330, y: 0, width: 90, height: 48 },
        { tag: "Relationship", id: "e", from: "a", to: "b", label: "HTTPS" },
        { tag: "Divider", id: "tb", start: [210, -40], end: [210, 88] },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const label = layout.edges[0]!.label!.box;
    expect(label.x > 210 || label.x + label.width < 210).toBe(true);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps a label that fits on its connector, centered on the line", async () => {
    const layout = await layoutDiagram(pair(240, "HTTPS"));
    const edge = layout.edges[0]!;
    const label = edge.label!.box;
    expect(label.y + label.height / 2).toBeCloseTo(edge.points[0]!.y, 0);
  });
});

describe("layoutDiagram (auto)", () => {
  it("places every node inside its group without overlaps", async () => {
    const diagram = parseDiagram(autoDiagram());
    const layout = await layoutDiagram(diagram);
    const vpc = layout.nodeById.get("vpc")!;
    for (const id of ["svc", "store"])
      expect(contains(vpc.box, layout.nodeById.get(id)!.bbox, 1)).toBe(true);
    const leaves = layout.nodes.filter((node) => node.kind !== "group");
    for (let i = 0; i < leaves.length; i++) {
      for (let j = i + 1; j < leaves.length; j++)
        expect(overlapArea(leaves[i]!.bbox, leaves[j]!.bbox)).toBe(0);
    }
    expect(layout.edges.every((edge) => edge.points.length >= 2)).toBe(true);
    expect(checkLayout(diagram, layout).filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("keeps a group wide enough for a title that is wider than its children", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto" },
      elements: [
        { tag: "Group", id: "wide", title: "A group title that is much wider than its only child" },
        { tag: "Icon", id: "lonely", icon: "server", containerId: "wide", texts: [{ text: "Server" }] },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const group = layout.nodeById.get("wide")!;
    const child = layout.nodeById.get("lonely")!;
    if (group.kind !== "group" || !group.titleBox) throw new Error("expected a titled group");
    expect(group.titleBox.y + group.titleBox.height).toBeLessThanOrEqual(child.bbox.y);
    expect(child.box.x + child.box.width / 2).toBeCloseTo(group.box.x + group.box.width / 2, 3);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("flows left to right by default and top to bottom when asked", async () => {
    const right = await layoutDiagram(parseDiagram(autoDiagram()));
    expect(right.nodeById.get("user")!.box.x).toBeLessThan(right.nodeById.get("svc")!.box.x);
    const downInput = autoDiagram();
    downInput.layout = { mode: "auto", direction: "down" };
    const down = await layoutDiagram(parseDiagram(downInput));
    expect(down.nodeById.get("user")!.box.y).toBeLessThan(down.nodeById.get("svc")!.box.y);
  });

  it("ends connectors on the shapes themselves in both directions", async () => {
    for (const direction of ["right", "down"] as const) {
      const layout = await layoutDiagram(
        parseDiagram({
          layout: { mode: "auto", direction },
          elements: [
            { tag: "Shape", id: "a", shape: "rectangle", texts: [{ text: "Source" }] },
            { tag: "Shape", id: "b", shape: "rectangle", texts: [{ text: "Target" }] },
            { tag: "Relationship", id: "r", from: "a", to: "b" },
          ],
        }),
      );
      const points = layout.edges[0]!.points;
      const a = layout.nodeById.get("a")!.box;
      const b = layout.nodeById.get("b")!.box;
      const first = points[0]!;
      const last = points[points.length - 1]!;
      if (direction === "right") {
        expect(first.x).toBeCloseTo(a.x + a.width, 3);
        expect(last.x).toBeCloseTo(b.x, 3);
      } else {
        expect(first.y).toBeCloseTo(a.y + a.height, 3);
        expect(last.y).toBeCloseTo(b.y, 3);
      }
    }
  });

  it("nests only inside groups and survives containment cycles", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto" },
      elements: [
        { tag: "Shape", id: "box", shape: "rectangle", texts: [{ text: "Not a group" }] },
        { tag: "Icon", id: "child", icon: "server", containerId: "box" },
        { tag: "Group", id: "g1", title: "One", containerId: "g2" },
        { tag: "Group", id: "g2", title: "Two", containerId: "g1" },
        { tag: "Icon", id: "inner", icon: "database", containerId: "g1" },
        { tag: "Relationship", id: "r", from: "child", to: "inner" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    expect(layout.edges[0]!.points.length).toBeGreaterThanOrEqual(2);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).toContain("missing-container");
  });

  it("gives connectors that leave one side of an icon their own lines", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto" },
      elements: [
        { tag: "Icon", id: "api", icon: "server", texts: [{ text: "API" }] },
        { tag: "Icon", id: "db", icon: "database", texts: [{ text: "Database" }] },
        { tag: "Icon", id: "files", icon: "aws:s3", texts: [{ text: "Files" }] },
        { tag: "Icon", id: "logs", icon: "aws:cloudwatch", texts: [{ text: "Logs" }] },
        { tag: "Relationship", id: "e1", from: "api", to: "db", label: "SQL" },
        { tag: "Relationship", id: "e2", from: "api", to: "files", label: "uploads" },
        { tag: "Relationship", id: "e3", from: "api", to: "logs", label: "telemetry" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const api = layout.nodeById.get("api")!.box;
    const starts = layout.edges.map((edge) => edge.points[0]!);
    for (const start of starts) {
      expect(start.x).toBeCloseTo(api.x + api.width, 3);
      expect(start.y).toBeGreaterThan(api.y);
      expect(start.y).toBeLessThan(api.y + api.height);
    }
    expect(new Set(starts.map((start) => start.y)).size).toBe(3);
    // Ports follow the targets top to bottom, so the lines do not cross.
    const targetY = (id: string) => layout.nodeById.get(id)!.box.y;
    const byTarget = [...layout.edges].sort((a, b) => targetY(a.to) - targetY(b.to));
    const startYs = byTarget.map((edge) => edge.points[0]!.y);
    expect(startYs).toEqual([...startYs].sort((a, b) => a - b));
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("edge-overlap");
  });

  it("draws a self-loop as a loop clear of the node's other connectors, labelled outside it", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Shape", id: "w", shape: "rounded", text: "Retry worker" },
        { tag: "Shape", id: "q", shape: "rounded", text: "Queue" },
        { tag: "Relationship", id: "enqueue", from: "w", to: "q", label: "enqueue" },
        { tag: "Relationship", id: "retry", from: "w", to: "w", label: "retry" },
        { tag: "Relationship", id: "dedupe", from: "q", to: "q", label: "dedupe" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const forward = layout.edges.find((edge) => edge.id === "enqueue")!;
    for (const id of ["retry", "dedupe"]) {
      const loop = layout.edges.find((edge) => edge.id === id)!;
      const area = union(loop.points.map((point) => ({ ...point, width: 0, height: 0 })));
      expect(Math.min(area.width, area.height)).toBeGreaterThanOrEqual(24);
      expect(segmentCrossesBox(forward.points[0]!, forward.points.at(-1)!, inflate(area, 6))).toBe(false);
      expect(overlapArea(loop.label!.box, area)).toBe(0);
    }
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("edge-overlap");
  });

  it("ends icon connectors on the icon, not on the wider label block", async () => {
    const layout = await layoutDiagram(parseDiagram(autoDiagram()));
    const edge = layout.edges.find((candidate) => candidate.id === "e1")!;
    const svc = layout.nodeById.get("svc")!;
    expect(edge.points[edge.points.length - 1]!.x).toBeCloseTo(svc.box.x, 3);
  });

  it("meets a shape whose text hangs below it at the shape's middle", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto" },
      elements: [
        {
          tag: "Shape",
          id: "start",
          shape: "oval",
          width: 40,
          height: 40,
          text: "Access requested by the manager",
          textPosition: "below",
        },
        { tag: "Shape", id: "task", shape: "rounded", text: "Review request" },
        { tag: "Relationship", id: "r", from: "start", to: "task" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const start = layout.nodeById.get("start")!.box;
    const first = layout.edges[0]!.points[0]!;
    expect(first.x).toBeCloseTo(start.x + start.width, 1);
    expect(first.y).toBeCloseTo(start.y + start.height / 2, 1);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("starts branches from a decision diamond on its outline", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto", direction: "down" },
      elements: [
        { tag: "Shape", id: "decide", shape: "diamond", texts: [{ text: "Approved?" }] },
        { tag: "Shape", id: "yes", shape: "rounded", texts: [{ text: "Provision" }] },
        { tag: "Shape", id: "no", shape: "rounded", texts: [{ text: "Notify" }] },
        { tag: "Relationship", id: "e1", from: "decide", to: "yes" },
        { tag: "Relationship", id: "e2", from: "decide", to: "no" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const box = layout.nodeById.get("decide")!.box;
    const half = { x: box.width / 2, y: box.height / 2 };
    const starts = layout.edges.map((edge) => edge.points[0]!);
    expect(new Set(starts.map((start) => start.x)).size).toBe(2);
    for (const start of starts) {
      const dx = Math.abs(start.x - (box.x + half.x)) / half.x;
      const dy = Math.abs(start.y - (box.y + half.y)) / half.y;
      expect(dx + dy).toBeCloseTo(1, 6);
    }
    expect(checkLayout(diagram, layout)).toEqual([]);
  });
});

describe("lanes", () => {
  const lane = (id: string, title: string | { text: string; fontSize: number }, y: number, rest = {}) => ({
    tag: "Group",
    id,
    titleStyle: "lane",
    title,
    x: 0,
    y,
    width: 600,
    height: 120,
    ...rest,
  });
  const laneNode = (layout: Layout, id: string): GroupNode & { titleBox: Box } => {
    const node = layout.nodeById.get(id);
    if (node?.kind !== "group" || !node.titleBox) throw new Error(`expected a lane "${id}"`);
    return { ...node, titleBox: node.titleBox };
  };
  const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

  it("turns the title on its side in a header strip down the left edge", async () => {
    const diagram = parseDiagram({ elements: [lane("requester", "Requester", 0)] });
    const layout = await layoutDiagram(diagram);
    const node = laneNode(layout, "requester");
    expect(node.titleBox).toEqual({ x: 0, y: 0, width: 40, height: 120 });
    expect(node.titleLines).toHaveLength(1);
    expect(node.titleLines[0]).toMatchObject({ text: "Requester", vertical: true });
    const title = middle(textLineBox(node.titleLines[0]!));
    expect(title.x).toBeCloseTo(20);
    expect(title.y).toBeCloseTo(60);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("wraps the title at the lane's height and fits two lines of 12 px text in the narrowest strip", async () => {
    const title = { text: "System owners and management", fontSize: 12 };
    const layout = await layoutDiagram(
      parseDiagram({ elements: [lane("owners", title, 0, { height: 160 })] }),
    );
    const node = laneNode(layout, "owners");
    expect(node.titleLines.map((line) => line.text)).toEqual(["System owners and", "management"]);
    expect(node.titleBox.width).toBe(40);
    const boxes = node.titleLines.map(textLineBox);
    expect(boxes[1]!.x - boxes[0]!.x).toBeCloseTo(15.6);
    expect(middle(union(boxes))).toEqual({ x: expect.closeTo(20), y: expect.closeTo(80) });
    for (const box of boxes) {
      expect(contains(node.titleBox, box)).toBe(true);
      expect(box.y).toBeGreaterThanOrEqual(12);
      expect(box.y + box.height).toBeLessThanOrEqual(148);
    }
  });

  it("widens the strips of the lanes in each container together, so their dividers line up", async () => {
    const diagram = parseDiagram({
      elements: [
        lane("requester", "Requester", 0),
        lane("office", "Governance, risk and compliance office", 120, { height: 100 }),
        { tag: "Group", id: "pool", x: 0, y: 260, width: 640, height: 260 },
        lane("approver", "Approver", 280, { containerId: "pool", x: 20 }),
        lane("auditor", "Internal audit and assurance", 400, { containerId: "pool", x: 20, height: 100 }),
      ],
    });
    const layout = await layoutDiagram(diagram);
    const office = laneNode(layout, "office");
    expect(office.titleLines).toHaveLength(4);
    expect(office.titleBox.width).toBeCloseTo(4 * 18.2 + 8);
    const requester = laneNode(layout, "requester");
    expect(requester.titleBox.width).toBe(office.titleBox.width);
    expect(middle(textLineBox(requester.titleLines[0]!)).x).toBeCloseTo(office.titleBox.width / 2);
    expect(requester.obstacles).toContainEqual(requester.titleBox);
    const auditor = laneNode(layout, "auditor");
    expect(auditor.titleLines).toHaveLength(3);
    expect(auditor.titleBox.width).toBeCloseTo(3 * 18.2 + 8);
    expect(laneNode(layout, "approver").titleBox.width).toBe(auditor.titleBox.width);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("moves a lane's placed children, and their connectors, out of a strip widened to match its neighbour", async () => {
    const diagram = parseDiagram({
      routing: { mode: "preserve" },
      elements: [
        lane("requester", "Requester", 0),
        lane("office", "Governance, risk and compliance office", 120, { height: 100 }),
        { tag: "Shape", id: "submit", shape: "rounded", text: "Submit", containerId: "requester", x: 48, y: 36, width: 120, height: 48 },
        { tag: "Shape", id: "review", shape: "rounded", text: "Review", containerId: "requester", x: 300, y: 36, width: 120, height: 48 },
        { tag: "Shape", id: "file", shape: "rounded", text: "File", containerId: "office", x: 300, y: 146, width: 120, height: 48 },
        { tag: "Relationship", id: "inside", from: "submit", to: "review", points: [[168, 60], [300, 60]] },
        { tag: "Relationship", id: "across", from: "review", to: "file", points: [[360, 84], [360, 146]] },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const strip = laneNode(layout, "requester").titleBox;
    const added = strip.width - 40;
    expect(added).toBeGreaterThan(0);
    expect(layout.nodeById.get("submit")!.box.x).toBeCloseTo(48 + added);
    expect(layout.nodeById.get("review")!.box.x).toBeCloseTo(300 + added);
    expect(layout.nodeById.get("file")!.box.x).toBe(300);
    const inside = layout.edges.find((edge) => edge.id === "inside")!;
    expect(inside.route).toBe("preserved");
    expect(inside.points[0]!.x).toBeCloseTo(168 + added);
    expect(layout.edges.find((edge) => edge.id === "across")!.route).toBe("auto");
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("widens the lanes and their pool when the move pushes a child past the lane's right edge", async () => {
    const diagram = parseDiagram({
      elements: [
        { tag: "Group", id: "pool", x: 0, y: 0, width: 640, height: 260 },
        lane("requester", "Requester", 20, { containerId: "pool", x: 20 }),
        lane("office", "Governance, risk and compliance office", 140, { containerId: "pool", x: 20, height: 100 }),
        { tag: "Shape", id: "draft", shape: "rounded", text: "Draft", containerId: "requester", x: 68, y: 56, width: 120, height: 48 },
        { tag: "Shape", id: "sign", shape: "rounded", text: "Sign", containerId: "requester", x: 476, y: 56, width: 120, height: 48 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const requester = laneNode(layout, "requester");
    const added = requester.titleBox.width - 40;
    const sign = layout.nodeById.get("sign")!.box;
    expect(sign.x).toBeCloseTo(476 + added);
    expect(requester.box.x + requester.box.width).toBeGreaterThanOrEqual(sign.x + sign.width + 24 - 0.01);
    expect(laneNode(layout, "office").box.width).toBe(requester.box.width);
    const pool = layout.nodeById.get("pool")!.box;
    expect(pool.x + pool.width).toBeCloseTo(640 + (requester.box.width - 600));
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("puts the icon at the top of the strip and centers the title below it", async () => {
    const diagram = parseDiagram({ elements: [lane("approver", "Approver", 0, { icon: "server" })] });
    const layout = await layoutDiagram(diagram);
    const node = laneNode(layout, "approver");
    expect(node.iconBox).toEqual({ x: 9, y: 9, width: 22, height: 22 });
    expect(node.icon).not.toBeNull();
    const title = textLineBox(node.titleLines[0]!);
    expect(middle(title).y).toBeCloseTo((9 + 22 + 6 + (120 - 12)) / 2);
    expect(title.y).toBeGreaterThan(9 + 22);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("fits a lane without a size around its children, clear of the strip", async () => {
    const diagram = parseDiagram({
      layout: { mode: "fixed" },
      elements: [
        { tag: "Group", id: "lane", titleStyle: "lane", title: "Requester" },
        { tag: "Shape", id: "task", text: "Submit", containerId: "lane", x: 200, y: 100, width: 120, height: 60 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    // 40 px of strip and 24 px of padding to the left, 24 px of padding on the other sides.
    expect(layout.nodeById.get("lane")!.box).toEqual({ x: 136, y: 76, width: 208, height: 108 });
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("grows a lane without a height to keep its title on one line", async () => {
    const diagram = parseDiagram({
      layout: { mode: "fixed" },
      elements: [
        { tag: "Group", id: "lane", titleStyle: "lane", title: "System owners and management", x: 0, y: 0, width: 400 },
        { tag: "Shape", id: "task", text: "Approve", containerId: "lane", x: 100, y: 40, width: 120, height: 60 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const node = laneNode(layout, "lane");
    expect(node.titleLines).toHaveLength(1);
    expect(node.box.height).toBeCloseTo(12 + node.titleLines[0]!.width + 12);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("grows a lane without a height to fit its title on one line below its icon", async () => {
    const diagram = parseDiagram({
      layout: { mode: "fixed" },
      elements: [
        {
          tag: "Group",
          id: "lane",
          titleStyle: "lane",
          title: "System owners and management",
          icon: "server",
          x: 0,
          y: 0,
          width: 400,
        },
        { tag: "Shape", id: "task", text: "Approve", containerId: "lane", x: 100, y: 40, width: 120, height: 60 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const node = laneNode(layout, "lane");
    expect(node.titleLines).toHaveLength(1);
    expect(node.box.height).toBeCloseTo(9 + 22 + 6 + node.titleLines[0]!.width + 12);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps children clear of the strip and the title on one line in auto layout", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto" },
      elements: [
        { tag: "Group", id: "lane", titleStyle: "lane", title: "System owners and management" },
        { tag: "Shape", id: "submit", text: "Submit request", containerId: "lane" },
        { tag: "Shape", id: "review", text: "Review request", containerId: "lane" },
        { tag: "Relationship", id: "r", from: "submit", to: "review" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const node = laneNode(layout, "lane");
    expect(node.titleLines).toHaveLength(1);
    expect(node.box.height).toBeGreaterThanOrEqual(12 + node.titleLines[0]!.width + 12);
    for (const id of ["submit", "review"]) {
      const child = layout.nodeById.get(id)!.bbox;
      expect(child.x).toBeGreaterThanOrEqual(right(node.titleBox) + 24);
      expect(contains(node.box, child)).toBe(true);
    }
    expect(checkLayout(diagram, layout)).toEqual([]);
  });
});
