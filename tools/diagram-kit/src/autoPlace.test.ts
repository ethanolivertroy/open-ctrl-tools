import { describe, expect, it } from "vitest";

import { tameWrapRoutes } from "./autoLayout.js";
import { checkLayout } from "./check.js";
import { bottom } from "./geometry.js";
import { type Layout, layoutDiagram } from "./layout.js";
import {
  type Diagram,
  type DiagramElement,
  type RelationshipElement,
  parseDiagram,
} from "./schema.js";

const step = (id: string, text: string, extra: Partial<DiagramElement> = {}): DiagramElement =>
  ({ tag: "Shape", id, shape: "rounded", text, ...extra }) as DiagramElement;
const flow = (id: string, from: string, to: string, label?: string): DiagramElement => ({
  tag: "Relationship",
  id,
  from,
  to,
  ...(label ? { label } : {}),
});

async function laidOut(input: Diagram): Promise<{ diagram: Diagram; layout: Layout }> {
  const diagram = parseDiagram(input);
  return { diagram, layout: await layoutDiagram(diagram) };
}

function boxOf(layout: Layout, id: string) {
  const node = layout.nodeById.get(id);
  if (!node) throw new Error(`no node ${id}`);
  return node.box;
}

describe("hosted control tags", () => {
  it("pins a control tag to the top-right of its host", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        step("a", "Collect"),
        step("b", "Review", { controlIds: ["AM-006"], width: 200, height: 60 }),
        step("tag", "AM-006", { hostId: "b", width: 64, height: 20, shape: "pill" }),
        flow("e", "a", "b", "next"),
      ],
    });
    const host = boxOf(layout, "b");
    const tag = boxOf(layout, "tag");
    expect(tag.width).toBe(64);
    expect(tag.height).toBe(20);
    expect(tag.x).toBeCloseTo(host.x + host.width - tag.width + 8);
    expect(tag.y).toBeCloseTo(host.y - 8);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("overlap");
  });

  it("keeps an authored offset when auto layout moves the host", async () => {
    const { layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        step("a", "Collect", { x: 0, y: 0, width: 120, height: 60 }),
        step("b", "Review", { x: 200, y: 0, width: 200, height: 60, controlIds: ["AM-006"] }),
        step("tag", "AM-006", {
          hostId: "b",
          x: 344,
          y: -8,
          width: 64,
          height: 20,
          shape: "pill",
        }),
        flow("e", "a", "b", "next"),
      ],
    });
    const host = boxOf(layout, "b");
    const tag = boxOf(layout, "tag");
    expect(tag.x - host.x).toBeCloseTo(144);
    expect(tag.y - host.y).toBeCloseTo(-8);
  });
});

describe("autoPlace cycle breaking", () => {
  it("keeps a chain in source order when a feedback edge returns to the first step", async () => {
    const ids = Array.from({ length: 7 }, (_, index) => `s${index + 1}`);
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        ...ids.map((id, index) => step(id, `Step ${index + 1}`)),
        ...ids.slice(1).map((id, index) => flow(`n${index}`, ids[index]!, id, "next")),
        flow("back", "s7", "s1", "reopen the whole case"),
      ],
    });
    const byX = [...ids].sort((a, b) => boxOf(layout, a).x - boxOf(layout, b).x);
    expect(byX).toEqual(ids);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps a two-way pair in source order", async () => {
    const { layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        step("req", "Requester"),
        step("appr", "Approver"),
        flow("ask", "req", "appr", "asks"),
        flow("answer", "appr", "req", "answers"),
        flow("chase", "appr", "req", "chases"),
        flow("resubmit", "req", "appr", "resubmits"),
      ],
    });
    expect(boxOf(layout, "req").x).toBeLessThan(boxOf(layout, "appr").x);
  });
});

