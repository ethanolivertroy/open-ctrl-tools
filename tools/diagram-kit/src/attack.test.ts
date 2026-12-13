import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ATTACK_COPYRIGHT,
  ATTACK_LAYER_FORMAT,
  ATTACK_LICENSE,
  AttackDataError,
  attackHeatmap,
  attackUrl,
  bundledAttackMatrix,
  coverageFromDetections,
  exportAttackLayer,
  loadDetections,
  parseAttackMatrix,
  parseDetections,
  techniqueMatchesPlatform,
} from "./attack.js";
import { checkLayout } from "./check.js";
import { contrastRatio } from "./contrast.js";
import { missingGlyphs } from "./fonts.js";
import { layoutDiagram } from "./layout.js";
import { parseDiagram } from "./schema.js";
import { renderDiagram } from "./index.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const detections = loadDetections(join(packageDir, "examples", "attack-detections.json"));

function levelOf(diagram: ReturnType<typeof attackHeatmap>["diagram"], techniqueId: string): string[] {
  return diagram.elements
    .filter((element) => element.tag === "Shape" && element.id.startsWith("cell-") && element.id.endsWith(techniqueId.replaceAll(".", "-")))
    .map((element) => ("coverage" in element && typeof element.coverage === "string" ? element.coverage : ""));
}

describe("ATT&CK matrix fixture", () => {
  const matrix = bundledAttackMatrix();

  it("ships a small Enterprise subset with MITRE's copyright and license", () => {
    expect(matrix.domain).toBe("enterprise-attack");
    expect(matrix.tactics.map((tactic) => tactic.id)).toHaveLength(14);
    expect(matrix.techniques.length).toBeGreaterThan(20);
    expect(matrix.techniques.length).toBeLessThan(80);
    expect(matrix.techniques.find((technique) => technique.id === "T1059")?.tactics).toEqual(["TA0002"]);
    expect(matrix.techniques.find((technique) => technique.id === "T1003")?.tactics).toEqual(["TA0006"]);
    expect(matrix.techniques.find((technique) => technique.id === "T1003.001")?.tactics).toEqual(["TA0006"]);
    expect(matrix.copyright).toBe(ATTACK_COPYRIGHT);
    expect(matrix.license).toBe(ATTACK_LICENSE);
    expect(matrix.copyright).toContain("The MITRE Corporation");
    expect(missingGlyphs(`${matrix.copyright} ${matrix.license}`)).toEqual([]);
  });

  it("loads a STIX bundle from a file-shaped object and skips revoked techniques", () => {
    const matrixFromStix = parseAttackMatrix({
      type: "bundle",
      objects: [
        {
          type: "attack-pattern",
          name: "Phishing",
          x_mitre_platforms: ["Windows", "Linux"],
          kill_chain_phases: [{ kill_chain_name: "mitre-attack", phase_name: "initial-access" }],
          external_references: [{ source_name: "mitre-attack", external_id: "T1566" }],
        },
        {
          type: "attack-pattern",
          name: "Revoked Technique",
          revoked: true,
          x_mitre_platforms: ["Windows"],
          kill_chain_phases: [{ kill_chain_name: "mitre-attack", phase_name: "execution" }],
          external_references: [{ source_name: "mitre-attack", external_id: "T1059" }],
        },
      ],
    });
    expect(matrixFromStix.techniques.map((technique) => technique.id)).toEqual(["T1566"]);
    expect(matrixFromStix.tactics.map((tactic) => tactic.id)).toEqual(["TA0001"]);
    expect(matrixFromStix.copyright).toContain("The MITRE Corporation");
    expect(matrixFromStix.attackVersion).toBe("stix");
  });

  it("reads the ATT&CK release from the STIX collection, not the spec version", () => {
    const matrixFromStix = parseAttackMatrix({
      type: "bundle",
      objects: [
        {
          type: "x-mitre-collection",
          name: "Enterprise ATT&CK",
          x_mitre_version: "16.1",
          x_mitre_attack_spec_version: "3.2.0",
        },
        {
          type: "attack-pattern",
          name: "Phishing",
          x_mitre_version: "1.2",
          x_mitre_attack_spec_version: "3.2.0",
          x_mitre_platforms: ["Windows"],
          kill_chain_phases: [{ kill_chain_name: "mitre-attack", phase_name: "initial-access" }],
          external_references: [{ source_name: "mitre-attack", external_id: "T1566" }],
        },
      ],
    });
    expect(matrixFromStix.attackVersion).toBe("16.1");
    const layer = exportAttackLayer({ matrix: matrixFromStix });
    expect(layer.versions.attack).toBe("16.1");
  });

  it("rejects a file that is neither a matrix nor a STIX bundle", () => {
    expect(() => parseAttackMatrix({ techniques: [] })).toThrow(AttackDataError);
  });
});

