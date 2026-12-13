import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { importDrawio, parseDrawioCells } from "./drawio.js";
import { resolveIcon } from "./icons/registry.js";
import { layoutDiagram } from "./layout.js";
import type {
  DividerElement,
  IconElement,
  RelationshipElement,
  ShapeElement,
  TextboxElement,
} from "./schema.js";

const usersSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2563eb" ' +
  'stroke-width="2" class="lucide lucide-users-icon lucide-users"><path d="M16 21v-2a4 4 0 0 0-4-4H6"/></svg>';
const customSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" fill="none" stroke="currentColor"><path d="M1 1h8v8H1z"/></svg>';
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

const model = `<mxGraphModel><root>
  <mxCell id="0" />
  <mxCell id="1" parent="0" />
  <mxCell id="2" value="Cloud" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#f8fafc;strokeColor=#475569;dashed=1;verticalAlign=top" vertex="1" parent="1">
    <mxGeometry x="100" y="100" width="400" height="300" as="geometry" />
  </mxCell>
  <mxCell id="3" value="&lt;font color=&quot;#0f172a&quot; style=&quot;font-size: 16px&quot;&gt;API&lt;/font&gt;&lt;br&gt;&lt;font color=&quot;#64748b&quot; style=&quot;font-size: 12px&quot;&gt;public&lt;br&gt;TLS&lt;/font&gt;" style="shape=label;image=data:image/svg+xml,${b64(customSvg)};imageWidth=24;imageHeight=24;align=left;rounded=1;html=1;fillColor=#ffffff;strokeColor=#2563eb" vertex="1" parent="2">
    <mxGeometry x="40" y="60" width="160" height="80" as="geometry" />
  </mxCell>
  <mxCell id="4" value="Users" style="shape=image;verticalLabelPosition=bottom;verticalAlign=top;html=1;image=data:image/svg+xml,${b64(usersSvg)}" vertex="1" parent="1">
    <mxGeometry x="700" y="160" width="48" height="48" as="geometry" />
  </mxCell>
  <mxCell id="5" value="Data flows" style="text;html=1;fontSize=24;fontColor=#0f172a;align=left;verticalAlign=middle" vertex="1" parent="1">
    <mxGeometry x="20" y="20" width="300" height="40" as="geometry" />
  </mxCell>
  <mxCell id="6" value="Requests" style="edgeStyle=orthogonalEdgeStyle;html=1;exitX=0;exitY=0.5;entryX=1;entryY=0.5;endArrow=block;strokeColor=#475569;dashed=1" edge="1" parent="1" source="4" target="3">
    <mxGeometry relative="1" as="geometry">
      <Array as="points"><mxPoint x="600" y="184" /><mxPoint x="600" y="200" /></Array>
    </mxGeometry>
  </mxCell>
  <mxCell id="7" value="TLS 1.2+" style="edgeLabel;html=1" vertex="1" connectable="0" parent="6">
    <mxGeometry x="0.1" relative="1" as="geometry" />
  </mxCell>
  <mxCell id="8" value="" style="rounded=1;html=1" vertex="1" parent="1">
    <mxGeometry x="900" y="100" width="0" height="0" as="geometry" />
  </mxCell>
  <mxCell id="9" value="" style="edgeStyle=orthogonalEdgeStyle;html=1;endArrow=none" edge="1" parent="1" source="4" target="8">
    <mxGeometry relative="1" as="geometry" />
  </mxCell>
</root></mxGraphModel>`;

const document = `<?xml version="1.0"?><mxfile host="app.diagrams.net"><diagram id="d" name="Page-1">${model}</diagram></mxfile>`;

/** The imported route of the one edge among `cells`. */
const routeOf = (cells: string): number[][] => {
  const diagram = importDrawio(
    `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${cells}</root></mxGraphModel>`,
  );
  const edge = diagram.elements.find(
    (element): element is RelationshipElement => element.tag === "Relationship",
  )!;
  return (edge.points ?? []).map((p) => (Array.isArray(p) ? p : [p.x, p.y]));
};
const vertex = (id: string, style: string, x: number, y: number, w: number, h: number) =>
  `<mxCell id="${id}" value="${id}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" /></mxCell>`;
