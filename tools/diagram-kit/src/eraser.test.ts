import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { ERASER_FONT_SCALE, importEraser, importEraserCode } from "./eraser.js";
import { importEraserDsl } from "./eraserDsl.js";
import { layoutDiagram } from "./layout.js";
import type {
  DividerElement,
  GroupElement,
  IconElement,
  RelationshipElement,
  ShapeElement,
} from "./schema.js";

const freeformResponse = {
  id: "diagram-123",
  diagramType: "freeform-diagram",
  updatedAt: "2026-01-01T00:00:00.000Z",
  freeformDefinition: {
    diagramX: 0,
    diagramY: 0,
    elements: [
      {
        tag: "Group",
        id: "g",
        x: 0,
        y: 0,
        width: 400,
        height: 200,
        borderColor: "#4ade80",
        bgColor: "white",
        title: { text: "Workers", icon: "aws-cloud" },
      },
      {
        tag: "Icon",
        id: "a",
        icon: "server",
        size: 48,
        x: 40,
        y: 60,
        width: 48,
        height: 48,
        containerId: "g",
        texts: [{ text: "A" }],
      },
      {
        tag: "Icon",
        id: "b",
        icon: "database",
        size: 48,
        x: 300,
        y: 60,
        width: 48,
        height: 48,
        containerId: "g",
        texts: [{ text: "B" }],
      },
      {
        tag: "Relationship",
        id: "r",
        from: "a",
        to: "b",
        x: 88,
        y: 84,
        width: 212,
        height: 0,
        points: [
          [0, 0],
          [212, 0],
        ],
        label: "reads",
        labelPlacement: { x: 90, y: -10, width: 32, height: 20 },
        lineWidth: 2,
        color: "red",
      },
      {
        tag: "Divider",
        id: "d",
        start: [0, 220],
        end: [400, 220],
        color: "red",
        lineWidth: 2,
        label: "boundary",
      },
    ],
  },
};

describe("importEraser (freeform)", () => {
  it("keeps positions and routes, and converts Eraser-only fields", () => {
    const diagram = importEraser(freeformResponse, { fileId: "file-1" });
    expect(diagram.layout?.mode).toBe("fixed");
    expect(diagram.routing?.mode).toBe("preserve");
    expect(diagram.theme?.fontScale).toBe(ERASER_FONT_SCALE);
    expect(diagram.source).toMatchObject({
      tool: "eraser",
      diagramId: "diagram-123",
      fileId: "file-1",
    });

    const group = diagram.elements.find((element) => element.id === "g") as GroupElement;
    expect(group.color).toBe("#4ade80");
    expect(group.bgColor).toBe("#FFFFFF");
    expect(group).not.toHaveProperty("borderColor");
    expect(group.title).toMatchObject({ text: "Workers", icon: "aws-cloud", color: "#232F3E" });

    const relationship = diagram.elements.find(
      (element) => element.id === "r",
    ) as RelationshipElement;
    expect(relationship.labelPosition).toEqual({ x: 88 + 90 + 16, y: 84 - 10 + 10 });
    expect(relationship.lineWidth).toBe(3);
    expect(relationship.color).toBe("#D13212");
    expect(relationship).not.toHaveProperty("labelPlacement");
  });

  it("renders the stored route as-is", async () => {
    const layout = await layoutDiagram(importEraser(freeformResponse));
    expect(layout.edges[0]!.route).toBe("preserved");
    expect(layout.edges[0]!.points).toEqual([
      { x: 88, y: 84 },
      { x: 300, y: 84 },
    ]);
    expect(layout.nodeById.get("g")?.kind === "group" && layout.nodeById.get("g")).toMatchObject({
      icon: { ref: "aws:group-aws-cloud" },
    });
    expect(layout.nodeById.get("d")?.kind).toBe("divider");
  });

  it("turns named icon size presets into pixel sizes", () => {
    const diagram = importEraser({
      freeformDefinition: {
        elements: [
          { tag: "Icon", id: "sized", icon: "key", size: "md", x: 0, y: 0, width: 50, height: 50 },
          { tag: "Icon", id: "preset", icon: "key", size: "lg", x: 100, y: 0 },
        ],
      },
    });
    const [sized, preset] = diagram.elements as IconElement[];
    expect(sized?.size).toBe(50);
    expect(preset?.size).toBe(64);
  });

  it("rejects input without elements or code", () => {
    expect(() => importEraser({ id: "x" })).toThrow(/no freeform elements/);
  });

  it("names unsupported diagram-as-code types", () => {
    expect(() => importEraser({ diagramType: "timeline-diagram", code: "2026 > 2027" })).toThrow(
      /timeline-diagram syntax is not supported/,
    );
  });

  it("dispatches sequence diagrams by type", () => {
    const diagram = importEraser({ id: "s", diagramType: "sequence-diagram", code: "A > B: hi" });
    expect(diagram.source).toMatchObject({ syntax: "sequence", diagramId: "s" });
    expect(diagram.routing?.mode).toBe("preserve");
  });

  it("dispatches entity-relationship and BPMN diagrams by type", () => {
    const erd = importEraser({
      diagramType: "entity-relationship-diagram",
      code: "users { id string pk }",
    });
    expect(erd.source).toMatchObject({ syntax: "erd" });
    const bpmn = importEraser({ diagramType: "bpmn-diagram", code: "Start [type: event] > Work" });
    expect(bpmn.source).toMatchObject({ syntax: "bpmn" });
  });
});