describe("platform filter", () => {
  const matrix = bundledAttackMatrix();
  const lsass = matrix.techniques.find((technique) => technique.id === "T1003.001");
  const shadow = matrix.techniques.find((technique) => technique.id === "T1003.008");
  const cloud = matrix.techniques.find((technique) => technique.id === "T1078.004");

  it("matches Windows-only, Linux-only, and legacy cloud names", () => {
    expect(lsass && techniqueMatchesPlatform(lsass, ["Windows"])).toBe(true);
    expect(lsass && techniqueMatchesPlatform(lsass, ["Linux"])).toBe(false);
    expect(shadow && techniqueMatchesPlatform(shadow, ["linux"])).toBe(true);
    expect(cloud && techniqueMatchesPlatform(cloud, ["AWS"])).toBe(true);
    expect(cloud && techniqueMatchesPlatform(cloud, ["GCP"])).toBe(true);
    expect(cloud && techniqueMatchesPlatform(cloud, ["Azure"])).toBe(true);
    expect(cloud && techniqueMatchesPlatform(cloud, ["Windows"])).toBe(false);
    expect(cloud && techniqueMatchesPlatform(cloud, ["Azure AD"])).toBe(false);
    expect(cloud && techniqueMatchesPlatform(cloud, ["Azure"])).toBe(true);
    expect(
      cloud && techniqueMatchesPlatform({ ...cloud, platforms: ["Azure AD"] }, ["Azure"]),
    ).toBe(false);
    expect(
      cloud && techniqueMatchesPlatform({ ...cloud, platforms: ["Azure AD"] }, ["Azure AD"]),
    ).toBe(true);
    const gcpNamed = { ...cloud!, platforms: ["Google Cloud Platform"] };
    const googleCloudNamed = { ...cloud!, platforms: ["Google Cloud"] };
    expect(techniqueMatchesPlatform(gcpNamed, ["Google Cloud"])).toBe(true);
    expect(techniqueMatchesPlatform(gcpNamed, ["GCP"])).toBe(true);
    expect(techniqueMatchesPlatform(googleCloudNamed, ["Google Cloud Platform"])).toBe(true);
  });
});

