import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";

import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { renderDiagram } from "./index.js";
import { layoutDiagram } from "./layout.js";
import { describeLayout } from "./render/describe.js";
import { escapeXml, renderSvg } from "./render/svg.js";
import { parseDiagram } from "./schema.js";
import { fixedDiagram, tempDir } from "./testFixtures.js";

describe("renderSvg", () => {
  it("draws groups, icons, text, connectors, and labels", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const svg = renderSvg(layout);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toMatch(/<title id="dk-[0-9a-f]{8}-title">Fixture<\/title>/);
    expect(svg).toContain('data-id="cloud"');
    expect(svg).toContain(">Cloud account</text>");
    expect(svg).toContain(">SQL over TLS</text>");
    expect(svg).toContain('data-label-for="api-db"');
    expect(svg.match(/<polygon/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it("draws open arrowheads as chevrons that end at the outline", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", text: "A", x: 0, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "b", text: "B", x: 240, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "c", text: "C", x: 480, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "ab", from: "a", to: "b", endArrowhead: "open", lineWidth: 2 },
          { tag: "Relationship", id: "bc", from: "b", to: "c", startArrowhead: "diamond" },
        ],
      }),
    );
    expect(layout.edges.map((edge) => [edge.startArrow, edge.endArrow])).toEqual([
      [null, "open"],
      ["triangle", "triangle"],
    ]);

    const svg = renderSvg(layout);
    const group = (id: string): string => svg.match(new RegExp(`<g data-id="${id}">.*?</g>`))![0];
    const open = group("ab");
    expect(open).not.toContain("<polygon");
    expect(group("bc").match(/<polygon/g)).toHaveLength(2);

    const [, apex] = open.match(/<polyline points="([^"]+)" fill="none"/)![1]!.split(" ");
    const [x, y] = apex!.split(",").map(Number);
    const tip = layout.edges[0]!.points.at(-1)!;
    expect(Math.hypot(tip.x - x!, tip.y - y!)).toBeCloseTo(1, 1);
    expect(open).toContain(`L${x} ${y}"`);
  });

  it("draws a note with its corner folded down", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          {
            tag: "Shape",
            id: "evidence",
            shape: "note",
            text: "Signed review",
            x: 0,
            y: 0,
            width: 120,
            height: 60,
            color: "#666666",
            bgColor: "#ffffff",
          },
        ],
      }),
    );
    const note = renderSvg(layout).match(/<g data-id="evidence">.*?<\/g>/)![0];
    expect(note).toContain('<polygon points="0,0 106,0 120,14 120,60 0,60" fill="#ffffff" stroke="#666666"');
    expect(note).toContain('<path d="M106 0 V14 H120" fill="none" stroke="#666666"');
  });

  it("draws a data store as a filled box ruled only at the top and bottom", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          {
            tag: "Shape",
            id: "store",
            shape: "datastore",
            text: "Audit log",
            x: 0,
            y: 0,
            width: 120,
            height: 50,
            color: "#d6b656",
            bgColor: "#fff2cc",
          },
        ],
      }),
    );
    const store = renderSvg(layout).match(/<g data-id="store">.*?<\/g>/)![0];
    expect(store).toContain('<rect x="0" y="0" width="120" height="50" fill="#fff2cc" stroke="none"');
    expect(store).toContain('<path d="M0 0 H120 M0 50 H120" fill="none" stroke="#d6b656"');
    expect(store).toContain(">Audit log</text>");
  });

  it("draws a lane as a square frame with a filled header strip and its title turned on its side", async () => {
    const lane = (id: string, y: number, colors: Record<string, string>) => ({
      tag: "Group",
      id,
      titleStyle: "lane",
      title: "Requester",
      x: 0,
      y,
      width: 600,
      height: 120,
      color: "#999999",
      ...colors,
    });
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          lane("two-tone", 0, { bgColor: "#ffffff", titleBgColor: "#f5f5f5" }),
          lane("one-tone", 120, { bgColor: "#dae8fc" }),
          lane("strip-only", 240, { bgColor: "transparent", titleBgColor: "#f5f5f5" }),
        ],
      }),
    );
    const svg = renderSvg(layout);
    const group = (id: string): string => svg.match(new RegExp(`<g data-id="${id}">.*?</g>`))![0];

    const twoTone = group("two-tone");
    expect(twoTone).toContain('<rect x="0" y="0" width="40" height="120" fill="#f5f5f5" stroke="none"/>');
    expect(twoTone).toContain('<rect x="40" y="0" width="560" height="120" fill="#ffffff" stroke="none"/>');
    expect(twoTone).toContain('<line x1="40" y1="0" x2="40" y2="120" stroke="#999999" stroke-width="1.5"/>');
    expect(twoTone).toContain('<rect x="0" y="0" width="600" height="120" fill="none" stroke="#999999" stroke-width="1.5"/>');
    expect(twoTone).not.toContain("rx=");
    expect(twoTone).toMatch(/<text x="[\d.]+" y="60" [^>]* transform="rotate\(-90 [\d.]+ 60\)"[^>]*>Requester<\/text>/);

    const oneTone = group("one-tone");
    expect(oneTone).toContain('<rect x="0" y="120" width="40" height="120" fill="#dae8fc" stroke="none"/>');
    expect(oneTone).toContain('<rect x="40" y="120" width="560" height="120" fill="#dae8fc" stroke="none"/>');

    const stripOnly = group("strip-only");
    expect(stripOnly).toContain('<rect x="0" y="240" width="40" height="120" fill="#f5f5f5" stroke="none"/>');
    expect(stripOnly.match(/stroke="none"/g)).toHaveLength(1);
  });

  it("fills a tab with its title background, or with the page background by default", async () => {
    const tab = (id: string, x: number, titleBgColor?: string) => ({
      tag: "Group",
      id,
      titleStyle: "tab",
      title: "Production",
      x,
      y: 0,
      width: 300,
      height: 120,
      ...(titleBgColor ? { titleBgColor } : {}),
    });
    const layout = await layoutDiagram(
      parseDiagram({
        theme: { background: "#fafafa" },
        elements: [tab("tinted", 0, "#fff2cc"), tab("plain", 400)],
      }),
    );
    const svg = renderSvg(layout);
    const fillOf = (id: string): string =>
      svg.match(new RegExp(`<g data-tab-for="${id}"><path [^>]*fill="([^"]+)"`))![1]!;
    expect(fillOf("tinted")).toBe("#fff2cc");
    expect(fillOf("plain")).toBe("#fafafa");
  });

  it("draws heads on dividers that ask for them and leaves plain dividers plain", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Divider", id: "plain", start: [0, 0], end: [60, 0] },
          { tag: "Divider", id: "flow", start: [0, 20], end: [60, 20], endArrowhead: "triangle" },
          {
            tag: "Divider",
            id: "both",
            start: [0, 40],
            end: [60, 40],
            startArrowhead: "open",
            endArrowhead: "open",
          },
        ],
      }),
    );
    const svg = renderSvg(layout);
    const group = (id: string): string => svg.match(new RegExp(`<g data-id="${id}">.*?</g>`))![0];
    expect(group("plain")).not.toMatch(/<polygon|<polyline/);
    expect(group("plain")).toContain('d="M0 0 L60 0"');

    const flow = group("flow");
    expect(flow.match(/<polygon/g)).toHaveLength(1);
    const [tip] = flow.match(/<polygon points="([^"]+)"/)![1]!.split(" ");
    expect(tip).toBe("60,20");
    const end = Number(flow.match(/d="M0 20 L([\d.]+) 20"/)![1]);
    expect(end).toBeLessThan(60);
    expect(end).toBeGreaterThan(50);

    const both = group("both");
    expect(both.match(/<polyline/g)).toHaveLength(2);
    expect(both).not.toContain("<polygon");
    expect(both).toMatch(/d="M0\.\d+ 40 L59\.\d+ 40"/);
  });

  it("draws crow's-foot and text cardinality heads that meet the outline", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Divider", id: "one", start: [0, 0], end: [100, 0], endArrowhead: "one" },
          { tag: "Divider", id: "many", start: [0, 40], end: [100, 40], endArrowhead: "many" },
          {
            tag: "Divider",
            id: "chen",
            start: [0, 80],
            end: [100, 80],
            startArrowhead: "text:N",
            endArrowhead: "text:1",
          },
        ],
      }),
    );
    const svg = renderSvg(layout);
    const group = (id: string): string => svg.match(new RegExp(`<g data-id="${id}">.*?</g>`))![0];

    const one = group("one");
    expect(one).toContain('d="M0 0 L100 0"');
    const bar = one.match(/<polyline points="([^"]+)"/)![1]!.split(" ").map((p) => p.split(",").map(Number));
    expect(bar).toHaveLength(2);
    expect(bar[0]![0]).toBe(bar[1]![0]);
    expect(Math.abs(bar[0]![1]! - bar[1]![1]!)).toBe(14);

    const many = group("many");
    expect(many).toContain('d="M0 40 L100 40"');
    const prongs = many.match(/<polyline points="([^"]+)"/g)!;
    expect(prongs).toHaveLength(2);
    expect(prongs[0]).toContain("100,33");
    expect(prongs[0]).toContain("100,47");

    const chen = group("chen");
    expect(chen).toContain('d="M0 80 L100 80"');
    expect(chen).not.toMatch(/<polygon|<polyline/);
    expect(chen.match(/<text[^>]*>N<\/text>/)).not.toBeNull();
    expect(chen.match(/<text[^>]*>1<\/text>/)).not.toBeNull();
  });

  it("escapes text", () => {
    expect(escapeXml(`<a & "b">`)).toBe("&lt;a &amp; &quot;b&quot;&gt;");
  });

  it("drops characters XML cannot carry, so text with control characters still renders", async () => {
    expect(escapeXml("a\u0000b\u000bc\u000cd\ud800e\tf")).toBe("abcde\tf");
    const result = await renderDiagram(
      {
        elements: [
          { tag: "Textbox", id: "t", text: "form\ffeed and\u000b tab", x: 0, y: 0 },
          { tag: "Icon", id: "i", icon: "lock", x: 0, y: 60, texts: [{ text: "nul\u0000here" }] },
        ],
      },
      { format: "png" },
    );
    expect(result.png!.subarray(0, 4).toString("hex")).toBe("89504e47");
  });

  it("gives the SVG an accessible name and a description of its connectors and groups", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const svg = renderSvg(layout, { description: "How orders reach the database & back." });
    const root = svg.slice(0, svg.indexOf(">") + 1);
    const titleId = /<title id="([^"]+)">/.exec(svg)?.[1];
    const descId = /<desc id="([^"]+)">/.exec(svg)?.[1];
    expect(titleId).toBeDefined();
    expect(descId).toBeDefined();
    expect(root).toContain(`role="img" aria-labelledby="${titleId}" aria-describedby="${descId}"`);
    const desc = /<desc[^>]*>([\s\S]*?)<\/desc>/.exec(svg)![1];
    expect(desc).toBe(
      "How orders reach the database &amp; back.\n" +
        "API to Database: SQL over TLS.\n" +
        "Cloud account contains API, Blocker, Database.\n" +
        "Also shown: Order pipeline.",
    );
    expect(renderSvg(layout, { description: "How orders reach the database & back." })).toBe(svg);
  });

  it("names an untitled diagram by its description", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Shape", id: "a", text: "Client", x: 0, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "b", text: "Server", x: 300, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "e", from: "a", to: "b", label: "HTTPS" },
        ],
      }),
    );
    const svg = renderSvg(layout);
    expect(svg).not.toContain("<title");
    const descId = /<desc id="([^"]+)">Client to Server: HTTPS.<\/desc>/.exec(svg)?.[1];
    expect(svg.slice(0, svg.indexOf(">"))).toContain(`role="img" aria-labelledby="${descId}"`);
  });

  it("locks each line of text to its measured width", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const svg = renderSvg(layout);
    const label = layout.edges.find((edge) => edge.id === "api-db")!.label!.lines[0]!;
    const width = Math.round(label.width * 100) / 100;
    expect(svg).toContain(`textLength="${width}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">SQL over TLS</text>`);
    expect(svg.match(/<text /g)!.length).toBe(svg.match(/lengthAdjust="spacingAndGlyphs"/g)!.length);
  });

  it("paints label chips opaque so the connector under them does not show through", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        theme: { background: "#181716" },
        elements: [
          { tag: "Shape", id: "a", text: "A", x: 0, y: 0, width: 100, height: 60 },
          { tag: "Shape", id: "b", text: "B", x: 400, y: 0, width: 100, height: 60 },
          { tag: "Relationship", id: "e", from: "a", to: "b", label: "flow" },
          { tag: "Divider", id: "d", start: [0, 200], end: [500, 200], label: "boundary" },
        ],
      }),
    );
    const svg = renderSvg(layout);
    expect(svg).toMatch(/<g data-label-for="e"><rect [^>]*fill="#181716"\/>/);
    expect(svg).toContain(">boundary</text>");
    expect(svg).not.toContain("fill-opacity");
  });

  it("retints default text, lines, and frames when the background is dark", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        theme: { background: "#181716" },
        elements: [
          { tag: "Group", id: "g", title: "Zone", x: 0, y: 0, width: 400, height: 200 },
          { tag: "Shape", id: "a", containerId: "g", texts: [{ text: "API" }, { text: "containers" }], x: 20, y: 60, width: 120, height: 70 },
          { tag: "Shape", id: "b", containerId: "g", text: "DB", x: 260, y: 60, width: 120, height: 70 },
          { tag: "Relationship", id: "e", from: "a", to: "b", label: "SQL" },
        ],
      }),
    );
    expect(layout.theme).toMatchObject({ background: "#181716", textColor: "#FFFFFF", lineColor: "#AAB7B8" });
    const diagram = parseDiagram({ theme: { background: "#181716" }, elements: [] });
    expect(diagram.theme).toEqual({ background: "#181716" });
    const svg = renderSvg(layout);
    expect(svg).not.toContain('fill="#232F3E"');
    expect(svg).not.toContain('stroke="#232F3E"');
    expect(svg).toContain('fill="#FFFFFF" text-anchor="middle"');
    expect(checkLayout(parseDiagram({ theme: { background: "#181716" }, elements: [] }), layout)).toEqual([]);
  });

  it("keeps theme colors a dark-background document sets itself", async () => {
    const layout = await layoutDiagram(
      parseDiagram({ theme: { background: "#181716", textColor: "#FFD700" }, elements: [] }),
    );
    expect(layout.theme).toMatchObject({ textColor: "#FFD700", mutedTextColor: "#D5DBDB" });
    const light = await layoutDiagram(parseDiagram({ theme: { background: "#FFFDF5" }, elements: [] }));
    expect(light.theme.textColor).toBe("#232F3E");
  });

  it("can leave the background transparent", async () => {
    const layout = await layoutDiagram(parseDiagram(fixedDiagram()));
    const opaque = renderSvg(layout);
    const transparent = renderSvg(layout, { background: false });
    expect(transparent.length).toBeLessThan(opaque.length);
  });
});

