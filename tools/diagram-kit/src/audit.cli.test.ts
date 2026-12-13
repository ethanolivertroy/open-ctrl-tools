import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { STARTER_DIAGRAM } from "./starter.js";
import { tempDir } from "./testFixtures.js";

const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "diagram-kit");

// Each CLI call starts a fresh Node process that loads tsx and the icon sets, about half a second apiece.
const CLI_TIMEOUT_MS = 20_000;

describe("check --for-audit", () => {
  it("passes the starter as a draft but fails it for an auditor", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const input = join(dir, "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    expect(spawnSync(bin, ["check", input], { encoding: "utf8" }).status).toBe(0);
    const audited = spawnSync(bin, ["check", input, "--for-audit"], { encoding: "utf8" });
    expect(audited.status).toBe(1);
    expect(audited.stderr).toContain(
      "audit.status is draft; an auditor gets approved diagrams only",
    );
  });
});

describe("diff", () => {
  it("prints semantic changes and exits 1 with --exit-code", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const before = join(dir, "before.json");
    const after = join(dir, "after.json");
    writeFileSync(before, JSON.stringify(STARTER_DIAGRAM));
    writeFileSync(
      after,
      JSON.stringify({
        ...STARTER_DIAGRAM,
        elements: STARTER_DIAGRAM.elements.map((element) =>
          element.id === "f5" ? { ...element, protection: "TLS 1.2+" } : element,
        ),
      }),
    );

    const same = spawnSync(bin, ["diff", before, before, "--exit-code"], { encoding: "utf8" });
    expect(same.status).toBe(0);
    expect(same.stdout).toBe("no changes\n");

    const changed = spawnSync(bin, ["diff", before, after, "--exit-code"], { encoding: "utf8" });
    expect(changed.status).toBe(1);
    expect(changed.stdout).toBe(
      '~ Relationship f5 "5. Metrics and logs, no content (TLS)"\n    protection: "TLS" -> "TLS 1.2+"\n',
    );

    const json = spawnSync(bin, ["diff", before, after, "--json"], { encoding: "utf8" });
    expect(json.status).toBe(0);
    expect(JSON.parse(json.stdout)).toMatchObject({
      changed: [{ id: "f5", changes: [{ field: "protection", before: "TLS", after: "TLS 1.2+" }] }],
    });
  });

  it("reads draw.io files", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const drawio = (label: string): string =>
      `<mxfile><diagram name="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>` +
      `<mxCell id="a" value="${label}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>` +
      `</root></mxGraphModel></diagram></mxfile>`;
    writeFileSync(join(dir, "old.drawio"), drawio("Review"));
    writeFileSync(join(dir, "new.drawio"), drawio("Approve"));
    const diffed = spawnSync(bin, ["diff", join(dir, "old.drawio"), join(dir, "new.drawio")], {
      encoding: "utf8",
    });
    expect(diffed.status).toBe(0);
    expect(diffed.stdout).toBe('~ Shape a "Approve"\n    label: "Review" -> "Approve"\n');
  });

  it("compares every draw.io page, and --page selects one", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const file = (detail: string): string =>
      `<mxfile><diagram name="Overview"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>` +
      `<mxCell id="api" value="API" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>` +
      `</root></mxGraphModel></diagram><diagram name="Detail"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>` +
      `<mxCell id="db" value="${detail}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>` +
      `</root></mxGraphModel></diagram></mxfile>`;
    const before = join(dir, "before.drawio");
    const after = join(dir, "after.drawio");
    writeFileSync(before, file("Postgres"));
    writeFileSync(after, file("Aurora"));

    const all = spawnSync(bin, ["diff", before, after, "--exit-code"], { encoding: "utf8" });
    expect(all.status).toBe(1);
    expect(all.stdout).toContain("2 Detail/db");
    expect(all.stdout).toContain("Aurora");

    const first = spawnSync(bin, ["diff", before, after, "--page", "1", "--exit-code"], { encoding: "utf8" });
    expect(first.status).toBe(0);
    expect(first.stdout).toBe("no changes\n");
  });

  it("prints a markdown change log", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const before = join(dir, "before.json");
    const after = join(dir, "after.json");
    writeFileSync(before, JSON.stringify(STARTER_DIAGRAM));
    writeFileSync(
      after,
      JSON.stringify({
        ...STARTER_DIAGRAM,
        elements: STARTER_DIAGRAM.elements.map((element) =>
          element.id === "f5" ? { ...element, protection: "TLS 1.2+" } : element,
        ),
      }),
    );
    const logged = spawnSync(bin, ["diff", before, after, "--markdown"], { encoding: "utf8" });
    expect(logged.status).toBe(0);
    expect(logged.stdout).toContain("# Diagram change log");
    expect(logged.stdout).toContain("1 changed.");
    expect(logged.stdout).toContain('**protection:** "TLS" -> "TLS 1.2+"');
  });
});