const edgeCell = (style: string, waypoints: [number, number][]) =>
  `<mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"><Array as="points">${waypoints.map(([x, y]) => `<mxPoint x="${x}" y="${y}" />`).join("")}</Array></mxGeometry></mxCell>`;

describe("importDrawio", () => {
  it("maps containers, rich labels, icons, text and edges onto absolute coordinates", () => {
    const diagram = importDrawio(document, { title: "Example" });
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));

    const group = byId.get("cloud");
    expect(group).toMatchObject({
      tag: "Group",
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      borderStyle: "dashed",
    });

    const api = byId.get("api") as ShapeElement;
    expect(api).toMatchObject({
      tag: "Shape",
      shape: "rounded",
      containerId: "cloud",
      x: 140,
      y: 160,
      color: "#2563EB",
    });
    expect(api.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(api.texts).toEqual([
      { text: "API", color: "#0f172a", fontSize: 16, hAlign: "left" },
      { text: "public\nTLS", color: "#64748b", fontSize: 12, hAlign: "left" },
    ]);

    const users = byId.get("users") as IconElement;
    expect(users).toMatchObject({
      tag: "Icon",
      icon: "lucide:users",
      color: "#2563EB",
      size: 48,
      x: 700,
      y: 160,
    });
    expect(users.texts?.[0]?.text).toBe("Users");

    const title = byId.get("data-flows") as TextboxElement;
    expect(title).toMatchObject({
      tag: "Textbox",
      text: "Data flows",
      fontSize: 24,
      hAlign: "left",
    });

    const edge = diagram.elements.find(
      (element): element is RelationshipElement =>
        element.tag === "Relationship" && element.to === "api",
    )!;
    expect(edge).toMatchObject({
      from: "users",
      lineStyle: "dashed",
      endArrowhead: "triangle",
      label: "Requests\nTLS 1.2+",
    });
    const points = (edge.points ?? []).map((p) => (Array.isArray(p) ? p : [p.x, p.y]));
    expect(points[0]).toEqual([700, 184]);
    expect(points.at(-1)).toEqual([300, 200]);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      expect(ax === bx || ay === by).toBe(true);
    }
  });

  it("keeps labels that draw.io puts under a shape under it", () => {
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      <mxCell id="start" value="Review due" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;verticalLabelPosition=bottom;verticalAlign=top;labelPosition=center;align=center;fontSize=11;" vertex="1" parent="1"><mxGeometry x="60" y="60" width="40" height="40" as="geometry" /></mxCell>
      <mxCell id="task" value="Export rosters" style="rounded=1;whiteSpace=wrap;html=1;verticalAlign=top;" vertex="1" parent="1"><mxGeometry x="160" y="50" width="160" height="60" as="geometry" /></mxCell>
    </root></mxGraphModel>`);
    const [start, task] = diagram.elements as ShapeElement[];
    expect(start).toMatchObject({ shape: "oval", textPosition: "below" });
    expect(start!.vAlign).toBeUndefined();
    expect(task).toMatchObject({ shape: "rounded", vAlign: "top" });
    expect(task!.textPosition).toBeUndefined();
  });

  it("imports the house style's evidence artifacts and data stores", () => {
    const cell = (id: string, style: string, y: number): string =>
      `<mxCell id="${id}" value="${id}" style="${style}" vertex="1" parent="1"><mxGeometry x="40" y="${y}" width="120" height="60" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${cell("evidence", "shape=note;whiteSpace=wrap;html=1;backgroundOutline=1;size=14;fillColor=#ffffff;strokeColor=#666666;", 0)}
      ${cell("store", "shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;fillColor=#fff2cc;strokeColor=#d6b656;", 100)}
      ${cell("underline", "shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;top=0;", 200)}
    </root></mxGraphModel>`);
    expect((diagram.elements as ShapeElement[]).map((element) => element.shape)).toEqual([
      "note",
      "datastore",
      "rectangle",
    ]);
  });

  it("keeps border widths, such as an end event's heavy ring", () => {
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      <mxCell id="boundary" value="System boundary" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#f7fafd;strokeColor=#1f4e79;strokeWidth=2.5;container=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="400" height="200" as="geometry" /></mxCell>
      <mxCell id="end" value="Closed" style="ellipse;whiteSpace=wrap;html=1;aspect=fixed;fillColor=#f8cecc;strokeColor=#b85450;strokeWidth=4;verticalLabelPosition=bottom;verticalAlign=top;" vertex="1" parent="boundary"><mxGeometry x="40" y="40" width="40" height="40" as="geometry" /></mxCell>
      <mxCell id="plain" value="Default" style="rounded=1;whiteSpace=wrap;html=1;strokeColor=#666666;" vertex="1" parent="boundary"><mxGeometry x="120" y="40" width="100" height="40" as="geometry" /></mxCell>
      <mxCell id="zero" value="Zero" style="rounded=1;whiteSpace=wrap;html=1;strokeColor=#666666;strokeWidth=0;" vertex="1" parent="boundary"><mxGeometry x="240" y="40" width="100" height="40" as="geometry" /></mxCell>
      <mxCell id="negative" value="Negative" style="rounded=1;whiteSpace=wrap;html=1;strokeColor=#666666;strokeWidth=-1;" vertex="1" parent="boundary"><mxGeometry x="240" y="120" width="100" height="40" as="geometry" /></mxCell>
      <mxCell id="borderless" value="Borderless" style="rounded=1;whiteSpace=wrap;html=1;strokeColor=none;strokeWidth=3;" vertex="1" parent="boundary"><mxGeometry x="120" y="120" width="100" height="40" as="geometry" /></mxCell>
    </root></mxGraphModel>`);
    const widths = Object.fromEntries(
      diagram.elements.map((element) => [element.id, "borderWidth" in element ? element.borderWidth : undefined]),
    );
    expect(widths).toEqual({
      boundary: 2.5,
      end: 4,
      plain: undefined,
      zero: undefined,
      negative: undefined,
      borderless: undefined,
    });
  });

  it("keeps bold text, such as a control ID tag's and a lane's title", () => {
    const shape = (value: string, style: string, y: number): string =>
      `<mxCell id="${y}" value="${value}" style="rounded=1;whiteSpace=wrap;html=1;${style}" vertex="1" parent="lane"><mxGeometry x="100" y="${y}" width="100" height="30" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      <mxCell id="lane" value="Requester" style="swimlane;html=1;fontStyle=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="400" height="300" as="geometry" /></mxCell>
      ${shape("AM-003", "arcSize=50;fontSize=10;fontStyle=1;fontColor=#4b2a6b;", 40)}
      ${shape("&lt;font style=&quot;font-size: 12px&quot;&gt;Bold run&lt;/font&gt;", "fontStyle=3;", 90)}
      ${shape("Italic only", "fontStyle=2;", 140)}
      ${shape("Plain", "", 190)}
      <mxCell id="title" value="Process" style="text;html=1;fontStyle=1;" vertex="1" parent="1"><mxGeometry x="0" y="-40" width="200" height="30" as="geometry" /></mxCell>
    </root></mxGraphModel>`);
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(byId.get("lane")).toMatchObject({ title: { text: "Requester", fontWeight: 700 } });
    expect(byId.get("am-003")).toMatchObject({ texts: [{ text: "AM-003", fontWeight: 700 }] });
    expect(byId.get("bold-run")).toMatchObject({ texts: [{ text: "Bold run", fontWeight: 700 }] });
    expect((byId.get("italic-only") as ShapeElement).texts).toEqual([{ text: "Italic only" }]);
    expect((byId.get("plain") as ShapeElement).texts).toEqual([{ text: "Plain" }]);
    expect(byId.get("title")).toMatchObject({ tag: "Textbox", fontWeight: 700 });
  });

  it("imports swimlanes turned on their side as lanes, filled as draw.io fills them", () => {
    const swimlane = (value: string, style: string, y: number): string =>
      `<mxCell id="${y}" value="${value}" style="swimlane;html=1;startSize=40;${style}" vertex="1" parent="1"><mxGeometry x="0" y="${y}" width="600" height="120" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${swimlane("Requester", "horizontal=0;fillColor=#f5f5f5;swimlaneFillColor=#ffffff;strokeColor=#999999;", 0)}
      ${swimlane("Approver", "horizontal=0;strokeColor=#999999;", 120)}
      ${swimlane("Pool", "fillColor=#dae8fc;swimlaneFillColor=#ffffff;strokeColor=#6c8ebf;", 240)}
      <mxCell id="box" value="Boundary" style="rounded=0;html=1;horizontal=0;container=1;fillColor=#f7fafd;" vertex="1" parent="1"><mxGeometry x="0" y="400" width="600" height="120" as="geometry" /></mxCell>
    </root></mxGraphModel>`);
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(byId.get("requester")).toMatchObject({
      titleStyle: "lane",
      titleBgColor: "#F5F5F5",
      bgColor: "#FFFFFF",
      color: "#999999",
    });
    expect(byId.get("approver")).toMatchObject({ titleStyle: "lane", bgColor: "transparent" });
    expect(byId.get("approver")).not.toHaveProperty("titleBgColor");
    expect(byId.get("pool")).toMatchObject({ bgColor: "#DAE8FC" });
    expect(byId.get("pool")).not.toHaveProperty("titleStyle");
    expect(byId.get("box")).toMatchObject({ bgColor: "#F7FAFD" });
    expect(byId.get("box")).not.toHaveProperty("titleStyle");
  });

  it("keeps open arrowheads open", () => {
    const connector = (id: string, style: string): string =>
      `<mxCell id="${id}" style="edgeStyle=orthogonalEdgeStyle;html=1;${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      <mxCell id="a" value="A" style="rounded=1;html=1" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="60" as="geometry" /></mxCell>
      <mxCell id="b" value="B" style="rounded=1;html=1" vertex="1" parent="1"><mxGeometry x="200" y="0" width="100" height="60" as="geometry" /></mxCell>
      ${connector("association", "dashed=1;endArrow=open;endFill=0")}
      ${connector("both", "startArrow=openThin;endArrow=block;endFill=1")}
      ${connector("default", "")}
    </root></mxGraphModel>`);
    const heads = diagram.elements
      .filter((element): element is RelationshipElement => element.tag === "Relationship")
      .map((element) => [element.startArrowhead, element.endArrowhead]);
    expect(heads).toEqual([
      ["none", "open"],
      ["open", "triangle"],
      ["none", "triangle"],
    ]);
  });

  it("keeps the heads on lines that connect nothing, like a legend's sample flows", () => {
    const line = (id: string, y: number, style: string): string =>
      `<mxCell id="${id}" style="edgeStyle=orthogonalEdgeStyle;html=1;${style}" edge="1" parent="1"><mxGeometry relative="1" as="geometry">` +
      `<mxPoint x="0" y="${y}" as="sourcePoint" /><mxPoint x="60" y="${y}" as="targetPoint" /></mxGeometry></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${line("sequence", 0, "endArrow=block;endFill=1")}
      ${line("association", 20, "dashed=1;endArrow=open;endFill=0")}
      ${line("interconnection", 40, "startArrow=block;startFill=1;endArrow=block;endFill=1")}
      ${line("boundary", 60, "dashed=1;endArrow=none")}
      ${line("default", 80, "")}
    </root></mxGraphModel>`);
    const lines = diagram.elements.filter(
      (element): element is DividerElement => element.tag === "Divider",
    );
    expect(lines.map((element) => [element.startArrowhead, element.endArrowhead])).toEqual([
      [undefined, "triangle"],
      [undefined, "open"],
      ["triangle", "triangle"],
      [undefined, undefined],
      [undefined, "triangle"],
    ]);
    expect(lines[1]).toMatchObject({ start: [0, 20], end: [60, 20], lineStyle: "dashed" });
  });

  it("routes through waypoints without doubling back", () => {
    // Out of a diamond's left corner, past a waypoint, into the top of a box below
    // and to the right: turning toward the box first would run back through the diamond.
    expect(
      routeOf(
        vertex("a", "rhombus", 450, 265, 80, 80) +
          vertex("b", "shape=note", 430, 525, 120, 60) +
          edgeCell("exitX=0;exitY=0.5;entryX=0.5;entryY=0", [[420, 305]]),
      ),
    ).toEqual([
      [450, 305],
      [420, 305],
      [420, 505],
      [490, 505],
      [490, 525],
    ]);
    // A first waypoint behind the exit side: step out of the box before turning back.
    expect(
      routeOf(
        vertex("a", "rounded=1", 0, 0, 100, 50) +
          vertex("b", "rounded=1", 0, 250, 100, 50) +
          edgeCell("exitX=1;exitY=0.5;entryX=0.5;entryY=0", [[50, 150]]),
      ),
    ).toEqual([
      [100, 25],
      [120, 25],
      [120, 150],
      [50, 150],
      [50, 250],
    ]);
  });

  it("leaves the source straight out of its exit side", () => {
    // Top of one box to the bottom of a box above it, 10px to the left: jog
    // halfway up, as draw.io does, rather than sliding along the top edge.
    expect(
      routeOf(
        vertex("a", "rounded=1", 100, 400, 150, 60) +
          vertex("b", "rounded=1", 90, 160, 150, 60) +
          edgeCell("exitX=0.5;exitY=0;entryX=0.5;entryY=1", []),
      ),
    ).toEqual([
      [175, 400],
      [175, 310],
      [165, 310],
      [165, 220],
    ]);
    // Top of a box into the left side of a box level with it: step up before
    // going around, rather than running along the top edge.
    expect(
      routeOf(
        vertex("a", "rounded=1", 0, 100, 100, 60) +
          vertex("b", "rounded=1", 200, 70, 100, 60) +
          edgeCell("exitX=0.5;exitY=0;entryX=0;entryY=0.5", []),
      ),
    ).toEqual([
      [50, 100],
      [50, 80],
      [180, 80],
      [180, 100],
      [200, 100],
    ]);
  });

  it("keeps zero-size anchor cells so lines attached to them stay connected", async () => {
    const diagram = importDrawio(document);
    const issues = checkLayout(diagram, await layoutDiagram(diagram));
    expect(issues.filter((issue) => issue.code === "dangling-edge")).toEqual([]);
    const anchor = diagram.elements.find(
      (element) => element.tag === "Shape" && element.x === 900,
    ) as ShapeElement;
    expect(anchor).toMatchObject({
      width: 1,
      height: 1,
      borderStyle: "none",
      bgColor: "transparent",
    });
  });

  it("applies Eraser's conventions to Eraser exports only", () => {
    const ellipse = `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      <mxCell id="2" value="Start" style="ellipse;whiteSpace=wrap;html=1" vertex="1" parent="1">
        <mxGeometry x="0" y="0" width="300" height="60" as="geometry" />
      </mxCell></root></mxGraphModel>`;
    const eraser = importDrawio(
      `<mxfile><diagram name="Diagram" id="eraser-export">${ellipse}</diagram></mxfile>`,
    );
    const plain = importDrawio(
      `<mxfile><diagram name="Page-1" id="abc">${ellipse}</diagram></mxfile>`,
    );
    expect(eraser.elements[0]).toMatchObject({ shape: "pill" });
    expect(eraser.theme?.fontScale).toBe(0.86);
    expect(plain.elements[0]).toMatchObject({ shape: "oval" });
    expect(plain.theme?.fontScale).toBe(0.9);
  });

  it("reads compressed draw.io pages", () => {
    const compressed = deflateRawSync(Buffer.from(encodeURIComponent(model), "utf8")).toString(
      "base64",
    );
    const packed = `<mxfile><diagram id="d" name="Page-1">${compressed}</diagram></mxfile>`;
    expect(parseDrawioCells(packed).map((cell) => cell.id)).toEqual(
      parseDrawioCells(document).map((cell) => cell.id),
    );
  });

  it("renders embedded outline SVGs with their root paint instead of solid black", () => {
    const icon = resolveIcon(`data:image/svg+xml;base64,${b64(customSvg)}`);
    expect(icon?.body).toBe('<g fill="none" stroke="currentColor"><path d="M1 1h8v8H1z"/></g>');
  });
});