describe("hosted tags on a fixed diagram", () => {
  it("pins an unpositioned tag without moving authored coordinates", async () => {
    const { layout } = await laidOut({
      elements: [
        {
          tag: "Shape",
          id: "b",
          text: "Review",
          x: 40,
          y: 80,
          width: 200,
          height: 60,
          controlIds: ["AM-006"],
        },
        { tag: "Shape", id: "tag", text: "AM-006", hostId: "b", width: 64, height: 20, shape: "pill" },
      ],
    });
    expect(boxOf(layout, "b")).toMatchObject({ x: 40, y: 80, width: 200, height: 60 });
    // Corner pin: 8px above the host, 8px past its right edge, minus the tag width.
    expect(boxOf(layout, "tag").x).toBeCloseTo(40 + 200 - 64 + 8);
    expect(boxOf(layout, "tag").y).toBeCloseTo(80 - 8);
  });

  it("pins the tag when layout mode is fixed", async () => {
    const { layout } = await laidOut({
      layout: { mode: "fixed" },
      elements: [
        { tag: "Shape", id: "b", text: "Review", x: 10, y: 20, width: 180, height: 50 },
        { tag: "Shape", id: "tag", text: "AM-006", hostId: "b", width: 64, height: 20, shape: "pill" },
      ],
    });
    expect(boxOf(layout, "b").x).toBe(10);
    expect(boxOf(layout, "b").y).toBe(20);
    expect(boxOf(layout, "tag").x).toBeCloseTo(10 + 180 - 64 + 8);
    expect(boxOf(layout, "tag").y).toBeCloseTo(20 - 8);
  });
});

describe("autoPlace page budget", () => {
  const chain = (count: number, direction: "right" | "down", label?: string): Diagram => {
    const ids = Array.from({ length: count }, (_, index) => `t${index}`);
    return {
      layout: { mode: "auto", direction },
      elements: [
        ...ids.map((id, index) => step(id, `Task ${index + 1}`)),
        ...ids.slice(1).map((id, index) => flow(`e${index}`, ids[index]!, id, label)),
      ],
    };
  };

  it("wraps a column too tall for a slide onto several columns", async () => {
    const { diagram, layout } = await laidOut(chain(20, "down", "then"));
    expect(layout.bounds.height).toBeLessThanOrEqual(900);
    expect(layout.bounds.width).toBeLessThanOrEqual(1600);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("wraps a row too wide for a page column onto several rows", async () => {
    const { diagram, layout } = await laidOut(chain(16, "right", "then"));
    expect(layout.bounds.width).toBeLessThanOrEqual(1600);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("leaves a row that already fits on one line", async () => {
    const { layout } = await laidOut(chain(8, "right"));
    const tops = new Set(
      Array.from({ length: 8 }, (_, index) => Math.round(boxOf(layout, `t${index}`).y)),
    );
    expect(tops.size).toBe(1);
  });
});

describe("autoPlace swimlanes", () => {
  const roles = ["Requester", "Security review", "Legal"];
  const lane = (id: string, title: string, extra: Partial<DiagramElement> = {}): DiagramElement =>
    ({ tag: "Group", id, title, titleStyle: "lane", ...extra }) as DiagramElement;
  const handOffs = (pool?: string): DiagramElement[] => [
    ...(pool ? [{ tag: "Group", id: pool, title: "Vendor intake" } as DiagramElement] : []),
    ...roles.flatMap((role, index) => [
      lane(`lane${index}`, role, pool ? { containerId: pool } : {}),
      step(`draft${index}`, "Draft", { containerId: `lane${index}` }),
      step(`sign${index}`, "Sign", { containerId: `lane${index}` }),
      flow(`in${index}`, `draft${index}`, `sign${index}`, "hand off"),
    ]),
    ...roles.slice(1).map((_, index) => flow(`x${index}`, `sign${index}`, `draft${index + 1}`)),
  ];

  it("stacks lanes top to bottom in file order at one width, with hand-offs running forward", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: handOffs(),
    });
    const lanes = roles.map((_, index) => boxOf(layout, `lane${index}`));
    for (let index = 1; index < lanes.length; index++) {
      expect(lanes[index]!.y).toBeCloseTo(lanes[index - 1]!.y + lanes[index - 1]!.height, 0);
      expect(lanes[index]!.x).toBeCloseTo(lanes[0]!.x, 0);
      expect(lanes[index]!.width).toBeCloseTo(lanes[0]!.width, 0);
      expect(boxOf(layout, `draft${index}`).x).toBeGreaterThan(boxOf(layout, `sign${index - 1}`).x);
    }
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("stacks lanes inside a pool and fits the pool around them", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: handOffs("pool"),
    });
    const pool = boxOf(layout, "pool");
    const lanes = roles.map((_, index) => boxOf(layout, `lane${index}`));
    for (const [index, box] of lanes.entries()) {
      if (index > 0) expect(box.y).toBeGreaterThanOrEqual(bottom(lanes[index - 1]!) - 1);
      expect(box.x).toBeGreaterThanOrEqual(pool.x);
      expect(bottom(box)).toBeLessThanOrEqual(bottom(pool));
    }
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("gives parallel tasks in one lane their own rows", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        lane("ops", "Operations"),
        lane("audit", "Audit"),
        step("start", "Start", { containerId: "ops" }),
        step("logs", "Pull logs", { containerId: "ops" }),
        step("tickets", "Pull tickets", { containerId: "ops" }),
        step("review", "Review", { containerId: "audit" }),
        flow("a", "start", "logs"),
        flow("b", "start", "tickets"),
        flow("c", "logs", "review"),
        flow("d", "tickets", "review"),
      ],
    });
    expect(boxOf(layout, "audit").y).toBeGreaterThanOrEqual(bottom(boxOf(layout, "ops")) - 1);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });
});

