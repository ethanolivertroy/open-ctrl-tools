import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkAudit } from "./audit.js";
import { checkLayout } from "./check.js";
import { type EraserSyntax, importEraserCode } from "./eraser.js";
import { layoutDiagram } from "./layout.js";
import type { GroupElement, RelationshipElement } from "./schema.js";

const examplesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "eraser");
const read = (name: string): string => readFileSync(join(examplesDir, name), "utf8");

/** Fixtures are named `<name>.<syntax>.txt`. */
const fixtures = readdirSync(examplesDir)
  .filter((name) => name.endsWith(".txt"))
  .map((name) => ({ name, syntax: name.split(".").at(-2) as EraserSyntax }));

describe("Eraser DSL examples", () => {
  it("covers each new syntax", () => {
    expect(fixtures.map((fixture) => fixture.syntax).sort()).toEqual(["bpmn", "erd", "sequence"]);
  });

  const expectedWarnings: Record<string, string[]> = {};

  for (const { name, syntax } of fixtures) {
    it(`${name} imports and passes the layout checker`, async () => {
      const diagram = importEraserCode(read(name), syntax);
      const layout = await layoutDiagram(diagram);
      const issues = checkLayout(diagram, layout);
      expect(issues.map((issue) => issue.code)).toEqual(expectedWarnings[name] ?? []);
      expect(issues.every((issue) => issue.level === "warning")).toBe(true);
      expect(checkAudit(diagram).filter((issue) => issue.code === "dashed-without-role")).toEqual([]);
    });
  }

  it("numbers the device flow hierarchically inside its polling loop", () => {
    const diagram = importEraserCode(read("device-flow.sequence.txt"), "sequence");
    const labels = diagram.elements
      .filter((element): element is RelationshipElement => element.tag === "Relationship")
      .flatMap((message) => (message.label ? [message.label.split(" ")[0]] : []));
    expect(labels).toEqual([
      ...Array.from({ length: 15 }, (_, index) => `${index + 1}.`),
      "16.1.",
      "16.2.1.",
      "16.3.1.",
      "16.3.2.",
      "16.4.1.",
      "17.",
    ]);
    const titles = diagram.elements
      .filter((element): element is GroupElement => element.tag === "Group")
      .map((group) => (typeof group.title === "object" ? group.title.text : group.title));
    expect(titles).toEqual([
      "16. loop: poll every interval seconds until approved or expired",
      "16.2. alt: user has not yet approved",
    ]);
  });
});
