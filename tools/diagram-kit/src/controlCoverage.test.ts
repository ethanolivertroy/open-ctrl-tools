import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkAudit } from "./audit.js";
import { contrastRatio } from "./contrast.js";
import {
  type CoverageControl,
  STATUS_STYLE,
  buildControlCoverage,
  buildFrameworkCrosswalk,
  coverageStatus,
} from "./controlCoverage.js";
import { importDrawio } from "./drawio.js";
import { exportDrawio } from "./drawioExport.js";
import { renderDiagram } from "./index.js";
import type { ShapeElement } from "./schema.js";
import { parseStructured, readStructuredFile } from "./structuredFile.js";
import { tempDir } from "./testFixtures.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "fixtures");
const controlsPath = join(fixtures, "northwind-controls.json");
const crosswalkPath = join(fixtures, "northwind-crosswalk.yaml");
const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

function control(verified: string | undefined, extra: Partial<CoverageControl> = {}): CoverageControl {
  return {
    id: "c",
    name: "Name",
    section: "Section",
    status: "OK",
    tests: [],
    documents: verified ? [{ id: "d", name: "Exhibit", verified }] : [],
    ...extra,
  };
}

function shapes(diagram: { elements: { tag: string }[] }): ShapeElement[] {
  return diagram.elements.filter((element): element is ShapeElement => element.tag === "Shape");
}

function slice(svg: string, id: string): string {
  const start = svg.indexOf(`data-id="${id}"`);
  expect(start, id).toBeGreaterThan(-1);
  const end = svg.indexOf("</g>", start);
  return svg.slice(start, end);
}

describe("coverage status", () => {
  const asOf = "2026-06-15";

  it("treats 366 days as fresh and 367 as stale", () => {
    expect(coverageStatus(control("2025-06-14"), asOf)).toBe("evidenced");
    expect(coverageStatus(control("2025-06-13"), asOf)).toBe("stale");
  });

  it("needs a verified document, and a failed test wins over a fresh one", () => {
    expect(coverageStatus(control(undefined, { tests: [{ id: "t", name: "t", status: "PASS" }] }), asOf)).toBe(
      "missing",
    );
    expect(
      coverageStatus(
        control("2026-06-01", { tests: [{ id: "t", name: "t", status: "FAIL" }] }),
        asOf,
      ),
    ).toBe("missing");
  });

  it("keeps a deactivated control not applicable even with fresh evidence", () => {
    expect(coverageStatus(control("2026-06-01", { status: "DEACTIVATED" }), asOf)).toBe("not-applicable");
    expect(coverageStatus(control("2026-06-01", { deactivated: true, status: "OK" }), asOf)).toBe(
      "not-applicable",
    );
  });

  it("refuses a verified date after asOf", () => {
    expect(() => coverageStatus(control("2026-06-16"), asOf)).toThrow(/in the future/);
  });

  it("treats Vanta NEEDS_ATTENTION as a failed test", () => {
    expect(
      coverageStatus(
        control("2026-06-01", { tests: [{ id: "t", name: "t", status: "NEEDS_ATTENTION" }] }),
        asOf,
      ),
    ).toBe("missing");
    expect(
      coverageStatus(
        control("2026-06-01", { tests: [{ id: "t", name: "t", status: "Needs attention" }] }),
        asOf,
      ),
    ).toBe("missing");
  });

  it("gives two section titles that slug the same way different group ids", () => {
    const file = {
      asOf: "2026-06-15",
      controls: [
        {
          id: "a",
          name: "First",
          section: "Access control",
          documents: [{ id: "d1", name: "Doc", verified: "2026-06-01" }],
        },
        {
          id: "b",
          name: "Second",
          section: "Access-control",
          documents: [{ id: "d2", name: "Doc", verified: "2026-06-01" }],
        },
      ],
    };
    const diagram = buildControlCoverage(file);
    const groups = diagram.elements.filter((element) => element.tag === "Group").map((element) => element.id);
    expect(groups).toEqual(["section-access-control", "section-access-control-2"]);
    const ids = diagram.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const crosswalk = buildFrameworkCrosswalk({
      controls: [
        { id: "a", name: "First", section: "Access control", mappings: [] },
        { id: "b", name: "Second", section: "Access-control", mappings: [] },
      ],
    });
    const crosswalkGroups = crosswalk.elements
      .filter((element) => element.tag === "Group")
      .map((element) => element.id);
    expect(crosswalkGroups).toEqual(["section-access-control", "section-access-control-2"]);
  });

  it("refuses an unknown test status", () => {
    expect(() =>
      coverageStatus(control("2026-06-01", { tests: [{ id: "t", name: "t", status: "MAYBE" }] }), asOf),
    ).toThrow(/MAYBE/);
  });
});