describe("autoPlace dividers", () => {
  const icon = (id: string, glyph: string): DiagramElement =>
    ({ tag: "Icon", id, icon: glyph, texts: [{ text: id }] }) as DiagramElement;

  it("puts a divider between the nodes it separates, spanning them, with its label off the connectors", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        icon("laptop", "laptop"),
        icon("api", "server"),
        icon("db", "database"),
        flow("https", "laptop", "api", "HTTPS"),
        flow("sql", "api", "db", "SQL"),
        { tag: "Divider", id: "tb", label: "trust boundary", start: [0, 0], end: [0, 400], lineStyle: "dashed" },
      ],
    });
    const divider = layout.nodeById.get("tb")!;
    if (divider.kind !== "divider") throw new Error("expected a divider");
    const laptop = boxOf(layout, "laptop");
    const api = boxOf(layout, "api");
    expect(divider.start.x).toBe(divider.end.x);
    expect(divider.start.x).toBeGreaterThan(laptop.x + laptop.width);
    expect(divider.start.x).toBeLessThan(api.x);
    const content = layout.nodes
      .filter((node) => node.kind !== "divider")
      .map((node) => node.bbox);
    const top = Math.min(...content.map((box) => box.y));
    const low = Math.max(...content.map(bottom));
    expect(Math.min(divider.start.y, divider.end.y)).toBeLessThanOrEqual(top);
    expect(Math.max(divider.start.y, divider.end.y)).toBeGreaterThanOrEqual(low);
    expect(layout.bounds.height).toBeLessThan(260);
    const label = divider.label!.box;
    const https = layout.edges.find((edge) => edge.id === "https")!;
    expect(https.points.every((point) => point.y < label.y || point.y > bottom(label))).toBe(true);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("gives each divider in a row its own gap, in the order they were written", async () => {
    const rule = (id: string, x: number): DiagramElement =>
      ({ tag: "Divider", id, label: id, start: [x, 0], end: [x, 300] }) as DiagramElement;
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        icon("user", "users"),
        icon("edge", "server"),
        icon("app", "server"),
        icon("db", "database"),
        flow("a", "user", "edge"),
        flow("b", "edge", "app"),
        flow("c", "app", "db"),
        rule("internet", 0),
        rule("private", 100),
      ],
    });
    const x = (id: string) => {
      const node = layout.nodeById.get(id)!;
      if (node.kind !== "divider") throw new Error("expected a divider");
      return node.start.x;
    };
    const right = (id: string) => boxOf(layout, id).x + boxOf(layout, id).width;
    const gapOf = (at: number) =>
      ["user", "edge", "app"].findIndex(
        (id, i) => at > right(id) && at < boxOf(layout, ["edge", "app", "db"][i]!).x,
      );
    expect(gapOf(x("internet"))).toBeGreaterThanOrEqual(0);
    expect(gapOf(x("private"))).toBeGreaterThan(gapOf(x("internet")));
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("keeps dividers in written order when a later gap is the widest", async () => {
    const rule = (id: string, x: number): DiagramElement =>
      ({ tag: "Divider", id, label: id, start: [x, 0], end: [x, 300] }) as DiagramElement;
    const { layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        icon("user", "users"),
        icon("edge", "server"),
        icon("app", "server"),
        icon("db", "database"),
        flow("a", "user", "edge"),
        flow("b", "edge", "app"),
        flow("c", "app", "db", "nightly encrypted replication of every record"),
        rule("internet", 0),
        rule("private", 100),
      ],
    });
    const x = (id: string) => {
      const node = layout.nodeById.get(id)!;
      if (node.kind !== "divider") throw new Error("expected a divider");
      return node.start.x;
    };
    expect(x("internet")).toBeLessThan(x("private"));
  });

  it("puts a divider across stacked lanes between the columns of their tasks", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Group", id: "ask", title: "Requester", titleStyle: "lane" } as DiagramElement,
        { tag: "Group", id: "legal", title: "Legal", titleStyle: "lane" } as DiagramElement,
        step("draft", "Draft", { containerId: "ask" }),
        step("review", "Review", { containerId: "legal" }),
        flow("send", "draft", "review"),
        { tag: "Divider", id: "phase", label: "approval", start: [0, 0], end: [0, 300] },
      ],
    });
    const divider = layout.nodeById.get("phase")!;
    if (divider.kind !== "divider") throw new Error("expected a divider");
    const draft = boxOf(layout, "draft");
    expect(divider.start.x).toBeGreaterThan(draft.x + draft.width);
    expect(divider.start.x).toBeLessThan(boxOf(layout, "review").x);
    const lanes = [boxOf(layout, "ask"), boxOf(layout, "legal")];
    expect(Math.min(divider.start.y, divider.end.y)).toBeLessThanOrEqual(lanes[0]!.y);
    expect(Math.max(divider.start.y, divider.end.y)).toBeGreaterThanOrEqual(bottom(lanes[1]!));
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain(
      "divider-through-node",
    );
  });

  it("widens the column gap across stacked lanes so a long divider label clears the tasks", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Group", id: "ask", title: "Requester", titleStyle: "lane" } as DiagramElement,
        { tag: "Group", id: "legal", title: "Legal", titleStyle: "lane" } as DiagramElement,
        step("draft", "Draft", { containerId: "ask" }),
        step("review", "Review", { containerId: "legal" }),
        flow("send", "draft", "review"),
        {
          tag: "Divider",
          id: "phase",
          label: "formal approval by the legal and compliance review board",
          start: [0, 0],
          end: [0, 300],
        },
      ],
    });
    const divider = layout.nodeById.get("phase")!;
    if (divider.kind !== "divider") throw new Error("expected a divider");
    const label = divider.label!.box;
    const draft = boxOf(layout, "draft");
    expect(label.x).toBeGreaterThanOrEqual(draft.x + draft.width);
    expect(label.x + label.width).toBeLessThanOrEqual(boxOf(layout, "review").x);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("grows every stacked pool when a divider in one pool widens their shared column gap", async () => {
    const group = (id: string, title: string, containerId?: string): DiagramElement =>
      ({ tag: "Group", id, title, titleStyle: containerId ? "lane" : undefined, containerId }) as DiagramElement;
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        group("buy", "Purchasing"),
        group("ask", "Requester", "buy"),
        group("legal", "Legal", "buy"),
        group("pay", "Payments"),
        group("ap", "Accounts payable", "pay"),
        group("bank", "Bank", "pay"),
        step("draft", "Draft", { containerId: "ask" }),
        step("review", "Review", { containerId: "legal" }),
        step("invoice", "Invoice", { containerId: "ap" }),
        step("wire", "Wire", { containerId: "bank" }),
        flow("send", "draft", "review"),
        flow("bill", "invoice", "wire"),
        {
          tag: "Divider",
          id: "phase",
          containerId: "buy",
          label: "formal approval by the legal and compliance review board",
          start: [0, 0],
          end: [0, 300],
        },
      ],
    });
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain(
      "outside-container",
    );
    const right = (id: string) => Math.round(boxOf(layout, id).x + boxOf(layout, id).width);
    expect(new Set(["ask", "legal", "ap", "bank"].map(right)).size).toBe(1);
    expect(right("buy")).toBe(right("pay"));
  });

  it("keeps a divider across stacked lanes inside their lane-style pool", async () => {
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Group", id: "pool", title: "Contracts", titleStyle: "lane" } as DiagramElement,
        { tag: "Group", id: "ask", title: "Requester", titleStyle: "lane", containerId: "pool" } as DiagramElement,
        { tag: "Group", id: "legal", title: "Legal", titleStyle: "lane", containerId: "pool" } as DiagramElement,
        step("draft", "Draft", { containerId: "ask" }),
        step("review", "Review", { containerId: "legal" }),
        flow("send", "draft", "review"),
        {
          tag: "Divider",
          id: "phase",
          containerId: "pool",
          label: "approval",
          start: [0, 0],
          end: [0, 300],
        },
      ],
    });
    const divider = layout.nodeById.get("phase")!;
    if (divider.kind !== "divider") throw new Error("expected a divider");
    const pool = boxOf(layout, "pool");
    expect(Math.min(divider.start.y, divider.end.y)).toBeGreaterThanOrEqual(pool.y);
    expect(Math.max(divider.start.y, divider.end.y)).toBeLessThanOrEqual(bottom(pool));
    expect(checkLayout(diagram, layout)).toEqual([]);
  });
});