describe("importEraserCode (sequence autoNumber nested)", () => {
  const code = `
autoNumber nested
A > B: first
loop [label: retry] {
  A > B: try
  alt [label: ok] {
    B > A: done
  }
  else [label: busy] {
    B > A: wait
    A > A: back off
  }
  par {
    A > B: ping
  }
  and {
    A > B: pong
  }
}
A > B: last
`;

  const titleText = (group: GroupElement): string | undefined =>
    typeof group.title === "object" ? group.title.text : group.title;

  it("numbers messages by their block, and blocks and sections at their own level", () => {
    const diagram = importEraserCode(code, "sequence");
    const labels = diagram.elements
      .filter((element): element is RelationshipElement => element.tag === "Relationship")
      .map((message) => message.label);
    expect(labels).toEqual([
      "1. first",
      "2.1. try",
      "2.2.1. done",
      "2.3.1. wait",
      "2.3.2. back off",
      "2.4.1. ping",
      "2.5.1. pong",
      "3. last",
    ]);
    const frames = diagram.elements.filter(
      (element): element is GroupElement => element.tag === "Group",
    );
    expect(frames.map(titleText)).toEqual(["2. loop: retry", "2.2. alt: ok", "2.4. par"]);
    const sections = diagram.elements
      .filter((element): element is DividerElement => element.tag === "Divider" && !!element.label)
      .map((divider) => divider.label);
    expect(sections).toEqual(["2.3. busy", "2.5. and"]);
  });

  it("keeps flat numbering for autoNumber on and none for off", () => {
    const flat = importEraserCode(code.replace("nested", "on"), "sequence");
    const flatLabels = flat.elements
      .filter((element): element is RelationshipElement => element.tag === "Relationship")
      .map((message) => message.label);
    expect(flatLabels.slice(0, 3)).toEqual(["1. first", "2. try", "3. done"]);
    expect(flatLabels.at(-1)).toBe("8. last");
    expect(
      flat.elements.filter((element): element is GroupElement => element.tag === "Group").map(titleText),
    ).toEqual(["loop: retry", "alt: ok", "par"]);

    const off = importEraserCode(code.replace("nested", "off"), "sequence");
    expect(
      off.elements.find((element): element is RelationshipElement => element.tag === "Relationship")
        ?.label,
    ).toBe("first");
  });
});

