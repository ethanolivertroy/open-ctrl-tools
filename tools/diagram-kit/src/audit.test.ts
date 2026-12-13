import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  CONTROLS_CSV,
  DATA_CLASS_COLORS,
  checkAudit,
  evidenceFreshness,
  exhibitKey,
  findRepoRoot,
  loadFrameworkMappings,
  staleCitation,
} from "./audit.js";
import { mappableHouseColors } from "./brand.js";
import { buildAuditPack, formatAuditPack } from "./auditPack.js";
import { importEraserCode } from "./eraser.js";
import { renderDiagram } from "./index.js";
import { type Diagram, parseDiagram } from "./schema.js";
import { tempDir } from "./testFixtures.js";

const TODAY = new Date("2026-10-19T12:00:00Z");

/** A throwaway repository with a control register, a procedure to cite, and a control's exhibits. */
function fixtureRepo(): string {
  const root = tempDir("audit");
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write(
    CONTROLS_CSV,
    [
      "Control ID,Control Activity,SOC 2 TSC Criteria,TSC Criteria Description,Information Security Domain,ISO 27001:2022,ISO 42001,HIPAA Security Rule",
      "  Access Management,,,,,,,",
      'AM-006,"User access reviews are performed quarterly, with sign-off.","CC4.2, CC6.3","CC4.2: x | CC6.3: y",Access Management,"A.5.18, A.5.36",,',
    ].join("\n"),
  );
  write(
    "procedures/uar.md",
    "# User access review\n\nReviews run\nquarterly for critical systems.\n",
  );
  write(
    "evidence/AM-006/exhibits.md",
    "# Exhibits\n\n- `Review tracker 001` is already filed at `evidence/AM-006/01-AM-006-review-tracker-001.png`\n",
  );
  write("evidence/AM-006/01-AM-006-review-tracker-001.png", "png");
  write("evidence/AM-006/02-AM-006-signoff-email.pdf", "pdf");
  return root;
}

function diagram(extra: Partial<Diagram> = {}, elements: Diagram["elements"] = []): Diagram {
  return parseDiagram({ title: "Audit fixture", elements, ...extra });
}

function codes(issues: { code: string }[]): string[] {
  return issues.map((issue) => issue.code);
}

describe("findRepoRoot", () => {
  it("finds a repository's control register above a nested diagram folder", () => {
    const repo = fixtureRepo();
    const nested = join(repo, "diagrams", "payments");
    mkdirSync(nested, { recursive: true });
    const root = findRepoRoot(nested);
    expect(root).toBe(repo);
    expect(loadFrameworkMappings(join(root!, CONTROLS_CSV)).get("AM-006")?.get("SOC 2")).toEqual(
      new Set(["CC4.2", "CC6.3"]),
    );
  });

  it("returns undefined outside a repository", () => {
    expect(findRepoRoot(tempDir("no-repo"))).toBeUndefined();
  });
});

describe("DATA_CLASS_COLORS", () => {
  it("defines distinct house flow colors that every bundled brand profile maps", () => {
    const colors = Object.values(DATA_CLASS_COLORS);
    expect(new Set(colors).size).toBe(colors.length);
    const mappable = new Set(mappableHouseColors().map((color) => color.toLowerCase()));
    for (const color of colors) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
      expect(mappable).toContain(color);
    }
  });
});

describe("loadFrameworkMappings", () => {
  it("reads quoted, comma-separated criteria per framework and skips domain rows", () => {
    const mappings = loadFrameworkMappings(join(fixtureRepo(), CONTROLS_CSV));
    expect([...mappings.keys()]).toEqual(["AM-006"]);
    expect(mappings.get("AM-006")?.get("ISO 27001")).toEqual(new Set(["A.5.18", "A.5.36"]));
    expect(mappings.get("AM-006")?.get("ISO 42001")).toEqual(new Set());
  });
});