describe("detections and Navigator layers", () => {
  const matrix = bundledAttackMatrix();

  it("rolls a parent up from its sub-techniques and keeps an explicit zero", () => {
    const model = coverageFromDetections(matrix, detections);
    expect(model.byTechnique.get("T1566.001")?.level).toBe("full");
    expect(model.byTechnique.get("T1566.002")?.level).toBe("partial");
    expect(model.byTechnique.get("T1041")?.level).toBe("none");
    expect(model.byTechnique.get("T1041")?.score).toBe(0);
    const heatmap = attackHeatmap({ matrix, detections, subtechniques: "expanded", fit: "screen" });
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["partial"]);
    expect(levelOf(heatmap.diagram, "T1567")).toEqual(["full"]);
    expect(levelOf(heatmap.diagram, "T1041")).toEqual(["none"]);
  });

  it("does not call a parent full when a sub-technique in view has no rule", () => {
    const heatmap = attackHeatmap({
      matrix,
      detections: parseDetections({
        rules: [{ id: "ONE", name: "one sub", techniques: ["T1566.001"], coverage: "full" }],
      }),
      subtechniques: "collapsed",
      fit: "screen",
    });
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["partial"]);
  });

  it("prefers a direct parent score over the sub-technique rollup", () => {
    const heatmap = attackHeatmap({
      matrix,
      detections: parseDetections({
        rules: [
          { id: "P", name: "parent", techniques: ["T1566"], coverage: "full" },
          { id: "C", name: "child", techniques: ["T1566.002"], coverage: "partial" },
        ],
      }),
      subtechniques: "collapsed",
      fit: "screen",
    });
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["full"]);
    expect(heatmap.placed.TA0001).toContain("T1566");
    expect(heatmap.placed.TA0001).not.toContain("T1566.002");
  });

  it("exports a v4.5 layer and imports it back to the same colors", () => {
    const layer = exportAttackLayer({ matrix, detections, platforms: ["Linux"], name: "Linux coverage" });
    expect(layer.versions.layer).toBe(ATTACK_LAYER_FORMAT);
    expect(layer.domain).toBe("enterprise-attack");
    expect(layer.filters.platforms).toEqual(["Linux"]);
    expect(layer.description).toContain("The MITRE Corporation");
    const exported = layer.techniques.find((technique) => technique.techniqueID === "T1059.001");
    expect(exported).toMatchObject({ tactic: "execution", score: 100, color: "#DCFCE7" });
    expect(layer.techniques.some((technique) => technique.techniqueID === "T1003.001")).toBe(false);
    const zero = layer.techniques.find((technique) => technique.techniqueID === "T1041");
    expect(zero?.score).toBe(0);

    const imported = attackHeatmap({ matrix, layer, platforms: ["Linux"], subtechniques: "expanded", fit: "screen" });
    expect(levelOf(imported.diagram, "T1059.001")).toEqual(["full"]);
    expect(levelOf(imported.diagram, "T1041")).toEqual(["none"]);
    expect(imported.placed.TA0006).not.toContain("T1003.001");
    expect(imported.placed.TA0006).toContain("T1003.008");
    expect(imported.unmatched).toEqual([]);

    const fromLayerFilter = attackHeatmap({ matrix, layer, subtechniques: "expanded", fit: "screen" });
    expect(fromLayerFilter.placed.TA0006).not.toContain("T1003.001");
    expect(fromLayerFilter.placed.TA0006).toContain("T1003.008");
    const overridden = attackHeatmap({
      matrix,
      layer,
      platforms: ["Windows"],
      subtechniques: "expanded",
      fit: "screen",
    });
    expect(overridden.placed.TA0006).toContain("T1003.001");
  });

  it("reports rules that name techniques outside the matrix", () => {
    const heatmap = attackHeatmap({
      matrix,
      detections: parseDetections({
        rules: [{ id: "X", name: "unknown", techniques: ["T9999"], coverage: "full" }],
      }),
      subtechniques: "collapsed",
    });
    expect(heatmap.unmatched).toEqual(["X → T9999"]);
    expect(heatmap.notes.join(" ")).toContain("T9999");
  });

  it("rejects a non-enterprise layer and a version 3 file", () => {
    expect(() =>
      attackHeatmap({
        matrix,
        layer: { domain: "mobile-attack", versions: { layer: "4.5" }, techniques: [] },
      }),
    ).toThrow(/enterprise-attack/);
    expect(() =>
      attackHeatmap({
        matrix,
        layer: { versions: { layer: "3.0" }, techniques: [] },
      }),
    ).toThrow(/4\.x/);
  });

  it("accepts Navigator nulls and metadata dividers without inventing a score", () => {
    const heatmap = attackHeatmap({
      matrix,
      layer: {
        versions: { layer: "4.5" },
        domain: "enterprise-attack",
        techniques: [
          {
            techniqueID: "T1190",
            tactic: "initial-access",
            score: null,
            color: "#ff00aa",
            comment: null,
            enabled: true,
            metadata: [{ divider: true }, { name: "", value: "", divider: true }, { name: "source", value: "fixture" }],
            links: [],
            showSubtechniques: false,
          },
          {
            techniqueID: "T1566",
            tactic: "initial-access",
            score: null,
            color: "#112233",
            comment: "",
            enabled: true,
          },
          { techniqueID: "T1566.001", tactic: "initial-access", score: 100, color: "", enabled: true },
          { techniqueID: "T1566.002", tactic: "initial-access", score: 0, color: null, enabled: true },
        ],
      },
      subtechniques: "collapsed",
    });
    expect(levelOf(heatmap.diagram, "T1190")).toEqual(["none"]);
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["partial"]);
  });

  it("reads a color when the layer has no score", () => {
    const heatmap = attackHeatmap({
      matrix,
      layer: {
        versions: { layer: "4.5" },
        domain: "enterprise-attack",
        techniques: [{ techniqueID: "T1190", tactic: "initial-access", color: "#DCFCE7", enabled: true }],
      },
      subtechniques: "collapsed",
    });
    expect(levelOf(heatmap.diagram, "T1190")).toEqual(["full"]);
  });

  it("rolls an unscored layer parent up from its sub-techniques", () => {
    const heatmap = attackHeatmap({
      matrix,
      layer: {
        versions: { layer: "4.5" },
        domain: "enterprise-attack",
        techniques: [
          { techniqueID: "T1566", tactic: "initial-access", enabled: true },
          { techniqueID: "T1566.001", tactic: "initial-access", score: 100, enabled: true },
          { techniqueID: "T1566.002", tactic: "initial-access", score: 0, enabled: true },
        ],
      },
      subtechniques: "collapsed",
    });
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["partial"]);
  });

  it("keeps an explicit layer score of zero on the parent", () => {
    const heatmap = attackHeatmap({
      matrix,
      layer: {
        versions: { layer: "4.5" },
        domain: "enterprise-attack",
        techniques: [
          { techniqueID: "T1566", tactic: "initial-access", score: 0, enabled: true },
          { techniqueID: "T1566.001", tactic: "initial-access", score: 100, enabled: true },
        ],
      },
      subtechniques: "collapsed",
    });
    expect(levelOf(heatmap.diagram, "T1566")).toEqual(["none"]);
  });

  it("draws a sub-technique whose parent is missing from the matrix", () => {
    const orphanMatrix = parseAttackMatrix({
      ...matrix,
      techniques: matrix.techniques.filter((technique) => technique.id !== "T1566"),
    });
    const heatmap = attackHeatmap({
      matrix: orphanMatrix,
      detections: parseDetections({
        rules: [{ id: "ORPHAN", name: "orphan sub", techniques: ["T1566.001"], coverage: "full" }],
      }),
      subtechniques: "collapsed",
      fit: "screen",
    });
    expect(heatmap.placed.TA0001).toContain("T1566.001");
    expect(heatmap.placed.TA0001).not.toContain("T1566");
    expect(levelOf(heatmap.diagram, "T1566.001")).toEqual(["full"]);
  });
});