describe("importEraserCode (sequence)", () => {
  const code = `
title Checkout
autoNumber on
Browser [icon: monitor, color: blue]
API [color: green]
Browser > API: POST /checkout
activate API
API > API: validate
loop [label: up to 3 attempts] {
  API > Payments [icon: credit-card]: charge
  Payments --> API: result
}
alt [label: approved] {
  API > Ledger: record
}
else [label: declined] {
  API > Browser: 402 [color: red]
}
deactivate API
`;

  it("lays out columns, messages, activations, and frames", () => {
    const diagram = importEraserCode(code, "sequence");
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(diagram.title).toBe("Checkout");
    expect(byId.get("browser")).toMatchObject({ tag: "Shape", icon: "monitor" });
    expect(byId.get("browser-footer")).toMatchObject({ tag: "Shape", icon: "monitor" });
    expect(byId.get("api")).toMatchObject({ tag: "Shape" });
    expect(byId.get("payments")).toMatchObject({ tag: "Shape", icon: "credit-card" });

    const messages = diagram.elements.filter(
      (element): element is RelationshipElement => element.tag === "Relationship",
    );
    expect(messages.map((message) => message.label)).toEqual([
      "1. POST /checkout",
      "2. validate",
      "3. charge",
      "4. result",
      "5. record",
      "6. 402",
    ]);
    const ys = messages.map((message) => {
      const first = message.points![0]!;
      return Array.isArray(first) ? first[1] : first.y;
    });
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(messages[2]!.points).toHaveLength(2);
    expect(messages[1]!.points).toHaveLength(4);
    expect(messages[3]).toMatchObject({ lineStyle: "dashed" });
    expect(messages[5]).toMatchObject({ color: "#D13212" });

    const bar = diagram.elements.find((element) => element.id.startsWith("api-active"));
    expect(bar).toMatchObject({ tag: "Shape", obstacle: false });
    const frames = diagram.elements.filter(
      (element): element is GroupElement => element.tag === "Group",
    );
    expect(
      frames.map((frame) => (typeof frame.title === "object" ? frame.title.text : frame.title)),
    ).toEqual(["loop: up to 3 attempts", "alt: approved"]);
    expect(frames.every((frame) => frame.titleStyle === "tab")).toBe(true);
    const separator = diagram.elements.find(
      (element): element is DividerElement =>
        element.tag === "Divider" && element.label === "declined",
    );
    expect(separator).toBeDefined();
  });

  it("renders without layout issues", async () => {
    const diagram = importEraserCode(code, "sequence");
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout)).toEqual([]);
    expect(layout.edges.every((edge) => edge.route === "preserved")).toBe(true);
  });
});

