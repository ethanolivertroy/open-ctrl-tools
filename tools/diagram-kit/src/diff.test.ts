import { describe, expect, it } from "vitest";

import { diffDiagrams, diffDrawioDocuments, formatDiff, formatDiffMarkdown } from "./diff.js";
import { type Diagram, parseDiagram } from "./schema.js";

function before(): Diagram {
  return parseDiagram({
    title: "Data flow",
    audit: { status: "draft", lastVerified: "2026-04-01" },
    elements: [
      { tag: "Group", id: "tb", title: "Trust boundary: AWS", role: "trust-boundary", x: 0, y: 0 },
      {
        tag: "Shape",
        id: "api",
        containerId: "tb",
        text: "API",
        x: 20,
        y: 40,
        width: 120,
        height: 60,
      },
      { tag: "Shape", id: "db", containerId: "tb", text: "Postgres", x: 200, y: 40 },
      {
        tag: "Icon",
        id: "dd",
        icon: "brand:datadog",
        texts: [{ text: "Datadog" }],
        role: "external",
      },
      {
        tag: "Relationship",
        id: "f1",
        from: "api",
        to: "db",
        label: "1. Account records (TLS)",
        dataClass: "personal",
        protection: "TLS",
        points: [
          [140, 70],
          [200, 70],
        ],
      },
      {
        tag: "Relationship",
        id: "f2",
        from: "api",
        to: "dd",
        label: "2. Logs",
        dataClass: "telemetry",
      },
    ],
  });
}

describe("diffDiagrams", () => {
  it("finds no changes when only layout moved", () => {
    const moved = before();
    moved.elements = moved.elements.map((element) =>
      element.tag === "Relationship"
        ? { ...element, points: [[0, 0]] as [number, number][] }
        : {
            ...element,
            x: 500,
            y: 500,
            ...(element.tag === "Shape" ? { width: 300, fontSize: 20 } : {}),
          },
    );
    const diff = diffDiagrams(before(), moved);
    expect(diff).toEqual({ diagram: [], added: [], removed: [], changed: [] });
    expect(formatDiff(diff)).toBe("no changes");
    expect(formatDiffMarkdown(diff)).toBe("# Diagram change log\n\nNo changes.");
  });

  it("matches elements by id and reports what an auditor cares about", () => {
    const after = before();
    after.audit = { status: "approved", approver: ["CISO"], lastVerified: "2026-04-01" };
    after.elements = [
      ...after.elements
        .filter((element) => element.id !== "f2")
        .map((element) => {
          if (element.id === "f1")
            return { ...element, protection: "TLS 1.2+", dataClass: "credentials" as const };
          if (element.id === "dd") return { ...element, containerId: "tb", role: undefined };
          if (element.id === "db")
            return { ...element, text: "Aurora Postgres", controlIds: ["CR-002"] };
          return element;
        }),
      { tag: "Shape", id: "okta", text: "Okta", role: "external" },
      {
        tag: "Relationship",
        id: "f3",
        from: "okta",
        to: "api",
        label: "3. SSO assertions",
        protocol: "SAML",
      },
    ];
    const diff = diffDiagrams(before(), after);
    expect(diff.diagram).toEqual([
      { field: "audit.status", before: "draft", after: "approved" },
      { field: "audit.approver", before: undefined, after: ["CISO"] },
    ]);
    expect(diff.added.map((element) => element.id)).toEqual(["okta", "f3"]);
    expect(diff.removed).toEqual([
      {
        id: "f2",
        tag: "Relationship",
        label: "2. Logs",
        fields: { from: "api", to: "dd", dataClass: "telemetry" },
      },
    ]);
    expect(diff.changed.map((element) => [element.id, element.changes])).toEqual([
      [
        "db",
        [
          { field: "label", before: "Postgres", after: "Aurora Postgres" },
          { field: "controlIds", before: undefined, after: ["CR-002"] },
        ],
      ],
      [
        "dd",
        [
          { field: "containerId", before: undefined, after: "tb" },
          { field: "role", before: "external", after: undefined },
        ],
      ],
      [
        "f1",
        [
          { field: "dataClass", before: "personal", after: "credentials" },
          { field: "protection", before: "TLS", after: "TLS 1.2+" },
        ],
      ],
    ]);
    expect(formatDiff(diff).split("\n")).toEqual([
      'audit.status: "draft" -> "approved"',
      'audit.approver: (unset) -> ["CISO"]',
      '+ Shape okta "Okta" (role: external)',
      '+ Relationship f3 "3. SSO assertions" (from: okta; to: api; protocol: SAML)',
      '- Relationship f2 "2. Logs" (from: api; to: dd; dataClass: telemetry)',
      '~ Shape db "Aurora Postgres"',
      '    label: "Postgres" -> "Aurora Postgres"',
      '    controlIds: (unset) -> ["CR-002"]',
      '~ Icon dd "Datadog"',
      '    containerId: (unset) -> "tb"',
      '    role: "external" -> (unset)',
      '~ Relationship f1 "1. Account records (TLS)"',
      '    dataClass: "personal" -> "credentials"',
      '    protection: "TLS" -> "TLS 1.2+"',
    ]);
    expect(formatDiffMarkdown(diff)).toBe(
      [
        "# Diagram change log",
        "",
        "2 diagram fields, 2 added, 1 removed, 3 changed.",
        "",
        "## Diagram",
        "",
        '- **audit.status:** "draft" -> "approved"',
        '- **audit.approver:** (unset) -> ["CISO"]',
        "",
        "## Added",
        "",
        '- Shape `okta` "Okta" (role: external)',
        '- Relationship `f3` "3. SSO assertions" (from: okta; to: api; protocol: SAML)',
        "",
        "## Removed",
        "",
        '- Relationship `f2` "2. Logs" (from: api; to: dd; dataClass: telemetry)',
        "",
        "## Changed",
        "",
        '### Shape `db` "Aurora Postgres"',
        "",
        '- **label:** "Postgres" -> "Aurora Postgres"',
        '- **controlIds:** (unset) -> ["CR-002"]',
        "",
        '### Icon `dd` "Datadog"',
        "",
        "- **containerId:** (unset) -> \"tb\"",
        "- **role:** \"external\" -> (unset)",
        "",
        '### Relationship `f1` "1. Account records (TLS)"',
        "",
        '- **dataClass:** "personal" -> "credentials"',
        '- **protection:** "TLS" -> "TLS 1.2+"',
      ].join("\n"),
    );
  });

  it("reports a renamed id as one element removed and another added", () => {
    const after = before();
    after.elements = after.elements.map((element) =>
      element.id === "db" ? { ...element, id: "aurora" } : element,
    );
    const diff = diffDiagrams(before(), after);
    expect(diff.removed.map((element) => element.id)).toEqual(["db"]);
    expect(diff.added.map((element) => element.id)).toEqual(["aurora"]);
  });
});

