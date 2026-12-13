import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { brandColor, loadBrand } from "../brand.js";
import { DBML_RENDERER_VERSION, DbmlEngineError, MAX_DBML_BYTES, MAX_DBML_TABLES, drawDbml, piiCategory } from "./dbml.js";
import { getEngine, languageFor, renderWithEngine } from "./registry.js";
import { EngineFeatureError, EngineInputError } from "./types.js";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "examples", "dbml");
const HR = readFileSync(join(examples, "hr-data-inventory.dbml"), "utf8");
const ACCESS = readFileSync(join(examples, "access-log-inventory.dbml"), "utf8");

const SMALL = `Table users {
  id int [pk]
  email varchar [pii: 'contact']
  nickname varchar [note: 'PII: identity']
  ip inet [pii]
  plan varchar
}`;

function dbml(text: string) {
  return { kind: "text" as const, language: "dbml", text };
}

describe("piiCategory", () => {
  it("reads [pii], [pii: '...'], and notes that start with PII", () => {
    expect(piiCategory({ name: "a", data: "x", settings: { pii: "contact" } })).toBe("contact");
    expect(piiCategory({ name: "a", data: "x", settings: { PII: null } })).toBe("");
    expect(piiCategory({ name: "a", data: "x", settings: { note: "PII: free text" } })).toBe("free text");
    expect(piiCategory({ name: "a", data: "x", settings: { note: "pii" } })).toBe("");
    expect(piiCategory({ name: "a", data: "x", settings: { note: "Vault token, not PII" } })).toBeUndefined();
    expect(piiCategory({ name: "a", data: "x" })).toBeUndefined();
  });
});