describe("hostile draw.io input", () => {
  const page = (cells: string) =>
    `<mxfile><diagram id="d" name="Page-1"><mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${cells}</root></mxGraphModel></diagram></mxfile>`;
  const box = (id: string, value: string, x = 0) =>
    `<mxCell id="${id}" value="${value}" style="rounded=0;html=1" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="120" height="60" as="geometry" /></mxCell>`;
  const pack = (text: string) =>
    `<mxfile><diagram id="d" name="Page-1">${deflateRawSync(Buffer.from(text, "utf8")).toString("base64")}</diagram></mxfile>`;

  it("refuses a compressed page that inflates past the size cap", () => {
    // 32 MiB of zeros deflates to about 32 KiB.
    const bomb = pack("\0".repeat(32 * 1024 * 1024));
    expect(() => importDrawio(bomb)).toThrow(/Page-1.*larger than/);
  });

  it("refuses an encoded page too large to inflate under the cap before inflating it", () => {
    const huge = `<mxfile><diagram id="d" name="Big">${"A".repeat(24 * 1024 * 1024)}</diagram></mxfile>`;
    expect(() => importDrawio(huge)).toThrow(/Big.*larger than/);
  });

  it("keeps character references outside Unicode as text instead of aborting", () => {
    for (const reference of [
      "&amp;#x110000;",
      "&amp;#1114112;",
      "&amp;#999999999;",
      "&amp;#0;",
      "&amp;#xD800;",
    ]) {
      const diagram = importDrawio(page(box("2", `bad ${reference} ref`) + box("3", "Fine", 200)));
      const texts = diagram.elements.map((element) => (element as ShapeElement).texts?.[0]?.text);
      expect(texts[0]).toBe(`bad ${reference.replace("&amp;", "&")} ref`);
      expect(texts[1]).toBe("Fine");
    }
  });

  it("still decodes valid character references", () => {
    const diagram = importDrawio(page(box("2", "&amp;#x1F512; &amp;#65; &amp;#x9;")));
    expect((diagram.elements[0] as ShapeElement).texts?.[0]?.text).toBe("\u{1F512} A");
  });

  it("imports a compressed page whose payload has a malformed percent escape", () => {
    const model = `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${box("2", "Kept")}${box("3", "100% sure", 200)}</root></mxGraphModel>`;
    const encoded = encodeURIComponent(model).replace("100%25", "100%ZZ");
    const diagram = importDrawio(pack(encoded));
    const texts = diagram.elements.map((element) => (element as ShapeElement).texts?.[0]?.text);
    expect(texts).toEqual(["Kept", "100%ZZ sure"]);
  });
});