describe("renderDiagram", () => {
  it("rasterizes to a PNG at the requested scale", async () => {
    const result = await renderDiagram(fixedDiagram(), { format: "png", scale: 2 });
    const png = result.png!;
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const width = png.readUInt32BE(16);
    expect(width).toBe(Math.round(result.layout.bounds.width * 2));
    expect(result.issues).toEqual([]);
  });

  it("writes the title, the description, and the pixel density into the PNG", async () => {
    const result = await renderDiagram(
      { ...fixedDiagram(), description: "Orders flow to the database. Ünïcode kept." },
      { format: "png", scale: 3 },
    );
    const png = result.png!;
    const chunks: { type: string; data: Buffer }[] = [];
    for (let at = 8; at < png.length; ) {
      const length = png.readUInt32BE(at);
      const type = png.toString("latin1", at + 4, at + 8);
      const data = png.subarray(at + 8, at + 8 + length);
      expect(png.readUInt32BE(at + 8 + length)).toBe(crc32(png.subarray(at + 4, at + 8 + length)));
      chunks.push({ type, data });
      at += 12 + length;
    }
    expect(chunks.map((chunk) => chunk.type).slice(0, 4)).toEqual(["IHDR", "pHYs", "iTXt", "iTXt"]);
    const phys = chunks[1]!.data;
    expect(phys.readUInt32BE(0)).toBe(Math.round((96 * 3) / 0.0254));
    expect(phys.readUInt8(8)).toBe(1);
    const text = (data: Buffer) => {
      const keyword = data.toString("latin1", 0, data.indexOf(0));
      return [keyword, data.subarray(keyword.length + 5).toString("utf8")];
    };
    expect(text(chunks[2]!.data)).toEqual(["Title", "Fixture"]);
    expect(text(chunks[3]!.data)).toEqual([
      "Description",
      "Orders flow to the database. Ünïcode kept.\nAPI to Database: SQL over TLS.\n" +
        "Cloud account contains API, Blocker, Database.\nAlso shown: Order pipeline.",
    ]);
  });

  it("rasterizes icons whose markup uses xlink or editor namespaces", async () => {
    const dir = tempDir("render");
    writeFileSync(
      join(dir, "inkscape.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ' +
        'viewBox="0 0 24 24"><g inkscape:label="Layer 1"><circle cx="12" cy="12" r="10"/></g></svg>',
    );
    const result = await renderDiagram(
      {
        elements: [
          { tag: "Icon", id: "openai", icon: "brand:openai", x: 0, y: 0 },
          { tag: "Icon", id: "azure", icon: "azure:public-ip-prefixes", x: 80, y: 0 },
          { tag: "Icon", id: "gcp", icon: "gcp:os-inventory-management", x: 160, y: 0 },
          { tag: "Icon", id: "custom", icon: "file:inkscape.svg", x: 240, y: 0 },
        ],
      },
      { format: "png", baseDir: dir },
    );
    expect(result.svg).toContain("xlink:href=");
    expect(result.svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(result.svg).not.toContain("inkscape:");
    expect(result.png!.subarray(0, 4).toString("hex")).toBe("89504e47");
  });
});

describe("renderSvg (links and heads)", () => {
  const linked = () =>
    parseDiagram({
      layout: { mode: "fixed" },
      elements: [
        { tag: "Shape", id: "docs", x: 0, y: 0, width: 120, height: 60, link: "https://example.com/a?b=1&c=2", texts: [{ text: "Docs" }] },
        { tag: "Shape", id: "mail", x: 200, y: 0, width: 120, height: 60, link: "mailto:grc@example.com" },
        { tag: "Shape", id: "bad", x: 400, y: 0, width: 120, height: 60, link: "javascript:alert(1)" },
        { tag: "Relationship", id: "r", from: "docs", to: "mail", startArrowhead: "dot", endArrowhead: "crowFootMany" },
      ],
    });

  it("wraps linked elements in an anchor, skips unsafe schemes, and still rasterizes", async () => {
    const svg = renderSvg(await layoutDiagram(linked()));
    expect(svg).toContain(
      '<a href="https://example.com/a?b=1&amp;c=2" xlink:href="https://example.com/a?b=1&amp;c=2" tabindex="0" focusable="true" aria-label="Docs"><g data-id="docs"',
    );
    expect(svg).toContain('<a href="mailto:grc@example.com" xlink:href="mailto:grc@example.com" tabindex="0" focusable="true" aria-label="mail"');
    expect(svg).toContain('role="group"');
    expect(svg).not.toContain("javascript:");
    const result = await renderDiagram(linked(), { format: "png", scale: 1 });
    expect(result.png!.subarray(0, 4).toString("hex")).toBe("89504e47");
  });

  it("describes connectors and groups from top to bottom, not in file order", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Group", id: "south", x: 0, y: 220, width: 300, height: 80, title: "South" },
          { tag: "Shape", id: "right", containerId: "south", text: "Right", x: 160, y: 250, width: 80, height: 40 },
          { tag: "Shape", id: "left", containerId: "south", text: "Left", x: 20, y: 250, width: 80, height: 40 },
          { tag: "Shape", id: "lower", text: "Lower", x: 0, y: 340, width: 80, height: 40 },
          { tag: "Shape", id: "upper", text: "Upper", x: 200, y: 20, width: 80, height: 40 },
          { tag: "Relationship", id: "low", from: "lower", to: "upper", label: "up" },
          { tag: "Relationship", id: "high", from: "upper", to: "lower", label: "down" },
        ],
      }),
    );
    expect(describeLayout(layout)).toBe(
      "Upper to Lower: down.\nLower to Upper: up.\nSouth contains Left, Right.",
    );
  });

  it("draws each repeated icon once and references it", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Icon", id: "a", icon: "lock", x: 0, y: 0 },
          { tag: "Icon", id: "b", icon: "lock", x: 80, y: 0 },
        ],
      }),
    );
    const svg = renderSvg(layout);
    expect(svg.match(/<symbol /g)).toHaveLength(1);
    expect(svg.match(/<use /g)).toHaveLength(2);
    expect(svg.match(/M7 11V7/g)).toHaveLength(1);
    expect(svg).not.toContain("\u0001");
    expect(renderSvg(layout)).toBe(svg);
  });

  it("leaves a one-off icon inline", async () => {
    const layout = await layoutDiagram(
      parseDiagram({ elements: [{ tag: "Icon", id: "a", icon: "lock", x: 0, y: 0 }] }),
    );
    const svg = renderSvg(layout);
    expect(svg).not.toContain("<symbol");
    expect(svg).not.toContain("<use ");
    expect(svg).toContain("M7 11V7");
  });

  it("outlines classification banners so the level is not told by fill alone", async () => {
    const layout = await layoutDiagram(
      parseDiagram({
        elements: [
          { tag: "Textbox", id: "public", text: "PUBLIC", x: 0, y: 0, bgColor: "#FFFFFF", color: "#181716" },
          { tag: "Textbox", id: "share", text: "CUSTOMER-SHAREABLE", x: 160, y: 0, bgColor: "#F8F8F7", color: "#181716" },
          { tag: "Textbox", id: "internal", text: "INTERNAL · DRAFT", x: 0, y: 48, bgColor: "#E6E5E3", color: "#181716" },
          { tag: "Textbox", id: "secret", text: "CONFIDENTIAL", x: 160, y: 48, bgColor: "#FFFFFF", color: "#181716" },
          { tag: "Textbox", id: "note", text: "Not a banner", x: 0, y: 96, bgColor: "#FFFFFF", color: "#181716" },
        ],
      }),
    );
    const svg = renderSvg(layout);
    const chip = (kind: string): string => {
      const at = svg.indexOf(`data-classification="${kind}"`);
      expect(at).toBeGreaterThan(-1);
      return svg.slice(at, svg.indexOf("</g>", at));
    };
    expect(chip("public")).toContain('stroke-width="1.5"');
    expect(chip("public")).not.toContain("stroke-dasharray");
    expect(chip("customer-shareable")).toContain('stroke-dasharray="8 3.5"');
    expect(chip("internal")).toContain('stroke-dasharray="1.2 2.2"');
    expect(chip("confidential").match(/<rect /g)).toHaveLength(2);
    const note = svg.slice(svg.indexOf('data-id="note"'), svg.indexOf("</g>", svg.indexOf('data-id="note"')));
    expect(note).not.toContain("stroke=");
    expect(note).not.toContain("data-classification");
  });

  it("draws a dot head as a circle", async () => {
    const svg = renderSvg(await layoutDiagram(linked()));
    expect(svg).toMatch(/<circle cx="[\d.]+" cy="[\d.]+" r="[\d.]+" fill="/);
  });
});