describe("heatmap layout", () => {
  const matrix = bundledAttackMatrix();

  it("passes the layout checker on screen, with sub-techniques expanded", async () => {
    const heatmap = attackHeatmap({ matrix, detections, fit: "screen" });
    expect(heatmap.subtechniques).toBe("expanded");
    expect(heatmap.placed.TA0001).toContain("T1566.001");
    const diagram = parseDiagram(heatmap.diagram);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).toEqual([]);
    const footer = diagram.elements.find((element) => element.id === "copyright");
    expect(footer && footer.tag === "Textbox" && footer.text).toContain("The MITRE Corporation");
    expect(footer && footer.tag === "Textbox" && footer.text).toContain("royalty-free license");
  });

  it("passes the letter-page check when fitted for print", async () => {
    const heatmap = attackHeatmap({ matrix, detections, fit: "print", subtechniques: "auto" });
    const diagram = parseDiagram(heatmap.diagram);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout, { page: "letter" }).map((issue) => issue.code)).toEqual([]);
  });

  it("hides other platforms and indents sub-techniques when asked", async () => {
    const heatmap = attackHeatmap({
      matrix,
      detections,
      platforms: ["Linux"],
      subtechniques: "expanded",
      fit: "screen",
      classification: "internal",
    });
    expect(heatmap.placed.TA0008).not.toContain("T1021.001");
    expect(heatmap.placed.TA0002?.indexOf("T1059")).toBeLessThan(
      heatmap.placed.TA0002?.indexOf("T1059.004") ?? -1,
    );
    const banner = heatmap.diagram.elements.find((element) => element.id === "classification");
    expect(banner && banner.tag === "Textbox" && banner.text).toContain("INTERNAL");
    expect(heatmap.diagram.audit).toMatchObject({
      classification: "internal",
      status: "draft",
      sources: ["enterprise-attack", "Fictional detection rules for the Enterprise subset"],
    });
    const fromLayer = attackHeatmap({
      matrix,
      layer: { versions: { layer: "4.5" }, domain: "enterprise-attack", techniques: [] },
      classification: "internal",
      subtechniques: "collapsed",
      fit: "screen",
    });
    expect(fromLayer.diagram.audit?.sources).toEqual(["enterprise-attack", "navigator layer"]);
    const diagram = parseDiagram(heatmap.diagram);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout).map((issue) => issue.code)).toEqual([]);
  });

  it("keeps coverage text above the WCAG contrast floor", () => {
    const pairs = [
      ["#111827", "#F3F4F6"],
      ["#78350F", "#FEF3C7"],
      ["#14532D", "#DCFCE7"],
      ["#FFFFFF", "#1F2937"],
    ] as const;
    for (const [text, fill] of pairs) expect(contrastRatio(text, fill)).toBeGreaterThanOrEqual(4.5);
  });

  it("renders a PNG that names a technique", async () => {
    const heatmap = attackHeatmap({ matrix, detections, fit: "screen", subtechniques: "collapsed" });
    const rendered = await renderDiagram(heatmap.diagram, { format: "png", scale: 1 });
    expect(rendered.issues).toEqual([]);
    expect(rendered.svg).toContain("T1566");
    expect(rendered.png?.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(attackUrl("T1566.001")).toBe("https://attack.mitre.org/techniques/T1566/001/");
  });
});

describe("fixture files", () => {
  it("keeps the example detections file pointed at real subset ids", () => {
    const raw = readFileSync(join(packageDir, "examples", "attack-detections.json"), "utf8");
    expect(raw).toContain("T1486");
    expect(detections.rules.length).toBeGreaterThan(10);
  });
});