describe("importEraserDsl", () => {
  const code = `
// comment
title Example platform
direction down
colorMode pastel

User [icon: user]
"CI/CD" [icon: github, label: "Build, test"]

Cloud [icon: aws-cloud, color: blue] {
  Edge [icon: aws-cloudfront]
  App Tier {
    API [icon: aws-ecs, label: "API: v2"], Worker [icon: aws-lambda]
  }
  DB [icon: aws-aurora]
}

User > Edge: HTTPS
Edge > API > DB: SQL [color: green]
API > Worker, DB
Worker --> DB
API <> Worker
Worker - User
Worker -- Edge
legend {
  [connection: -->, label: Async]
  [color: red, label: Error]
}
`;

  it("parses nodes, nested groups, properties, and every connector form", () => {
    const diagram = importEraserDsl(code, { kind: "cloud-architecture" });
    expect(diagram.title).toBe("Example platform");
    expect(diagram.layout).toEqual({ mode: "auto", direction: "down" });

    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect((byId.get("ci-cd") as IconElement).texts?.[0]?.text).toBe("Build, test");
    expect((byId.get("api") as IconElement).texts?.[0]?.text).toBe("API: v2");
    expect(byId.get("api")?.tag === "Icon" && byId.get("api")).toMatchObject({
      containerId: "app-tier",
      icon: "aws-ecs",
    });
    expect((byId.get("app-tier") as GroupElement).containerId).toBe("cloud");
    expect((byId.get("cloud") as GroupElement).title).toMatchObject({
      text: "Cloud",
      icon: "aws-cloud",
      color: "#3F72B8",
    });

    const edges = diagram.elements.filter(
      (element): element is RelationshipElement => element.tag === "Relationship",
    );
    const pairs = edges.map((edge) => `${edge.from}>${edge.to}`);
    expect(pairs).toEqual([
      "user>edge",
      "edge>api",
      "api>db",
      "api>worker",
      "api>db",
      "worker>db",
      "api>worker",
      "worker>user",
      "worker>edge",
    ]);
    expect(edges[0]!.label).toBe("HTTPS");
    expect(edges[1]!.label).toBeUndefined();
    expect(edges[2]).toMatchObject({ label: "SQL", color: "#2E8B57" });
    expect(edges[5]).toMatchObject({
      lineStyle: "dashed",
      endArrowhead: "triangle",
      startArrowhead: "none",
    });
    expect(edges[6]).toMatchObject({ startArrowhead: "triangle", endArrowhead: "triangle" });
    expect(edges[7]).toMatchObject({
      lineStyle: "solid",
      startArrowhead: "none",
      endArrowhead: "none",
    });
    expect(edges[8]).toMatchObject({ lineStyle: "dashed", endArrowhead: "none" });

    const legendItems = diagram.elements.filter((element) => element.containerId === "legend");
    expect(legendItems).toHaveLength(2);
  });

  it("turns flow chart nodes into shapes with icons", () => {
    const diagram = importEraserDsl(
      `Start [shape: oval, icon: flag]\nDecide [shape: diamond, color: orange]\nStart > Decide > End`,
      { kind: "flowchart" },
    );
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(byId.get("start")).toMatchObject({ tag: "Shape", shape: "oval", icon: "flag" });
    expect((byId.get("decide") as ShapeElement).color).toBe("#D97706");
    expect(byId.get("end")).toMatchObject({ tag: "Shape", shape: "rectangle" });
    expect(diagram.layout?.direction).toBe("down");
  });

  it("lays out a parsed diagram end to end", async () => {
    const layout = await layoutDiagram(importEraserDsl(code, { kind: "cloud-architecture" }));
    expect(layout.missingIcons).toEqual([]);
    expect(layout.danglingEdges).toEqual([]);
    expect(
      layout.nodes.every((node) => Number.isFinite(node.box.x) && Number.isFinite(node.box.y)),
    ).toBe(true);
  });
});

