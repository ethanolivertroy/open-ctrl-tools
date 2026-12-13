import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { inflate, segmentCrossesBox } from "./geometry.js";
import { renderDiagram } from "./index.js";
import {
  MAX_MERMAID_BYTES,
  MAX_MERMAID_LINE_CHARS,
  MAX_MERMAID_LINES,
  MAX_MERMAID_NODES,
  importMermaid,
} from "./mermaid.js";
import { MermaidError, caretSnippet, formatMermaidError } from "./mermaidError.js";

function catchMermaid(text: string): MermaidError {
  try {
    importMermaid(text);
  } catch (error) {
    if (error instanceof MermaidError) return error;
    throw error;
  }
  throw new Error("expected importMermaid to throw");
}

const flow = `flowchart LR
  classDef done fill:#ECFDF3,stroke:#12B76A
  start([Request]) --> decide{Approved?}
  subgraph Review
    fix[Revise]
  end
  decide -->|yes| ship[Ship it]:::done
  decide -->|no| fix
`;

function shape(diagram: ReturnType<typeof importMermaid>, id: string) {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Shape") throw new Error(id);
  return element;
}

describe("importMermaid flowcharts", () => {
  it("turns a flowchart into shapes, labels, and subgraphs", () => {
    const diagram = importMermaid(flow, { title: "Review" });
    expect(diagram.title).toBe("Review");
    expect(diagram.layout).toMatchObject({ mode: "auto", direction: "right" });
    expect(shape(diagram, "start")).toMatchObject({ shape: "pill", texts: [{ text: "Request" }] });
    expect(shape(diagram, "decide").shape).toBe("diamond");
    expect(shape(diagram, "ship")).toMatchObject({
      texts: [{ text: "Ship it" }],
      bgColor: "#ECFDF3",
      color: "#12B76A",
    });
    expect(diagram.elements.find((element) => element.id === "review")).toMatchObject({
      tag: "Group",
      title: "Review",
    });
    expect(shape(diagram, "fix").containerId).toBe("review");
    expect(diagram.elements.find((element) => element.tag === "Relationship" && element.label === "yes")).toMatchObject({
      from: "decide",
      to: "ship",
    });
  });

  it("accepts a bare edge list when the syntax is named", () => {
    const diagram = importMermaid("A --> B\nB --> C", { syntax: "flowchart" });
    expect(diagram.elements.filter((element) => element.tag === "Relationship")).toHaveLength(2);
  });

  it("keeps ids that are not identifiers", () => {
    const diagram = importMermaid("flowchart TD\n  a-1[One] --> b.2[Two]", { syntax: "flowchart" });
    expect(diagram.elements.map((element) => element.id).sort()).toEqual(["a-1", "b-2", "e1"]);
  });

  it("rejects a file over the byte limit before parsing", () => {
    expect(() => importMermaid("x".repeat(MAX_MERMAID_BYTES + 1))).toThrow(/1 MiB/);
  });

  it("rejects a file over the line limit", () => {
    const text = `flowchart TD\n${"A --> B\n".repeat(MAX_MERMAID_LINES)}`;
    expect(() => importMermaid(text)).toThrow(new RegExp(String(MAX_MERMAID_LINES)));
  });

  it("rejects a line over the character limit", () => {
    expect(() => importMermaid(`flowchart TD\n${"A".repeat(MAX_MERMAID_LINE_CHARS + 1)}`)).toThrow(
      /longer than/,
    );
  });

  it("rejects more nodes than the node limit", () => {
    const lines = ["flowchart TD"];
    for (let i = 0; i < MAX_MERMAID_NODES + 1; i++) lines.push(`n${i}[Node ${i}]`);
    expect(() => importMermaid(lines.join("\n"))).toThrow(/2000 nodes/);
  });

  it("rejects an unclosed label and a NUL byte", () => {
    expect(() => importMermaid('flowchart TD\n  A["unterminated')).toThrow(/not a flowchart/);
    expect(() => importMermaid("flowchart TD\nA --> B\u0000")).toThrow(/NUL/);
  });

  it("reports the code, line, column, and a caret snippet", () => {
    const error = catchMermaid("flowchart TD\n    A --> B\n    C --> ??");
    expect(error).toMatchObject({ code: "syntax", line: 3, column: 11 });
    expect(error.message).toMatch(/^line 3, column 11: /);
    expect(error.snippet).toBe("    C --> ??\n          ^");
    expect(formatMermaidError(error)).toBe(`${error.message} [syntax]\n      C --> ??\n            ^`);
  });

  it("points an unclosed subgraph at the line that opened it", () => {
    const error = catchMermaid("flowchart TD\n  subgraph Outer\n    A --> B\n");
    expect(error).toMatchObject({ code: "syntax", line: 2 });
    expect(error.message).toMatch(/unclosed/);
  });

  it("codes limits, unknown names, and unsupported diagrams", () => {
    expect(catchMermaid(`flowchart TD\n${"A".repeat(MAX_MERMAID_LINE_CHARS + 1)}`)).toMatchObject({
      code: "limit",
      line: 2,
      column: MAX_MERMAID_LINE_CHARS + 1,
    });
    expect(catchMermaid("flowchart TD\n  A:::missing").code).toBe("semantic");
    const unsupported = catchMermaid("erDiagram\n  A ||--o{ B : has");
    expect(unsupported).toMatchObject({ code: "unsupported-diagram", line: 1 });
    expect(unsupported.message).toMatch(/--engine pele/);
  });

  it("clips a long line around the column", () => {
    const snippet = caretSnippet(`${"x".repeat(300)}!${"y".repeat(300)}`, 301);
    const [shown, caret] = snippet.split("\n");
    expect(shown!.startsWith("...")).toBe(true);
    expect(shown!.endsWith("...")).toBe(true);
    expect(shown![caret!.length - 1]).toBe("!");
  });

  it("rejects an unknown class", () => {
    expect(() => importMermaid("flowchart TD\n  A:::missing")).toThrow(/unknown class/);
  });

  it("puts a node into the subgraph that mentions it after an outer edge", () => {
    const diagram = importMermaid(`flowchart TD
      A --> B
      subgraph one
        B
      end
    `);
    expect(shape(diagram, "b").containerId).toBe("one");
    expect(shape(diagram, "a").containerId).toBeUndefined();
  });

  it("keeps a node in the subgraph that first contains it", () => {
    const diagram = importMermaid(`flowchart TD
      subgraph one
        B
      end
      A --> B
      subgraph two
        B
      end
    `);
    expect(shape(diagram, "b").containerId).toBe("one");
  });

  it("renders the checked-in flowchart example without errors", async () => {
    const source = readFileSync(new URL("../examples/mermaid/access-review.mmd", import.meta.url), "utf8");
    const diagram = importMermaid(source);
    const { issues } = await renderDiagram(diagram);
    expect(issues.filter((issue) => issue.level === "error")).toEqual([]);
  });
});

