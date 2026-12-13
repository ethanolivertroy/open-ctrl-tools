import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { DISPLAY_WIDTH, MIN_SHOWN_WIDE, checkLayout } from "./check.js";
import { importEraserCode } from "./eraser.js";
import { layoutDiagram } from "./layout.js";
import type { GroupElement, RelationshipElement, ShapeElement } from "./schema.js";

const code = `
title Vendor intake
Requester [color: blue] {
  Business owner {
    Request received [type: event]
    Submit request
  }
  Security {
    Risk tier [type: gateway]
    Run review, Approve [icon: check]
  }
}
Vendor {
  Questionnaire [type: event]
}
Request received > Submit request > Risk tier
Risk tier > Run review: High
Risk tier > Approve: Low
Run review > Approve
Run review --> Questionnaire
Approve > "Contract signed"
`;

function box(group: GroupElement) {
  const { x, y, width, height } = group;
  if (x === undefined || y === undefined || width === undefined || height === undefined)
    throw new Error(`${group.id} has no fixed position`);
  return { ...group, x, y, width, height };
}

function elements(code: string) {
  const diagram = importEraserCode(code, "bpmn");
  const shapes = new Map(
    diagram.elements
      .filter((element): element is ShapeElement => element.tag === "Shape")
      .map((shape) => [shape.id, shape]),
  );
  const groups = new Map(
    diagram.elements
      .filter((element): element is GroupElement => element.tag === "Group")
      .map((group) => [group.id, box(group)]),
  );
  const edges = diagram.elements.filter(
    (element): element is RelationshipElement => element.tag === "Relationship",
  );
  return { diagram, shapes, groups, edges };
}

describe("importEraserCode (bpmn)", () => {
  it("stacks pools and their lanes without gaps", () => {
    const { groups } = elements(code);
    const pool = groups.get("requester")!;
    const owner = groups.get("business-owner")!;
    const security = groups.get("security")!;
    expect(pool).toMatchObject({ titleStyle: "lane", color: "#3F72B8" });
    expect(owner).toMatchObject({ containerId: "requester", titleStyle: "lane" });
    expect(owner.y).toBe(pool.y);
    expect(security.y).toBe(owner.y + owner.height);
    expect(security.y + security.height).toBe(pool.y + pool.height);
    expect(owner.x).toBe(security.x);
    expect(owner.width).toBe(security.width);
    expect(owner.x).toBeGreaterThan(pool.x);
    const vendor = groups.get("vendor")!;
    expect(vendor.y).toBeGreaterThan(pool.y + pool.height);
    expect(vendor.width).toBe(pool.width);
  });

  it("draws activities, events, and gateways with BPMN event weights", () => {
    const { shapes } = elements(code);
    expect(shapes.get("submit-request")).toMatchObject({
      shape: "rounded",
      containerId: "business-owner",
    });
    expect(shapes.get("risk-tier")).toMatchObject({
      shape: "diamond",
      textPosition: "below",
      containerId: "security",
    });
    expect(shapes.get("request-received")).toMatchObject({ shape: "oval", borderWidth: 1.5 });
    // Questionnaire only receives a message, so it ends the vendor's flow.
    expect(shapes.get("questionnaire")).toMatchObject({
      shape: "oval",
      borderWidth: 3.5,
      containerId: "vendor",
    });
    expect(shapes.get("approve")).toMatchObject({ icon: "check" });
  });

  it("marks intermediate events with a double-weight outline", () => {
    const { shapes } = elements(`a [type: event]\nb\nc\nb > a > c`);
    expect(shapes.get("a")).toMatchObject({ borderWidth: 2.5 });
  });

  it("reads comma lists, quoted names, and objects named only in connections", () => {
    const { shapes, diagram } = elements(code);
    expect(shapes.get("run-review")).toMatchObject({ containerId: "security" });
    expect(shapes.get("approve")).toMatchObject({ containerId: "security" });
    const signed = shapes.get("contract-signed")!;
    expect(signed).toMatchObject({ shape: "rounded", texts: [{ text: "Contract signed" }] });
    expect(signed.containerId).toBeUndefined();
    const groups = diagram.elements.filter((element): element is GroupElement => element.tag === "Group");
    const bottom = Math.max(...groups.map(box).map((group) => group.y + group.height));
    expect(signed.y!).toBeGreaterThan(bottom);
  });

  it("orders columns along the flow and draws message flows dashed", () => {
    const { shapes, edges } = elements(code);
    const x = (id: string) => shapes.get(id)!.x! + shapes.get(id)!.width! / 2;
    expect(x("request-received")).toBeLessThan(x("submit-request"));
    expect(x("submit-request")).toBeLessThan(x("risk-tier"));
    expect(x("risk-tier")).toBeLessThan(x("run-review"));
    expect(x("run-review")).toBeLessThan(x("approve"));
    expect(edges.find((edge) => edge.label === "High")).toMatchObject({
      from: "risk-tier",
      to: "run-review",
      fromPort: "right",
      toPort: "left",
      lineStyle: "solid",
      endArrowhead: "triangle",
    });
    expect(edges.find((edge) => edge.to === "questionnaire")).toMatchObject({
      lineStyle: "dashed",
      endArrowhead: "open",
      startArrowhead: "none",
    });
  });

  it("keeps a lane tall enough for its title on one line", () => {
    const { groups } = elements(`P {\n  A very long lane title for one row {\n    x\n  }\n}`);
    expect(groups.get("a-very-long-lane-title-for-one-row")!.height).toBeGreaterThan(200);
  });

  it("follows colorMode", () => {
    const bold = elements(`colorMode bold\n${code}`);
    expect(bold.groups.get("requester")).toMatchObject({ titleBgColor: "#3F72B8" });
    expect(bold.shapes.get("submit-request")).toMatchObject({ bgColor: "#3F72B8" });
    const outline = elements(`colorMode outline\n${code}`);
    expect(outline.groups.get("security")?.bgColor).toBe("transparent");
    expect(outline.shapes.get("submit-request")?.bgColor).toBe("transparent");
  });

  it("renders without layout issues", async () => {
    const { diagram } = elements(code);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });

  it("folds a long process onto a lower row before it is too wide", async () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "eraser", "incident-response.bpmn.txt"),
      "utf8",
    );
    const diagram = importEraserCode(source, "bpmn");
    const shape = (id: string) => diagram.elements.find((element) => element.id === id) as ShapeElement;
    const start = shape("event-or-report");
    const closed = shape("incident-closed");
    const decision = shape("sev-1");
    const later = shape("customer-data-affected");
    expect(closed.y!).toBeGreaterThan(start.y! + start.height!);
    expect(later.y!).toBeGreaterThan(decision.y!);
    expect(later.x!).toBeLessThan(decision.x!);
    const layout = await layoutDiagram(diagram);
    expect(layout.bounds.width).toBeLessThanOrEqual(Math.floor((12 * DISPLAY_WIDTH) / MIN_SHOWN_WIDE));
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).not.toContain("too-wide");
    expect(checkLayout(diagram, layout).filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("does not leave a lane's unused rows empty in a folded band", () => {
    const steps = Array.from({ length: 14 }, (_, index) => `Review step ${index + 1}`);
    const { shapes } = elements(`
Ops {
  Responder {
    Report [type: event]
    Triage [type: gateway]
    Closed early [type: event]
    ${steps.join(", ")}
    Done [type: event]
  }
}
Report > Triage
Triage > Closed early: no
Triage > ${steps[0]}: yes
${steps.join(" > ")} > Done
`);
    const early = shapes.get("closed-early")!;
    const first = shapes.get("review-step-1")!;
    const lower = shapes.get("review-step-8")!;
    expect(first.y!).toBeGreaterThan(early.y!);
    expect(lower.x!).toBeLessThan(first.x!);
    expect(lower.y! - (first.y! + first.height!)).toBeLessThan(first.height! * 2);
  });
});