describe("staleCitation", () => {
  it("passes a quote that spans the cited lines, ignoring line breaks", () => {
    const root = fixtureRepo();
    expect(
      staleCitation(
        { path: "procedures/uar.md", lines: "3-4", quote: "Reviews run quarterly" },
        root,
      ),
    ).toBeUndefined();
    expect(
      staleCitation({ path: "procedures/uar.md", lines: 4, quote: "quarterly" }, root),
    ).toBeUndefined();
  });

  it("says where a moved quote is now", () => {
    expect(
      staleCitation(
        { path: "procedures/uar.md", lines: "1", quote: "quarterly for critical" },
        fixtureRepo(),
      ),
    ).toMatch(/is stale: .* it is now at line 4/);
  });

  it("reports a quote that is gone, a range past the end, and a missing file", () => {
    const root = fixtureRepo();
    expect(
      staleCitation({ path: "procedures/uar.md", lines: "4", quote: "every six months" }, root),
    ).toMatch(/no longer in the file/);
    expect(staleCitation({ path: "procedures/uar.md", lines: "9-12", quote: "x" }, root)).toMatch(
      /the file has 4 lines/,
    );
    expect(staleCitation({ path: "procedures/gone.md", lines: "1", quote: "x" }, root)).toMatch(
      /does not exist/,
    );
  });
});

describe("exhibitKey", () => {
  it("matches a caption to its filed name with the control prefix, extension, and number dropped", () => {
    expect(exhibitKey("01-AM-006-review-tracker-001.png")).toBe(exhibitKey("Review tracker 001"));
    expect(exhibitKey("Review tracker")).toBe("review tracker");
    expect(exhibitKey("Signoff email")).not.toBe(exhibitKey("Review tracker"));
  });
});

describe("checkAudit metadata", () => {
  it("is silent for a diagram with no GRC metadata", () => {
    expect(checkAudit(diagram(), { today: TODAY })).toEqual([]);
  });

  it("requires an approver for an approved diagram and sane review dates", () => {
    const issues = checkAudit(
      diagram({ audit: { status: "approved", lastVerified: "2026-11-01", expires: "2028-01-01" } }),
      { today: TODAY },
    );
    expect(issues.map((issue) => issue.message)).toEqual([
      "audit.status is approved but audit.approver names no one",
      "audit.lastVerified 2026-11-01 is in the future",
      "audit.expires is 426 days after audit.lastVerified; reverify at least yearly",
    ]);
  });

  it("warns on an expired review, and fails it with forAudit", () => {
    const expired = diagram({ audit: { lastVerified: "2025-09-01", expires: "2026-09-01" } });
    expect(checkAudit(expired, { today: TODAY })).toEqual([
      expect.objectContaining({
        level: "warning",
        code: "audit-metadata",
        message: expect.stringMatching(/expired on 2026-09-01/),
      }),
    ]);
    expect(checkAudit(expired, { today: TODAY, forAudit: true })).toContainEqual(
      expect.objectContaining({
        level: "error",
        message: expect.stringMatching(/expired on 2026-09-01/),
      }),
    );
  });

  it("fails drafts and diagrams with no audit block under forAudit", () => {
    expect(codes(checkAudit(diagram(), { forAudit: true, today: TODAY }))).toEqual([
      "audit-metadata",
    ]);
    const draft = diagram({
      audit: {
        status: "draft",
        owner: "GRC",
        approver: ["CISO"],
        lastVerified: "2026-10-01",
        expires: "2027-10-01",
      },
    });
    expect(codes(checkAudit(draft, { forAudit: true, today: TODAY }))).toEqual([
      "audit-not-approved",
    ]);
    const approved = diagram({ audit: { ...draft.audit, status: "approved" } });
    expect(checkAudit(approved, { forAudit: true, today: TODAY })).toEqual([]);
  });

  it("checks the classification banner against classification and status", () => {
    const banner = (text: string): Diagram["elements"] => [{ tag: "Textbox", id: "banner", text }];
    const audit = { classification: "internal", status: "draft" } as const;
    expect(checkAudit(diagram({ audit }, banner("INTERNAL · DRAFT")), { today: TODAY })).toEqual(
      [],
    );
    expect(
      checkAudit(diagram({ audit }, banner("CONFIDENTIAL · DRAFT")), { today: TODAY })[0]?.message,
    ).toBe("audit.classification is internal but no textbox shows a INTERNAL banner");
    expect(checkAudit(diagram({ audit }, banner("INTERNAL")), { today: TODAY })[0]?.message).toBe(
      "the INTERNAL banner must say DRAFT while audit.status is draft",
    );
    expect(
      checkAudit(
        diagram(
          { audit: { ...audit, status: "approved", approver: ["CISO"] } },
          banner("INTERNAL · DRAFT"),
        ),
        {
          today: TODAY,
        },
      )[0]?.message,
    ).toBe("the INTERNAL banner still says DRAFT but audit.status is approved");
  });
});

