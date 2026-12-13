import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { contrastRatio } from "./contrast.js";
import { layoutDiagram } from "./layout.js";
import { renderDiagram } from "./index.js";
import {
  RiskHeatmapError,
  parseRiskRegister,
  riskHeatmap,
  type HeatmapRisk,
} from "./riskHeatmap.js";
import type { RelationshipElement, ShapeElement, TextboxElement } from "./schema.js";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "risk");
const read = (name: string): unknown => JSON.parse(readFileSync(join(examples, name), "utf8")) as unknown;

function texts(diagram: ReturnType<typeof riskHeatmap>): string[] {
  return diagram.elements.flatMap((element) => {
    if (element.tag === "Textbox") return [element.text];
    if (element.tag === "Shape") return element.texts?.map((spec) => spec.text) ?? (element.text ? [element.text] : []);
    return [];
  });
}

function numbered(risks: HeatmapRisk[]): HeatmapRisk[] {
  return risks.filter((risk) => risk.number !== null);
}

describe("risk heatmap", () => {
  it("reads a Vanta list response and skips archived scenarios", () => {
    const register = parseRiskRegister(read("northwind-register.json"));
    expect(register.scale).toBe(5);
    expect(register.folded).toBe(false);
    expect(register.omittedArchived).toBe(1);
    expect(register.risks.map((risk) => risk.id)).not.toContain("retired-fax");
    expect(numbered(register.risks).map((risk) => risk.displayId)).toEqual([
      "region-outage",
      "plaintext-backups",
      "shared-admin",
      "laptop-loss",
      "unpatched-vpn",
      "log-gap",
      "insider-export",
      "stale-keys",
      "public-bucket",
      "new-finding",
      "guest-printer",
    ]);
    const shared = register.risks.find((risk) => risk.id === "shared-admin");
    expect(shared?.controls).toEqual(["A.5.15", "A.8.2"]);
    expect(register.risks.find((risk) => risk.id === "shadow-it")?.number).toBeNull();
  });

  it("accepts the MCP field names and a controls map", () => {
    const register = parseRiskRegister({
      riskScenarios: [
        {
          id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
          customId: "R-12",
          description: "A vendor keeps production data after the contract ends",
          treatmentType: "MITIGATE",
          treatmentStatus: "INCOMPLETE",
          owner: { displayName: "Ada North", email: "ada@northwind.example" },
          likelihood: 4,
          impact: 4,
          residual: { likelihood: 2, impact: 2 },
          linkedControls: [
            { id: "ctrl-existing", shorthand: "A.5.19", controlType: "EXISTING" },
            { id: "ctrl-plan", shorthand: "A.5.20", controlType: "TREATMENT_PLAN" },
          ],
        },
      ],
    });
    expect(register.risks).toMatchObject([
      {
        id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        displayId: "R-12",
        owner: "Ada North",
        treatment: "Mitigate",
        controls: ["A.5.20", "A.5.19"],
        inherent: { likelihood: 4, impact: 4 },
        residual: { likelihood: 2, impact: 2 },
      },
    ]);
  });

  it("folds a 5-point register onto a 3x3 and keeps the original scores in the legend", () => {
    const register = parseRiskRegister(read("northwind-register.json"), { scale: 3 });
    expect(register.scale).toBe(3);
    expect(register.folded).toBe(true);
    const region = register.risks.find((risk) => risk.id === "region-outage");
    expect(region?.inherent).toEqual({ likelihood: 5, impact: 5 });
    const diagram = riskHeatmap(read("northwind-register.json"), { scale: 3 });
    const legend = diagram.elements.find(
      (element): element is TextboxElement => element.tag === "Textbox" && element.id === "legend-1-movement",
    );
    expect(legend?.text).toBe("5 x 5 to 2 x 3");
    expect(texts(diagram).join("\n")).toContain("Scores of 4 and 5 are drawn in the high column");
    expect(diagram.elements.some((element) => element.id === "cell-4-4")).toBe(false);
    expect(diagram.elements.some((element) => element.id === "cell-3-3")).toBe(true);
  });

  it("places a native 3-point register on a 3x3 without folding", () => {
    const register = parseRiskRegister(read("harbor-register.json"));
    expect(register.scale).toBe(3);
    expect(register.folded).toBe(false);
    expect(register.title).toBe("Harbor risk heatmap");
    expect(register.risks.find((risk) => risk.id === "pier-fire")?.inherent).toEqual({
      likelihood: 2,
      impact: 3,
    });
  });

  it("rejects a score outside 1 to 5 and a half-scored pair", () => {
    expect(() => parseRiskRegister([{ riskId: "r", description: "R", likelihood: 6, impact: 1 }])).toThrow(
      RiskHeatmapError,
    );
    expect(() =>
      parseRiskRegister([{ riskId: "r", description: "R", likelihood: 2, impact: null }]),
    ).toThrow(/both be set/);
    expect(() => parseRiskRegister({ elements: [] })).toThrow(/diagram-kit file/);
  });

  it("numbers shared cells and draws movement only when the cell changes", () => {
    const diagram = riskHeatmap(read("northwind-register.json"));
    const shapes = diagram.elements.filter((element): element is ShapeElement => element.tag === "Shape");
    const cell22 = shapes.filter((shape) => shape.containerId === "cell-2-2");
    expect(cell22.length).toBeGreaterThanOrEqual(4);
    expect(cell22.every((shape) => /^\d{1,2}$/.test(shape.texts?.[0]?.text ?? ""))).toBe(true);
    expect(texts(diagram).some((text) => text.includes("Backups stored without encryption"))).toBe(true);
    expect(shapes.some((shape) => shape.texts?.[0]?.text?.includes("Backups"))).toBe(false);

    const moves = diagram.elements.filter(
      (element): element is RelationshipElement => element.tag === "Relationship",
    );
    expect(moves.map((move) => move.id).sort()).toEqual(
      [
        "region-outage",
        "plaintext-backups",
        "shared-admin",
        "unpatched-vpn",
        "log-gap",
        "insider-export",
        "stale-keys",
        "public-bucket",
      ]
        .map((id) => `move-${id}`)
        .sort(),
    );
    expect(diagram.elements.some((element) => element.id === "laptop-loss-score")).toBe(true);
    expect(diagram.elements.some((element) => element.id === "move-laptop-loss")).toBe(false);
    const open = shapes.find((shape) => shape.id === "new-finding-inherent");
    const filled = shapes.find((shape) => shape.id === "plaintext-backups-residual");
    expect(open?.bgColor).toBe("#FFFFFF");
    expect(filled?.bgColor).toBe("#1A2332");
  });

  it("names every cell with a severity word and a heavier border for a higher band", () => {
    const diagram = riskHeatmap(read("northwind-register.json"));
    const labels = diagram.elements.filter(
      (element): element is TextboxElement =>
        element.tag === "Textbox" && element.id.startsWith("cell-label-"),
    );
    expect(labels).toHaveLength(25);
    expect(new Set(labels.map((label) => label.text.split(" ")[0]))).toEqual(
      new Set(["Low", "Medium", "High", "Critical"]),
    );
    const borders = new Map(
      diagram.elements.flatMap((element) =>
        element.tag === "Group" && element.id.startsWith("cell-")
          ? [[element.id, element.borderWidth] as const]
          : [],
      ),
    );
    expect(borders.get("cell-1-1")).toBeLessThan(borders.get("cell-3-3")!);
    expect(borders.get("cell-3-3")).toBeLessThan(borders.get("cell-4-4")!);
    expect(borders.get("cell-4-4")).toBeLessThan(borders.get("cell-5-5")!);
  });

  it("renders the fixture with no layout issues", async () => {
    for (const name of ["northwind-register.json", "harbor-register.json"]) {
      const diagram = riskHeatmap(read(name));
      const layout = await layoutDiagram(diagram);
      expect(checkLayout(diagram, layout).map((issue) => `${issue.code}: ${issue.message}`)).toEqual([]);
    }
  });

  it("renders the same diagram twice", () => {
    const first = riskHeatmap(read("northwind-register.json"));
    const second = riskHeatmap(read("northwind-register.json"));
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("keeps severity text above the contrast minimum on its own fill", () => {
    const diagram = riskHeatmap(read("northwind-register.json"));
    const checks: [string, string][] = [
      ["#0E5C32", "#E5F6EB"],
      ["#6A4B00", "#FFF3C4"],
      ["#8A3400", "#FDE3CC"],
      ["#7A1515", "#F8D0D0"],
      ["#1A2332", "#FFFFFF"],
      ["#FFFFFF", "#1A2332"],
    ];
    for (const [ink, paper] of checks) expect(contrastRatio(ink, paper)).toBeGreaterThanOrEqual(4.5);
    const critical = diagram.elements.find(
      (element): element is TextboxElement => element.tag === "Textbox" && element.id === "cell-label-5-5",
    );
    expect(critical?.text).toBe("Critical 25");
    expect(critical?.color?.toUpperCase()).toBe("#7A1515");
  });

  it("renders a PNG of the fixture", async () => {
    const result = await renderDiagram(riskHeatmap(read("northwind-register.json")), { format: "png" });
    expect(result.issues).toEqual([]);
    expect(result.png?.length).toBeGreaterThan(1000);
    expect(result.svg).toContain("Critical 25");
    expect(result.svg).toContain("Likelihood");
    expect(result.layout.bounds.width).toBeLessThanOrEqual(1600);
    expect(result.layout.bounds.height).toBeLessThanOrEqual(1350);
  });

  it("sizes legend columns to fit risk IDs without truncation and respects the width budget", async () => {
    for (const scale of [5, 3] as const) {
      const diagram = riskHeatmap(read("northwind-register.json"), { scale });
      const idCells = diagram.elements.filter(
        (element): element is TextboxElement =>
          element.tag === "Textbox" && /^legend-\d+-id$/.test(element.id),
      );
      expect(idCells).toHaveLength(11);
      expect(idCells.filter((cell) => cell.text.endsWith("..."))).toEqual([]);
      expect(idCells.map((cell) => cell.text)).toContain("plaintext-backups");
      expect(idCells.map((cell) => cell.text)).toContain("region-outage");
      const layout = await layoutDiagram(diagram);
      expect(checkLayout(diagram, layout)).toEqual([]);
      expect(layout.bounds.width).toBeLessThanOrEqual(1600);
    }

    // Even when every column carries very long text, the legend stays within the budget and passes layout checks.
    const wide = riskHeatmap([
      {
        riskId: "very-long-risk-identifier-that-would-otherwise-blow-out-the-table",
        description:
          "A very long risk description spanning many words about multi-region failover, backup verification, and customer recovery commitments",
        likelihood: 4,
        impact: 5,
        residualLikelihood: 2,
        residualImpact: 3,
        treatment: "Mitigate",
        owner: "principal-security-architecture@northwind-enterprise.example",
        controls: [
          { controlId: "A.5.29" },
          { controlId: "A.5.30" },
          { controlId: "A.8.24" },
          { controlId: "A.8.15" },
          { controlId: "A.8.8" },
        ],
      },
    ]);
    const wideLayout = await layoutDiagram(wide);
    expect(checkLayout(wide, wideLayout)).toEqual([]);
    expect(wideLayout.bounds.width).toBeLessThanOrEqual(1600);
  });
});