describe("Northwind coverage diagrams", () => {
  it("colors the heatmap by status and prints the word on every cell", async () => {
    const diagram = buildControlCoverage(readStructuredFile(controlsPath), { sourceName: controlsPath });
    const byId = new Map(shapes(diagram).map((shape) => [shape.id, shape]));
    expect(byId.get("control-ctrl-mfa")?.outlinePattern).toBe("solid");
    expect(byId.get("control-ctrl-mfa")?.texts?.map((text) => text.text)).toContain("Evidenced");
    expect(byId.get("control-ctrl-review")?.outlinePattern).toBe("dashed");
    expect(byId.get("control-ctrl-terminate")?.outlinePattern).toBe("dotted");
    expect(byId.get("control-ctrl-privileged")?.outlinePattern).toBe("dotted");
    expect(byId.get("control-ctrl-emergency")?.outlinePattern).toBe("double");
    expect(byId.get("control-ctrl-privacy")?.outlinePattern).toBe("double");
    expect(byId.get("control-ctrl-risk")?.outlinePattern).toBe("solid");
    expect(byId.get("control-ctrl-pentest")?.outlinePattern).toBe("dashed");
    const sections = diagram.elements.filter((element) => element.tag === "Group").map((element) => element.id);
    expect(sections).toEqual([
      "section-cc1-control-environment",
      "section-cc3-risk-assessment",
      "section-cc6-logical-access",
      "section-cc7-system-operations",
      "section-cc8-change-management",
      "section-a1-availability",
      "section-c1-confidentiality",
      "section-p1-privacy",
    ]);
    const rendered = await renderDiagram(diagram);
    expect(rendered.issues).toEqual([]);
    expect(checkAudit(diagram)).toEqual([]);
    const svg = rendered.svg;
    expect(slice(svg, "control-ctrl-mfa")).not.toContain("stroke-dasharray");
    expect(slice(svg, "control-ctrl-review")).toContain('stroke-dasharray="8 3.5"');
    expect(slice(svg, "control-ctrl-terminate")).toContain('stroke-dasharray="1.2 2.2"');
    expect(slice(svg, "control-ctrl-emergency").match(/<rect /g)).toHaveLength(2);
    expect(svg).toContain("INTERNAL");
  });

  it("keeps each status ink readable on its fill and on the page", () => {
    for (const style of Object.values(STATUS_STYLE)) {
      expect(contrastRatio(style.ink, style.fill), style.label).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(style.ink, "#FFFFFF"), style.label).toBeGreaterThanOrEqual(3);
    }
  });

  it("does not stamp the fictional owner on a real export", () => {
    const real = buildControlCoverage({
      asOf: "2026-06-15",
      controls: [
        {
          id: "a",
          name: "Access reviews",
          section: "Access",
          documents: [{ id: "d", name: "Review", verified: "2026-06-01" }],
        },
      ],
    });
    expect(real.audit?.owner).toBeUndefined();
    const named = buildControlCoverage({
      asOf: "2026-06-15",
      owner: "Ada Lovelace",
      controls: [
        {
          id: "a",
          name: "Access reviews",
          section: "Access",
          documents: [{ id: "d", name: "Review", verified: "2026-06-01" }],
        },
      ],
    });
    expect(named.audit?.owner).toBe("Ada Lovelace");
    const sample = buildControlCoverage(readStructuredFile(controlsPath));
    expect(sample.audit?.owner).toBe("Northwind Analytics GRC");
    const implied = buildControlCoverage({
      fictional: true,
      asOf: "2026-06-15",
      controls: [
        {
          id: "a",
          name: "Access reviews",
          section: "Access",
          documents: [{ id: "d", name: "Review", verified: "2026-06-01" }],
        },
      ],
    });
    expect(implied.audit?.owner).toBe("Northwind Analytics GRC");
  });

  it("refuses a crosswalk file and a future exhibit", () => {
    expect(() => buildControlCoverage({ controls: [{ id: "a", name: "A", section: "S", mappings: [] }] })).toThrow(
      /framework-crosswalk/,
    );
    expect(() =>
      buildControlCoverage({
        asOf: "2026-06-15",
        controls: [
          {
            id: "a",
            name: "A",
            section: "S",
            documents: [{ id: "d", name: "Doc", verified: "2026-07-01" }],
          },
        ],
      }),
    ).toThrow(/in the future/);
  });

  it("shows one control satisfying SOC 2, ISO 27001, and NIST 800-53", async () => {
    const diagram = buildFrameworkCrosswalk(readStructuredFile(crosswalkPath), { sourceName: crosswalkPath });
    const mfa = shapes(diagram).filter((shape) => shape.id.startsWith("map-cc6-mfa-"));
    expect(mfa.map((shape) => shape.texts?.[0]?.text)).toEqual(["CC6.1", "A.5.15", "IA-2"]);
    const reviews = shapes(diagram).find((shape) => shape.id === "map-cc6-rev-soc2");
    expect(reviews?.texts?.[0]?.text).toBe("CC6.2, CC6.3");
    const leaverIso = shapes(diagram).find((shape) => shape.id === "map-cc6-trm-iso27001");
    expect(leaverIso?.texts?.[0]?.text).toBe("Not mapped");
    const privacy = shapes(diagram).filter((shape) => shape.id.startsWith("map-p1-dsr-"));
    expect(privacy.every((shape) => shape.texts?.[0]?.text === "Not mapped")).toBe(true);
    const rendered = await renderDiagram(diagram, { format: "pdf" });
    expect(rendered.issues).toEqual([]);
    const dir = tempDir("crosswalk");
    const file = join(dir, "crosswalk.pdf");
    writeFileSync(file, rendered.pdf!);
    const text = execFileSync("pdftotext", [file, "-"], { encoding: "utf8" });
    expect(text).toContain("CC6.1");
    expect(text).toContain("Not mapped");
    expect(text).toContain("NIST 800-53");
  });

  it("round-trips the chip outline through draw.io", () => {
    const diagram = buildControlCoverage(readStructuredFile(controlsPath));
    const imported = importDrawio(exportDrawio(diagram));
    const back = new Map(shapes(imported).map((shape) => [shape.id, shape.outlinePattern]));
    expect(back.get("control-ctrl-mfa")).toBe("solid");
    expect(back.get("control-ctrl-review")).toBe("dashed");
    expect(back.get("control-ctrl-terminate")).toBe("dotted");
    expect(back.get("control-ctrl-emergency")).toBe("double");
    expect(shapes(imported).find((shape) => shape.id === "control-ctrl-terminate")?.borderStyle).toBeUndefined();
  });
});