describe("checkAudit roles and data classes", () => {
  it("asks for a role on a dashed element instead of reading the dash as a boundary", () => {
    const issues = checkAudit(
      diagram({}, [
        { tag: "Group", id: "zone", title: "Customer network", borderStyle: "dashed" },
        {
          tag: "Group",
          id: "tb",
          title: "Trust boundary: AWS",
          borderStyle: "dashed",
          role: "trust-boundary",
        },
        { tag: "Shape", id: "a", text: "A" },
        { tag: "Shape", id: "b", text: "B" },
        { tag: "Relationship", id: "guess", from: "a", to: "b", lineStyle: "dashed" },
        {
          tag: "Relationship",
          id: "known",
          from: "a",
          to: "b",
          lineStyle: "dashed",
          role: "unverified",
        },
      ]),
    );
    expect(issues.map((issue) => [issue.code, issue.ids])).toEqual([
      ["dashed-without-role", ["zone"]],
      ["dashed-without-role", ["guess"]],
    ]);
  });

  it("treats imported sequence, BPMN, and ERD dashes as notation, and still flags a dashed group", () => {
    const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "eraser");
    const sequence = importEraserCode(readFileSync(join(examples, "device-flow.sequence.txt"), "utf8"), "sequence");
    const dashedMessages = sequence.elements.filter(
      (element) => element.tag === "Relationship" && element.lineStyle === "dashed",
    );
    expect(dashedMessages.length).toBeGreaterThan(0);
    expect(checkAudit(sequence).filter((issue) => issue.code === "dashed-without-role")).toEqual([]);

    const bpmn = importEraserCode(
      `Requester { Start [type: event] }\nVendor { Questionnaire [type: event] }\nStart --> Questionnaire`,
      "bpmn",
    );
    expect(bpmn.elements.some((element) => element.tag === "Relationship" && element.lineStyle === "dashed")).toBe(
      true,
    );
    expect(checkAudit(bpmn).filter((issue) => issue.code === "dashed-without-role")).toEqual([]);

    const erd = importEraserCode(
      `users { id string pk }\norders { userId string fk }\nusers.id --> orders.userId`,
      "erd",
    );
    expect(erd.elements.some((element) => element.tag === "Relationship" && element.lineStyle === "dashed")).toBe(
      true,
    );
    expect(checkAudit(erd).filter((issue) => issue.code === "dashed-without-role")).toEqual([]);

    const withZone = parseDiagram({
      ...sequence,
      elements: [
        ...sequence.elements,
        { tag: "Group", id: "zone", title: "Customer network", borderStyle: "dashed" },
      ],
    });
    expect(
      checkAudit(withZone)
        .filter((issue) => issue.code === "dashed-without-role")
        .map((issue) => issue.ids),
    ).toEqual([["zone"]]);

    const architecture = importEraserCode("Worker\nDB\nWorker --> DB", "cloud-architecture");
    expect(
      checkAudit(architecture)
        .filter((issue) => issue.code === "dashed-without-role")
        .map((issue) => issue.ids[0]),
    ).not.toEqual([]);
  });

  it("rejects roles that contradict the element or its label", () => {
    const issues = checkAudit(
      diagram({}, [
        { tag: "Shape", id: "box", text: "Box", role: "authorization-boundary" },
        { tag: "Group", id: "tb", title: "Trust boundary: AWS", role: "unverified" },
        { tag: "Shape", id: "svc", text: "Billing (unverified)", role: "inherited" },
      ]),
    );
    expect(issues.map((issue) => [issue.code, issue.ids[0]])).toEqual([
      ["role-conflict", "box"],
      ["role-conflict", "tb"],
      ["role-conflict", "svc"],
    ]);
  });

  it("checks each flow's color against its data class", () => {
    const issues = checkAudit(
      diagram({}, [
        { tag: "Shape", id: "a", text: "A" },
        { tag: "Shape", id: "b", text: "B" },
        {
          tag: "Relationship",
          id: "ok",
          from: "a",
          to: "b",
          dataClass: "credentials",
          color: "#B85450",
        },
        {
          tag: "Relationship",
          id: "wrong",
          from: "a",
          to: "b",
          dataClass: "telemetry",
          color: "#d79b00",
        },
        { tag: "Relationship", id: "unset", from: "a", to: "b", dataClass: "personal" },
      ]),
    );
    expect(issues.map((issue) => issue.message)).toEqual([
      "wrong carries telemetry data, so color it #2f6fad, not #d79b00",
      "unset carries personal data, so color it #9673a6",
    ]);
  });

  it("rejects an unknown role or data class at parse time", () => {
    expect(() => diagram({}, [{ tag: "Group", id: "g", role: "boundary" } as never])).toThrow(
      /role/,
    );
    expect(() =>
      diagram({}, [
        { tag: "Relationship", id: "r", from: "a", to: "b", dataClass: "secret" } as never,
      ]),
    ).toThrow(/dataClass/);
  });
});