describe("importDrawio (fidelity)", () => {
  const page = (name: string, label: string, compressed = false): string => {
    const graph = `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /><mxCell id="2" value="${label}" style="rounded=1;html=1;strokeColor=#333333" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="60" as="geometry" /></mxCell></root></mxGraphModel>`;
    const body = compressed
      ? deflateRawSync(Buffer.from(encodeURIComponent(graph), "utf8")).toString("base64")
      : graph;
    return `<diagram id="${name}" name="${name}">${body}</diagram>`;
  };
  const file = (...pages: string[]) => `<mxfile>${pages.join("")}</mxfile>`;
  const labels = (diagram: ReturnType<typeof importDrawio>) =>
    diagram.elements.map((element) => (element as ShapeElement).texts?.[0]?.text);

  it("imports only the first page and says how many there are", () => {
    const diagram = importDrawio(file(page("Overview", "Alpha"), page("Detail", "Beta")));
    expect(labels(diagram)).toEqual(["Alpha"]);
    expect(new Set(diagram.elements.map((element) => element.id)).size).toBe(diagram.elements.length);
    expect(diagram.source?.notes).toEqual([
      expect.stringContaining('2 pages ("Overview", "Detail"); imported page 1 "Overview"'),
    ]);
    expect(importDrawio(file(page("Only", "Alpha"))).source).not.toHaveProperty("notes");
  });

  it("picks a page by number or name, compressed or not", () => {
    const pages = file(page("Overview", "First page", true), page("Detail", "Second page", true));
    expect(labels(importDrawio(pages, { page: 2 }))).toEqual(["Second page"]);
    expect(labels(importDrawio(pages, { page: "Detail" }))).toEqual(["Second page"]);
    expect(() => importDrawio(pages, { page: 3 })).toThrow(/page 3 not found; pages are 1 "Overview", 2 "Detail"/);
  });

  it("numbers free-standing lines around author-chosen ids", () => {
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${vertex("line-1", "rounded=1;html=1", 0, 0, 100, 60)}
      <mxCell id="WIyWlLk6GJQsqaUBKTNV-9" style="endArrow=block;html=1" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="0" y="100" as="sourcePoint" /><mxPoint x="60" y="100" as="targetPoint" /></mxGeometry></mxCell>
    </root></mxGraphModel>`);
    const ids = diagram.elements.map((element) => element.id);
    expect(ids).toEqual(["line-1", "line-1-2"]);
  });

  it("keeps author-chosen cell ids so re-imports line up", () => {
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${vertex("grc-meta", "rounded=1;html=1", 0, 0, 100, 60).replace('value="grc-meta"', 'value="Owner: GRC"')}
      ${vertex("WIyWlLk6GJQsqaUBKTNV-3", "rounded=1;html=1", 200, 0, 100, 60).replace('value="WIyWlLk6GJQsqaUBKTNV-3"', 'value="Random id"')}
      ${vertex("a", "rounded=1;html=1", 0, 200, 100, 60).replace('value="a"', 'value="grc-meta"')}
      <mxCell id="f12" value="exports" style="html=1" edge="1" parent="1" source="grc-meta" target="WIyWlLk6GJQsqaUBKTNV-3"><mxGeometry relative="1" as="geometry" /></mxCell>
    </root></mxGraphModel>`);
    expect(diagram.elements.map((element) => element.id)).toEqual([
      "grc-meta",
      "random-id",
      "a",
      "f12",
    ]);
  });

  it("maps draw.io ER and oval heads to cardinality and dots", () => {
    const connector = (id: string, style: string): string =>
      `<mxCell id="${id}" style="html=1;${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${vertex("a", "rounded=1;html=1", 0, 0, 100, 60)}
      ${vertex("b", "rounded=1;html=1", 300, 0, 100, 60)}
      ${connector("e1", "startArrow=ERone;endArrow=ERmany")}
      ${connector("e2", "startArrow=ERmandOne;endArrow=ERzeroToMany")}
      ${connector("e3", "startArrow=ERzeroToOne;endArrow=ERoneToMany")}
      ${connector("e4", "startArrow=oval;endArrow=classic")}
    </root></mxGraphModel>`);
    const heads = diagram.elements
      .filter((element): element is RelationshipElement => element.tag === "Relationship")
      .map((element) => [element.startArrowhead, element.endArrowhead]);
    expect(heads).toEqual([
      ["one", "many"],
      ["one", "many"],
      ["one", "many"],
      ["dot", "triangle"],
    ]);
  });

  it("strokes and fills unstyled boxes as draw.io's stylesheet does", () => {
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${vertex("plain", "rounded=1;whiteSpace=wrap;html=1", 0, 0, 100, 60)}
      ${vertex("none", "rounded=1;html=1;strokeColor=none;fillColor=none", 200, 0, 100, 60)}
    </root></mxGraphModel>`);
    const [plain, none] = diagram.elements as ShapeElement[];
    expect(plain).toMatchObject({ color: "#000000", bgColor: "#FFFFFF" });
    expect(plain!.borderStyle).toBeUndefined();
    expect(none).toMatchObject({ borderStyle: "none", bgColor: "transparent" });
  });

  it("turns 1-length dash patterns into dotted lines and keeps other dashes dashed", () => {
    const connector = (id: string, style: string): string =>
      `<mxCell id="${id}" style="html=1;${style}" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry" /></mxCell>`;
    const diagram = importDrawio(`<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />
      ${vertex("a", "rounded=1;html=1;strokeColor=#333333;dashed=1;dashPattern=1 2", 0, 0, 100, 60)}
      ${vertex("b", "rounded=1;html=1;strokeColor=#333333", 300, 0, 100, 60)}
      ${connector("dots", "dashed=1;dashPattern=1 1")}
      ${connector("dashes", "dashed=1;dashPattern=8 4")}
      ${connector("default", "dashed=1")}
    </root></mxGraphModel>`);
    const byId = new Map(diagram.elements.map((element) => [element.id, element]));
    expect(byId.get("dots")).toMatchObject({ lineStyle: "dotted" });
    expect(byId.get("dashes")).toMatchObject({ lineStyle: "dashed" });
    expect(byId.get("default")).toMatchObject({ lineStyle: "dashed" });
    expect(byId.get("a")).toMatchObject({ borderStyle: "dotted" });
  });
});