describe("diffDrawioDocuments", () => {
  const page = (name: string, id: string, label: string): string =>
    `<diagram name="${name}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>` +
    `<mxCell id="${id}" value="${label}" style="rounded=1;html=1" vertex="1" parent="1">` +
    `<mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>` +
    `</root></mxGraphModel></diagram>`;
  const file = (...pages: string[]): string => `<mxfile>${pages.join("")}</mxfile>`;

  it("reports a later page's label change against the author's id", () => {
    const before = file(page("Overview", "api", "API"), page("Detail", "db", "Postgres"));
    const after = file(page("Overview", "api", "API"), page("Detail", "db", "Aurora"));
    const diff = diffDrawioDocuments(before, after);
    expect(diff.diagram).toEqual([]);
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
    expect(diff.changed).toEqual([
      expect.objectContaining({
        id: "2 Detail/db",
        changes: [{ field: "label", before: "Postgres", after: "Aurora" }],
      }),
    ]);
    expect(formatDiff(diffDrawioDocuments(before, before))).toBe("no changes");
  });

  it("keeps a one-page diff unprefixed", () => {
    const diff = diffDrawioDocuments(file(page("Overview", "api", "API")), file(page("Overview", "api", "Gateway")));
    expect(diff.changed.map((element) => element.id)).toEqual(["api"]);
    expect(diff.changed[0]?.changes).toEqual([{ field: "label", before: "API", after: "Gateway" }]);
  });

  it("compares the named page only, and reports a page that was added or renamed", () => {
    const before = file(page("Overview", "api", "API"), page("Detail", "db", "Postgres"));
    const after = file(page("Overview", "api", "API"), page("Detail", "db", "Aurora"));
    expect(formatDiff(diffDrawioDocuments(before, after, 1))).toBe("no changes");
    expect(formatDiff(diffDrawioDocuments(before, after, "Detail"))).toContain("Aurora");

    const added = diffDrawioDocuments(file(page("Overview", "api", "API")), before);
    expect(added.diagram).toEqual([{ field: "pages", before: ["Overview"], after: ["Overview", "Detail"] }]);
    expect(added.added.map((element) => element.id)).toEqual(["2 Detail/db"]);

    const renamed = diffDrawioDocuments(before, file(page("Overview", "api", "API"), page("Appendix", "db", "Postgres")));
    expect(renamed.diagram).toEqual([
      { field: "pages", before: ["Overview", "Detail"], after: ["Overview", "Appendix"] },
    ]);
    expect(renamed.changed).toEqual([]);
  });
});