describe("checkAudit boundary diagrams", () => {
  const nodes: Diagram["elements"] = [
    { tag: "Group", id: "scope", title: "Authorization boundary", role: "authorization-boundary" },
    { tag: "Group", id: "vpc", containerId: "scope", title: "VPC" },
    { tag: "Shape", id: "api", containerId: "vpc", text: "API" },
    { tag: "Shape", id: "db", containerId: "scope", text: "DB" },
    { tag: "Shape", id: "idp", text: "Okta", role: "external" },
  ];

  it("needs exactly one authorization boundary", () => {
    expect(codes(checkAudit(diagram({ audit: { type: "boundary" } }, nodes.slice(1))))).toEqual([
      "boundary-scope",
    ]);
  });

  it("needs a protocol on each connector crossing it, and at least one crossing", () => {
    const issues = checkAudit(
      diagram({ audit: { type: "boundary" } }, [
        ...nodes,
        { tag: "Relationship", id: "i1", from: "api", to: "idp", protocol: "SAML over HTTPS" },
        { tag: "Relationship", id: "i2", from: "idp", to: "db" },
        { tag: "Relationship", id: "internal", from: "api", to: "db" },
      ]),
    );
    expect(issues.map((issue) => issue.message)).toEqual([
      "i2 crosses the authorization boundary but has no protocol",
    ]);
    expect(
      checkAudit(
        diagram({ audit: { type: "boundary" } }, [
          ...nodes,
          { tag: "Relationship", id: "internal", from: "api", to: "db" },
        ]),
      )[0]?.message,
    ).toMatch(/no connector crosses the authorization boundary scope/);
  });
});

