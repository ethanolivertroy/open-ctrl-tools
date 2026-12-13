import { describe, expect, it } from "vitest";

import { checkAudit, DATA_CLASS_COLORS } from "./audit.js";
import { checkLayout } from "./check.js";
import { layoutDiagram } from "./layout.js";
import { type RelationshipElement, parseDiagram } from "./schema.js";
import { STARTER_DIAGRAM } from "./starter.js";

/** Flow colors by data class in the default house style. */
const HOUSE_FLOW_COLORS = ["#d79b00", "#9673a6", "#b85450", "#2f6fad", "#777777"];

describe("STARTER_DIAGRAM", () => {
  const { elements } = STARTER_DIAGRAM;

  it("lays out with no issues", async () => {
    const diagram = parseDiagram(STARTER_DIAGRAM);
    expect(checkLayout(diagram, await layoutDiagram(diagram))).toEqual([]);
  });

  it("passes the audit checks as an internal draft", () => {
    expect(STARTER_DIAGRAM.audit).toMatchObject({ classification: "internal", status: "draft" });
    expect(checkAudit(parseDiagram(STARTER_DIAGRAM))).toEqual([]);
  });

  it("opens with an internal draft classification banner", () => {
    expect(elements[0]).toMatchObject({
      tag: "Textbox",
      text: "INTERNAL · DRAFT",
      color: "#5c4400",
      bgColor: "#fff2cc",
    });
  });

  it("dashes only its trust boundary and dots nothing, and says so with a role", () => {
    const isBroken = (style: unknown) => style === "dashed" || style === "dotted";
    const broken = elements.filter(
      (element) =>
        ("borderStyle" in element && isBroken(element.borderStyle)) ||
        ("lineStyle" in element && isBroken(element.lineStyle)),
    );
    expect(broken).toEqual([
      expect.objectContaining({
        tag: "Group",
        role: "trust-boundary",
        color: "#b85450",
        title: expect.stringMatching(/^Trust boundary: /),
      }),
    ]);
  });

  it("numbers its flows from 1 and colors each by data class", () => {
    const flows = elements.filter(
      (element): element is RelationshipElement => element.tag === "Relationship",
    );
    expect(flows.length).toBeGreaterThan(0);
    flows.forEach((flow, index) => {
      expect(flow.label).toMatch(new RegExp(`^${index + 1}\\. .+ \\(.+\\)$`));
      expect(HOUSE_FLOW_COLORS).toContain(flow.color);
      expect(flow.color).toBe(DATA_CLASS_COLORS[flow.dataClass!]);
    });
  });
});