describe("autoPlace wrapping", () => {
  function chain(count: number, direction: "down" | "right"): Diagram {
    const ids = Array.from({ length: count }, (_, index) => `t${index}`);
    return {
      layout: { mode: "auto", direction },
      elements: [
        ...ids.map((id, index) => step(id, `Task ${index + 1}`)),
        ...ids.slice(1).map((id, index) => flow(`e${index}`, ids[index]!, id, "then")),
      ],
    };
  }

  /** How far any connector runs outside the nodes. A wrap loop over the top is far outside. */
  function outside(layout: Layout): number {
    const nodes = layout.nodes;
    const top = Math.min(...nodes.map((node) => Math.min(node.box.y, node.bbox.y)));
    const left = Math.min(...nodes.map((node) => Math.min(node.box.x, node.bbox.x)));
    const bottomEdge = Math.max(
      ...nodes.map((node) => Math.max(bottom(node.box), node.bbox.y + node.bbox.height)),
    );
    const right = Math.max(
      ...nodes.map((node) => Math.max(node.box.x + node.box.width, node.bbox.x + node.bbox.width)),
    );
    let worst = 0;
    for (const edge of layout.edges)
      for (const point of edge.points)
        worst = Math.max(worst, top - point.y, point.y - bottomEdge, left - point.x, point.x - right);
    return worst;
  }

  it("routes a wrapped column through the gap instead of over the top", async () => {
    const { diagram, layout } = await laidOut(chain(20, "down"));
    expect(outside(layout)).toBeLessThanOrEqual(4);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("routes a wrapped row through the gap instead of around the side", async () => {
    const { diagram, layout } = await laidOut(chain(16, "right"));
    expect(outside(layout)).toBeLessThanOrEqual(4);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("routes a wrap out of a group through the gutter", async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `t${index}`);
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "down" },
      elements: [
        {
          tag: "Group",
          id: "box",
          title: "Incident handling phase",
          titleStyle: "lane",
        } as DiagramElement,
        ...ids.map((id, index) =>
          step(id, `T${index}`, {
            width: 70,
            height: 36,
            ...(index === 2 ? { containerId: "box" } : {}),
          }),
        ),
        ...ids.slice(1).map((id, index) => flow(`e${index}`, ids[index]!, id)),
      ],
    });
    expect(outside(layout)).toBeLessThanOrEqual(4);
    expect(
      checkLayout(diagram, layout).filter(
        (issue) => issue.code === "edge-through-node" || issue.code === "edge-through-title",
      ),
    ).toEqual([]);
  });

  it("keeps a wrap gutter out of the title strip of a lane around one end", () => {
    const wrap = { tag: "Relationship", id: "w", from: "a", to: "b" } as RelationshipElement;
    const positions = new Map([
      ["a", { x: 0, y: 0, width: 70, height: 36 }],
      ["lane", { x: 150, y: -20, width: 200, height: 200 }],
      ["b", { x: 210, y: 100, width: 70, height: 36 }],
    ]);
    const loop = (): [number, number][] => [
      [35, 36],
      [35, 400],
      [245, 400],
      [245, 136],
    ];
    const strip = { x: 150, y: -20, width: 40, height: 200 };

    const withoutStrip = new Map([["w", { points: loop() }]]);
    tameWrapRoutes(withoutStrip, [{ relationship: wrap }], positions, []);
    expect(withoutStrip.get("w")!.points).not.toEqual(loop());

    const withStrip = new Map([["w", { points: loop() }]]);
    tameWrapRoutes(withStrip, [{ relationship: wrap }], positions, [strip]);
    expect(withStrip.get("w")!.points).toEqual(loop());
  });

  it("wraps a row when the smallest text is a connector label", async () => {
    const ids = Array.from({ length: 9 }, (_, index) => `t${index}`);
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "right" },
      elements: [
        ...ids.map((id, index) =>
          step(id, `Task ${index + 1}`, {
            texts: [{ text: `Task ${index + 1}`, fontSize: 16 }],
          }),
        ),
        ...ids.slice(1).map((id, index) => flow(`e${index}`, ids[index]!, id, "then")),
      ],
    });
    const rows = new Set(ids.map((id) => Math.round(boxOf(layout, id).y)));
    expect(rows.size).toBeGreaterThan(1);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("too-wide");
  });

  it("keeps a wrap gutter off a wider node in the same column", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => `t${index}`);
    const { diagram, layout } = await laidOut({
      layout: { mode: "auto", direction: "down" },
      elements: [
        ...ids.map((id, index) =>
          step(id, `T${index}`, index === 5 ? { width: 236, height: 36 } : { width: 70, height: 36 }),
        ),
        ...ids.slice(1).map((id, index) => flow(`e${index}`, ids[index]!, id)),
      ],
    });
    const wide = boxOf(layout, "t5");
    const edge = layout.edges.find((item) => item.id === "e7");
    if (!edge) throw new Error("missing wrap from t7");
    for (let index = 1; index < edge.points.length; index++) {
      const start = edge.points[index - 1]!;
      const end = edge.points[index]!;
      if (Math.abs(start.x - end.x) > 0.5) continue;
      const y1 = Math.min(start.y, end.y);
      const y2 = Math.max(start.y, end.y);
      if (y2 < wide.y || y1 > wide.y + wide.height) continue;
      expect(start.x).toBeGreaterThanOrEqual(wide.x + wide.width);
    }
    expect(checkLayout(diagram, layout).filter((issue) => issue.code === "edge-through-node")).toEqual([]);
  });
});