describe("checkAudit against the repository", () => {
  it("checks control IDs and framework mappings against the control register", () => {
    const root = fixtureRepo();
    const issues = checkAudit(
      diagram(
        {
          audit: {
            mappings: { "AM-006": { "SOC 2": ["CC6.3", "CC6.1"], NIST: ["AC-2"] }, "AM-099": {} },
          },
        },
        [{ tag: "Shape", id: "review", text: "Review", controlIds: ["AM-006", "CM-001"] }],
      ),
      { repoRoot: root },
    );
    expect(issues.map((issue) => issue.message)).toEqual([
      `review names CM-001, which is not in ${CONTROLS_CSV}`,
      `SOC 2 CC6.1 is not mapped to AM-006 in ${CONTROLS_CSV}`,
      'audit.mappings.AM-006 names framework "NIST"; use SOC 2, ISO 27001, ISO 42001',
      `audit.mappings names AM-099, which is not in ${CONTROLS_CSV}`,
    ]);
  });

  it("warns when there is no control register to check against", () => {
    const issues = checkAudit(diagram({}, [{ tag: "Shape", id: "s", controlIds: ["AM-006"] }]), {
      baseDir: tempDir("no-repo"),
    });
    expect(issues).toEqual([
      expect.objectContaining({ level: "warning", code: "unknown-control" }),
    ]);
  });

  it("re-reads diagram and element citations", () => {
    const root = fixtureRepo();
    const issues = checkAudit(
      diagram(
        { audit: { citations: [{ path: "procedures/uar.md", lines: "4", quote: "quarterly" }] } },
        [
          {
            tag: "Shape",
            id: "review",
            text: "Review",
            citations: [{ path: "procedures/uar.md", lines: "4", quote: "every six months" }],
          },
        ],
      ),
      { repoRoot: root },
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: "stale-citation",
        ids: ["review"],
        message: expect.stringMatching(/^review is stale/),
      }),
    ]);
  });

  it("matches evidence names against the control's exhibits.md and filed files", () => {
    const root = fixtureRepo();
    const evidence = (
      exhibit: string,
      source = "evidence/AM-006/exhibits.md",
    ): Diagram["elements"][number] => ({
      tag: "Shape",
      id: exhibit.replace(/\W+/g, "-").toLowerCase(),
      shape: "document",
      text: exhibit,
      evidence: { exhibit, source },
    });
    const issues = checkAudit(
      diagram({}, [
        evidence("Review tracker 001"),
        evidence("Signoff email"),
        evidence("Approval ticket"),
        evidence("Review tracker", "evidence/AM-007/exhibits.md"),
      ]),
      { repoRoot: root },
    );
    expect(issues.map((issue) => issue.message)).toEqual([
      'approval-ticket names exhibit "Approval ticket", which matches no caption or filed file in evidence/AM-006/exhibits.md',
      "review-tracker takes its evidence from evidence/AM-007/exhibits.md, which does not exist",
    ]);
  });
});

describe("control tags", () => {
  const task = {
    tag: "Shape" as const,
    id: "review",
    text: "Review",
    controlIds: ["AM-006"],
  };
  const tag = {
    tag: "Shape" as const,
    id: "am",
    text: "AM-006",
    hostId: "review",
    shape: "pill" as const,
  };

  it("binds a control tag to the shape it labels", () => {
    const root = fixtureRepo();
    expect(checkAudit(diagram({}, [task, tag]), { repoRoot: root })).toEqual([]);
    expect(codes(checkAudit(diagram({}, [task, { ...tag, hostId: undefined }]), { repoRoot: root }))).toEqual([
      "unbound-tag",
    ]);
    expect(codes(checkAudit(diagram({}, [task, { ...tag, hostId: "missing" }]), { repoRoot: root }))).toEqual([
      "missing-host",
    ]);
    expect(codes(checkAudit(diagram({}, [task, { ...tag, hostId: "am" }]), { repoRoot: root }))).toEqual([
      "missing-host",
    ]);
    expect(
      codes(checkAudit(diagram({}, [task, tag, { ...tag, id: "copy" }]), { repoRoot: root })),
    ).toEqual(["tag-control"]);
    expect(codes(checkAudit(diagram({}, [task, { ...tag, text: "AM-005" }]), { repoRoot: root })).sort()).toEqual([
      "tag-control",
      "tag-control",
    ]);
  });

  it("does not require tags when a shape only lists controlIds", () => {
    expect(codes(checkAudit(diagram({}, [task]), { repoRoot: fixtureRepo() }))).toEqual([]);
  });
});