describe("importEraser (documented freeform JSON)", () => {
  const documented = {
    freeformDefinition: {
      elements: [
        { tag: "Shape", id: "a", shape: "circle", x: 0, y: 0, width: 60, height: 60, texts: [{ text: "A" }] },
        { tag: "Shape", id: "b", shape: "rectangle", x: 300, y: 0, width: 100, height: 60, link: null },
        { tag: "Shape", id: "c", shape: "rectangle", x: 300, y: 200, width: 100, height: 60 },
        { tag: "Relationship", from: "a", to: "b", startArrowhead: null, endArrowhead: "crowFootMany" },
        { tag: "Relationship", id: "e1", from: "b", to: "c", connectorStyle: "squiggle" },
        { tag: "Relationship", from: "a", to: "c", endArrowhead: null, label: null },
      ],
    },
  };

  it("mints missing relationship ids, maps circle and null, and drops unknown connector styles", () => {
    const diagram = importEraser(documented);
    const [a, b] = diagram.elements as ShapeElement[];
    expect(a!.shape).toBe("ellipse");
    expect(b).not.toHaveProperty("link");
    const edges = diagram.elements.filter(
      (element): element is RelationshipElement => element.tag === "Relationship",
    );
    expect(edges.map((edge) => edge.id)).toEqual(["e2", "e1", "e3"]);
    expect(edges[0]).toMatchObject({ startArrowhead: "none", endArrowhead: "crowFootMany" });
    expect(edges[1]).not.toHaveProperty("connectorStyle");
    expect(edges[2]).toMatchObject({ endArrowhead: "none" });
    expect(edges[2]).not.toHaveProperty("label");
  });

  it("draws crow's-foot heads as cardinality, not triangles", async () => {
    const layout = await layoutDiagram(importEraser(documented));
    expect(layout.edges[0]!.endArrow).toBe("many");
    expect(layout.edges[0]!.startArrow).toBeNull();
  });

  it("routes straight and arc connectors directly instead of as elbows", async () => {
    const shapes = [
      { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 100, height: 60 },
      { tag: "Shape", id: "b", shape: "rectangle", x: 300, y: 200, width: 100, height: 60 },
    ];
    const layout = await layoutDiagram(
      importEraser({
        freeformDefinition: {
          elements: [
            ...shapes,
            { tag: "Relationship", id: "s", from: "a", to: "b", connectorStyle: "straight" },
            { tag: "Relationship", id: "c", from: "b", to: "a", connectorStyle: "arc" },
          ],
        },
      }),
    );
    const straight = layout.edges.find((edge) => edge.id === "s")!;
    expect(straight.points).toHaveLength(2);
    // Along the line joining the centers (50, 30) and (350, 230), cut at each outline.
    expect(straight.points[0]!.x).toBeCloseTo(95);
    expect(straight.points[0]!.y).toBeCloseTo(60);
    expect(straight.points[1]!.x).toBeCloseTo(305);
    expect(straight.points[1]!.y).toBeCloseTo(200);

    const arc = layout.edges.find((edge) => edge.id === "c")!;
    expect(arc.points.length).toBeGreaterThan(8);
    const first = arc.points[0]!;
    const last = arc.points.at(-1)!;
    const middle = arc.points[Math.floor(arc.points.length / 2)]!;
    // The curve bows away from the chord between its ends.
    const chord = { x: last.x - first.x, y: last.y - first.y };
    const offset =
      Math.abs(chord.x * (middle.y - first.y) - chord.y * (middle.x - first.x)) /
      Math.hypot(chord.x, chord.y);
    expect(offset).toBeGreaterThan(20);
  });
});

