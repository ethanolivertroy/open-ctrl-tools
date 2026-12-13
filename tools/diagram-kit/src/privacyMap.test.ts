import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { lineHeight, wrapText } from "./fonts.js";
import { renderDiagram } from "./index.js";
import { PrivacyMapError, importPrivacyMap } from "./privacyMap.js";
import { tempDir } from "./testFixtures.js";
import type { Diagram, RelationshipElement, ShapeElement, TextboxElement } from "./schema.js";

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../examples/fixtures/privacy-inventory.json",
);
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as unknown;

function textOf(diagram: Diagram, id: string): string {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Textbox") throw new Error(id);
  return element.text;
}

function shapeOf(diagram: Diagram, id: string): ShapeElement {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Shape") throw new Error(id);
  return element;
}

function edge(diagram: Diagram, id: string): RelationshipElement {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Relationship") throw new Error(id);
  return element;
}

function texts(diagram: Diagram): string[] {
  return diagram.elements.flatMap((element) => {
    if (element.tag === "Textbox") return [element.text];
    if (element.tag === "Shape") return element.texts?.map((spec) => spec.text) ?? [];
    if (element.tag === "Group" && element.title && typeof element.title === "object")
      return [element.title.text];
    return [];
  });
}

describe("importPrivacyMap", () => {
  it("draws where data lives, the Article 30 record, and who processes it", () => {
    const diagram = importPrivacyMap(fixture);
    expect(diagram.title).toBe("Privacy map: Northwind Ledger");
    expect(diagram.layout).toEqual({ mode: "fixed" });
    expect(diagram.audit).toMatchObject({ type: "data-flow", classification: "internal", status: "draft" });
    expect(textOf(diagram, "classification")).toBe("INTERNAL · DRAFT");
    expect(texts(diagram)).toEqual(
      expect.arrayContaining(["Where data lives", "Article 30 record", "Who processes it"]),
    );
    expect(texts(diagram).join("\n")).toContain("Legal basis: Contract · Legal obligation");
    expect(texts(diagram).join("\n")).toContain("Retention: 7 years after employment ends");
    expect(texts(diagram).join("\n")).toContain("Art. 30(2) processor record");
    expect(texts(diagram).join("\n")).toContain("On behalf of: Bright Mill Co");
    expect(texts(diagram).join("\n")).toContain("Health data · Art. 9");
    const chips = diagram.elements.filter(
      (element): element is TextboxElement => element.tag === "Textbox" && element.fontWeight === 700,
    );
    const chipText = chips.map((chip) => chip.text);
    expect(chipText).toEqual(
      expect.arrayContaining(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "CUSTOMER-SHAREABLE"]),
    );
    const harbor = diagram.elements.find((element) => element.id === "act-payroll-lives");
    expect(harbor).toMatchObject({
      tag: "Group",
      title: { text: "Harbor HRIS · Ireland" },
    });
    expect(harbor && harbor.tag === "Group" ? harbor.borderStyle : undefined).toBeUndefined();
    expect(texts(diagram).join("\n")).toContain("Beacon Logs · Germany");
    expect(texts(diagram).join("\n")).not.toContain("Beacon Logs · Germany · stored abroad");
    expect(texts(diagram).join("\n")).toContain("Ridge Archive · United States · stored abroad");
    expect(edge(diagram, "act-ledger-in").lineStyle).toBe("solid");
    expect(edge(diagram, "act-support-in")).toMatchObject({
      lineStyle: "dashed",
      role: "external",
      dataClass: "customer-content",
    });
    expect(edge(diagram, "act-payroll-out")).toMatchObject({
      lineStyle: "dashed",
      role: "external",
      dataClass: "credentials",
      protection: "TLS 1.2+",
    });
    expect(edge(diagram, "act-ledger-out").lineStyle).toBe("solid");
    expect(shapeOf(diagram, "act-payroll-recipient").texts?.[0]).toMatchObject({ text: "Paywell Inc" });
    expect(shapeOf(diagram, "act-ledger-recipient")).toMatchObject({
      texts: expect.arrayContaining([{ text: "No cross-border transfer", fontSize: 12, fontWeight: 400, color: "#1a1a1a", hAlign: "left" }]),
    });
    const host = diagram.elements.find((element) => element.id === "act-host-lives");
    expect(host).toMatchObject({ tag: "Group", borderStyle: "dashed", role: "external" });
    expect(diagram.source).toMatchObject({
      tool: "privacy-map",
      view: "map",
      notes: expect.arrayContaining([expect.stringContaining("Custom fields")]),
    });
  });

  it("draws a subprocessor view with sensitivity and the transfer safeguard", () => {
    const diagram = importPrivacyMap(fixture, { view: "subprocessors" });
    expect(diagram.title).toBe("Subprocessors: Northwind Ledger");
    expect(texts(diagram)).toEqual(
      expect.arrayContaining(["Records, sensitivity, and retention", "Subprocessor"]),
    );
    expect(shapeOf(diagram, "vnd-paywell-vendor")).toMatchObject({
      borderStyle: "dashed",
      role: "external",
    });
    expect(texts(diagram).join("\n")).toContain("Safeguard: Standard contractual clauses");
    expect(shapeOf(diagram, "vnd-liffey-vendor").borderStyle).toBeUndefined();
    expect(texts(diagram).join("\n")).toContain("Special category data: yes");
    expect(texts(diagram).join("\n")).toContain("Health data · Art. 9");
    expect(edge(diagram, "vnd-helpdesk-flow")).toMatchObject({
      lineStyle: "dashed",
      role: "external",
    });
    expect(edge(diagram, "vnd-helpdesk-flow").label).toContain("Adequacy");
    expect(edge(diagram, "vnd-liffey-flow").lineStyle).toBe("solid");
  });

  it("is deterministic and reads a list wrapped the way an API page is wrapped", () => {
    expect(importPrivacyMap(fixture)).toEqual(importPrivacyMap(fixture));
    const wrapped = {
      data: {
        organization: "Wrapped Co",
        establishment: "IRL",
        processingActivities: [
          {
            name: "Bill customers",
            lawfulBasis: "Contract",
            dataCategories: ["Contact"],
            vendors: ["vnd-wrapped"],
          },
        ],
        vendors: { results: [{ id: "vnd-wrapped", name: "Wrapped Host", location: "FRA" }] },
      },
    };
    const diagram = importPrivacyMap(wrapped);
    expect(texts(diagram).join("\n")).toContain("Wrapped Host");
    expect(edge(diagram, diagram.elements.find((item) => item.tag === "Relationship" && item.id.endsWith("-out"))!.id).lineStyle).toBe(
      "solid",
    );
  });

  it("refuses an export with nothing to draw, and a subprocessor view with no vendors", () => {
    expect(() => importPrivacyMap([])).toThrow(PrivacyMapError);
    expect(() => importPrivacyMap({})).toThrow(/no processing activities/);
    expect(() => importPrivacyMap({ vendors: [{ name: "Only Vendor", location: "USA" }] })).toThrow(
      /map view needs at least one/,
    );
    expect(() =>
      importPrivacyMap(
        { establishment: "Ireland", processingActivities: [{ name: "Keep records", dataCategories: ["Contact"] }] },
        { view: "subprocessors" },
      ),
    ).toThrow(/no vendors/);
  });

  it("keeps the same category when it lives in two systems", () => {
    const diagram = importPrivacyMap({
      organization: "Two Stores",
      establishment: "Ireland",
      systems: [
        { id: "sys-harbor", name: "Harbor HRIS", location: "IRL" },
        { id: "sys-ridge", name: "Ridge Archive", location: "USA" },
      ],
      processingActivities: [
        {
          name: "Keep contact",
          dataCategories: [
            { name: "Contact", system: "Harbor HRIS" },
            { name: "Contact", system: "Ridge Archive" },
          ],
          systems: ["sys-harbor", "sys-ridge"],
        },
      ],
    });
    const joined = texts(diagram).join("\n");
    expect(joined).toContain("Harbor HRIS · Ireland");
    expect(joined).toContain("Ridge Archive · United States · stored abroad");
    const contact = joined.split("\n").filter((line) => line.startsWith("Contact"));
    expect(contact.length).toBeGreaterThanOrEqual(2);
    expect(edge(diagram, diagram.elements.find((item) => item.tag === "Relationship" && item.id.endsWith("-in"))!.id)).toMatchObject({
      lineStyle: "dashed",
      role: "external",
    });
  });

  it("marks a store transfer from dataLocations even when the named system stays home", () => {
    const diagram = importPrivacyMap({
      organization: "Split Store",
      establishment: "Ireland",
      systems: [{ id: "sys-harbor", name: "Harbor HRIS", location: "Ireland" }],
      processingActivities: [
        {
          id: "act-split",
          name: "Keep contact",
          dataCategories: [{ name: "Contact", system: "Harbor HRIS" }],
          systems: ["sys-harbor"],
          dataLocations: ["Ireland", "United States"],
          storageTransferMechanism: "Standard contractual clauses",
        },
      ],
    });
    const joined = texts(diagram).join("\n");
    expect(joined).toContain("Harbor HRIS · Ireland");
    expect(joined).toContain("Records · United States · stored abroad");
    expect(edge(diagram, "act-split-in")).toMatchObject({ lineStyle: "dashed", role: "external" });
    expect(edge(diagram, "act-split-in").label).toContain("SCCs");
  });

  it("uses every data location when no system is named, and does not treat the EEA as a transfer", () => {
    const abroad = importPrivacyMap({
      organization: "Many Places",
      establishment: "Ireland",
      processingActivities: [
        {
          id: "act-many",
          name: "Keep contact",
          dataCategories: ["Contact"],
          dataLocations: ["Ireland", "United States"],
          storageTransferMechanism: "Standard contractual clauses",
        },
      ],
    });
    const abroadText = texts(abroad).join("\n");
    expect(abroadText).toContain("Records · Ireland");
    expect(abroadText).toContain("Records · United States · stored abroad");
    expect(edge(abroad, "act-many-in").lineStyle).toBe("dashed");

    const inside = importPrivacyMap({
      organization: "Inside EEA",
      establishment: "Ireland",
      processingActivities: [
        {
          id: "act-eea",
          name: "Keep contact",
          dataCategories: ["Contact"],
          dataLocations: ["IRL", "DEU"],
        },
      ],
    });
    expect(texts(inside).join("\n")).toContain("Records · Germany");
    expect(texts(inside).join("\n")).not.toContain("stored abroad");
    expect(edge(inside, "act-eea-in").lineStyle).toBe("solid");
  });

  it("reads a Vanta page whose rows sit under results.data", () => {
    const diagram = importPrivacyMap({
      organization: "Paged Co",
      establishment: "Ireland",
      controllerProcessingActivities: {
        results: {
          data: [
            {
              id: "act-bill",
              name: "Bill customers",
              dataCategories: ["Contact"],
              vendors: ["vnd-host"],
            },
          ],
        },
      },
      dataProcessingVendors: {
        results: { data: [{ id: "vnd-host", name: "Paged Host", location: "FRA" }] },
      },
    });
    expect(texts(diagram).join("\n")).toContain("Paged Host");
    expect(edge(diagram, "act-bill-out").lineStyle).toBe("solid");
  });

  it("uses a later system name and keeps its categories on that store", () => {
    const diagram = importPrivacyMap({
      organization: "Named Later",
      establishment: "Ireland",
      processingActivities: [
        {
          name: "Keep copies",
          systems: ["sys-ridge", { id: "sys-ridge", name: "Ridge Archive", location: "USA" }],
          vendors: ["vnd-host", { id: "vnd-host", name: "Host Co", location: "USA" }],
          dataCategories: [{ name: "Contact", system: "Ridge Archive" }],
        },
      ],
    });
    const joined = texts(diagram).join("\n");
    const lives = diagram.elements.find((item) => item.tag === "Group" && item.id.endsWith("-lives"));
    if (!lives || lives.tag !== "Group" || !lives.title || typeof lives.title !== "object") {
      throw new Error("missing store group");
    }
    expect(lives.title.text).toBe("Ridge Archive · United States · stored abroad");
    expect(lives.borderStyle).toBe("dashed");
    expect(joined).not.toContain("Where it lives");
    expect(joined).not.toContain("sys-ridge");
    expect(joined).not.toContain("No categories assigned");
    expect(joined).not.toContain("Recipients");
    expect(joined.split("Host Co").length - 1).toBe(1);
  });

  it("draws a confidential chip when a category is both internal and special", () => {
    const diagram = importPrivacyMap({
      organization: "Notes Co",
      establishment: "Ireland",
      processingActivities: [
        {
          name: "Keep notes",
          dataCategories: [{ name: "Staff notes", sensitivity: "internal", specialCategory: true }],
        },
      ],
    });
    const chips = diagram.elements.flatMap((element) =>
      element.tag === "Textbox" && element.fontWeight === 700 ? [element.text] : [],
    );
    expect(chips.filter((chip) => chip === "INTERNAL")).toEqual(["INTERNAL"]);
    expect(chips.filter((chip) => chip === "CONFIDENTIAL").length).toBeGreaterThan(1);
    expect(texts(diagram).join("\n")).toContain("Staff notes · Art. 9");
  });

  it("keeps a controller name when the object also has a country code", () => {
    const diagram = importPrivacyMap({
      organization: "Host Co",
      establishment: "Ireland",
      processingActivities: [],
      processorCategoriesOfProcessing: [
        {
          id: "act-host",
          name: "Host content",
          controllers: [{ name: "Bright Mill Co", countryCode: "USA", country: "United States" }],
          dataLocations: [{ name: "us-east-1", countryCode: "USA" }],
          storageTransferMechanism: "Standard contractual clauses",
          dataCategories: ["Contact"],
        },
      ],
    });
    const joined = texts(diagram).join("\n");
    expect(joined).toContain("On behalf of: Bright Mill Co");
    expect(joined).not.toContain("On behalf of: USA");
    expect(joined).toContain("Records · United States · stored abroad");
  });

  it("reads a country code on a dataLocations object", () => {
    const diagram = importPrivacyMap({
      organization: "Coded",
      establishment: "Ireland",
      systems: [{ id: "sys-home", name: "Home Ledger", location: "Ireland" }],
      processingActivities: [
        {
          id: "act-code",
          name: "Keep contact",
          dataCategories: [{ name: "Contact", system: "Home Ledger" }],
          systems: ["sys-home"],
          dataLocations: [{ countryCode: "USA" }],
          storageTransferMechanism: "Standard contractual clauses",
        },
      ],
    });
    expect(texts(diagram).join("\n")).toContain("Records · United States · stored abroad");
    expect(edge(diagram, "act-code-in")).toMatchObject({ lineStyle: "dashed", role: "external" });
  });

  it("keeps a stricter category row and marks special data on both views", () => {
    const input = {
      organization: "Notes Co",
      establishment: "Ireland",
      vendors: [{ id: "vnd-notes", name: "Notes Host", location: "IRL" }],
      processingActivities: [
        {
          name: "Keep notes",
          vendors: ["vnd-notes"],
          dataCategories: [
            { name: "Staff notes", sensitivity: "internal" },
            { name: "Staff notes", specialCategory: true },
          ],
        },
      ],
    };
    expect(texts(importPrivacyMap(input)).join("\n")).toContain("Special category data: yes");
    const sub = importPrivacyMap(input, { view: "subprocessors" });
    const subText = texts(sub).join("\n");
    expect(subText).toContain("Staff notes · Art. 9");
    expect(subText).toContain("Special category data: yes");
    expect(texts(sub)).toContain("CONFIDENTIAL");
    expect(texts(sub)).toContain("INTERNAL");
  });

  it("gives a wrapped store heading its full height", async () => {
    const longName = "Northwind Customer Communications Archive for Dublin and Cork";
    const diagram = importPrivacyMap({
      organization: "Long Names",
      establishment: "Ireland",
      systems: [
        { id: "sys-long", name: longName, location: "Ireland" },
        { id: "sys-short", name: "Ridge Archive", location: "USA" },
      ],
      processingActivities: [
        {
          name: "Keep copies",
          dataCategories: [
            { name: "Contact", system: longName },
            { name: "Contact", system: "Ridge Archive" },
          ],
          systems: ["sys-long", "sys-short"],
        },
      ],
    });
    const rendered = await renderDiagram(diagram);
    expect(rendered.issues).toEqual([]);
    const headings = diagram.elements.filter(
      (element): element is TextboxElement => element.tag === "Textbox" && element.id.includes("-store-"),
    );
    expect(headings).toHaveLength(2);
    const title = `${longName} · Ireland`;
    const lines = wrapText(title, 12, 700, 372);
    expect(lines.length).toBeGreaterThan(1);
    const chip = diagram.elements.find((element) => element.id.endsWith("-lives-1-chip-1"));
    expect(chip?.tag).toBe("Textbox");
    const heading = headings[0];
    if (chip?.tag !== "Textbox" || heading?.y === undefined || chip.y === undefined) {
      throw new Error("store heading or chip is missing a position");
    }
    expect(chip.y - heading.y).toBeCloseTo(lines.length * lineHeight(12) + 6, 5);
  });

  it("uses a controller's establishment and ignores the contract venue", () => {
    const diagram = importPrivacyMap({
      organization: "Venue Co",
      controllers: [{ name: "Venue Co Ltd", contractLocation: "USA", establishment: "Ireland" }],
      processingActivities: [
        {
          id: "act-venue",
          name: "Keep records",
          dataCategories: ["Contact"],
          dataLocations: ["Ireland", "United States"],
          vendors: [{ name: "Far Host", location: "USA" }],
        },
      ],
    });
    const joined = texts(diagram).join("\n");
    expect(joined).toContain("establishment Ireland");
    expect(joined).toContain("Records · Ireland");
    expect(joined).not.toContain("Records · Ireland · stored abroad");
    expect(joined).toContain("Records · United States · stored abroad");
    expect(edge(diagram, "act-venue-out")).toMatchObject({ lineStyle: "dashed", role: "external" });

    const venueOnly = importPrivacyMap({
      organization: "Contract Only",
      controllers: [{ name: "Contract Only Ltd", contractLocation: "USA" }],
      processingActivities: [
        { name: "Keep records", dataCategories: ["Contact"], vendors: [{ name: "Far Host", location: "USA" }] },
      ],
    });
    expect(
      venueOnly.elements
        .filter((element) => element.tag === "Relationship")
        .every((element) => element.lineStyle !== "dashed"),
    ).toBe(true);
    expect(venueOnly.source).toMatchObject({
      notes: expect.arrayContaining([expect.stringContaining("No establishment")]),
    });
  });

  it("does not mark a transfer when the establishment is missing", () => {
    const diagram = importPrivacyMap({
      organization: "No Home",
      processingActivities: [
        { name: "Keep records", dataCategories: ["Contact"], vendors: [{ name: "Far Host", location: "USA" }] },
      ],
    });
    expect(diagram.elements.filter((element) => element.tag === "Relationship").every((element) => element.lineStyle !== "dashed")).toBe(
      true,
    );
    expect(diagram.source).toMatchObject({
      notes: expect.arrayContaining([expect.stringContaining("No establishment")]),
    });
  });

  it("renders both views with no layout or contrast warnings", async () => {
    for (const view of ["map", "subprocessors"] as const) {
      const diagram = importPrivacyMap(fixture, { view });
      const rendered = await renderDiagram(diagram);
      expect(rendered.issues, view).toEqual([]);
    }
  });

  it(
    "imports the fixture from the command line",
    { timeout: 30_000 },
    () => {
      const dir = tempDir("privacy-map");
      const bin = join(dirname(fileURLToPath(import.meta.url)), "../bin/diagram-kit");
      const out = join(dir, "privacy-map.json");
      execFileSync(bin, ["import-privacy-map", fixturePath, "--view", "map", "-o", out, "--render", "--strict"], {
        stdio: "pipe",
      });
      const written = JSON.parse(readFileSync(out, "utf8")) as { title: string };
      expect(written.title).toBe("Privacy map: Northwind Ledger");
    },
  );
});