describe("importMermaid sequence diagrams", () => {
  it("turns messages, notes, and frames into a sequence diagram", () => {
    const diagram = importMermaid(`sequenceDiagram
      autonumber
      actor User
      participant API
      User->>API: POST /reviews
      activate API
      API-->>User: 201
      deactivate API
      Note over User,API: done
      loop retry
        User->>API: again
      end
    `);
    expect(diagram.layout).toMatchObject({ mode: "fixed" });
    const post = diagram.elements.find(
      (element) => element.tag === "Relationship" && element.label?.includes("POST /reviews"),
    );
    expect(post).toMatchObject({ label: "1. POST /reviews", endArrowhead: "triangle" });
    const reply = diagram.elements.find(
      (element) => element.tag === "Relationship" && element.label?.includes("201"),
    );
    expect(reply).toMatchObject({ lineStyle: "dashed", endArrowhead: "triangle" });
    expect(diagram.elements.some((element) => element.tag === "Shape" && element.id.includes("-active-"))).toBe(
      true,
    );
    expect(
      diagram.elements.find((element) => element.tag === "Relationship" && element.label?.includes("Note: done")),
    ).toBeTruthy();
    const frame = diagram.elements.find((element) => element.tag === "Group");
    expect(frame && frame.tag === "Group" && typeof frame.title === "object" ? frame.title.text : "").toContain(
      "retry",
    );
  });

  it("leaves notes out of autonumber", () => {
    const diagram = importMermaid(`sequenceDiagram
      autonumber
      User->>API: first
      Note over User,API: checked
      Note right of API: logged
      API-->>User: second
      User->>API
    `);
    const labels = diagram.elements.flatMap((element) =>
      element.tag === "Relationship" && element.label ? [element.label] : [],
    );
    expect(labels).toEqual(["1. first", "Note: checked", "Note: logged", "2. second", "3."]);
  });

  it("decodes named HTML entities in labels", () => {
    const diagram = importMermaid(`sequenceDiagram
      participant A as &quot;Edge&quot; &amp; CDN
      A->>B: a &lt; b &gt; c #quot;d#quot;
    `);
    const relationship = diagram.elements.find((element) => element.tag === "Relationship");
    expect(relationship?.tag === "Relationship" ? relationship.label : "").toBe('a < b > c "d"');
    expect(
      diagram.elements.some(
        (element) => element.tag === "Shape" && element.texts?.[0]?.text === "'Edge' & CDN",
      ),
    ).toBe(true);
  });

  it("keeps participants in declaration order, including ones with no messages", () => {
    const diagram = importMermaid(`sequenceDiagram
      participant Ledger
      actor User
      participant API
      API->>User: ready
    `);
    const headers = diagram.elements.filter(
      (element) => element.tag === "Shape" && element.texts?.[0] && !element.id.endsWith("-footer"),
    );
    expect(headers.map((element) => (element.tag === "Shape" ? element.texts?.[0]?.text : ""))).toEqual([
      "Ledger",
      "User",
      "API",
    ]);
    expect(headers[1]).toMatchObject({ icon: "user" });
  });

  it("draws an arrowhead only for >>", () => {
    const diagram = importMermaid(`sequenceDiagram
      participant A
      participant B
      A->B: plain
      A-->B: dotted
      A->>B: solid
      A-->>B: dash
    `);
    const message = (label: string) => {
      const element = diagram.elements.find(
        (item) => item.tag === "Relationship" && item.label === label,
      );
      if (!element || element.tag !== "Relationship") throw new Error(label);
      return element;
    };
    expect(message("plain")).toMatchObject({ lineStyle: "solid", endArrowhead: "none" });
    expect(message("dotted")).toMatchObject({ lineStyle: "dashed", endArrowhead: "none" });
    expect(message("solid")).toMatchObject({ lineStyle: "solid", endArrowhead: "triangle" });
    expect(message("dash")).toMatchObject({ lineStyle: "dashed", endArrowhead: "triangle" });
  });

  it("draws alt/else and par/and as one frame with sections", () => {
    const diagram = importMermaid(`sequenceDiagram
      participant A
      participant B
      alt approved
        A->>B: yes
      else declined
        A->>B: no
      end
      par
        A->>B: ping
      and pong
        B->>A: pong
      end
    `);
    const titleOf = (element: (typeof diagram.elements)[number]): string =>
      element.tag === "Group" && typeof element.title === "object" ? element.title.text : "";
    expect(diagram.elements.filter((element) => element.tag === "Group").map(titleOf)).toEqual([
      "alt: approved",
      "par",
    ]);
    expect(
      diagram.elements
        .filter((element) => element.tag === "Divider" && element.label)
        .map((element) => (element.tag === "Divider" ? element.label : "")),
    ).toEqual(["declined", "pong"]);
  });

  it("rejects else and and that are not inside alt or par", () => {
    expect(() => importMermaid("sequenceDiagram\nparticipant A\nelse no\nA->>A: x")).toThrow(/not inside alt/);
    expect(() => importMermaid("sequenceDiagram\nparticipant A\nalt one\nand two\nend")).toThrow(/not inside par/);
  });

  it("keeps alt frames and self-messages clear of lifelines and shapes", async () => {
    const diagram = importMermaid(`sequenceDiagram
      actor Reporter
      participant OnCall
      participant Commander
      participant Slack
      participant Status
      participant Postmortem
      Reporter->>OnCall: page SEV-0
      OnCall->>OnCall: acknowledge
      alt SEV-0 page the incident commander
        OnCall->>Commander: escalate
        Commander->>Slack: open the bridge channel
        OnCall->>Status: post the customer notice
        Status->>Status: draft the long customer notice
      else SEV-1 or lower, notify only
        OnCall->>Slack: notify the channel
      end
      Commander->>Postmortem: schedule the review
    `);
    const { issues, layout } = await renderDiagram(diagram);
    expect(
      issues.filter((issue) =>
        ["outside-container", "edge-through-node", "label-overlap", "title-overlap"].includes(issue.code),
      ),
    ).toEqual([]);

    const lifelines = layout.nodes.flatMap((node) =>
      node.kind === "divider" && node.id.endsWith("-lifeline") ? [node] : [],
    );
    for (const edge of layout.edges) {
      const box = edge.label?.box;
      if (!box) continue;
      for (const lifeline of lifelines) {
        const stem = (lifeline.start.x + lifeline.end.x) / 2;
        expect(
          box.x < stem && box.x + box.width > stem,
          `${edge.element.label} covers ${lifeline.id}`,
        ).toBe(false);
      }
    }

    const shapes = layout.nodes.filter((node) => node.kind === "shape");
    for (const edge of layout.edges) {
      if (edge.from !== edge.to) continue;
      for (let i = 1; i < edge.points.length; i++) {
        for (const shape of shapes) {
          if (shape.id === edge.from || shape.id === edge.to) continue;
          expect(
            segmentCrossesBox(edge.points[i - 1]!, edge.points[i]!, inflate(shape.box, -2)),
            `${edge.element.label} through ${shape.id}`,
          ).toBe(false);
        }
      }
    }

    const frames = layout.nodes.filter((node) => node.kind === "group");
    expect(frames).toHaveLength(1);
    const frame = frames[0]!;
    if (frame.titleBox) {
      expect(frame.titleBox.x + frame.titleBox.width).toBeLessThanOrEqual(frame.box.x + frame.box.width + 1);
    }
    for (const edge of layout.edges) {
      const box = edge.label?.box;
      const y = edge.points[0]?.y;
      if (!box || y === undefined || y < frame.box.y || y > frame.box.y + frame.box.height) continue;
      expect(box.x, String(edge.element.label)).toBeGreaterThanOrEqual(frame.box.x - 1);
      expect(box.x + box.width, String(edge.element.label)).toBeLessThanOrEqual(frame.box.x + frame.box.width + 1);
      for (const point of edge.points) {
        expect(point.x).toBeGreaterThanOrEqual(frame.box.x - 1);
        expect(point.x).toBeLessThanOrEqual(frame.box.x + frame.box.width + 1);
      }
    }
  });

  it("rejects an unclosed block and a line that is not sequence syntax", () => {
    expect(() => importMermaid("sequenceDiagram\nactor A\nactor B\nloop one\nA->>B: hi")).toThrow(/unclosed/);
    expect(() => importMermaid("sequenceDiagram\nactor A\nthis is not a message")).toThrow(/not Mermaid sequence/);
  });

  it("renders the checked-in sequence example without errors", async () => {
    const source = readFileSync(new URL("../examples/mermaid/device-check.mmd", import.meta.url), "utf8");
    const diagram = importMermaid(source);
    const { issues } = await renderDiagram(diagram);
    expect(issues.filter((issue) => issue.level === "error")).toEqual([]);
  });
});
