import { describe, expect, it } from "vitest";

import { diagramWithoutHostedTags, isHostedTag, placeHostedTags } from "./hosts.js";
import type { DiagramElement, GroupElement, ShapeElement, TextboxElement } from "./schema.js";

describe("hosts", () => {
  it("recognizes hosted tags on node elements and ignores edges and dividers", () => {
    const elements: DiagramElement[] = [
      { tag: "Shape", id: "box", texts: [{ text: "Box" }] },
      { tag: "Shape", id: "tag", hostId: "box", texts: [{ text: "AM-001" }] },
      { tag: "Textbox", id: "note", hostId: "box", text: "Note" },
      { tag: "Icon", id: "badge", hostId: "box", icon: "lucide:shield" },
      { tag: "Divider", id: "div", start: [0, 0], end: [10, 0] },
      { tag: "Relationship", id: "edge", from: "box", to: "box" },
    ];
    expect(elements.filter(isHostedTag).map((element) => element.id)).toEqual(["tag", "note", "badge"]);
    expect(diagramWithoutHostedTags(elements).map((element) => element.id)).toEqual(["box", "div", "edge"]);
    const plain: DiagramElement[] = [{ tag: "Shape", id: "only" }];
    expect(diagramWithoutHostedTags(plain)).toBe(plain);
  });

  it("stacks multiple variable-width hosted tags cleanly along the host top-right corner without overlap", () => {
    const host: ShapeElement = { tag: "Shape", id: "api", x: 100, y: 100, width: 200, height: 60 };
    const wideTag: ShapeElement = { tag: "Shape", id: "t1", hostId: "api", width: 80, height: 20 };
    const narrowTag: ShapeElement = { tag: "Shape", id: "t2", hostId: "api", width: 40, height: 20 };
    const defaultTag: TextboxElement = { tag: "Textbox", id: "t3", hostId: "api", text: "CC6.1" };
    const source: DiagramElement[] = [host, wideTag, narrowTag, defaultTag];

    const result = placeHostedTags([host], source);
    const byId = new Map(result.map((element) => [element.id, element]));
    const p1 = byId.get("t1") as ShapeElement;
    const p2 = byId.get("t2") as ShapeElement;
    const p3 = byId.get("t3") as TextboxElement;

    // t1 sits at right edge + 8 overhang: [228, 308]
    expect(p1).toMatchObject({ x: 228, y: 92, width: 80, height: 20 });
    // t2 sits 4px left of t1: [184, 224] (no overlap with t1!)
    expect(p2).toMatchObject({ x: 184, y: 92, width: 40, height: 20 });
    expect(p2.x! + p2.width!).toBe(p1.x! - 4);
    // t3 gets default tag width (64) and sits 4px left of t2: [116, 180]
    expect(p3).toMatchObject({ x: 116, y: 92, width: 64 });
    expect(p3.x! + p3.width!).toBe(p2.x! - 4);
  });

  it("preserves explicit relative offsets and respects hostBoxes for Icon, Textbox, and Group hosts", () => {
    const iconSource: DiagramElement = { tag: "Icon", id: "db", icon: "aws:aurora", x: 10, y: 20, size: 48 };
    const iconPlaced: DiagramElement = { tag: "Icon", id: "db", icon: "aws:aurora", x: 200, y: 300, size: 48 };
    const offsetTag: ShapeElement = { tag: "Shape", id: "offset", hostId: "db", x: 15, y: 5 };
    const textHost: TextboxElement = { tag: "Textbox", id: "lbl", text: "Hello", x: 40, y: 50 };
    const groupHost: GroupElement = { tag: "Group", id: "grp", x: 0, y: 0 };
    const tagOnText: ShapeElement = { tag: "Shape", id: "on-text", hostId: "lbl" };
    const tagOnGroup: ShapeElement = { tag: "Shape", id: "on-group", hostId: "grp" };

    const result = placeHostedTags(
      [iconPlaced, textHost, groupHost],
      [iconSource, offsetTag, textHost, groupHost, tagOnText, tagOnGroup],
      new Map([
        ["lbl", { width: 120, height: 24 }],
        ["grp", { width: 300, height: 150 }],
      ]),
    );
    const byId = new Map(result.map((element) => [element.id, element]));

    // Offset preserved: dx = 15 - 10 = 5, dy = 5 - 20 = -15
    expect(byId.get("offset")).toMatchObject({ x: 205, y: 285, width: 64, height: 20 });
    // Textbox host uses hostBoxes width (120): 40 + (120 - 64 + 8) = 104
    expect(byId.get("on-text")).toMatchObject({ x: 104, y: 42, width: 64, height: 20 });
    // Group host uses hostBoxes width (300): 0 + (300 - 64 + 8) = 244
    expect(byId.get("on-group")).toMatchObject({ x: 244, y: -8, width: 64, height: 20 });
  });

  it("expands nested containing groups to enclose overhanging tags with padding and handles bad hosts safely", () => {
    const outer: GroupElement = { tag: "Group", id: "outer", x: 0, y: 0, width: 220, height: 140 };
    const inner: GroupElement = {
      tag: "Group",
      id: "inner",
      containerId: "outer",
      x: 10,
      y: 10,
      width: 200,
      height: 120,
    };
    const host: ShapeElement = {
      tag: "Shape",
      id: "svc",
      containerId: "inner",
      x: 50,
      y: 10,
      width: 160,
      height: 60,
    };
    const tag: ShapeElement = { tag: "Shape", id: "ctrl", hostId: "svc", width: 64, height: 20 };
    const orphan: ShapeElement = { tag: "Shape", id: "orphan", hostId: "missing" };
    const chained: ShapeElement = { tag: "Shape", id: "chained", hostId: "ctrl" };

    const result = placeHostedTags([outer, inner, host], [outer, inner, host, tag, orphan, chained]);
    const byId = new Map(result.map((element) => [element.id, element]));
    const placedTag = byId.get("ctrl") as ShapeElement;
    const placedInner = byId.get("inner") as GroupElement;
    const placedOuter = byId.get("outer") as GroupElement;

    // Tag overhangs top (y = 2) and right (x + w = 218) of inner (y = 10, right = 210).
    expect(placedTag).toMatchObject({ containerId: "inner", x: 154, y: 2 });
    // Inner expands by GROUP_PAD (8) around the tag: y = -6, right = 226.
    expect(placedInner.y).toBe(-6);
    expect(placedInner.x! + placedInner.width!).toBe(226);
    // Outer expands by GROUP_PAD (8) around the expanded inner group: y = -14, right = 234.
    expect(placedOuter.y).toBe(-14);
    expect(placedOuter.x! + placedOuter.width!).toBe(234);
    // Orphan and tag-on-tag stay untouched without throwing.
    expect(byId.get("orphan")).toEqual(orphan);
    expect(byId.get("chained")).toEqual(chained);
  });
});