describe("evidence freshness", () => {
  const today = new Date("2026-10-19T00:00:00Z");
  const exhibit = (verified?: string): Diagram["elements"][number] => ({
    tag: "Shape",
    id: "ex",
    text: "Tracker",
    evidence: { exhibit: "Review tracker", ...(verified ? { verified } : {}) },
  });

  it("keeps a verified date inside the annual window", () => {
    expect(evidenceFreshness("2026-10-01", "2026-10-19")).toEqual({ fresh: true, ageDays: 18 });
    expect(checkAudit(diagram({}, [exhibit("2026-10-01")]), { today })).toEqual([]);
  });

  it("rejects impossible calendar dates instead of treating them as fresh", () => {
    for (const bad of ["2020-99-99", "2026-02-30", "2025-02-29"]) {
      const freshness = evidenceFreshness(bad, "2026-10-19");
      expect(freshness.fresh, bad).toBe(false);
      expect(freshness.ageDays, bad).toBeUndefined();
      expect(freshness.problem, bad).toMatch(/invalid verified date/);
      const unparsed: Diagram = {
        title: "Unparsed fixture",
        elements: [exhibit(bad)],
      };
      expect(checkAudit(unparsed, { today })[0]).toMatchObject({
        level: "error",
        code: "stale-evidence",
      });
    }
  });

  it("flags a future date, a date older than a year, and a date after the diagram was verified", () => {
    expect(checkAudit(diagram({}, [exhibit("2027-01-01")]), { today })[0]).toMatchObject({
      level: "error",
      code: "stale-evidence",
    });
    expect(checkAudit(diagram({}, [exhibit("2024-01-01")]), { today })[0]).toMatchObject({
      level: "warning",
      code: "stale-evidence",
    });
    expect(
      checkAudit(diagram({}, [exhibit("2024-01-01")]), { today, forAudit: true }).find(
        (issue) => issue.code === "stale-evidence",
      )?.level,
    ).toBe("error");
    expect(
      checkAudit(
        diagram({ audit: { lastVerified: "2026-09-01" } }, [exhibit("2026-10-01")]),
        { today },
      )[0]?.message,
    ).toMatch(/after the diagram's lastVerified 2026-09-01/);
    expect(
      checkAudit(diagram({}, [exhibit()]), { today, forAudit: true }).find(
        (issue) => issue.code === "stale-evidence",
      ),
    ).toMatchObject({ level: "warning" });
  });
});

describe("audit pack", () => {
  it("lists claimed controls against the register, with evidence freshness", () => {
    const root = fixtureRepo();
    const pack = buildAuditPack(
      diagram(
        { audit: { status: "draft", lastVerified: "2026-04-01" } },
        [
          {
            tag: "Shape",
            id: "review",
            text: "Review",
            role: "unverified",
            controlIds: ["AM-006", "CM-001"],
            evidence: { exhibit: "Review tracker 001", verified: "2024-01-01" },
            citations: [{ path: "procedures/uar.md", lines: "4", quote: "quarterly" }],
          },
          { tag: "Shape", id: "am", text: "AM-006", hostId: "review" },
        ],
      ),
      { repoRoot: root, today: TODAY },
    );
    expect(pack.coverage.registerFound).toBe(true);
    expect(pack.coverage.claimed).toEqual(["AM-006", "CM-001"]);
    expect(pack.coverage.unknown).toEqual(["CM-001"]);
    expect(pack.controls.find((control) => control.id === "AM-006")).toMatchObject({
      claimedBy: ["review", "am"],
      inRegister: true,
      frameworks: { "SOC 2": ["CC4.2", "CC6.3"], "ISO 27001": ["A.5.18", "A.5.36"] },
    });
    expect(pack.coverage.criteria["ISO 27001"]).toEqual(["A.5.18", "A.5.36"]);
    expect(pack.elements.find((element) => element.id === "review")).toMatchObject({
      role: "unverified",
      evidence: { fresh: false },
      citations: [{ path: "procedures/uar.md", lines: "4" }],
    });
    expect(pack.elements.find((element) => element.id === "review")?.hostId).toBeUndefined();
    expect(pack.elements.find((element) => element.id === "am")?.hostId).toBe("review");
    expect(formatAuditPack(pack)).toContain("CM-001 on review: not in the control register");
    expect(formatAuditPack(pack)).toContain("stale");
  });
});

describe("renderDiagram", () => {
  it("adds the audit issues to the layout issues and passes forAudit through", async () => {
    const input = {
      title: "Draft",
      audit: { status: "draft" },
      elements: [{ tag: "Shape", id: "a", text: "A", x: 0, y: 0, width: 120, height: 60 }],
    };
    expect((await renderDiagram(input)).issues).toEqual([]);
    expect(codes((await renderDiagram(input, { forAudit: true })).issues)).toContain(
      "audit-not-approved",
    );
  });
});
