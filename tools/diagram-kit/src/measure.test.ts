import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { layoutDiagram } from "./layout.js";
import { DARK_THEME_COLORS, DEFAULT_THEME, type TextLine, arrowheadOf, textLineBox } from "./measure.js";
import { parseDiagram } from "./schema.js";

describe("textLineBox", () => {
  const line = (anchor: TextLine["anchor"]): TextLine => ({
    text: "Approve",
    x: 100,
    y: 50,
    width: 60,
    fontSize: 14,
    fontWeight: 400,
    color: "#232F3E",
    anchor,
  });

  it("spans the line box above and below the baseline", () => {
    const box = textLineBox(line("start"));
    expect(box.y).toBeCloseTo(36.28);
    expect(box.height).toBeCloseTo(18.2);
  });

  it("places the box by the line's anchor", () => {
    expect(textLineBox(line("start"))).toMatchObject({ x: 100, width: 60 });
    expect(textLineBox(line("middle"))).toMatchObject({ x: 70, width: 60 });
    expect(textLineBox(line("end"))).toMatchObject({ x: 40, width: 60 });
  });

  it("stands a line that reads bottom to top on its baseline, with the ascent to its left", () => {
    const turned = (anchor: TextLine["anchor"]): TextLine => ({ ...line(anchor), vertical: true });
    const box = textLineBox(turned("start"));
    expect(box.x).toBeCloseTo(86.28);
    expect(box.width).toBeCloseTo(18.2);
    expect(box).toMatchObject({ y: -10, height: 60 });
    expect(textLineBox(turned("middle"))).toMatchObject({ y: 20, height: 60 });
    expect(textLineBox(turned("end"))).toMatchObject({ y: 50, height: 60 });
  });
});

describe("arrowheadOf", () => {
  it("reads Eraser's crow's-foot names as cardinality and keeps dots", () => {
    expect(arrowheadOf("crowFootMany", null)).toBe("many");
    expect(arrowheadOf("crowFootSingle", null)).toBe("one");
    expect(arrowheadOf("bar", null)).toBe("one");
    expect(arrowheadOf("dot", null)).toBe("dot");
    expect(arrowheadOf("arrow", null)).toBe("triangle");
  });
});

describe("group titles", () => {
  const titleColor = async (group: Record<string, unknown>, theme?: Record<string, string>) => {
    const layout = await layoutDiagram(
      parseDiagram({
        ...(theme ? { theme } : {}),
        elements: [{ tag: "Group", id: "g", title: "Zone", x: 0, y: 0, width: 300, height: 120, ...group }],
      }),
    );
    const node = layout.nodeById.get("g");
    return node?.kind === "group" ? node.titleLines[0]!.color : undefined;
  };

  it("take the frame's color when it reads as text, else the theme's group color", async () => {
    expect(await titleColor({ color: "#B85450" })).toBe("#B85450");
    expect(await titleColor({ color: "#FF263C" })).toBe(DEFAULT_THEME.groupColor);
    expect(await titleColor({ color: "#3F72B8", titleStyle: "lane", titleBgColor: "#D9E3F1" })).toBe(
      DEFAULT_THEME.groupColor,
    );
    expect(await titleColor({ color: "#3F72B8", titleStyle: "lane", titleBgColor: "#3F72B8" })).toBe(
      "#FFFFFF",
    );
    expect(await titleColor({})).toBe(DEFAULT_THEME.groupColor);
  });

  it("keep a color the title sets itself, and fall back to a readable theme color on a dark page", async () => {
    expect(await titleColor({ color: "#FF263C", title: { text: "Zone", color: "#FF263C" } })).toBe("#FF263C");
    expect(await titleColor({ color: "#333333" }, { background: "#181716" })).toBe(DARK_THEME_COLORS.groupColor);
  });

  it("read on the fill of the container a group sits in, not only on the page", async () => {
    const diagram = parseDiagram({
      theme: { background: "#181716" },
        elements: [
          { tag: "Group", id: "pool", title: "Pool", color: "#F5F5F5", bgColor: "#F5F5F5", x: 0, y: 0, width: 600, height: 400 },
          { tag: "Group", id: "plain", containerId: "pool", title: "Plain", x: 20, y: 60, width: 250, height: 120 },
          { tag: "Group", id: "framed", containerId: "pool", title: "Framed", color: "#D5DBDB", x: 300, y: 60, width: 250, height: 120 },
          { tag: "Group", id: "inner", containerId: "plain", title: "Inner", color: "#232F3E", x: 40, y: 100, width: 200, height: 60 },
        ],
    });
    const layout = await layoutDiagram(diagram);
    const color = (id: string) => {
      const node = layout.nodeById.get(id);
      return node?.kind === "group" ? node.titleLines[0]!.color : undefined;
    };
    expect(color("pool")).toBe("#181716");
    expect(color("plain")).toBe("#181716");
    expect(color("framed")).toBe("#181716");
    expect(color("inner")).toBe("#232F3E");
    const flagged = checkLayout(diagram, layout)
      .filter((issue) => issue.code === "low-contrast" && issue.message.includes(" text "))
      .map((issue) => issue.ids[0]);
    expect(flagged.filter((id) => ["pool", "plain", "framed", "inner"].includes(id!))).toEqual([]);
  });
});

describe("text that inherits the theme color", () => {
  it("reads on its own fill or its container's, not only on a dark page", async () => {
    const diagram = parseDiagram({
      theme: { background: "#181716" },
      elements: [
        { tag: "Shape", id: "pastel", texts: [{ text: "API" }, { text: "Node.js" }], bgColor: "#DAE8FC", color: "#6C8EBF", x: 0, y: 0, width: 160, height: 70 },
        { tag: "Shape", id: "chosen", texts: [{ text: "Kept", color: "#B85450" }], bgColor: "#DAE8FC", x: 200, y: 0, width: 160, height: 70 },
        { tag: "Shape", id: "outline", text: "On the page", x: 400, y: 0, width: 160, height: 70 },
        { tag: "Textbox", id: "note", text: "Sticky note", bgColor: "#FFF2CC", x: 0, y: 120 },
        { tag: "Group", id: "zone", title: "Zone", bgColor: "#F5F5F5", x: 200, y: 100, width: 360, height: 200 },
        { tag: "Icon", id: "db", containerId: "zone", icon: "aws:rds", texts: [{ text: "Orders" }], x: 240, y: 160 },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const colors = (id: string) => {
      const node = layout.nodeById.get(id);
      return node && "lines" in node ? node.lines.map((line) => line.color) : [];
    };
    expect(colors("pastel")).toEqual(["#181716", "#181716"]);
    expect(colors("chosen")).toEqual(["#B85450"]);
    expect(colors("outline")).toEqual([DARK_THEME_COLORS.textColor]);
    expect(colors("note")).toEqual(["#181716"]);
    expect(colors("db")).toEqual(["#181716"]);
    const flagged = checkLayout(diagram, layout)
      .filter((issue) => issue.code === "low-contrast" && issue.message.includes(" text "))
      .map((issue) => issue.ids[0]);
    expect(flagged.filter((id) => id !== "chosen")).toEqual([]);
  });

  it("turns light on a dark fill on a light page", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [{ tag: "Shape", id: "dark", text: "Gateway", bgColor: "#232F3E", x: 0, y: 0, width: 160, height: 70 }],
      }),
    );
    const node = layout.nodeById.get("dark");
    expect(node?.kind === "shape" ? node.lines[0]!.color : undefined).toBe(DEFAULT_THEME.background);
  });
});
