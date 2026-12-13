import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { importDrawio } from "./drawio.js";
import { layoutDiagram } from "./layout.js";
import { type Diagram, type DiagramElement, type ShapeElement, parseDiagram } from "./schema.js";
import { fixedDiagram } from "./testFixtures.js";

async function issuesFor(input: Diagram) {
  const diagram = parseDiagram(input);
  return checkLayout(diagram, await layoutDiagram(diagram));
}

describe("checkLayout", () => {
  it("passes a clean diagram", async () => {
    expect(await issuesFor(fixedDiagram())).toEqual([]);
  });

  it("flags broken references and unknown icons as errors", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Icon", id: "a", icon: "not-a-real-icon", x: 0, y: 0 },
        { tag: "Icon", id: "a", icon: "lock", x: 300, y: 0 },
        { tag: "Icon", id: "b", icon: "lock", x: 600, y: 0, containerId: "nope" },
        { tag: "Relationship", id: "r", from: "a", to: "ghost" },
      ],
    });
    const codes = issues.filter((issue) => issue.level === "error").map((issue) => issue.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "missing-icon",
        "duplicate-id",
        "missing-container",
        "dangling-edge",
      ]),
    );
  });

  it("reports a reused id once, not also as an element overlapping itself", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Icon", id: "a", icon: "lock", x: 0, y: 0 },
        { tag: "Icon", id: "a", icon: "lock", x: 10, y: 10 },
      ],
    });
    expect(issues.map((issue) => issue.code)).toEqual(["duplicate-id"]);
  });

  it("says which icon a misspelled reference was probably meant to be", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Icon", id: "fn", icon: "aws:lamda", x: 0, y: 0 },
        { tag: "Group", id: "vpc", icon: "aws-vcp", x: 200, y: 0, width: 200, height: 120 },
      ],
    });
    expect(issues.filter((issue) => issue.code === "missing-icon")).toEqual([
      {
        level: "error",
        code: "missing-icon",
        message: '"fn" uses unknown icon "aws:lamda"; did you mean aws:lambda?',
        ids: ["fn"],
      },
      {
        level: "error",
        code: "missing-icon",
        message: '"vpc" uses unknown icon "aws-vcp"; did you mean aws:vpc?',
        ids: ["vpc"],
      },
    ]);
  });

  it("flags overlaps, children outside their group, and connectors through nodes", async () => {
    const issues = await issuesFor({
      routing: { mode: "preserve" },
      elements: [
        { tag: "Group", id: "g", x: 0, y: 0, width: 120, height: 100, title: "Small" },
        {
          tag: "Icon",
          id: "inside",
          icon: "lock",
          x: 100,
          y: 40,
          containerId: "g",
          texts: [{ text: "Sticks out" }],
        },
        { tag: "Icon", id: "p", icon: "lock", x: 300, y: 300 },
        { tag: "Icon", id: "q", icon: "lock", x: 320, y: 310 },
        { tag: "Icon", id: "far", icon: "lock", x: 700, y: 300 },
        {
          tag: "Relationship",
          id: "through",
          from: "inside",
          to: "far",
          points: [
            { x: 148, y: 324 },
            { x: 700, y: 324 },
          ],
        },
      ],
    });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("outside-container");
    expect(codes).toContain("overlap");
    expect(codes).toContain("edge-through-node");
  });

  describe("tags pinned to a shape's corner", () => {
    const task = {
      tag: "Shape",
      id: "task",
      shape: "rounded",
      x: 0,
      y: 0,
      width: 200,
      height: 60,
      text: "Cross-reference access against the Rippling roster",
    } as const;
    const tagAt = (x: number, y: number, width = 64, height = 20): ShapeElement => ({
      tag: "Shape",
      id: "tag",
      shape: "pill",
      x,
      y,
      width,
      height,
      texts: [{ text: "AM-005", fontSize: 10, fontWeight: 700 }],
    });
    async function overlapIds(input: Diagram) {
      const issues = await issuesFor(input);
      return issues.filter((issue) => issue.code === "overlap").map((issue) => issue.ids);
    }

    it("allows a control ID tag across a task's top-right corner", async () => {
      expect(await issuesFor({ elements: [task, tagAt(150, -12)] })).toEqual([]);
      expect(await issuesFor({ elements: [tagAt(150, -12), task] })).toEqual([]);
    });

    it("flags a tag that covers the task's text", async () => {
      expect(await overlapIds({ elements: [task, tagAt(150, -4)] })).toEqual([["task", "tag"]]);
      const marker = {
        tag: "Shape",
        id: "timer",
        shape: "ellipse",
        x: 185,
        y: -15,
        width: 30,
        height: 30,
        text: "Every quarter",
        textPosition: "below",
      } as const;
      expect(await overlapIds({ elements: [task, marker] })).toEqual([["task", "timer"]]);
    });

    it("flags a tag that covers the task's icon", async () => {
      const plain = { ...task, text: "Approve request" };
      const tag = tagAt(-20, -4, 64, 34);
      expect(await overlapIds({ elements: [plain, tag] })).toEqual([]);
      expect(await overlapIds({ elements: [{ ...plain, icon: "lock" }, tag] })).toEqual([
        ["task", "tag"],
      ]);
    });

    it("flags a shape across an edge, inside a corner, or as big as the task", async () => {
      const blank = { ...task, text: undefined };
      for (const tag of [tagAt(68, -10), tagAt(136, 0), tagAt(150, -40, 200, 60)]) {
        expect(await overlapIds({ elements: [blank, tag] })).toEqual([["task", "tag"]]);
      }
    });

    it("flags loose text across the task's corner, where the outline runs through it", async () => {
      const note = { tag: "Textbox", id: "note", x: 150, y: -12, text: "Quarterly" } as const;
      expect(await overlapIds({ elements: [task, note] })).toEqual([["task", "note"]]);
    });
  });

  it("flags a stored route that runs back through its own endpoint", async () => {
    const issues = await issuesFor({
      routing: { mode: "preserve" },
      elements: [
        { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 100, height: 60 },
        { tag: "Shape", id: "b", shape: "rectangle", x: 300, y: 0, width: 100, height: 60 },
        {
          tag: "Relationship",
          id: "r",
          from: "a",
          to: "b",
          points: [
            { x: 0, y: 30 },
            { x: 300, y: 30 },
          ],
        },
      ],
    });
    expect(issues).toContainEqual(
      expect.objectContaining({ code: "edge-through-node", ids: ["r", "a"] }),
    );
  });

  it("measures connectors against the outline of shapes that do not fill their box", async () => {
    const decide = {
      tag: "Shape",
      id: "d",
      shape: "diamond",
      x: 200,
      y: 150,
      width: 160,
      height: 100,
    } as const;
    const attached = await issuesFor({
      elements: [
        { tag: "Shape", id: "a", shape: "rectangle", x: 150, y: 0, width: 60, height: 30 },
        { tag: "Shape", id: "b", shape: "rectangle", x: 350, y: 0, width: 60, height: 30 },
        decide,
        { tag: "Relationship", id: "ra", from: "a", to: "d", toPort: "top" },
        { tag: "Relationship", id: "rb", from: "b", to: "d", toPort: "top" },
      ],
    });
    expect(attached).toEqual([]);
    const across = await issuesFor({
      routing: { mode: "preserve" },
      elements: [
        { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 175, width: 60, height: 50 },
        decide,
        {
          tag: "Relationship",
          id: "r",
          from: "a",
          to: "d",
          points: [
            { x: 60, y: 200 },
            { x: 360, y: 200 },
          ],
        },
      ],
    });
    expect(across).toContainEqual(
      expect.objectContaining({ code: "edge-through-node", ids: ["r", "d"] }),
    );
  });

  it("flags a label drawn over another connector", async () => {
    const issues = await issuesFor({
      routing: { mode: "preserve" },
      elements: [
        { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 80, height: 40 },
        { tag: "Shape", id: "b", shape: "rectangle", x: 400, y: 0, width: 80, height: 40 },
        { tag: "Shape", id: "c", shape: "rectangle", x: 200, y: -200, width: 80, height: 40 },
        { tag: "Shape", id: "d", shape: "rectangle", x: 200, y: 200, width: 80, height: 40 },
        {
          tag: "Relationship",
          id: "across",
          from: "a",
          to: "b",
          label: "sits on the other line",
          labelPosition: { x: 240, y: 20 },
          points: [
            { x: 80, y: 20 },
            { x: 400, y: 20 },
          ],
        },
        {
          tag: "Relationship",
          id: "down",
          from: "c",
          to: "d",
          points: [
            { x: 240, y: -160 },
            { x: 240, y: 200 },
          ],
        },
      ],
    });
    expect(issues).toContainEqual(
      expect.objectContaining({ code: "label-overlap", ids: ["across", "down"] }),
    );
  });

  it("flags connectors drawn on top of each other", async () => {
    const issues = await issuesFor({
      routing: { mode: "preserve" },
      elements: [
        { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 80, height: 40 },
        { tag: "Shape", id: "b", shape: "rectangle", x: 400, y: 0, width: 80, height: 40 },
        { tag: "Shape", id: "c", shape: "rectangle", x: 400, y: 200, width: 80, height: 40 },
        {
          tag: "Relationship",
          id: "ab",
          from: "a",
          to: "b",
          points: [
            { x: 80, y: 20 },
            { x: 400, y: 20 },
          ],
        },
        {
          tag: "Relationship",
          id: "ac",
          from: "a",
          to: "c",
          points: [
            { x: 80, y: 20 },
            { x: 300, y: 20 },
            { x: 300, y: 220 },
            { x: 400, y: 220 },
          ],
        },
      ],
    });
    expect(issues).toContainEqual(
      expect.objectContaining({ code: "edge-overlap", ids: ["ab", "ac"] }),
    );
  });

  it("flags text that spills out of a fixed-size shape and suggests a size", async () => {
    const issues = await issuesFor({
      elements: [
        {
          tag: "Shape",
          id: "tight",
          shape: "rectangle",
          x: 0,
          y: 0,
          width: 140,
          height: 60,
          text: "A rectangle whose text is much longer than the box it sits in",
        },
        {
          tag: "Shape",
          id: "roomy",
          shape: "diamond",
          x: 300,
          y: 0,
          width: 160,
          height: 100,
          text: "Approved?",
        },
        { tag: "Shape", id: "sized", shape: "rounded", x: 600, y: 0, text: "Sized to fit" },
      ],
    });
    const overflow = issues.filter((issue) => issue.code === "text-overflow");
    expect(overflow.map((issue) => issue.ids)).toEqual([["tight"]]);
    expect(overflow[0]!.message).toMatch(/does not fit its 140x60 shape; make it about 140x\d+/);
    const suggested = Number(/about 140x(\d+)/.exec(overflow[0]!.message)![1]);
    const resized = await issuesFor({
      elements: [
        {
          tag: "Shape",
          id: "tight",
          shape: "rectangle",
          x: 0,
          y: 0,
          width: 140,
          height: suggested,
          text: "A rectangle whose text is much longer than the box it sits in",
        },
      ],
    });
    expect(resized).toEqual([]);
  });

  it("flags text the bundled font would draw as empty boxes", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Textbox", id: "emoji", x: 0, y: 0, text: "Encrypted 🔒 at rest" },
        { tag: "Textbox", id: "plain", x: 0, y: 100, text: "→ ✓ ✔ • café" },
        { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 200, width: 80, height: 40 },
        { tag: "Shape", id: "b", shape: "rectangle", x: 300, y: 200, width: 80, height: 40 },
        { tag: "Relationship", id: "r", from: "a", to: "b", label: "数据 ✅" },
      ],
    });
    const missing = issues.filter((issue) => issue.code === "missing-glyph");
    expect(missing.map((issue) => issue.ids)).toEqual([["emoji"], ["r"]]);
    expect(missing[1]!.message).toMatch(/empty boxes in a PNG: 数 据 ✅$/);
  });

  it("flags labels that sit on top of nodes", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Icon", id: "a", icon: "lock", x: 0, y: 0 },
        { tag: "Icon", id: "b", icon: "lock", x: 300, y: 0 },
        { tag: "Icon", id: "c", icon: "lock", x: 150, y: 100 },
        {
          tag: "Relationship",
          id: "r",
          from: "a",
          to: "b",
          label: "covers c",
          labelPosition: { x: 174, y: 124 },
        },
      ],
    });
    expect(issues.map((issue) => issue.code)).toContain("label-overlap");
  });

  it("flags a diagram too wide to read once a page column scales it down", async () => {
    const row = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        tag: "Icon" as const,
        id: `n${i}`,
        icon: "lock",
        texts: [{ text: `Step ${i}` }],
        x: i * 200,
        y: 0,
      }));
    const wide = await issuesFor({ elements: row(16) });
    expect(wide.find((issue) => issue.code === "too-wide")?.message).toMatch(
      /x\d+ px, so in a 1600 px page column/,
    );
    const narrow = await issuesFor({ elements: row(8) });
    expect(narrow.map((issue) => issue.code)).not.toContain("too-wide");
  });

  it("flags a 12px row that scales to just over 8px, including a connector label", async () => {
    const shape = (id: string, x: number, fontSize: number) => ({
      tag: "Shape" as const,
      id,
      shape: "rounded" as const,
      texts: [{ text: id, fontSize }],
      x,
      y: 0,
      width: 140,
      height: 56,
    });
    const barely = await issuesFor({
      elements: [shape("start", 0, 12), shape("end", 2230, 12)],
    });
    expect(barely.map((issue) => issue.code)).toContain("too-wide");
    const fits = await issuesFor({
      elements: [shape("start", 0, 12), shape("end", 2060, 12)],
    });
    expect(fits.map((issue) => issue.code)).not.toContain("too-wide");
    const labeled = await issuesFor({
      elements: [
        shape("start", 0, 16),
        shape("end", 2360, 16),
        { tag: "Relationship" as const, id: "go", from: "start", to: "end", label: "then" },
      ],
    });
    expect(labeled.map((issue) => issue.code)).toContain("too-wide");
  });

  const line = (count: number, along: "x" | "y"): Diagram => ({
    elements: Array.from({ length: count }, (_, i) => ({
      tag: "Icon" as const,
      id: `n${i}`,
      icon: "lock",
      texts: [{ text: `Step ${i}` }],
      x: along === "x" ? i * 200 : 0,
      y: along === "y" ? i * 200 : 0,
    })),
  });

  it("flags a diagram too tall to read on a slide or screen", async () => {
    const tall = await issuesFor(line(20, "y"));
    expect(tall.find((issue) => issue.code === "too-tall")?.message).toMatch(
      /x\d+ px, so on a 1600x900 px slide or screen its 14 px text shows at \d\.\d px/,
    );
    const short = await issuesFor(line(5, "y"));
    expect(short.map((issue) => issue.code)).not.toContain("too-tall");
  });

  it("flags a label that covers its own arrowhead or most of its own connector", async () => {
    const pinned = (gap: number, at: { x: number; y: number }, endArrowhead = "triangle") =>
      issuesFor({
        elements: [
          { tag: "Shape", id: "a", shape: "rectangle", x: 0, y: 0, width: 80, height: 40 },
          { tag: "Shape", id: "b", shape: "rectangle", x: 80 + gap, y: 0, width: 80, height: 40 },
          {
            tag: "Relationship",
            id: "e",
            from: "a",
            to: "b",
            label: "data",
            labelPosition: at,
            endArrowhead,
          },
        ],
      });
    const tip = await pinned(300, { x: 355, y: 20 });
    expect(tip.map((issue) => issue.code)).toEqual(["label-hides-edge"]);
    expect(tip[0]?.message).toMatch(/covers its arrowhead/);
    const short = await pinned(40, { x: 100, y: 20 }, "none");
    expect(short.find((issue) => issue.code === "label-hides-edge")?.message).toMatch(
      /leaves \d+ px of its connector showing/,
    );
    expect(await pinned(300, { x: 230, y: 20 })).toEqual([]);
  });

  it("flags lanes laid side by side instead of stacked as rows", async () => {
    const lane = (id: string, x: number, y: number) =>
      ({ tag: "Group", id, title: id, titleStyle: "lane", x, y, width: 300, height: 120 }) as const;
    const beside = await issuesFor({ elements: [lane("a", 0, 0), lane("b", 300, 0)] });
    expect(beside.map((issue) => issue.code)).toEqual(["lanes-not-stacked"]);
    expect(beside[0]?.ids).toEqual(["a", "b"]);
    const stacked = await issuesFor({ elements: [lane("a", 0, 0), lane("b", 0, 120)] });
    expect(stacked).toEqual([]);
  });

  it("warns when a divider is drawn through a node", async () => {
    const box = { tag: "Shape", id: "api", shape: "rounded", text: "API", x: 100, y: 0, width: 120, height: 48 } as const;
    const rule = (x: number) =>
      ({ tag: "Divider", id: "tb", start: [x, -20], end: [x, 80] }) as DiagramElement;
    const through = await issuesFor({ elements: [box, rule(160)] });
    expect(through.map((issue) => issue.code)).toEqual(["divider-through-node"]);
    expect(through[0]?.ids).toEqual(["tb", "api"]);
    expect(await issuesFor({ elements: [box, rule(60)] })).toEqual([]);
  });

  it("checks printed text size only when asked for a page", async () => {
    const diagram = parseDiagram(line(10, "x"));
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).toEqual([]);
    const letter = checkLayout(diagram, layout, { page: "letter" });
    expect(letter.map((issue) => issue.code)).toEqual(["print-too-small"]);
    expect(letter[0]?.message).toMatch(/letter page \(landscape, 0\.75 in margins\)/);
    const small = parseDiagram(line(4, "x"));
    expect(checkLayout(small, await layoutDiagram(small), { page: "a4" })).toEqual([]);
  });

  it("flags text below the WCAG text minimum on what it is painted on", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Textbox", id: "pale", text: "Pale note", color: "#AAAAAA", x: 0, y: 0 },
        { tag: "Textbox", id: "dark", text: "Dark note", color: "#333333", x: 0, y: 60 },
        {
          tag: "Shape",
          id: "chip",
          bgColor: "#DAE8FC",
          color: "#6C8EBF",
          texts: [{ text: "Light on light", color: "#FFFFFF" }],
          x: 200,
          y: 0,
          width: 160,
          height: 60,
        },
      ],
    });
    const contrast = issues.filter((issue) => issue.code === "low-contrast");
    expect(contrast.map((issue) => issue.ids[0])).toEqual(["pale", "chip"]);
    expect(contrast[0]!.message).toBe(
      '"pale" text "Pale note" is #AAAAAA on #FFFFFF, 2.32:1; text this size needs 4.5:1. Darken the text, or lighten what is behind it, until it meets that ratio',
    );
    expect(contrast[1]!.message).toContain("#FFFFFF on #DAE8FC");
  });

  it("flags an unlabeled shape or a group whose outline and fill both fade into what is behind it", async () => {
    const issues = await issuesFor({
      elements: [
        // The house-style data store, without and with a label that identifies it.
        { tag: "Shape", id: "store", bgColor: "#FFF2CC", color: "#D6B656", x: 0, y: 0, width: 140, height: 60 },
        { tag: "Shape", id: "named-store", text: "Store", bgColor: "#FFF2CC", color: "#D6B656", x: 0, y: 100, width: 140, height: 60 },
        { tag: "Group", id: "lane", title: "Requester", color: "#BBBBBB", bgColor: "#FFFFFF", x: 0, y: 200, width: 300, height: 120 },
        { tag: "Shape", id: "process", text: "Process", bgColor: "#DAE8FC", color: "#6C8EBF", x: 200, y: 0, width: 140, height: 60 },
        { tag: "Shape", id: "filled", bgColor: "#232F3E", color: "#232F3E", texts: [{ text: "Filled", color: "#FFFFFF" }], x: 400, y: 0, width: 140, height: 60 },
        { tag: "Shape", id: "bare", text: "Bare", borderStyle: "none", bgColor: "#F5F5F5", x: 600, y: 0, width: 140, height: 60 },
      ],
    });
    const contrast = issues.filter((issue) => issue.code === "low-contrast");
    expect(contrast.map((issue) => issue.ids[0])).toEqual(["store", "lane"]);
    expect(contrast[0]!.message).toBe(
      '"store" outline #D6B656 is 1.96:1 against #FFFFFF and its fill #FFF2CC is 1.11:1; ' +
        "the outline or the fill needs 3:1 for the shape's edge to show. Darken the outline or the fill until one of them meets that ratio",
    );
  });

  it("checks the fill of an unlabeled shape or group that has no outline", async () => {
    const issues = await issuesFor({
      elements: [
        { tag: "Shape", id: "pale", borderStyle: "none", bgColor: "#F5F5F5", x: 0, y: 0, width: 140, height: 60 },
        { tag: "Group", id: "tint", borderStyle: "none", bgColor: "#EEF3FA", x: 0, y: 100, width: 300, height: 120 },
        { tag: "Shape", id: "solid", borderStyle: "none", bgColor: "#232F3E", x: 200, y: 0, width: 140, height: 60 },
        { tag: "Group", id: "unseen", borderStyle: "none", bgColor: "#FFFFFF", x: 400, y: 0, width: 140, height: 60 },
        { tag: "Group", id: "clear", borderStyle: "none", x: 400, y: 100, width: 140, height: 60 },
      ],
    });
    const contrast = issues.filter((issue) => issue.code === "low-contrast");
    expect(contrast.map((issue) => issue.ids[0])).toEqual(["pale", "tint"]);
    expect(contrast[0]!.message).toBe(
      '"pale" has no outline and its fill #F5F5F5 is 1.09:1 against #FFFFFF; ' +
        "the fill needs 3:1 for the shape's edge to show. Darken the fill until it meets that ratio",
    );
  });

  it("checks text against its container's fill and a dark page", async () => {
    const issues = await issuesFor({
      theme: { background: "#181716", textColor: "#232F3E" },
      elements: [
        { tag: "Group", id: "zone", title: "Zone", color: "#FFFFFF", x: 0, y: 0, width: 300, height: 160 },
        { tag: "Textbox", id: "inside", containerId: "zone", text: "Hard to read", x: 20, y: 60 },
      ],
    });
    expect(issues.filter((issue) => issue.code === "low-contrast").map((issue) => issue.ids[0])).toEqual([
      "inside",
    ]);
  });

  it("keeps house template lane and legend borders visible on white", async () => {
    const templates: Record<string, string> = {
      "boundary.drawio": `<mxfile><diagram id="b" name="Boundary"><mxGraphModel><root>
        <mxCell id="0"/><mxCell id="1" parent="0"/>
        <mxCell id="banner" value="INTERNAL · DRAFT" style="rounded=0;whiteSpace=wrap;html=1;fontSize=13;fontStyle=1;fillColor=#fff2cc;strokeColor=#d6b656;fontColor=#5c4400;" vertex="1" parent="1"><mxGeometry x="760" y="20" width="240" height="36" as="geometry"/></mxCell>
        <mxCell id="boundary" value="System boundary (in scope)" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#f7fafd;strokeColor=#1f4e79;strokeWidth=2.5;verticalAlign=top;align=left;fontSize=12;fontStyle=1;fontColor=#1f4e79;container=1;" vertex="1" parent="1"><mxGeometry x="40" y="90" width="460" height="240" as="geometry"/></mxCell>
        <mxCell id="api" value="API service" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#1a1a1a;strokeWidth=1.5;" vertex="1" parent="boundary"><mxGeometry x="40" y="60" width="160" height="60" as="geometry"/></mxCell>
        <mxCell id="legend" value="Legend" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#777777;fontColor=#333333;strokeWidth=1.5;verticalAlign=top;align=left;container=1;" vertex="1" parent="1"><mxGeometry x="540" y="90" width="200" height="120" as="geometry"/></mxCell>
      </root></mxGraphModel></diagram></mxfile>`,
      "data-flow.drawio": `<mxfile><diagram id="d" name="Data flow"><mxGraphModel><root>
        <mxCell id="0"/><mxCell id="1" parent="0"/>
        <mxCell id="tb" value="Trust boundary: cloud" style="rounded=1;whiteSpace=wrap;html=1;dashed=1;fillColor=none;strokeColor=#b85450;strokeWidth=2;verticalAlign=top;align=left;fontSize=12;fontStyle=1;fontColor=#b85450;container=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="320" height="240" as="geometry"/></mxCell>
        <mxCell id="svc" value="Backend service" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#1a1a1a;strokeWidth=1.5;" vertex="1" parent="tb"><mxGeometry x="60" y="60" width="180" height="60" as="geometry"/></mxCell>
        <mxCell id="store" value="Account store" style="shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;fillColor=#fff2cc;strokeColor=#d6b656;fontColor=#1a1a1a;strokeWidth=1.5;" vertex="1" parent="tb"><mxGeometry x="60" y="150" width="180" height="60" as="geometry"/></mxCell>
      </root></mxGraphModel></diagram></mxfile>`,
      "process-swimlane.drawio": `<mxfile><diagram id="p" name="Process"><mxGraphModel><root>
        <mxCell id="0"/><mxCell id="1" parent="0"/>
        <mxCell id="lane-req" value="Requester" style="swimlane;horizontal=0;whiteSpace=wrap;html=1;startSize=40;fillColor=#eeeeee;strokeColor=#777777;fontStyle=1;fontSize=12;fontColor=#333333;swimlaneFillColor=#ffffff;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="600" height="120" as="geometry"/></mxCell>
        <mxCell id="lane-app" value="Approver" style="swimlane;horizontal=0;whiteSpace=wrap;html=1;startSize=40;fillColor=#eeeeee;strokeColor=#777777;fontStyle=1;fontSize=12;fontColor=#333333;swimlaneFillColor=#ffffff;" vertex="1" parent="1"><mxGeometry x="40" y="160" width="600" height="120" as="geometry"/></mxCell>
        <mxCell id="submit" value="Submit request" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#1a1a1a;strokeWidth=1.5;" vertex="1" parent="lane-req"><mxGeometry x="80" y="30" width="160" height="60" as="geometry"/></mxCell>
        <mxCell id="approve" value="Approve" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#1a1a1a;strokeWidth=1.5;" vertex="1" parent="lane-app"><mxGeometry x="280" y="30" width="160" height="60" as="geometry"/></mxCell>
      </root></mxGraphModel></diagram></mxfile>`,
    };
    for (const [name, xml] of Object.entries(templates)) {
      const diagram = importDrawio(xml);
      const contrast = checkLayout(diagram, await layoutDiagram(diagram)).filter(
        (issue) => issue.code === "low-contrast",
      );
      expect(contrast, name).toEqual([]);
    }
  });
});
