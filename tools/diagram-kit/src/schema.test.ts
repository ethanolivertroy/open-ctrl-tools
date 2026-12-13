import { describe, expect, it } from "vitest";

import { DiagramParseError, diagramJsonSchema, parseDiagram } from "./schema.js";
import { fixedDiagram } from "./testFixtures.js";

describe("parseDiagram", () => {
  it("accepts a valid document", () => {
    const diagram = parseDiagram(fixedDiagram());
    expect(diagram.elements).toHaveLength(6);
  });

  it("keeps unknown keys so Eraser exports load unchanged", () => {
    const diagram = parseDiagram({
      elements: [{ tag: "Icon", id: "a", icon: "lock", x: 0, y: 0, zIndex: 3, width: 48 }],
    });
    expect((diagram.elements[0] as Record<string, unknown>).zIndex).toBe(3);
  });

  it("reports every problem with its path", () => {
    try {
      parseDiagram({
        elements: [
          { tag: "Blob", id: "x" },
          { tag: "Relationship", id: "r", from: "a" },
        ],
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DiagramParseError);
      const issues = (error as DiagramParseError).issues;
      expect(issues.some((issue) => issue.startsWith("elements.0.tag"))).toBe(true);
      expect(issues.some((issue) => issue.startsWith("elements.1.to"))).toBe(true);
    }
  });

  it("produces a JSON Schema for editors and agents", () => {
    const schema = diagramJsonSchema() as { type?: string; properties?: Record<string, unknown> };
    expect(schema.type).toBe("object");
    expect(schema.properties).toHaveProperty("elements");
  });
});