describe("importEraserCode (bpmn fidelity)", () => {
  const legendCode = (position = "") => `
Requester {
  Owner {
    Start [type: event]
    Submit request
  }
}
Start > Submit request
legend${position} {
  [label: Manual step, color: blue]
}
`;

  it("draws a legend block as a legend, not an empty pool", () => {
    const diagram = importEraserCode(legendCode(), "bpmn");
    const groups = diagram.elements.filter((element) => element.tag === "Group") as GroupElement[];
    expect(groups.map((group) => group.id)).toContain("legend");
    expect(
      groups.filter((group) => {
        const title = group.title;
        return (typeof title === "string" ? title : title?.text) === "legend";
      }),
    ).toEqual([]);
    expect(diagram.elements.find((element) => element.id === "legend-1")).toMatchObject({
      containerId: "legend",
      texts: [{ text: "Manual step" }],
    });
  });

  it("places the legend on the side its position names", () => {
    const right = importEraserCode(legendCode(), "bpmn").elements;
    const below = importEraserCode(legendCode(" [position: bottom]"), "bpmn").elements;
    const box = (elements: typeof right, id: string) =>
      elements.find((element) => element.id === id) as { x: number; y: number; width: number; height: number };
    const pool = (elements: typeof right) =>
      elements.find((element) => element.tag === "Group" && element.id !== "legend") as GroupElement;
    expect(box(right, "legend").x).toBeGreaterThanOrEqual(pool(right).x! + pool(right).width!);
    expect(box(below, "legend").y).toBeGreaterThanOrEqual(pool(below).y! + pool(below).height!);
  });

  it("honors object colorMode and links, and rejects Mermaid arrows", () => {
    const diagram = importEraserCode(
      "Start [type: event]\nReview [color: blue, colorMode: bold, link: https://runbook.example.com]\nStart > Review",
      "bpmn",
    );
    const review = diagram.elements.find((element) => element.id === "review") as ShapeElement;
    expect(review.bgColor).toBe(review.color);
    expect(review.link).toBe("https://runbook.example.com");
    expect(() => importEraserCode("Start [type: event]\nStart -> Review", "bpmn")).toThrow(
      /line 2: .*Mermaid/,
    );
  });

  it("links pools and lanes", () => {
    const diagram = importEraserCode(
      "Requester [link: https://runbook.example.com] {\n  Security [link: mailto:sec@example.com] {\n    Review\n  }\n}",
      "bpmn",
    );
    const group = (id: string) =>
      diagram.elements.find((element) => element.id === id) as GroupElement;
    expect(group("requester").link).toBe("https://runbook.example.com");
    expect(group("security").link).toBe("mailto:sec@example.com");
  });

  it("gives the legend fresh ids when an activity is named Legend", () => {
    const diagram = importEraserCode(
      "Start [type: event]\nLegend\nStart > Legend\nlegend {\n  [label: Manual step, color: blue]\n}",
      "bpmn",
    );
    const ids = diagram.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(diagram.elements.find((element) => element.id === "legend")).toMatchObject({ tag: "Shape" });
    const flow = diagram.elements.find(
      (element): element is RelationshipElement => element.tag === "Relationship",
    )!;
    expect(flow.to).toBe("legend");
  });
});