describe("drawDbml", () => {
  it("summarizes tables, references, enums, and PII columns, and titles the page from the Project note", () => {
    const drawing = drawDbml(HR);
    expect(drawing.summary).toMatchObject({
      title: "Northwind Labs HR data inventory (fictional)",
      tables: 5,
      enums: 1,
    });
    expect(drawing.summary.refs).toBeGreaterThanOrEqual(6);
    expect(drawing.summary.pii).toHaveLength(10);
    expect(drawing.summary.pii).toContainEqual({ table: "employees", column: "national_id_hash", category: "government id (hashed)" });
    expect(drawing.summary.pii).toContainEqual({ table: "home_addresses", column: "street", category: "location" });
    expect(drawing.description).toContain("employees.work_email (contact)");
  });

  it("tags each PII column and shows table notes", () => {
    const { svg } = drawDbml(HR);
    // Ten column badges plus the one in the legend.
    expect(svg.match(/>PII<\/text>/g)).toHaveLength(11);
    expect(svg).toContain(">government id (hashed)</text>");
    expect(svg).toContain("Owner: People Ops.");
    expect(svg).toContain("10 columns in 5 of 5 tables");
  });

  it("writes self-contained SVG with no links, scripts, or remote references", () => {
    const { svg } = drawDbml(HR);
    expect(svg).not.toMatch(/<!DOCTYPE|<\?xml|<a\b|<script|<image|<style|xlink:href|url\(/);
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg")/);
    expect(svg).not.toContain('font-weight="bold"');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/);
  });

  it("reads a bare [pii], schema-qualified tables, and an explicit title", () => {
    const drawing = drawDbml(ACCESS, { title: "Access logs" });
    expect(drawing.summary.title).toBe("Access logs");
    expect(drawing.summary.pii).toContainEqual({ table: "iam.devices", column: "serial", category: "" });
    expect(drawing.svg).toContain(">iam.users</text>");
  });

  it("falls back to a generic title without a Project", () => {
    expect(drawDbml(SMALL).summary.title).toBe("Data model");
    expect(drawDbml(SMALL).summary.pii.map((item) => item.column)).toEqual(["email", "nickname", "ip"]);
  });

  it("maps the house colors through a brand", () => {
    const brand = loadBrand("northwind");
    const { svg } = drawDbml(HR, { brand: "northwind" });
    expect(svg).toContain(brandColor("#1F3A5F", brand).toLowerCase());
    expect(svg).not.toMatch(/#1f3a5f|#b85450|#fff2cc/i);
  });

  it("draws URLs and CSS-like text in notes as text", () => {
    const drawing = drawDbml(
      `Project p {\n  Note: 'See https://policy.example/retention'\n}\nTable t {\n  id int [pk, pii: 'url(x) @import']\n  Note: 'Source: http://wiki.example/hr <b>'\n}`,
    );
    expect(drawing.summary.title).toBe("See https://policy.example/retention");
    expect(drawing.svg).toContain("Source: http://wiki.example/hr &lt;b&gt;");
    expect(drawing.svg).toContain(">url(x) @import</text>");
  });

  it("drops table links and says so", () => {
    const drawing = drawDbml(`Table docs [url: "https://example.com/docs"] {\n  id int [pk]\n}`);
    expect(drawing.notes).toEqual([expect.stringMatching(/dropped 1 table url link/)]);
    expect(drawing.svg).not.toContain("example.com");
  });

  it("explains invalid DBML with the line and a caret", () => {
    const bad = "Table a {\n  id int [pk]\n  bad-name int\n}\n";
    expect(() => drawDbml(bad)).toThrow(DbmlEngineError);
    expect(() => drawDbml(bad)).toThrow(/^invalid DBML: Could not parse input at line 3:6\..*\n {4}bad-name int\n {7}\^$/);
    expect(() => drawDbml("Table a {\n  id int\n}\nRef: a.id > missing.id")).toThrow(/^invalid DBML: .*missing/);
  });

  it("refuses empty schemas, names it cannot escape, and oversized input", () => {
    expect(() => drawDbml("Enum e {\n  a\n}")).toThrow(/defines no tables/);
    expect(() => drawDbml('Table "a<b" {\n  id int\n}')).toThrow(/table name "a<b" has a character/);
    expect(() => drawDbml("x".repeat(MAX_DBML_BYTES + 1))).toThrow(/draws at most/);
    const many = Array.from({ length: MAX_DBML_TABLES + 1 }, (_, i) => `Table t${i} {\n  id int\n}`).join("\n");
    expect(() => drawDbml(many)).toThrow(/split it by TableGroup/);
  });
});

describe("the dbml engine", () => {
  it("is registered for .dbml files and reports the pinned renderer", async () => {
    expect(languageFor("schema.DBML")?.id).toBe("dbml");
    const engine = getEngine("dbml");
    expect(engine).toMatchObject({ inputs: ["text"], formats: ["png", "svg", "pdf"], features: [] });
    await expect(engine.status()).resolves.toEqual({ available: true, version: DBML_RENDERER_VERSION });
  });

  it("writes SVG, PNG, and vector PDF with a background", async () => {
    const svg = await renderWithEngine("dbml", dbml(SMALL), { format: "svg" });
    expect(svg.engine).toBe("dbml");
    expect(svg.svg).toMatch(/<svg[^>]*><rect [^>]*fill="#FFFFFF"/i);
    expect(svg.width).toBeGreaterThan(100);
    const png = await renderWithEngine("dbml", dbml(SMALL), { format: "png" });
    expect(png.png?.subarray(1, 4).toString()).toBe("PNG");
    const { description } = drawDbml(SMALL);
    expect(description).toMatch(/PII/);
    expect(png.png?.toString("utf8")).toContain(description);
    const pdf = await renderWithEngine("dbml", dbml(HR), { format: "pdf" });
    expect(pdf.pdf?.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.notes.join("\n")).not.toMatch(/page image/);
    const clear = await renderWithEngine("dbml", dbml(SMALL), { format: "svg", background: false });
    expect(clear.svg).not.toMatch(/<svg[^>]*><rect /);
  });

  it("points native users at it and refuses JSON-model features", async () => {
    await expect(renderWithEngine("native", dbml(SMALL))).rejects.toThrow("the native engine does not draw DBML; use --engine dbml");
    await expect(renderWithEngine("dbml", dbml(SMALL), { forAudit: true })).rejects.toThrow(EngineFeatureError);
    await expect(renderWithEngine("dbml", dbml(SMALL), { forAudit: true })).rejects.toThrow(/use --engine native/);
    await expect(renderWithEngine("dbml", dbml(SMALL), { format: "drawio" })).rejects.toThrow(EngineInputError);
    await expect(renderWithEngine("dbml", { kind: "mermaid", text: "flowchart LR\n  A --> B" })).rejects.toThrow(
      /does not draw Mermaid/,
    );
  });
});