describe("render --audit-sidecar", () => {
  it("writes controls, evidence, and host bindings beside the picture", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("audit-cli");
    const input = join(dir, "review.json");
    writeFileSync(
      input,
      JSON.stringify({
        title: "Review",
        elements: [
          {
            tag: "Shape",
            id: "review",
            text: "Review",
            x: 0,
            y: 0,
            width: 160,
            height: 60,
            controlIds: ["AM-006"],
            evidence: { exhibit: "Review tracker", verified: "2026-10-01" },
          },
          {
            tag: "Shape",
            id: "tag",
            text: "AM-006",
            hostId: "review",
            x: 104,
            y: -8,
            width: 64,
            height: 20,
          },
        ],
      }),
    );
    const rendered = spawnSync(
      bin,
      ["render", input, "--audit-sidecar", "-o", join(dir, "review.svg"), "-q"],
      { encoding: "utf8" },
    );
    expect(rendered.status).toBe(0);
    const pack = JSON.parse(readFileSync(join(dir, "review.audit.json"), "utf8")) as {
      title: string;
      controls: { id: string; claimedBy: string[] }[];
      elements: { id: string; hostId?: string; evidence?: { exhibit: string } }[];
    };
    expect(pack.title).toBe("Review");
    expect(pack.controls.map((control) => control.id)).toEqual(["AM-006"]);
    expect(pack.controls[0]?.claimedBy).toEqual(["review", "tag"]);
    expect(pack.elements.find((element) => element.id === "tag")?.hostId).toBe("review");
    expect(pack.elements.find((element) => element.id === "review")?.evidence?.exhibit).toBe(
      "Review tracker",
    );
  });

  it(
    "writes the sidecar beside an output that has no picture extension",
    { timeout: CLI_TIMEOUT_MS },
    () => {
      const dir = tempDir("audit-sidecar-bare");
      const input = join(dir, "review.json");
      const out = join(dir, "review");
      writeFileSync(
        input,
        JSON.stringify({
          title: "Review",
          elements: [{ tag: "Shape", id: "review", text: "Review", controlIds: ["AM-006"] }],
        }),
      );
      const run = spawnSync(bin, ["render", input, "--audit-sidecar", "-o", out, "-q"], {
        encoding: "utf8",
      });
      expect(run.status).toBe(0);
      expect(readFileSync(out).subarray(0, 8).toString("latin1")).toBe("\u0089PNG\r\n\u001a\n");
      const pack = JSON.parse(readFileSync(`${out}.audit.json`, "utf8")) as { title: string };
      expect(pack.title).toBe("Review");
    },
  );

  it(
    "refuses to overwrite an input file with an audit sidecar",
    { timeout: CLI_TIMEOUT_MS },
    () => {
      const dir = tempDir("audit-sidecar-overwrite");
      const model = join(dir, "model.json");
      const auditInput = join(dir, "model.audit.json");
      const content = JSON.stringify({
        title: "Model",
        elements: [{ tag: "Shape", id: "review", text: "Review", controlIds: ["AM-006"] }],
      });
      writeFileSync(model, content);
      writeFileSync(auditInput, content);

      const single = spawnSync(
        bin,
        ["render", auditInput, "-o", join(dir, "model.png"), "--audit-sidecar"],
        { encoding: "utf8" },
      );
      expect(single.status).toBe(1);
      expect(single.stderr).toContain("refusing to overwrite input file");
      expect(readFileSync(auditInput, "utf8")).toBe(content);

      const multi = spawnSync(
        bin,
        ["render", model, auditInput, "--audit-sidecar"],
        { encoding: "utf8" },
      );
      expect(multi.status).toBe(1);
      expect(multi.stderr).toContain("refusing to overwrite input file");
      expect(readFileSync(auditInput, "utf8")).toBe(content);
    },
  );
});