describe("importEraserDsl (fidelity)", () => {
  it("treats // as a comment only at the line start or after whitespace", () => {
    const diagram = importEraserDsl(
      'Docs [link: https://example.com/docs] // where the runbook lives\n// a full-line comment\nAPI > Docs',
      { kind: "flowchart" },
    );
    const docs = diagram.elements.find((element) => element.id === "docs") as ShapeElement;
    expect(docs.link).toBe("https://example.com/docs");
    expect(diagram.elements.filter((element) => element.tag === "Shape")).toHaveLength(2);
  });

  it("rejects Mermaid arrows and headers with the line number instead of making nodes", () => {
    expect(() => importEraserDsl("A > B\nA -> B: hello", { kind: "flowchart" })).toThrow(
      /line 2: "A -> B: hello" looks like Mermaid syntax/,
    );
    expect(() => importEraserDsl("flowchart TD\nA > B", { kind: "flowchart" })).toThrow(
      /line 1: .*Mermaid[\s\S]*diagram-kit import-mermaid/,
    );
    expect(() => importEraserDsl('"A -> B" > C', { kind: "flowchart" })).not.toThrow();
  });

  it("honors node-level colorMode over the diagram's", () => {
    const diagram = importEraserDsl(
      "colorMode pastel\nPlain [color: blue]\nLoud [color: blue, colorMode: bold]\nHollow [color: blue, colorMode: outline]",
      { kind: "cloud-architecture" },
    );
    const byId = new Map(diagram.elements.map((element) => [element.id, element as ShapeElement]));
    expect(byId.get("loud")!.bgColor).toBe(byId.get("loud")!.color);
    expect(byId.get("loud")!.texts![0]!.color).toBe("#FFFFFF");
    expect(byId.get("hollow")!.bgColor).toBe("transparent");
    expect(byId.get("plain")!.bgColor).not.toBe(byId.get("plain")!.color);
  });

  it("keeps web and mail links on nodes, icons, and groups, and drops other schemes", () => {
    const diagram = importEraserDsl(
      "Team [link: mailto:grc@example.com] {\n  Wiki [icon: book, link: https://wiki.example.com]\n}\nBad [link: javascript:alert(1)]",
      { kind: "cloud-architecture" },
    );
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(byId.get("team")).toMatchObject({ tag: "Group", link: "mailto:grc@example.com" });
    expect(byId.get("wiki")).toMatchObject({ link: "https://wiki.example.com" });
    expect(byId.get("bad")).not.toHaveProperty("link");
  });

  it("pins a legend on the side its position names", async () => {
    const code = (position: string) =>
      `Client > API: request\nAPI > Store: write\nlegend [position: ${position}] {\n  [label: Service, color: blue]\n  [label: Data store, color: green, shape: cylinder]\n}`;
    const bottomLeft = importEraserDsl(code("bottom-left"), { kind: "flowchart" });
    expect(bottomLeft.source).not.toHaveProperty("notes");
    expect(bottomLeft.source).toMatchObject({ legend: { id: "legend", position: "bottom-left" } });
    const layout = await layoutDiagram(bottomLeft);
    const legend = layout.nodeById.get("legend")!;
    const content = layout.nodes.filter((node) => node.id !== "legend" && node.containerId !== "legend");
    const left = Math.min(...content.map((node) => node.box.x));
    const bottom = Math.max(...content.map((node) => node.box.y + node.box.height));
    expect(legend.box.x + legend.box.width).toBeLessThanOrEqual(left);
    expect(legend.box.y + legend.box.height).toBeCloseTo(bottom, 0);
    expect(checkLayout(bottomLeft, layout).map((issue) => issue.code)).not.toContain("low-contrast");

    const topRight = importEraserDsl(code("top-right"), { kind: "cloud-architecture" });
    const pinned = await layoutDiagram(topRight);
    const corner = pinned.nodeById.get("legend")!;
    const rest = pinned.nodes.filter((node) => node.id !== "legend" && node.containerId !== "legend");
    const right = Math.max(...rest.map((node) => node.box.x + node.box.width));
    const top = Math.min(...rest.map((node) => node.box.y));
    expect(corner.box.x).toBeGreaterThanOrEqual(right);
    expect(corner.box.y).toBeCloseTo(top, 0);
  });

  it("wraps a row that only a side legend makes too wide", async () => {
    const steps = Array.from({ length: 12 }, (_, index) => `Step ${index + 1}`);
    const diagram = importEraserDsl(
      `direction right\n${steps.join(" > ")}\nlegend [position: right] {\n  [label: Manual step, color: blue]\n  [label: Automated, color: green]\n}`,
      { kind: "flowchart" },
    );
    const layout = await layoutDiagram(diagram);
    const rows = new Set(
      layout.nodes.filter((node) => node.id.startsWith("step")).map((node) => Math.round(node.box.y)),
    );
    expect(rows.size).toBeGreaterThan(1);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("too-wide");
  });

  it("pins a legend below a label that hangs under an icon", async () => {
    const name = "Customer identity provider connection that wraps under the icon";
    const diagram = importEraserDsl(
      `"${name}" [icon: lock]\nAPI [icon: server]\n"${name}" > API: call\nlegend [position: bottom] {\n  [label: Service, color: blue]\n}`,
      { kind: "cloud-architecture" },
    );
    const layout = await layoutDiagram(diagram);
    const legend = layout.nodeById.get("legend");
    const icon = layout.nodes.find((node) => node.kind === "icon" && node.bbox.height > node.box.height + 20);
    if (!legend || !icon) throw new Error("expected a legend and an icon with a hanging label");
    expect(legend.box.y).toBeGreaterThanOrEqual(icon.bbox.y + icon.bbox.height);
  });
});

