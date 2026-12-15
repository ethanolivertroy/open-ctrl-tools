import { describe, expect, it } from "vitest";
import { checkLayout } from "./check.js";
import { importDrawio } from "./drawio.js";
import { exportDrawio, placeForDrawio } from "./drawioExport.js";
import { layoutDiagram } from "./layout.js";
import { parseDiagram } from "./schema.js";
import { STARTER_DIAGRAM } from "./starter.js";

describe("exportDrawio", () => {
  it("round-trips shapes, labels, and arrowheads through draw.io XML", async () => {
    const diagram = parseDiagram({
      title: "Request path",
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Shape", id: "client", shape: "rounded", texts: [{ text: "Client" }] },
        { tag: "Shape", id: "api", shape: "rectangle", texts: [{ text: "API" }] },
        {
          tag: "Relationship",
          id: "call",
          from: "client",
          to: "api",
          label: "1. Request",
          endArrowhead: "triangle",
        },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const xml = exportDrawio(placeForDrawio(diagram, layout), { title: diagram.title });
    const again = importDrawio(xml);
    expect(again.title).toBe("Request path");
    expect(again.elements.find((element) => element.id === "client")).toMatchObject({
      tag: "Shape",
      shape: "rounded",
      texts: [{ text: "Client" }],
    });
    expect(again.elements.find((element) => element.id === "call")).toMatchObject({
      tag: "Relationship",
      from: "client",
      to: "api",
      label: "1. Request",
      endArrowhead: "triangle",
    });
  });

  it("writes the outline color the renderer draws when a shape or group sets none", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Group", id: "zone", title: "Zone" },
        { tag: "Shape", id: "plain", containerId: "zone", texts: [{ text: "Plain" }] },
        { tag: "Shape", id: "bare", borderStyle: "none", texts: [{ text: "Bare" }] },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const back = importDrawio(exportDrawio(placeForDrawio(diagram, layout)));
    const byId = new Map(back.elements.map((element) => [element.id, element]));
    expect(byId.get("zone")).toMatchObject({ color: layout.theme.groupColor });
    expect(byId.get("plain")).toMatchObject({ color: layout.theme.groupColor, shape: "rounded" });
    expect(byId.get("plain")).not.toHaveProperty("borderStyle");
    expect(byId.get("bare")).toMatchObject({ borderStyle: "none" });
  });

  it("writes route ends as connection points, so the route comes back as laid out", async () => {
    const diagram = parseDiagram({
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Shape", id: "start", shape: "rectangle", texts: [{ text: "Change request" }] },
        { tag: "Shape", id: "review", shape: "diamond", texts: [{ text: "Risk review" }] },
        { tag: "Shape", id: "merge", shape: "rectangle", texts: [{ text: "Merge" }] },
        { tag: "Relationship", id: "in", from: "start", to: "review" },
        { tag: "Relationship", id: "out", from: "review", to: "merge", label: "low" },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const xml = exportDrawio(placeForDrawio(diagram, layout));
    expect(xml).toMatch(/id="in"[^>]*style="[^"]*exitX=1;exitY=0\.5;entryX=0[.\d]*;entryY=0\.[45]\d*"/);
    expect(xml).not.toContain("<Array");
    const back = importDrawio(xml);
    for (const edge of layout.edges) {
      const imported = back.elements.find((element) => element.id === edge.id);
      const points = imported?.tag === "Relationship" ? imported.points! : [];
      const ends = (list: { x: number; y: number }[]) => [list[0]!, list[list.length - 1]!];
      expect(ends(points.map((point) => (Array.isArray(point) ? { x: point[0], y: point[1] } : point)))).toEqual(
        ends(edge.points).map((point) => ({ x: expect.closeTo(point.x, 1), y: expect.closeTo(point.y, 1) })),
      );
      expect(points.length).toBe(edge.points.length);
    }
  });

  it("keeps a diagram-kit shape, icon, and arrow that draw.io has no cell for", async () => {
    const diagram = parseDiagram({
      title: "Kit",
      layout: { mode: "auto", direction: "right" },
      elements: [
        { tag: "Shape", id: "a", texts: [{ text: "A" }], shape: "document", icon: "lucide:lock" },
        { tag: "Shape", id: "b", texts: [{ text: "B" }], shape: "hexagon" },
        {
          tag: "Relationship",
          id: "e",
          from: "a",
          to: "b",
          label: "1",
          startArrowhead: "text:N",
          endArrowhead: "diamond",
        },
      ],
    });
    const layout = await layoutDiagram(diagram);
    const xml = exportDrawio(placeForDrawio(diagram, layout));
    expect(xml).toContain("diagramKitShape=document");
    expect(xml).toContain("diagramKitIcon=lucide:lock");
    expect(xml).toContain("diagramKitStartArrow=text:N");
    const again = importDrawio(xml);
    expect(again.elements.find((element) => element.id === "a")).toMatchObject({
      tag: "Shape",
      shape: "document",
      icon: "lucide:lock",
    });
    expect(again.elements.find((element) => element.id === "e")).toMatchObject({
      startArrowhead: "text:N",
      endArrowhead: "diamond",
    });
  });

  it("escapes labels and rejects a title or a color that would break the XML", () => {
    const diagram = parseDiagram({
      title: "Safe",
      elements: [
        { tag: "Shape", id: "a", x: 0, y: 0, width: 80, height: 40, texts: [{ text: `a < b & "c"` }] },
      ],
    });
    const xml = exportDrawio(diagram);
    expect(xml).toContain("a &lt; b &amp; &quot;c&quot;");
    expect(xml).not.toContain("<b");
    expect(() => exportDrawio({ ...diagram, title: "bad\u0000" })).toThrow(/NUL/);
    expect(() =>
      exportDrawio({
        ...diagram,
        elements: [{ tag: "Shape", id: "a", x: 0, y: 0, width: 80, height: 40, color: "red;fillColor=#000" }],
      }),
    ).toThrow(/color/);
  });

  it("round-trips the starter diagram cleanly: keeps fontScale 1, group icon, roles, banner fill, and icon subtitles", async () => {
    const layout = await layoutDiagram(STARTER_DIAGRAM);
    const xml = exportDrawio(placeForDrawio(STARTER_DIAGRAM, layout), { title: STARTER_DIAGRAM.title });
    const again = importDrawio(xml);
    expect(again.theme?.fontScale).toBe(1);

    const byId = new Map(again.elements.map((element) => [element.id, element]));
    expect(byId.get("classification")).toMatchObject({
      tag: "Textbox",
      text: "INTERNAL · DRAFT",
      bgColor: "#FFF2CC",
      color: "#5C4400",
    });
    expect(byId.get("boundary")).toMatchObject({
      tag: "Group",
      role: "trust-boundary",
      borderStyle: "dashed",
    });
    expect(byId.get("vpc")).toMatchObject({
      tag: "Group",
      icon: "aws:group-virtual-private-cloud-vpc",
    });
    expect(byId.get("monitoring")).toMatchObject({
      tag: "Icon",
      role: "external",
      texts: [{ text: "Datadog" }, { text: "third party" }],
    });
    expect(byId.get("customers")).toMatchObject({
      tag: "Icon",
      texts: [{ text: "Customers" }, { text: "browser" }],
    });

    const roundTripLayout = await layoutDiagram(again);
    expect(checkLayout(again, roundTripLayout)).toEqual([]);
  });

  it("preserves embedded line breaks and blank lines inside text blocks while keeping multi-block boundaries", async () => {
    const diagram = parseDiagram({
      title: "Multiline blocks",
      elements: [
        {
          tag: "Shape",
          id: "single",
          x: 0,
          y: 0,
          width: 160,
          height: 80,
          texts: [{ text: "Resource\nowner", fontSize: 18, fontWeight: 700 }],
        },
        {
          tag: "Icon",
          id: "blank",
          icon: "lucide:user",
          x: 220,
          y: 0,
          texts: [{ text: "Line 1\n\nLine 3", fontSize: 18 }],
        },
        {
          tag: "Shape",
          id: "multi",
          x: 420,
          y: 0,
          width: 180,
          height: 90,
          texts: [
            { text: "Resource\nowner", fontSize: 16, fontWeight: 700, color: "#112233" },
            { text: "a < b & c\n\n</div>safe", fontSize: 11, color: "#556677" },
          ],
        },
      ],
    });
    const xml = exportDrawio(diagram);
    const again = importDrawio(xml);
    const byId = new Map(again.elements.map((element) => [element.id, element]));

    expect(byId.get("single")).toMatchObject({
      tag: "Shape",
      texts: [{ text: "Resource\nowner", fontSize: 18, fontWeight: 700 }],
    });
    expect(byId.get("blank")).toMatchObject({
      tag: "Icon",
      texts: [{ text: "Line 1\n\nLine 3", fontSize: 18 }],
    });
    expect(byId.get("multi")).toMatchObject({
      tag: "Shape",
      texts: [
        { text: "Resource\nowner", fontSize: 16, fontWeight: 700, color: "#112233" },
        { text: "a < b & c\n\n</div>safe", fontSize: 11, color: "#556677" },
      ],
    });
  });

  it("preserves a non-1 source fontScale when re-exporting an imported draw.io or Eraser diagram", () => {
    const externalXml =
      `<mxfile><diagram id="p1" name="External"><mxGraphModel><root>` +
      `<mxCell id="0"/><mxCell id="1" parent="0"/>` +
      `<mxCell id="box" value="External box" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1">` +
      `<mxGeometry x="0" y="0" width="120" height="50" as="geometry"/></mxCell>` +
      `</root></mxGraphModel></diagram></mxfile>`;
    const first = importDrawio(externalXml);
    expect(first.theme?.fontScale).toBe(0.9);
    const reexported = exportDrawio(first);
    expect(reexported).toContain('diagramKitFontScale="0.9"');
    const second = importDrawio(reexported);
    expect(second.theme?.fontScale).toBe(0.9);
  });
});
