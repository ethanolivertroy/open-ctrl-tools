import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { tempDir } from "./testFixtures.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(packageDir, "bin", "diagram-kit");
const detections = join(packageDir, "examples", "attack-detections.json");

describe("attack cli", () => {
  it(
    "writes a heatmap, a Navigator layer, and imports that layer",
    { timeout: 60_000 },
    () => {
      const dir = tempDir("attack");
      const diagram = join(dir, "heatmap.json");
      const png = join(dir, "heatmap.png");
      const layer = join(dir, "layer.json");
      execFileSync(
        bin,
        [
          "attack-heatmap",
          "--detections",
          detections,
          "--platform",
          "Linux",
          "--subtechniques",
          "collapsed",
          "--fit",
          "print",
          "--page",
          "letter",
          "-o",
          diagram,
          "--png",
          png,
        ],
        { stdio: "pipe" },
      );
      expect(existsSync(png)).toBe(true);
      const drawn = JSON.parse(readFileSync(diagram, "utf8")) as { elements: { id: string }[] };
      expect(drawn.elements.some((element) => element.id.includes("T1003-001"))).toBe(false);
      expect(drawn.elements.some((element) => element.id === "copyright")).toBe(true);

      execFileSync(
        bin,
        ["export-attack-layer", "--detections", detections, "--platform", "Linux", "-o", layer],
        { stdio: "pipe" },
      );
      const exported = JSON.parse(readFileSync(layer, "utf8")) as {
        versions: { layer: string };
        filters: { platforms: string[] };
      };
      expect(exported.versions.layer).toBe("4.5");
      expect(exported.filters.platforms).toEqual(["Linux"]);

      const imported = execFileSync(
        bin,
        ["import-attack-layer", layer, "--subtechniques", "collapsed", "--fit", "screen"],
        { encoding: "utf8" },
      );
      expect(imported).toContain("T1059");
      expect(imported).toContain("The MITRE Corporation");
    },
  );
});