describe("importEraserCode (sequence fidelity)", () => {
  const groupOf = (elements: readonly { id: string }[], id: string) =>
    elements.find((element) => element.id === id) as GroupElement;

  it("honors diagram and participant colorMode", () => {
    const diagram = importEraserCode(
      "colorMode bold\nBrowser [color: blue]\nAPI [color: green, colorMode: outline]\nBrowser > API: GET",
      "sequence",
    );
    const browser = diagram.elements.find((element) => element.id === "browser") as ShapeElement;
    const api = diagram.elements.find((element) => element.id === "api") as ShapeElement;
    expect(browser.bgColor).toBe(browser.color);
    expect(browser.texts![0]!.color).toBe("#FFFFFF");
    expect(api.bgColor).toBe("transparent");
  });

  it("links participant headers", () => {
    const diagram = importEraserCode(
      "IdP [link: https://idp.example.com]\nUser > IdP: AuthnRequest",
      "sequence",
    );
    expect(diagram.elements.find((element) => element.id === "idp")).toMatchObject({
      link: "https://idp.example.com",
    });
  });

  it("rejects Mermaid participants and arrows", () => {
    expect(() =>
      importEraserCode("participant User\nUser->>IdP: AuthnRequest", "sequence"),
    ).toThrow(/line 1: "participant User" looks like Mermaid syntax/);
    expect(() => importEraserCode("User->>IdP: AuthnRequest", "sequence")).toThrow(/Mermaid/);
  });

  it("puts the legend where its position says", () => {
    const code = (position: string) =>
      `Browser > API: GET\nAPI > DB: query\nlegend${position} {\n  [label: Internal, color: blue]\n}`;
    const right = importEraserCode(code(""), "sequence").elements;
    const left = importEraserCode(code(" [position: top-left]"), "sequence").elements;
    const bottom = importEraserCode(code(" [position: bottom]"), "sequence").elements;
    const browser = (elements: typeof right) =>
      elements.find((element) => element.id === "browser") as ShapeElement;

    expect(groupOf(right, "legend").x!).toBeGreaterThan(browser(right).x!);
    expect(groupOf(left, "legend").x!).toBeLessThan(browser(left).x!);
    const footer = bottom.find((element) => element.id === "db-footer") as ShapeElement;
    expect(groupOf(bottom, "legend").y!).toBeGreaterThan(footer.y! + footer.height!);
  });

  it("gives the legend fresh ids when a participant or node is named Legend", () => {
    const legendBlock = "legend {\n  [label: Internal, color: blue]\n}";
    for (const diagram of [
      importEraserCode(`Browser > Legend: GET\n${legendBlock}`, "sequence"),
      importEraserCode(`Browser > Legend\n${legendBlock}`, "flowchart"),
    ]) {
      const ids = diagram.elements.map((element) => element.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expect.arrayContaining(["legend", "legend-2", "legend-2-1"]));
    }
  });

  it("lays out a top-left legend without overlaps", async () => {
    const diagram = importEraserCode(
      "Browser > API: GET\nlegend [position: top-left] {\n  [label: Internal, color: blue]\n}",
      "sequence",
    );
    const browser = diagram.elements.find((element) => element.id === "browser") as ShapeElement;
    expect(groupOf(diagram.elements, "legend").x!).toBeLessThan(browser.x!);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout).filter((issue) => issue.level === "error")).toEqual([]);
  });
});