describe("structured files", () => {
  it("reads the crosswalk YAML and a JSON object", () => {
    const parsed = parseStructured("controls:\n  - id: a\n    name: A\n    section: S\n", "sample.yaml");
    expect(parsed).toEqual({ controls: [{ id: "a", name: "A", section: "S" }] });
    expect(parseStructured('{ "asOf": "2026-06-15" }\n', "sample.json")).toEqual({ asOf: "2026-06-15" });
    expect(parseStructured('\uFEFF{ "asOf": "2026-06-15" }\n', "bom.json")).toEqual({ asOf: "2026-06-15" });
  });

  it("rejects tabs and a bad date", () => {
    expect(() => parseStructured("asOf:\t2026-06-15\n", "bad.yaml")).toThrow(/tabs/);
    expect(() => buildControlCoverage({ asOf: "2026-02-31", controls: [{ id: "a", name: "A", section: "S" }] })).toThrow(
      /not a real date/,
    );
  });
});

describe("coverage CLI", () => {
  it("writes a diagram that passes check", { timeout: 40_000 }, () => {
    const bin = join(packageDir, "bin", "diagram-kit");
    const dir = tempDir("coverage-cli");
    const out = join(dir, "coverage.json");
    execFileSync(bin, ["control-coverage", controlsPath, "-o", out], { stdio: "pipe" });
    const report = JSON.parse(
      execFileSync(bin, ["check", out, "--json"], { encoding: "utf8" }),
    ) as Record<string, unknown[]>;
    expect(report[out]).toEqual([]);
    expect(readFileSync(out, "utf8")).toContain("Evidenced");
  });
});
