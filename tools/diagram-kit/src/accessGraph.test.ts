import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { AccessGraphError, buildAccessGraph, type AccessFinding } from "./accessGraph.js";
import { checkAudit } from "./audit.js";
import { checkLayout } from "./check.js";
import { layoutDiagram } from "./layout.js";
import { renderDiagram } from "./index.js";
import type { Diagram, RelationshipElement } from "./schema.js";
import { tempDir } from "./testFixtures.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(packageDir, "examples", "access-graph");
const PROD = "111122223333";
const AUDIT = "444455556666";
const LEDGER = "arn:aws:s3:::northwind-payments-ledger";
const LOGS = "arn:aws:s3:::northwind-logs";

const read = (name: string): unknown => JSON.parse(readFileSync(join(fixtureDir, name), "utf8")) as unknown;

function statement(
  action: string | string[],
  resource: string | string[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { Effect: "Allow", Action: action, Resource: resource, ...extra };
}

function inline(name: string, statements: Record<string, unknown>[]): Record<string, unknown> {
  return { PolicyName: name, PolicyDocument: { Version: "2012-10-17", Statement: statements } };
}

function user(
  name: string,
  policy: Record<string, unknown>[] = [],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const path = typeof extra.Path === "string" ? extra.Path : "/";
  const body = path === "/" ? name : `${path.replace(/^\//, "")}${name}`;
  return {
    Path: path,
    UserName: name,
    Arn: `arn:aws:iam::${PROD}:user/${body}`,
    GroupList: [],
    AttachedManagedPolicies: [],
    UserPolicyList: policy,
    ...extra,
  };
}

function role(
  name: string,
  trust: Record<string, unknown>[],
  policy: Record<string, unknown>[] = [],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    Path: "/",
    RoleName: name,
    Arn: `arn:aws:iam::${PROD}:role/${name}`,
    AssumeRolePolicyDocument: { Version: "2012-10-17", Statement: trust },
    AttachedManagedPolicies: [],
    RolePolicyList: policy,
    ...extra,
  };
}

function account(parts: {
  users?: Record<string, unknown>[];
  groups?: Record<string, unknown>[];
  roles?: Record<string, unknown>[];
  policies?: Record<string, unknown>[];
  truncated?: boolean;
}): Record<string, unknown> {
  return {
    UserDetailList: parts.users ?? [],
    GroupDetailList: parts.groups ?? [],
    RoleDetailList: parts.roles ?? [],
    Policies: parts.policies ?? [],
    IsTruncated: parts.truncated ?? false,
  };
}

function graph(aws: unknown, targets: string[] = [LEDGER], extra: Parameters<typeof buildAccessGraph>[0] = {}) {
  return buildAccessGraph({ aws, targets, ...extra });
}

function ids(diagram: Diagram): string[] {
  return diagram.elements.map((element) => element.id);
}

function resourceId(target: string): string {
  const hash = createHash("sha256").update(target.toLowerCase()).digest("hex").slice(0, 10);
  return `resource-${slug(target).slice(0, 60)}--${hash}`;
}

function oktaGroupId(name: string, providerId: string): string {
  const hash = createHash("sha256").update(providerId.toLowerCase()).digest("hex").slice(0, 10);
  return `okta-group-${slug(name).slice(0, 60)}--${hash}`;
}

function rel(diagram: Diagram, from: string, to: string): RelationshipElement | undefined {
  return edgesBetween(diagram, from, to)[0];
}

function edgesBetween(diagram: Diagram, from: string, to: string): RelationshipElement[] {
  return diagram.elements.filter(
    (element): element is RelationshipElement =>
      element.tag === "Relationship" && element.from === from && element.to === to,
  );
}

function kinds(findings: AccessFinding[]): string[] {
  return findings.map((finding) => `${finding.kind}:${finding.who}`).sort();
}

const saml = {
  Effect: "Allow",
  Principal: { Federated: `arn:aws:iam::${PROD}:saml-provider/Okta` },
  Action: "sts:AssumeRoleWithSAML",
  Condition: { StringEquals: { "SAML:aud": "https://signin.aws.amazon.com/saml" } },
};

describe("access graph", () => {
  it("draws a direct allow and treats admin star as reaching the resource", () => {
    const reader = graph(
      account({
        users: [user("reader", [inline("read", [statement(["s3:GetObject", "s3:ListBucket"], [LEDGER, `${LEDGER}/*`])])])],
      }),
    );
    expect(kinds(reader.findings)).toEqual(["direct:reader"]);
    expect(rel(reader.diagram, `user-${PROD}-reader`, resourceId(LEDGER))?.label).toContain("s3:GetObject");

    const admin = graph(account({ users: [user("root", [inline("all", [statement("*", "*")])])]}));
    expect(admin.findings[0]?.detail).toContain("admin (*)");
  });

  it("does not treat list, describe, or another service's create as access to the bucket", () => {
    const listed = graph(
      account({ users: [user("lister", [inline("list", [statement("s3:ListAllMyBuckets", "*")])])]}),
    );
    expect(listed.findings).toEqual([]);
    const created = graph(
      account({ users: [user("maker", [inline("fn", [statement("lambda:CreateFunction", "*")])])]}),
    );
    expect(created.findings).toEqual([]);
  });

  it("lets an explicit deny win, including a URL-encoded policy document", () => {
    const denied = graph(
      account({
        users: [
          user("blocked", [
            inline("both", [
              statement("s3:*", "*"),
              { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] },
            ]),
          ]),
        ],
      }),
    );
    expect(denied.findings).toEqual([]);

    const encoded = encodeURIComponent(
      JSON.stringify({ Version: "2012-10-17", Statement: [statement("s3:GetObject", `${LEDGER}/*`)] }),
    );
    const decoded = graph(account({ users: [user("encoded", [{ PolicyName: "enc", PolicyDocument: encoded }])] }));
    expect(kinds(decoded.findings)).toEqual(["direct:encoded"]);
  });

  it("intersects a permissions boundary and marks a missing boundary document unverified", () => {
    const boundaryArn = `arn:aws:iam::${PROD}:policy/LogsOnly`;
    const logsOnly = {
      PolicyName: "LogsOnly",
      Arn: boundaryArn,
      DefaultVersionId: "v1",
      PolicyVersionList: [
        {
          VersionId: "v1",
          IsDefaultVersion: true,
          Document: { Version: "2012-10-17", Statement: [statement(["s3:GetObject", "s3:ListBucket"], [LOGS, `${LOGS}/*`])] },
        },
      ],
    };
    const bounded = graph(
      account({
        users: [
          user("bounded", [inline("wide", [statement("s3:*", "*")])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [logsOnly],
      }),
    );
    expect(bounded.findings).toEqual([]);

    const logs = graph(
      account({
        users: [
          user("bounded", [inline("wide", [statement("s3:*", "*")])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [logsOnly],
      }),
      [LOGS],
    );
    expect(logs.findings[0]?.detail).toContain("s3:GetObject");
    expect(logs.findings[0]?.detail).not.toContain("admin");

    const missing = graph(
      account({
        users: [
          user("unknown-boundary", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])], {
            PermissionsBoundary: { PermissionsBoundaryArn: `arn:aws:iam::${PROD}:policy/NotInExport` },
          }),
        ],
      }),
    );
    expect(missing.findings[0]?.kind).toBe("conditional");
    expect(missing.findings[0]?.detail).toContain("(unverified)");
    const edge = rel(missing.diagram, `user-${PROD}-unknown-boundary`, resourceId(LEDGER));
    expect(edge?.lineStyle).toBe("dotted");
    expect(edge?.role).toBe("unverified");
  });

  it("does not let a group admin pass a boundary that only allows the logs bucket", () => {
    const boundaryArn = `arn:aws:iam::${PROD}:policy/LogsOnly`;
    const result = graph(
      account({
        groups: [
          {
            GroupName: "ProdAdmins",
            Arn: `arn:aws:iam::${PROD}:group/ProdAdmins`,
            GroupPolicyList: [inline("admin", [statement("*", "*")])],
            AttachedManagedPolicies: [],
          },
        ],
        users: [
          user("member", [], {
            GroupList: ["ProdAdmins"],
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [
          {
            PolicyName: "LogsOnly",
            Arn: boundaryArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("s3:GetObject", `${LOGS}/*`)] },
              },
            ],
          },
        ],
      }),
    );
    expect(ids(result.diagram)).not.toContain(`user-${PROD}-member`);
    expect(kinds(result.findings).some((item) => item.endsWith(":member"))).toBe(false);
  });

  it("draws a cross-account assume only when the caller may call sts:AssumeRole", () => {
    const payments = role(
      "PaymentsRead",
      [
        saml,
        {
          Effect: "Allow",
          Principal: { AWS: `arn:aws:iam::${AUDIT}:role/SecurityBreakGlass` },
          Action: "sts:AssumeRole",
        },
      ],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const breaker = {
      ...role("SecurityBreakGlass", [saml], [
        inline("assume", [statement("sts:AssumeRole", `arn:aws:iam::${PROD}:role/PaymentsRead`)]),
      ]),
      Arn: `arn:aws:iam::${AUDIT}:role/SecurityBreakGlass`,
    };
    const both = graph(account({ roles: [payments, breaker] }));
    expect(kinds(both.findings)).toContain("cross-account:SecurityBreakGlass");
    const edge = rel(both.diagram, `role-${AUDIT}-securitybreakglass`, `role-${PROD}-paymentsread`);
    expect(edge?.lineStyle).toBe("dashed");
    expect(edge?.role).toBe("external");
    expect(edge?.label).toBe("cross-account assume");

    const nobody = {
      ...role("Nobody", [saml], []),
      Arn: `arn:aws:iam::${AUDIT}:role/Nobody`,
    };
    const trustOnly = graph(
      account({
        roles: [
          role(
            "PaymentsRead",
            [{ Effect: "Allow", Principal: { AWS: `arn:aws:iam::${AUDIT}:role/Nobody` }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
          nobody,
        ],
      }),
    );
    expect(trustOnly.findings.some((finding) => finding.who === "Nobody" && finding.kind === "cross-account")).toBe(false);
    expect(rel(trustOnly.diagram, `role-${AUDIT}-nobody`, `role-${PROD}-paymentsread`)?.label).toBe("trust only (unverified)");
  });

  it("names an account root when the other account's identity policies are not in the export", () => {
    const result = graph(
      account({
        roles: [
          role(
            "PaymentsRead",
            [{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::999988887777:root" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
      }),
    );
    expect(result.findings.some((finding) => finding.who === "Account 999988887777" && finding.kind === "cross-account")).toBe(
      true,
    );
    expect(result.diagram.elements.some((element) => element.tag === "Shape" && element.texts?.some((text) => text.text.includes("not in export")))).toBe(
      true,
    );
  });

  it("counts PassRole only together with a launch action, and UpdateAssumeRolePolicy as escalation", () => {
    const exec = role(
      "LambdaExec",
      [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const launched = graph(
      account({
        users: [
          user("svc-ci", [
            inline("ship", [
              statement("iam:PassRole", `arn:aws:iam::${PROD}:role/LambdaExec`),
              statement("lambda:CreateFunction", "*"),
            ]),
          ]),
        ],
        roles: [exec],
      }),
    );
    expect(kinds(launched.findings)).toContain("escalation:svc-ci");
    expect(rel(launched.diagram, `user-${PROD}-svc-ci`, `role-${PROD}-lambdaexec`)?.label).toContain("PassRole");

    const passOnly = graph(
      account({
        users: [user("passer", [inline("pass", [statement("iam:PassRole", `arn:aws:iam::${PROD}:role/LambdaExec`)])])],
        roles: [exec],
      }),
    );
    expect(kinds(passOnly.findings).some((item) => item.includes("passer"))).toBe(false);

    const writer = graph(
      account({
        users: [
          user("rewriter", [
            inline("trust", [statement("iam:UpdateAssumeRolePolicy", `arn:aws:iam::${PROD}:role/LambdaExec`)]),
          ]),
        ],
        roles: [exec],
      }),
    );
    expect(kinds(writer.findings)).toContain("escalation:rewriter");

    const versionPolicyArn = `arn:aws:iam::${PROD}:policy/PaymentsReadPolicy`;
    const version = graph(
      account({
        users: [
          user("versioner", [inline("ver", [statement("iam:CreatePolicyVersion", versionPolicyArn)])], {
            AttachedManagedPolicies: [{ PolicyName: "PaymentsReadPolicy", PolicyArn: versionPolicyArn }],
          }),
        ],
        roles: [exec],
      }),
    );
    expect(rel(version.diagram, `user-${PROD}-versioner`, resourceId(LEDGER))?.label).toContain("CreatePolicyVersion");
  });

  it("links an Okta group id to the role in a roleArn,samlProviderArn pair", () => {
    const result = buildAccessGraph({
      aws: account({
        roles: [role("ProdAdmin", [saml], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])])],
      }),
      okta: {
        groups: [
          {
            id: "00gADMIN",
            profile: { name: "aws-prod-admins" },
            users: [{ id: "00uada", profile: { login: "ada@northwind.example", firstName: "Ada", lastName: "North" } }],
          },
        ],
        apps: [
          {
            label: "AWS Production",
            name: "amazon_aws",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [
              {
                id: "00gADMIN",
                profile: {
                  role: `arn:aws:iam::${PROD}:role/ProdAdmin,arn:aws:iam::${PROD}:saml-provider/Okta`,
                },
              },
            ],
          },
        ],
      },
      targets: [LEDGER],
    });
    expect(kinds(result.findings)).toEqual(["direct:Ada North"]);
    const edge = rel(result.diagram, oktaGroupId("aws-prod-admins", "00gADMIN"), `role-${PROD}-prodadmin`);
    expect(edge?.label).toBe("SAML via AWS Production");
    expect(edge?.lineStyle).toBeUndefined();
  });

  it("draws a non-audience condition as unverified and keeps a SAML audience check solid", () => {
    const tagged = graph(
      account({
        roles: [
          role("ContractorRead", [saml], [
            inline("tagged", [
              statement(["s3:GetObject"], `${LEDGER}/*`, {
                Condition: { StringEquals: { "aws:PrincipalTag/tier": "contractor" } },
              }),
            ]),
          ]),
        ],
      }),
    );
    expect(tagged.findings[0]?.kind).toBe("conditional");
    expect(tagged.findings[0]?.detail).toContain("(unverified)");

    const subject = buildAccessGraph({
      aws: account({
        roles: [
          role(
            "ProdAdmin",
            [
              {
                ...saml,
                Condition: {
                  StringEquals: {
                    "SAML:aud": "https://signin.aws.amazon.com/saml",
                    "SAML:sub": "ada@northwind.example",
                  },
                },
              },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
      }),
      okta: {
        groups: [
          {
            id: "00gADMIN",
            profile: { name: "aws-prod-admins" },
            users: [{ id: "00uada", profile: { login: "ada@northwind.example", firstName: "Ada", lastName: "North" } }],
          },
        ],
        apps: [
          {
            label: "AWS Production",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [
              {
                id: "00gADMIN",
                profile: { role: `arn:aws:iam::${PROD}:role/ProdAdmin,arn:aws:iam::${PROD}:saml-provider/Okta` },
              },
            ],
          },
        ],
      },
      targets: [LEDGER],
    });
    expect(rel(subject.diagram, oktaGroupId("aws-prod-admins", "00gADMIN"), `role-${PROD}-prodadmin`)?.label).toBe(
      "SAML via AWS Production (unverified)",
    );
    expect(subject.findings.find((finding) => finding.who === "Ada North")?.kind).toBe("conditional");

    const mfaTrust = buildAccessGraph({
      aws: account({
        roles: [
          role(
            "ProdAdmin",
            [
              {
                ...saml,
                Condition: {
                  StringEquals: { "SAML:aud": "https://signin.aws.amazon.com/saml" },
                  Bool: { "aws:MultiFactorAuthPresent": "true" },
                },
              },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
      }),
      okta: {
        groups: [
          {
            id: "00gADMIN",
            profile: { name: "aws-prod-admins" },
            users: [{ id: "00uada", profile: { login: "ada@northwind.example", firstName: "Ada", lastName: "North" } }],
          },
        ],
        apps: [
          {
            label: "AWS Production",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [{ id: "00gADMIN", profile: { role: `arn:aws:iam::${PROD}:role/ProdAdmin` } }],
          },
        ],
      },
      targets: [LEDGER],
    });
    expect(rel(mfaTrust.diagram, oktaGroupId("aws-prod-admins", "00gADMIN"), `role-${PROD}-prodadmin`)?.label).toContain("(unverified)");
  });

  it("drops identities with no path to the named resource", () => {
    const result = graph(
      account({
        users: [
          user("payer", [inline("pay", [statement("s3:GetObject", `${LEDGER}/*`)])]),
          user("logger", [inline("logs", [statement("s3:GetObject", `${LOGS}/*`)])]),
        ],
      }),
    );
    expect(ids(result.diagram)).toContain(`user-${PROD}-payer`);
    expect(ids(result.diagram)).not.toContain(`user-${PROD}-logger`);
  });

  it("collapses a shared path on the picture and still names every person", () => {
    const people = ["gina", "hiro", "june", "ken", "lila", "mo", "ned"];
    const result = buildAccessGraph({
      aws: account({
        roles: [role("Read", [saml], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])])],
      }),
      okta: {
        groups: [
          {
            id: "00greaders",
            profile: { name: "readers" },
            users: people.map((name) => ({
              id: `00u${name}`,
              profile: { login: `${name}@northwind.example`, firstName: name, lastName: "Example" },
            })),
          },
        ],
        apps: [
          {
            label: "AWS",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [{ id: "00greaders", profile: { role: `arn:aws:iam::${PROD}:role/Read` } }],
          },
        ],
      },
      targets: [LEDGER],
    });
    expect(result.diagram.elements.some((element) => element.tag === "Shape" && element.texts?.[0]?.text === "7 users")).toBe(
      true,
    );
    expect(people.every((name) => result.findings.some((finding) => finding.who === `${name} Example`))).toBe(true);
    expect(result.omitted).toBe(0);

    const expanded = buildAccessGraph({
      aws: account({
        roles: [role("Read", [saml], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])])],
      }),
      okta: {
        groups: [
          {
            id: "00greaders",
            profile: { name: "readers" },
            users: people.map((name) => ({
              id: `00u${name}`,
              profile: { login: `${name}@northwind.example`, firstName: name, lastName: "Example" },
            })),
          },
        ],
        apps: [
          {
            label: "AWS",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [{ id: "00greaders", profile: { role: `arn:aws:iam::${PROD}:role/Read` } }],
          },
        ],
      },
      targets: [LEDGER],
      expandUsers: true,
    });
    expect(
      people.every((name) =>
        ids(expanded.diagram).some((id) => id.startsWith(`okta-user-${name}-northwind-example--`)),
      ),
    ).toBe(true);
  });

  it("omits service-linked roles unless asked, and does not invent a path for an unknown managed policy", () => {
    const linked = role(
      "AWSServiceRoleForSupport",
      [{ Effect: "Allow", Principal: { Service: "support.amazonaws.com" }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
      { Path: "/aws-service-role/support.amazonaws.com/" },
    );
    const hidden = graph(account({ roles: [linked] }));
    expect(ids(hidden.diagram).some((id) => id.includes("support"))).toBe(false);
    const shown = graph(account({ roles: [linked] }), [LEDGER], { includeServiceLinked: true });
    expect(ids(shown.diagram).some((id) => id.includes("awsserviceroleforsupport"))).toBe(true);

    const unknown = graph(
      account({
        users: [
          user("ec2", [], {
            AttachedManagedPolicies: [
              { PolicyName: "AmazonEC2FullAccess", PolicyArn: "arn:aws:iam::aws:policy/AmazonEC2FullAccess" },
            ],
          }),
        ],
      }),
    );
    expect(unknown.findings).toEqual([]);
    expect(unknown.diagram.source?.notes).toEqual(expect.arrayContaining([expect.stringContaining("AmazonEC2FullAccess")]));
  });

  it("notes a truncated export and stays deterministic", () => {
    const payload = account({
      users: [user("reader", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])])],
      truncated: true,
    });
    const first = graph(payload);
    const second = graph(payload);
    expect(first.diagram.source?.notes).toEqual(expect.arrayContaining([expect.stringContaining("IsTruncated")]));
    expect(JSON.stringify(first.diagram)).toBe(JSON.stringify(second.diagram));
    expect(JSON.stringify(first.findings)).toBe(JSON.stringify(second.findings));
  });

  it("treats power user as S3 access and not as an IAM escalation", () => {
    const result = graph(
      account({
        users: [
          user("power", [], {
            AttachedManagedPolicies: [
              { PolicyName: "PowerUserAccess", PolicyArn: "arn:aws:iam::aws:policy/PowerUserAccess" },
            ],
          }),
        ],
      }),
    );
    expect(result.findings[0]?.kind).toBe("direct");
    expect(result.findings[0]?.detail).toContain("power user (not iam)");
    expect(result.diagram.elements.some((element) => element.tag === "Relationship" && element.role === undefined && element.label?.includes("iam:"))).toBe(
      false,
    );
  });

  it("shows admins and cross-account trusts when no target is named", () => {
    const result = buildAccessGraph({
      aws: account({
        users: [
          user("admin", [inline("all", [statement("*", "*")])]),
          user("reader", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
        ],
      }),
    });
    expect(ids(result.diagram)).toContain(`user-${PROD}-admin`);
    expect(ids(result.diagram)).not.toContain(`user-${PROD}-reader`);
    expect(result.diagram.source?.notes).toEqual(expect.arrayContaining([expect.stringContaining("No target was named")]));
    expect(result.findings).toEqual([]);
  });

  it("refuses an empty export and a focused graph past 80 nodes", () => {
    expect(() => buildAccessGraph({})).toThrow(AccessGraphError);
    const users = Array.from({ length: 81 }, (_, index) =>
      user(`person${index}`, [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
    );
    expect(() => graph(account({ users }), [LEDGER], { expandUsers: true, collapseAt: 100 })).toThrow(/above 80/);
  });

  it("does not treat a role trust policy as permission to assume other roles", () => {
    const attackerArn = `arn:aws:iam::${PROD}:role/Attacker`;
    const result = graph(
      account({
        roles: [
          role(
            "Victim",
            [{ Effect: "Allow", Principal: { AWS: attackerArn }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
          role("Attacker", [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }], []),
        ],
      }),
    );
    expect(rel(result.diagram, `role-${PROD}-attacker`, `role-${PROD}-victim`)?.label).toBe("trust only (unverified)");
  });

  it("reads a policy whose Statement is one object, and prefers a customer document over a managed-policy name", () => {
    const single = graph(
      account({
        users: [
          user("solo", [
            {
              PolicyName: "one",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: { Effect: "Allow", Action: "s3:GetObject", Resource: `${LEDGER}/*` },
              },
            },
          ]),
        ],
      }),
    );
    expect(kinds(single.findings)).toEqual(["direct:solo"]);

    const customerArn = `arn:aws:iam::${PROD}:policy/AdministratorAccess`;
    const named = graph(
      account({
        users: [
          user("narrow", [], {
            AttachedManagedPolicies: [{ PolicyName: "AdministratorAccess", PolicyArn: customerArn }],
          }),
        ],
        policies: [
          {
            PolicyName: "AdministratorAccess",
            Arn: customerArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("s3:GetObject", `${LOGS}/*`)] },
              },
            ],
          },
        ],
      }),
    );
    expect(named.findings).toEqual([]);
  });

  it("keeps a PassRole escalation when more than four roles match, and an AddUserToGroup hop", () => {
    const lambdaTrust = { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" };
    const roles = ["A", "B", "C", "D", "E"].map((name) =>
      role(name, [lambdaTrust], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
    );
    const many = graph(
      account({
        roles,
        users: [
          user("launcher", [
            inline("ship", [
              statement(
                "iam:PassRole",
                roles.map((item) => String(item.Arn)),
              ),
              statement("lambda:CreateFunction", "*"),
            ]),
          ]),
        ],
      }),
    );
    expect(kinds(many.findings)).toContain("escalation:launcher");
    expect(rel(many.diagram, `user-${PROD}-launcher`, resourceId(LEDGER))?.label).toContain("PassRole");

    const grouped = graph(
      account({
        groups: [
          {
            GroupName: "Readers",
            Arn: `arn:aws:iam::${PROD}:group/Readers`,
            GroupPolicyList: [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
            AttachedManagedPolicies: [],
          },
        ],
        users: [
          user("joiner", [
            inline("join", [statement("iam:AddUserToGroup", `arn:aws:iam::${PROD}:group/Readers`)]),
          ]),
        ],
      }),
    );
    expect(kinds(grouped.findings)).toContain("escalation:joiner");
  });

  it("collapses a multi-match hop only onto targets those identities reach", () => {
    const lambdaTrust = { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" };
    const ledgerRoles = ["A", "B", "C", "D", "E"].map((name) =>
      role(name, [lambdaTrust], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
    );
    const passed = graph(
      account({
        roles: [
          ...ledgerRoles,
          role("Logs", [lambdaTrust], [inline("read", [statement("s3:GetObject", `${LOGS}/*`)])]),
        ],
        users: [
          user("launcher", [
            inline("ship", [
              statement(
                "iam:PassRole",
                ledgerRoles.map((item) => String(item.Arn)),
              ),
              statement("lambda:CreateFunction", "*"),
            ]),
          ]),
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(rel(passed.diagram, `user-${PROD}-launcher`, resourceId(LEDGER))?.label).toContain("PassRole");
    expect(rel(passed.diagram, `user-${PROD}-launcher`, resourceId(LOGS))).toBeUndefined();
    expect(passed.findings.filter((finding) => finding.who === "launcher").map((finding) => finding.target)).toEqual([
      LEDGER,
    ]);

    const readers = ["ada", "bea"].map((name) => user(name, [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]));
    const written = graph(
      account({
        users: [
          ...readers,
          user("logs", [inline("read", [statement("s3:GetObject", `${LOGS}/*`)])]),
          user("editor", [
            inline("write", [
              statement(
                "iam:CreateAccessKey",
                readers.map((item) => String(item.Arn)),
              ),
            ]),
          ]),
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(rel(written.diagram, `user-${PROD}-editor`, resourceId(LEDGER))?.label).toContain("CreateAccessKey");
    expect(rel(written.diagram, `user-${PROD}-editor`, resourceId(LOGS))).toBeUndefined();
    expect(written.findings.filter((finding) => finding.who === "editor").map((finding) => finding.target)).toEqual([
      LEDGER,
    ]);
  });

  it("does not call a group administrator an escalation because they also hold PassRole", () => {
    const result = graph(
      account({
        groups: [
          {
            GroupName: "ProdAdmins",
            Arn: `arn:aws:iam::${PROD}:group/ProdAdmins`,
            GroupPolicyList: [inline("admin", [statement("*", "*")])],
            AttachedManagedPolicies: [],
          },
        ],
        roles: [
          role(
            "LambdaExec",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("member", [
            inline("ship", [
              statement("iam:PassRole", `arn:aws:iam::${PROD}:role/LambdaExec`),
              statement("lambda:CreateFunction", "*"),
            ]),
          ], { GroupList: ["ProdAdmins"] }),
        ],
      }),
    );
    expect(kinds(result.findings)).toContain("direct:member");
    expect(kinds(result.findings).some((item) => item.startsWith("escalation:"))).toBe(false);
  });

  it("lets a deny on the user block a group allow, and a group deny block the user's own allow", () => {
    const deny = { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] };
    const readers = {
      GroupName: "Readers",
      Arn: `arn:aws:iam::${PROD}:group/Readers`,
      GroupPolicyList: [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
      AttachedManagedPolicies: [],
    };
    const blockers = {
      GroupName: "Blockers",
      Arn: `arn:aws:iam::${PROD}:group/Blockers`,
      GroupPolicyList: [inline("no", [deny])],
      AttachedManagedPolicies: [],
    };
    const userDenied = graph(
      account({
        groups: [readers],
        users: [user("member", [inline("no", [deny])], { GroupList: ["Readers"] })],
      }),
    );
    expect(userDenied.findings).toEqual([]);
    const groupDenied = graph(
      account({
        groups: [blockers],
        users: [user("member", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])], { GroupList: ["Blockers"] })],
      }),
    );
    expect(groupDenied.findings).toEqual([]);
  });

  it("does not inherit a group path to a resource the member denies", () => {
    const readers = {
      GroupName: "Readers",
      Arn: `arn:aws:iam::${PROD}:group/Readers`,
      GroupPolicyList: [
        inline("read", [statement("s3:GetObject", [`${LEDGER}/*`, `${LOGS}/*`])]),
      ],
      AttachedManagedPolicies: [],
    };
    const result = graph(
      account({
        groups: [readers],
        users: [
          user(
            "member",
            [inline("no", [{ Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] }])],
            { GroupList: ["Readers"] },
          ),
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(result.findings.filter((finding) => finding.who === "member").map((finding) => finding.target)).toEqual([
      LOGS,
    ]);
  });

  it("treats query, invoke, and publish on a star resource as access", () => {
    const table = `arn:aws:dynamodb:us-east-1:${PROD}:table/Ledger`;
    const queried = graph(
      account({ users: [user("reader", [inline("q", [statement("dynamodb:Query", "*")])])]}),
      [table],
    );
    expect(kinds(queried.findings)).toEqual(["direct:reader"]);

    const fn = `arn:aws:lambda:us-east-1:${PROD}:function:charge`;
    const invoked = graph(
      account({ users: [user("caller", [inline("call", [statement("lambda:InvokeFunction", "*")])])]}),
      [fn],
    );
    expect(kinds(invoked.findings)).toEqual(["direct:caller"]);

    const listed = graph(
      account({ users: [user("lister", [inline("list", [statement("dynamodb:ListTables", "*")])])]}),
      [table],
    );
    expect(listed.findings).toEqual([]);
  });

  it("does not draw an account root for an account whose identity policies are already in the export", () => {
    const result = graph(
      account({
        roles: [
          role(
            "Local",
            [{ Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:root` }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [user("bystander", [inline("logs", [statement("s3:GetObject", `${LOGS}/*`)])])],
      }),
    );
    expect(kinds(result.findings)).toEqual(["direct:Local"]);
    expect(
      result.diagram.elements.some(
        (element) => element.tag === "Shape" && element.texts?.some((text) => text.text.startsWith("Account ")),
      ),
    ).toBe(false);
  });

  it("draws a conditional assume when the role trusts the account root", () => {
    const roleArn = `arn:aws:iam::${PROD}:role/PaymentsRead`;
    const trusted = role(
      "PaymentsRead",
      [{ Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:root` }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const mfa = statement("sts:AssumeRole", roleArn, {
      Condition: { Bool: { "aws:MultiFactorAuthPresent": "true" } },
    });
    const both = graph(
      account({
        roles: [trusted],
        users: [
          user("solid", [inline("assume", [statement("sts:AssumeRole", roleArn)])]),
          user("mfa", [inline("assume", [mfa])]),
        ],
      }),
    );
    expect(rel(both.diagram, `user-${PROD}-solid`, `role-${PROD}-paymentsread`)?.label).toBe("assume role");
    expect(rel(both.diagram, `user-${PROD}-mfa`, `role-${PROD}-paymentsread`)?.label).toBe(
      "assume role (unverified)",
    );
    expect(kinds(both.findings)).toEqual(["conditional:mfa", "direct:solid"]);

    const onlyMfa = graph(
      account({
        roles: [trusted],
        users: [user("mfa", [inline("assume", [mfa])])],
      }),
    );
    expect(kinds(onlyMfa.findings)).toEqual(["conditional:mfa"]);
    expect(
      onlyMfa.diagram.elements.some(
        (element) => element.tag === "Shape" && element.texts?.some((text) => text.text.startsWith("Account ")),
      ),
    ).toBe(false);
  });

  it("keeps separate stand-ins when two collapsed cohorts share only their first hop", () => {
    const only = ["gina", "hiro", "june", "ken", "lila", "mo", "ned"];
    const both = ["ada", "bea", "cy", "dee", "eli", "fay", "gus"];
    const person = (name: string) => ({
      id: `00u${name}`,
      profile: { login: `${name}@northwind.example`, firstName: name, lastName: "Example" },
    });
    const result = buildAccessGraph({
      aws: account({
        roles: [
          role("Aaa", [saml], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
          role("Mmm", [saml], [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
        ],
      }),
      okta: {
        groups: [
          { id: "00gonly", profile: { name: "only" }, users: only.map(person) },
          { id: "00gboth", profile: { name: "both" }, users: both.map(person) },
        ],
        apps: [
          {
            label: "AWS",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [
              { id: "00gonly", profile: { role: `arn:aws:iam::${PROD}:role/Aaa` } },
              { id: "00gboth", profile: { role: `arn:aws:iam::${PROD}:role/Aaa,arn:aws:iam::${PROD}:saml-provider/Okta` } },
              { id: "00gboth", profile: { role: `arn:aws:iam::${PROD}:role/Mmm,arn:aws:iam::${PROD}:saml-provider/Okta` } },
            ],
          },
        ],
      },
      targets: [LEDGER],
    });
    const standIns = result.diagram.elements.filter(
      (element) => element.tag === "Shape" && element.texts?.[0]?.text === "7 users",
    );
    expect(standIns).toHaveLength(2);
    expect([...only, ...both].every((name) => result.findings.some((finding) => finding.who === `${name} Example`))).toBe(true);
  });

  it("does not draw a PassRole star when no role in the export can reach the target", () => {
    const result = graph(
      account({
        users: [
          user("launcher", [
            inline("ship", [statement("iam:PassRole", "*"), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
        roles: [
          role(
            "Unrelated",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("logs", [statement("s3:GetObject", `${LOGS}/*`)])],
          ),
        ],
      }),
    );
    expect(result.findings).toEqual([]);
  });

  it("lets a bucket deny override an admin star, and a deny block assume and PassRole", () => {
    const bucketDeny = { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] };
    const admin = graph(
      account({
        users: [user("root", [inline("all", [statement("*", "*")]), inline("no", [bucketDeny])])],
      }),
    );
    expect(kinds(admin.findings)).toEqual(["escalation:root"]);
    expect(rel(admin.diagram, `user-${PROD}-root`, resourceId(LEDGER))?.label).toBe("iam:*");

    const roleArn = `arn:aws:iam::${PROD}:role/LambdaExec`;
    const exec = role(
      "LambdaExec",
      [
        { Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:user/caller` }, Action: "sts:AssumeRole" },
        { Effect: "Deny", Principal: { AWS: `arn:aws:iam::${PROD}:user/blocked` }, Action: "sts:AssumeRole" },
      ],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const assumed = graph(
      account({
        roles: [exec],
        users: [
          user("caller", [
            inline("assume", [statement("sts:AssumeRole", roleArn)]),
            inline("no", [{ Effect: "Deny", Action: "sts:AssumeRole", Resource: roleArn }]),
          ]),
          user("blocked", [inline("assume", [statement("sts:AssumeRole", roleArn)])]),
          user("launcher", [
            inline("ship", [statement("iam:PassRole", roleArn), statement("lambda:CreateFunction", "*")]),
            inline("no", [{ Effect: "Deny", Action: "iam:PassRole", Resource: roleArn }]),
          ]),
        ],
      }),
    );
    expect(rel(assumed.diagram, `user-${PROD}-caller`, `role-${PROD}-lambdaexec`)?.label).toBe("trust only (unverified)");
    expect(rel(assumed.diagram, `user-${PROD}-blocked`, `role-${PROD}-lambdaexec`)).toBeUndefined();
    expect(kinds(assumed.findings).some((item) => item.startsWith("escalation:launcher"))).toBe(false);
  });

  it("keeps admin on a resource the identity still administers when another target is denied", () => {
    const bucketDeny = { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] };
    const result = graph(
      account({
        users: [user("root", [inline("all", [statement("*", "*")]), inline("no", [bucketDeny])])],
      }),
      [LEDGER, LOGS],
    );
    expect(kinds(result.findings)).toEqual(["direct:root", "escalation:root"]);
    expect(result.findings.find((finding) => finding.target === LOGS)?.detail).toContain("admin (*)");
    expect(result.findings.find((finding) => finding.target === LEDGER)?.detail).toBe("iam:*");
    const logsId = ids(result.diagram).find((id) => id.startsWith(`resource-${slug(LOGS).slice(0, 60)}--`))!;
    const ledgerId = ids(result.diagram).find((id) => id.startsWith(`resource-${slug(LEDGER).slice(0, 60)}--`))!;
    expect(edgesBetween(result.diagram, `user-${PROD}-root`, logsId).map((edge) => edge.label)).toEqual([
      "admin (*)",
    ]);
    expect(edgesBetween(result.diagram, `user-${PROD}-root`, ledgerId).map((edge) => edge.label)).toEqual([
      "iam:*",
    ]);
  });

  it("keeps admin (*) when a short PassRole hop also reaches that resource", () => {
    const bucketDeny = { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] };
    const roleArn = `arn:aws:iam::${PROD}:role/LambdaExec`;
    const exec = role(
      "LambdaExec",
      [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", [`${LEDGER}/*`, `${LOGS}/*`])])],
    );
    const result = graph(
      account({
        roles: [exec],
        users: [
          user("root", [
            inline("all", [statement("*", "*")]),
            inline("no", [bucketDeny]),
            inline("ship", [statement("iam:PassRole", roleArn), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
      }),
      [LEDGER, LOGS],
    );
    const logs = result.findings.find((finding) => finding.who === "root" && finding.target === LOGS);
    const ledger = result.findings.find((finding) => finding.who === "root" && finding.target === LEDGER);
    expect(logs).toMatchObject({ kind: "direct", detail: "admin (*)" });
    expect(ledger?.kind).toBe("escalation");
    expect(rel(result.diagram, `user-${PROD}-root`, `role-${PROD}-lambdaexec`)?.label).toContain("PassRole");

    const logsOnly = graph(
      account({
        roles: [
          role(
            "LambdaExec",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LOGS}/*`)])],
          ),
        ],
        users: [
          user("root", [
            inline("all", [statement("*", "*")]),
            inline("no", [bucketDeny]),
            inline("ship", [statement("iam:PassRole", roleArn), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(rel(logsOnly.diagram, `user-${PROD}-root`, `role-${PROD}-lambdaexec`)).toBeUndefined();
    expect(logsOnly.findings.find((finding) => finding.who === "root" && finding.target === LOGS)?.detail).toBe(
      "admin (*)",
    );
  });

  it("covers a leading action wildcard and a NotResource permissions boundary", () => {
    const denied = graph(
      account({
        users: [
          user("reader", [
            inline("read", [statement("s3:GetObject", `${LEDGER}/*`)]),
            inline("no", [{ Effect: "Deny", Action: "*:Get*", Resource: "*" }]),
          ]),
        ],
      }),
    );
    expect(denied.findings).toEqual([]);

    const starred = graph(
      account({
        users: [user("reader", [inline("read", [statement("*:Get*", `${LEDGER}/*`)])])],
      }),
    );
    expect(kinds(starred.findings)).toEqual(["direct:reader"]);

    const boundaryArn = `arn:aws:iam::${PROD}:policy/ExceptLogs`;
    const boundary = {
      PolicyName: "ExceptLogs",
      Arn: boundaryArn,
      DefaultVersionId: "v1",
      PolicyVersionList: [
        {
          VersionId: "v1",
          IsDefaultVersion: true,
          Document: {
            Version: "2012-10-17",
            Statement: [{ Effect: "Allow", Action: "s3:GetObject", NotResource: [LOGS, `${LOGS}/*`] }],
          },
        },
      ],
    };
    const allowed = graph(
      account({
        users: [
          user("bounded", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [boundary],
      }),
    );
    expect(kinds(allowed.findings)).toEqual(["direct:bounded"]);

    const excluded = graph(
      account({
        users: [
          user("bounded", [inline("read", [{ Effect: "Allow", Action: "s3:GetObject", NotResource: `${LOGS}/*` }])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [
          {
            ...boundary,
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: {
                  Version: "2012-10-17",
                  Statement: [{ Effect: "Allow", Action: "s3:GetObject", NotResource: [LEDGER, `${LEDGER}/*`] }],
                },
              },
            ],
          },
        ],
      }),
    );
    expect(excluded.findings).toEqual([]);
  });

  it("lets a service deny override admin star when the target is a bucket name", () => {
    const bucketDeny = { Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] };
    const named = graph(
      account({
        users: [user("root", [inline("all", [statement("*", "*")]), inline("no", [bucketDeny])])],
      }),
      ["northwind-payments-ledger"],
    );
    expect(kinds(named.findings)).toEqual(["escalation:root"]);
    expect(named.findings[0]?.detail).toBe("iam:*");
  });

  it("treats an account id and its root ARN as the same trust deny", () => {
    const roleArn = `arn:aws:iam::${PROD}:role/AuditRead`;
    const auditor = user("auditor", [inline("assume", [statement("sts:AssumeRole", roleArn)])], {
      Arn: `arn:aws:iam::${AUDIT}:user/auditor`,
    });
    const outsider = user("outsider", [inline("assume", [statement("sts:AssumeRole", roleArn)])]);
    const trusted = (allow: string, deny: string) =>
      role(
        "AuditRead",
        [
          { Effect: "Allow", Principal: { AWS: allow }, Action: "sts:AssumeRole" },
          { Effect: "Deny", Principal: { AWS: deny }, Action: "sts:AssumeRole" },
          { Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:user/outsider` }, Action: "sts:AssumeRole" },
        ],
        [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
      );
    const deniedAccount = graph(
      account({ roles: [trusted(`arn:aws:iam::${AUDIT}:root`, AUDIT)], users: [auditor, outsider] }),
    );
    expect(kinds(deniedAccount.findings)).toEqual(["direct:outsider"]);
    const deniedRoot = graph(
      account({ roles: [trusted(AUDIT, `arn:aws:iam::${AUDIT}:root`)], users: [auditor, outsider] }),
    );
    expect(kinds(deniedRoot.findings)).toEqual(["direct:outsider"]);
  });

  it("does not hop to an identity excluded by NotResource", () => {
    const roleArn = `arn:aws:iam::${PROD}:role/LambdaExec`;
    const exec = role(
      "LambdaExec",
      [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const passed = graph(
      account({
        roles: [exec],
        users: [
          user("launcher", [
            inline("ship", [
              statement("iam:PassRole", "*", { NotResource: roleArn }),
              statement("lambda:CreateFunction", "*"),
            ]),
          ]),
        ],
      }),
    );
    expect(kinds(passed.findings)).toEqual(["direct:LambdaExec"]);

    const readerArn = `arn:aws:iam::${PROD}:user/reader`;
    const editorArn = `arn:aws:iam::${PROD}:user/editor`;
    const written = graph(
      account({
        users: [
          user("reader", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
          user("editor", [
            inline("write", [statement("iam:AttachUserPolicy", "*", { NotResource: [readerArn, editorArn] })]),
          ]),
          user("keymaker", [
            inline("keys", [statement("iam:CreateAccessKey", "*", { NotResource: readerArn })]),
          ]),
        ],
      }),
    );
    expect(kinds(written.findings)).toEqual(["direct:reader"]);

    const assumed = graph(
      account({
        roles: [
          role(
            "LambdaExec",
            [{ Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:root` }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("caller", [inline("assume", [statement("sts:AssumeRole", "*", { NotResource: roleArn })])]),
          user("peer", [inline("assume", [statement("sts:AssumeRole", roleArn)])]),
        ],
      }),
    );
    expect(kinds(assumed.findings)).toEqual(["direct:peer"]);
  });

  it("drops a launch or policy-version hop that a deny removes, and a conditional launch stays unverified", () => {
    const roleArn = `arn:aws:iam::${PROD}:role/LambdaExec`;
    const exec = role(
      "LambdaExec",
      [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
      [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
    );
    const deniedLaunch = graph(
      account({
        roles: [exec],
        users: [
          user("launcher", [
            inline("ship", [statement("iam:PassRole", roleArn), statement("lambda:CreateFunction", "*")]),
            inline("no", [{ Effect: "Deny", Action: "lambda:CreateFunction", Resource: "*" }]),
          ]),
        ],
      }),
    );
    expect(kinds(deniedLaunch.findings)).toEqual(["direct:LambdaExec"]);

    const conditionalLaunch = graph(
      account({
        roles: [exec],
        users: [
          user("launcher", [
            inline("ship", [
              statement("iam:PassRole", roleArn),
              statement("lambda:CreateFunction", "*", {
                Condition: { StringEquals: { "aws:RequestedRegion": "us-east-1" } },
              }),
            ]),
          ]),
        ],
      }),
    );
    expect(kinds(conditionalLaunch.findings)).toEqual(["conditional:launcher"]);

    const editableArn = `arn:aws:iam::${PROD}:policy/EditablePolicy`;
    const versioned = graph(
      account({
        users: [
          user("editor", [inline("ver", [statement("iam:CreatePolicyVersion", "*")])], {
            AttachedManagedPolicies: [{ PolicyName: "EditablePolicy", PolicyArn: editableArn }],
          }),
        ],
      }),
    );
    expect(kinds(versioned.findings)).toEqual(["escalation:editor"]);
    const unattachedVersion = graph(
      account({
        users: [user("editor", [inline("ver", [statement("iam:CreatePolicyVersion", editableArn)])])],
        policies: [
          {
            PolicyName: "EditablePolicy",
            Arn: editableArn,
            AttachmentCount: 0,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("s3:ListAllMyBuckets", "*")] },
              },
            ],
          },
        ],
      }),
    );
    expect(unattachedVersion.findings).toEqual([]);
    const versionDenied = graph(
      account({
        users: [
          user("editor", [
            inline("ver", [statement("iam:CreatePolicyVersion", "*")]),
            inline("no", [{ Effect: "Deny", Action: "iam:CreatePolicyVersion", Resource: "*" }]),
          ], {
            AttachedManagedPolicies: [{ PolicyName: "EditablePolicy", PolicyArn: editableArn }],
          }),
        ],
      }),
    );
    expect(versionDenied.findings).toEqual([]);
  });

  it("does not keep a membership edge when the user denies the group's escalation", () => {
    const shipperPolicyArn = `arn:aws:iam::${PROD}:policy/ShipperPolicy`;
    const group = {
      GroupName: "Shippers",
      Arn: `arn:aws:iam::${PROD}:group/Shippers`,
      GroupPolicyList: [inline("ver", [statement("iam:CreatePolicyVersion", "*")])],
      AttachedManagedPolicies: [{ PolicyName: "ShipperPolicy", PolicyArn: shipperPolicyArn }],
    };
    const deny = { Effect: "Deny", Action: "iam:CreatePolicyVersion", Resource: "*" };
    const result = graph(
      account({
        groups: [group],
        users: [
          user("blocked", [inline("no", [deny])], { GroupList: ["Shippers"] }),
          user("open", [], { GroupList: ["Shippers"] }),
        ],
      }),
    );
    expect(kinds(result.findings)).toEqual(["escalation:open"]);
    expect(rel(result.diagram, `user-${PROD}-blocked`, `group-${PROD}-shippers`)).toBeUndefined();
  });

  it("renders the Northwind fixture and passes layout and role checks", async () => {
    const built = buildAccessGraph({
      aws: [read("prod.iam.json"), read("audit.iam.json")],
      okta: read("okta.json"),
      targets: [LEDGER],
      sources: ["prod.iam.json", "audit.iam.json", "okta.json"],
    });
    expect(kinds(built.findings)).toEqual([
      "cross-account:Sam Idris",
      "direct:Ada North",
      "direct:Cara West",
      "direct:Diego Sol",
      "direct:legacy-admin",
      "escalation:Frank Hale",
      "escalation:svc-ci",
      "conditional:Ivy Quinn",
    ].sort());
    expect(ids(built.diagram).some((id) => id.includes("erin-northwind-example"))).toBe(false);
    expect(ids(built.diagram)).not.toContain(`user-${PROD}-blocked-reader`);
    expect(ids(built.diagram).some((id) => id.includes("all-employees"))).toBe(false);
    expect(built.diagram.audit?.classification).toBe("confidential");
    expect(built.diagram.audit?.status).toBe("draft");
    expect(built.diagram.elements.some((element) => element.tag === "Textbox" && element.id === "classification")).toBe(true);

    const layout = await layoutDiagram(built.diagram);
    const issues = checkLayout(built.diagram, layout);
    expect(issues.map((issue) => `${issue.level}:${issue.code}:${issue.message}`)).toEqual([]);
    expect(checkAudit(built.diagram).filter((issue) => issue.code === "dashed-without-role")).toEqual([]);

    const rendered = await renderDiagram(built.diagram, { format: "png", scale: 2 });
    expect(rendered.issues).toEqual([]);
    expect(rendered.png?.byteLength).toBeGreaterThan(1000);
  });

  it("keeps distinct identities and targets whose names normalize to the same slug", () => {
    const dotBucket = "arn:aws:s3:::northwind.data";
    const dashBucket = "arn:aws:s3:::northwind-data";
    const samlTrust = [
      {
        Effect: "Allow",
        Principal: { Federated: `arn:aws:iam::${PROD}:saml-provider/Okta` },
        Action: "sts:AssumeRoleWithSAML",
        Condition: { StringEquals: { "SAML:aud": "https://signin.aws.amazon.com/saml" } },
      },
    ];
    const result = buildAccessGraph({
      aws: account({
        groups: [
          {
            GroupName: "ops.admins",
            Arn: `arn:aws:iam::${PROD}:group/ops.admins`,
            AttachedManagedPolicies: [],
            GroupPolicyList: [inline("read", [statement("s3:GetObject", `${dotBucket}/*`)])],
          },
          {
            GroupName: "ops-admins",
            Arn: `arn:aws:iam::${PROD}:group/ops-admins`,
            AttachedManagedPolicies: [],
            GroupPolicyList: [],
          },
        ],
        users: [
          user("alice.smith", [inline("read", [statement("s3:GetObject", `${dotBucket}/*`)])]),
          user("alice-smith", []),
          user("bob", [], { GroupList: ["ops.admins"] }),
          user("carol", [], { GroupList: ["ops-admins"] }),
        ],
        roles: [
          role("App.Read", samlTrust, [inline("read", [statement("s3:GetObject", `${dashBucket}/*`)])]),
          role("App-Read", samlTrust, []),
        ],
      }),
      okta: {
        groups: [
          {
            id: "00gdot",
            profile: { name: "aws.prod" },
            users: [{ id: "00u1", profile: { login: "dan.lee@northwind.example", firstName: "Dan", lastName: "Dot" } }],
          },
          {
            id: "00gdash",
            profile: { name: "aws-prod" },
            users: [{ id: "00u2", profile: { login: "dan-lee@northwind.example", firstName: "Dan", lastName: "Dash" } }],
          },
        ],
        apps: [
          {
            label: "AWS",
            settings: { app: { identityProviderArn: `arn:aws:iam::${PROD}:saml-provider/Okta` } },
            groups: [
              { id: "00gdot", profile: { role: `arn:aws:iam::${PROD}:role/App.Read` } },
              { id: "00gdash", profile: { role: `arn:aws:iam::${PROD}:role/App-Read` } },
            ],
          },
        ],
      },
      targets: [dotBucket, dashBucket],
    });
    expect(kinds(result.findings)).toEqual(["direct:Dan Dot", "direct:alice.smith", "direct:bob"]);
    expect(ids(result.diagram).filter((id) => id.startsWith("resource-"))).toHaveLength(2);
    expect(ids(result.diagram)).not.toContain(`user-${PROD}-alice-smith`);
    expect(ids(result.diagram)).not.toContain(`user-${PROD}-carol`);
  });

  it("matches IAM single-character ? wildcards in actions, resources, and denies", () => {
    const reports1 = "arn:aws:s3:::reports-1";
    const reports12 = "arn:aws:s3:::reports-12";
    const matched = graph(
      account({
        users: [
          user("reader", [inline("read", [statement("s3:Get?bject", "arn:aws:s3:::reports-?/*")])]),
          user("blocked", [
            inline("allow", [statement("s3:GetObject", "arn:aws:s3:::reports-?/*")]),
            inline("deny", [{ Effect: "Deny", Action: "s3:Get?bject", Resource: "arn:aws:s3:::reports-?/*" }]),
          ]),
        ],
      }),
      [reports1, reports12],
    );
    expect(matched.findings).toEqual([
      expect.objectContaining({ kind: "direct", who: "reader", target: reports1 }),
    ]);
  });

  it("applies NotAction exclusions to the target's service", () => {
    const dynamo = `arn:aws:dynamodb:us-east-1:${PROD}:table/orders`;
    const excluded = graph(
      account({
        users: [
          user("non-s3", [
            inline("exclude", [{ Effect: "Allow", NotAction: ["s3:*", "iam:*", "sts:*"], Resource: "*" }]),
          ]),
        ],
      }),
      [LEDGER, dynamo],
    );
    expect(excluded.findings).toEqual([
      expect.objectContaining({ kind: "direct", who: "non-s3", target: dynamo }),
    ]);
  });

  it("preserves conditional grants when a permissions boundary also has unconditional gates", () => {
    const boundaryArn = `arn:aws:iam::${PROD}:policy/MixedBoundary`;
    const mixedBoundary = {
      PolicyName: "MixedBoundary",
      Arn: boundaryArn,
      DefaultVersionId: "v1",
      PolicyVersionList: [
        {
          VersionId: "v1",
          IsDefaultVersion: true,
          Document: {
            Version: "2012-10-17",
            Statement: [
              statement("s3:GetObject", `${LOGS}/*`),
              statement("s3:GetObject", `${LEDGER}/*`, {
                Condition: { StringEquals: { "aws:PrincipalTag/env": "prod" } },
              }),
            ],
          },
        },
      ],
    };
    const result = graph(
      account({
        users: [
          user("reader", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [mixedBoundary],
      }),
      [LEDGER],
    );
    expect(result.findings).toEqual([
      expect.objectContaining({ kind: "conditional", who: "reader", target: LEDGER }),
    ]);
    const edge = rel(result.diagram, `user-${PROD}-reader`, resourceId(LEDGER));
    expect(edge?.lineStyle).toBe("dotted");
    expect(edge?.role).toBe("unverified");
  });

  it("indexes managed policies from all AWS payloads before resolving identities", () => {
    const policyArn = `arn:aws:iam::${PROD}:policy/ReadLedger`;
    const page1 = account({
      users: [
        user("reader", [], {
          AttachedManagedPolicies: [{ PolicyName: "ReadLedger", PolicyArn: policyArn }],
        }),
      ],
    });
    const page2 = account({
      policies: [
        {
          PolicyName: "ReadLedger",
          Arn: policyArn,
          DefaultVersionId: "v1",
          PolicyVersionList: [
            {
              VersionId: "v1",
              IsDefaultVersion: true,
              Document: { Version: "2012-10-17", Statement: [statement("s3:GetObject", `${LEDGER}/*`)] },
            },
          ],
        },
      ],
    });
    const split = graph([page1, page2], [LEDGER]);
    expect(kinds(split.findings)).toEqual(["direct:reader"]);
  });

  it("preserves overlapping wildcard actions and resources in permissions boundaries", () => {
    const reportsProd = "arn:aws:s3:::reports-prod";
    const reportsDev = "arn:aws:s3:::reports-dev";
    const logsProd = "arn:aws:s3:::logs-prod";
    const boundaryArn = `arn:aws:iam::${PROD}:policy/OverlapBoundary`;
    const overlapBoundary = {
      PolicyName: "OverlapBoundary",
      Arn: boundaryArn,
      DefaultVersionId: "v1",
      PolicyVersionList: [
        {
          VersionId: "v1",
          IsDefaultVersion: true,
          Document: {
            Version: "2012-10-17",
            Statement: [
              statement("s3:*Object", "arn:aws:s3:::*-prod/*"),
              statement(["iam:*Role", "lambda:CreateFunction"], "*"),
            ],
          },
        },
      ],
    };
    const roleArn = `arn:aws:iam::${PROD}:role/Worker`;
    const result = graph(
      account({
        users: [
          user("reader", [inline("read", [statement("s3:Get*", "arn:aws:s3:::reports-*/*")])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
          user("lister", [inline("list", [statement("s3:List*", "*")])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
          user(
            "launcher",
            [inline("launch", [statement("iam:Pass*", roleArn), statement("lambda:CreateFunction", "*")])],
            { PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn } },
          ),
        ],
        roles: [
          role(
            "Worker",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${reportsDev}/*`)])],
          ),
        ],
        policies: [overlapBoundary],
      }),
      [reportsProd, reportsDev, logsProd],
    );
    expect(result.findings).toEqual([
      expect.objectContaining({ kind: "escalation", who: "launcher", target: reportsDev }),
      expect.objectContaining({ kind: "direct", who: "reader", target: reportsProd }),
    ]);
  });

  it("enforces explicit denies on conditional AssumeRole and SAML trust policies", () => {
    const roleArn = `arn:aws:iam::${PROD}:role/ProtectedRead`;
    const assumed = graph(
      account({
        roles: [
          role(
            "ProtectedRead",
            [{ Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:root` }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("blocked-mfa", [
            inline("conditional-allow", [
              statement("sts:AssumeRole", roleArn, { Condition: { Bool: { "aws:MultiFactorAuthPresent": "true" } } }),
            ]),
            inline("deny", [{ Effect: "Deny", Action: "sts:AssumeRole", Resource: roleArn }]),
          ]),
        ],
      }),
      [LEDGER],
    );
    expect(assumed.findings.filter((finding) => finding.who === "blocked-mfa")).toEqual([]);
    expect(rel(assumed.diagram, `user-${PROD}-blocked-mfa`, `role-${PROD}-protectedread`)).toBeUndefined();

    const providerArn = `arn:aws:iam::${PROD}:saml-provider/Okta`;
    const samlDenied = buildAccessGraph({
      aws: account({
        roles: [
          role(
            "SamlBlockedByProvider",
            [
              saml,
              { Effect: "Deny", Principal: { Federated: providerArn }, Action: "sts:AssumeRoleWithSAML" },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
          role(
            "SamlBlockedByStar",
            [saml, { Effect: "Deny", Principal: "*", Action: "sts:AssumeRoleWithSAML" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
      }),
      okta: {
        groups: [
          {
            id: "00gblocked",
            profile: { name: "blocked" },
            users: [{ id: "00u1", profile: { login: "ada@northwind.example", firstName: "Ada", lastName: "North" } }],
          },
        ],
        apps: [
          {
            label: "AWS",
            settings: { app: { identityProviderArn: providerArn } },
            groups: [
              { id: "00gblocked", profile: { role: `arn:aws:iam::${PROD}:role/SamlBlockedByProvider` } },
              { id: "00gblocked", profile: { role: `arn:aws:iam::${PROD}:role/SamlBlockedByStar` } },
            ],
          },
        ],
      },
      targets: [LEDGER],
    });
    expect(samlDenied.findings.filter((finding) => finding.who === "Ada North")).toEqual([]);
    expect(rel(samlDenied.diagram, oktaGroupId("blocked", "00gblocked"), `role-${PROD}-samlblockedbyprovider`)).toBeUndefined();
    expect(rel(samlDenied.diagram, oktaGroupId("blocked", "00gblocked"), `role-${PROD}-samlblockedbystar`)).toBeUndefined();

    // A SAML-only Deny to Principal: "*" must not block ordinary sts:AssumeRole paths.
    const mixedTrust = graph(
      account({
        roles: [
          role(
            "AssumeOnly",
            [
              { Effect: "Allow", Principal: { AWS: `arn:aws:iam::${PROD}:root` }, Action: "sts:AssumeRole" },
              { Effect: "Deny", Principal: "*", Action: "sts:AssumeRoleWithSAML" },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [user("caller", [inline("assume", [statement("sts:AssumeRole", `arn:aws:iam::${PROD}:role/AssumeOnly`)])])],
      }),
      [LEDGER],
    );
    expect(kinds(mixedTrust.findings)).toEqual(["direct:caller"]);
  });

  it("requires same-account ownership or verified path before confirming direct access to account-qualified ARNs", () => {
    const auditLambda = `arn:aws:lambda:us-east-1:${AUDIT}:function:reports`;
    const adminOnly = graph(
      [
        account({
          users: [user("prod-admin", [inline("all", [statement("*", "*")])])],
        }),
        account({
          users: [
            {
              Path: "/",
              UserName: "audit-admin",
              Arn: `arn:aws:iam::${AUDIT}:user/audit-admin`,
              GroupList: [],
              AttachedManagedPolicies: [],
              UserPolicyList: [inline("all", [statement("*", "*")])],
            },
          ],
        }),
      ],
      [auditLambda],
    );
    expect(kinds(adminOnly.findings)).toEqual(["direct:audit-admin"]);

    const explicitInvoker = graph(
      account({
        users: [user("prod-invoker", [inline("invoke", [statement("lambda:InvokeFunction", auditLambda)])])],
      }),
      [auditLambda],
    );
    expect(kinds(explicitInvoker.findings)).toEqual(["conditional:prod-invoker"]);
  });

  it("only flags boundary removal when a removable boundary restricts target-reaching permissions", () => {
    const bare = graph(
      account({
        users: [user("no-boundary", [inline("del", [statement("iam:DeleteUserPermissionsBoundary", "*")])])],
      }),
      [LEDGER],
    );
    expect(bare.findings).toEqual([]);

    const boundaryArn = `arn:aws:iam::${PROD}:policy/LeakyBoundary`;
    const leakyBoundary = {
      PolicyName: "LeakyBoundary",
      Arn: boundaryArn,
      DefaultVersionId: "v1",
      PolicyVersionList: [
        {
          VersionId: "v1",
          IsDefaultVersion: true,
          Document: {
            Version: "2012-10-17",
            Statement: [
              statement("s3:GetObject", `${LOGS}/*`),
              statement("iam:DeleteUserPermissionsBoundary", "*"),
            ],
          },
        },
      ],
    };
    const selfEscape = graph(
      account({
        users: [
          user(
            "escapee",
            [
              inline("read", [statement("s3:GetObject", `${LEDGER}/*`)]),
              inline("del", [statement("iam:DeleteUserPermissionsBoundary", "*")]),
            ],
            { PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn } },
          ),
        ],
        policies: [leakyBoundary],
      }),
      [LEDGER],
    );
    expect(selfEscape.findings).toEqual([
      expect.objectContaining({
        kind: "escalation",
        who: "escapee",
        target: LEDGER,
        detail: "DeleteUserPermissionsBoundary",
      }),
    ]);
  });

  it("detects self-scoped policy writes while respecting boundaries and denies", () => {
    const selfArn = `arn:aws:iam::${PROD}:user/editor`;
    const allowed = graph(
      account({
        users: [user("editor", [inline("put", [statement("iam:PutUserPolicy", selfArn)])])],
      }),
      [LEDGER],
    );
    expect(allowed.findings).toEqual([
      expect.objectContaining({ kind: "escalation", who: "editor", target: LEDGER, detail: "PutUserPolicy" }),
    ]);

    const boundaryArn = `arn:aws:iam::${PROD}:policy/LogsOnlyPut`;
    const bounded = graph(
      account({
        users: [
          user("editor", [inline("put", [statement("iam:PutUserPolicy", selfArn)])], {
            PermissionsBoundary: { PermissionsBoundaryArn: boundaryArn },
          }),
        ],
        policies: [
          {
            PolicyName: "LogsOnlyPut",
            Arn: boundaryArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: {
                  Version: "2012-10-17",
                  Statement: [statement("s3:GetObject", `${LOGS}/*`), statement("iam:PutUserPolicy", "*")],
                },
              },
            ],
          },
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(bounded.findings).toEqual([
      expect.objectContaining({ kind: "escalation", who: "editor", target: LOGS, detail: "PutUserPolicy" }),
    ]);

    const denied = graph(
      account({
        users: [
          user("editor", [
            inline("put", [statement("iam:PutUserPolicy", selfArn)]),
            inline("no-ledger", [{ Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] }]),
          ]),
        ],
      }),
      [LEDGER],
    );
    expect(denied.findings).toEqual([]);

    const wildcardBoundaryArn = `arn:aws:iam::${PROD}:policy/PutOnlyBoundary`;
    const wildcardBounded = graph(
      account({
        users: [
          user("editor", [inline("put", [statement("iam:PutUserPolicy", "*")])], {
            PermissionsBoundary: { PermissionsBoundaryArn: wildcardBoundaryArn },
          }),
        ],
        policies: [
          {
            PolicyName: "PutOnlyBoundary",
            Arn: wildcardBoundaryArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("iam:PutUserPolicy", "*")] },
              },
            ],
          },
        ],
      }),
      [LEDGER],
    );
    expect(wildcardBounded.findings).toEqual([]);

    // Policy writes on an unassumable role and user-only actions like CreateAccessKey on roles do not escalate.
    const lambdaRoleArn = `arn:aws:iam::${PROD}:role/LambdaReader`;
    const unusable = graph(
      account({
        roles: [
          role(
            "LambdaReader",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("role-writer", [inline("put", [statement("iam:PutRolePolicy", lambdaRoleArn)])]),
          user("key-maker", [inline("key", [statement("iam:CreateAccessKey", "*")])]),
        ],
      }),
      [LEDGER],
    );
    expect(unusable.findings.filter((finding) => finding.who === "role-writer")).toEqual([]);
    expect(unusable.findings.filter((finding) => finding.who === "key-maker")).toEqual([]);

    // DeleteUserPolicy cannot remove a managed-policy deny or an inherited group deny.
    const denyPolicyArn = `arn:aws:iam::${PROD}:policy/DenyLedger`;
    const managedDeny = graph(
      account({
        users: [
          user(
            "editor",
            [
              inline("put", [statement(["iam:PutUserPolicy", "iam:DeleteUserPolicy"], selfArn)]),
            ],
            { AttachedManagedPolicies: [{ PolicyName: "DenyLedger", PolicyArn: denyPolicyArn }] },
          ),
        ],
        policies: [
          {
            PolicyName: "DenyLedger",
            Arn: denyPolicyArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: {
                  Version: "2012-10-17",
                  Statement: [{ Effect: "Deny", Action: "s3:*", Resource: [LEDGER, `${LEDGER}/*`] }],
                },
              },
            ],
          },
        ],
      }),
      [LEDGER],
    );
    expect(managedDeny.findings).toEqual([]);

    // Finding a pivot to one target still evaluates remaining escalation mechanisms for other targets.
    const readerArn = `arn:aws:iam::${PROD}:user/ledger-reader`;
    const callerArn = `arn:aws:iam::${PROD}:user/multi`;
    const multiTarget = graph(
      account({
        users: [
          user("ledger-reader", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
          user("multi", [
            inline("both", [
              statement("iam:CreateAccessKey", readerArn),
              statement("iam:PutUserPolicy", callerArn),
            ]),
          ]),
        ],
      }),
      [LEDGER, LOGS],
    );
    expect(
      multiTarget.findings.filter((finding) => finding.who === "multi").map((finding) => `${finding.kind}:${finding.target}`).sort(),
    ).toEqual([`escalation:${LOGS}`, `escalation:${LEDGER}`]);
  });

  it("only flags SetDefaultPolicyVersion when an attached policy has an inactive target-reaching version", () => {
    const singleArn = `arn:aws:iam::${PROD}:policy/ListOnly`;
    const singleVersion = graph(
      account({
        users: [
          user("switcher", [inline("ver", [statement("iam:SetDefaultPolicyVersion", singleArn)])], {
            AttachedManagedPolicies: [{ PolicyName: "ListOnly", PolicyArn: singleArn }],
          }),
        ],
        policies: [
          {
            PolicyName: "ListOnly",
            Arn: singleArn,
            DefaultVersionId: "v1",
            PolicyVersionList: [
              {
                VersionId: "v1",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("s3:ListAllMyBuckets", "*")] },
              },
            ],
          },
        ],
      }),
      [LEDGER],
    );
    expect(singleVersion.findings).toEqual([]);

    const rollbackArn = `arn:aws:iam::${PROD}:policy/RollbackRead`;
    const rollback = graph(
      account({
        users: [
          user("switcher", [inline("ver", [statement("iam:SetDefaultPolicyVersion", rollbackArn)])], {
            AttachedManagedPolicies: [{ PolicyName: "RollbackRead", PolicyArn: rollbackArn }],
          }),
        ],
        policies: [
          {
            PolicyName: "RollbackRead",
            Arn: rollbackArn,
            DefaultVersionId: "v2",
            PolicyVersionList: [
              {
                VersionId: "v2",
                IsDefaultVersion: true,
                Document: { Version: "2012-10-17", Statement: [statement("s3:ListAllMyBuckets", "*")] },
              },
              {
                VersionId: "v1",
                IsDefaultVersion: false,
                Document: { Version: "2012-10-17", Statement: [statement("s3:GetObject", `${LEDGER}/*`)] },
              },
            ],
          },
        ],
      }),
      [LEDGER],
    );
    expect(rollback.findings).toEqual([
      expect.objectContaining({
        kind: "escalation",
        who: "switcher",
        target: LEDGER,
        detail: "SetDefaultPolicyVersion",
      }),
    ]);
  });

  it("rejects cross-account PassRole and verifies the passed role trusts the launch service", () => {
    const auditRoleArn = `arn:aws:iam::${AUDIT}:role/AuditLambdaExec`;
    const crossAccountPass = graph(
      [
        account({
          users: [
            user("prod-launcher", [
              inline("pass", [statement("iam:PassRole", auditRoleArn), statement("lambda:CreateFunction", "*")]),
            ]),
          ],
        }),
        account({
          roles: [
            {
              Path: "/",
              RoleName: "AuditLambdaExec",
              Arn: auditRoleArn,
              AssumeRolePolicyDocument: {
                Version: "2012-10-17",
                Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
              },
              AttachedManagedPolicies: [],
              RolePolicyList: [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
            },
          ],
        }),
      ],
      [LEDGER],
    );
    expect(crossAccountPass.findings.filter((finding) => finding.who === "prod-launcher")).toEqual([]);

    const ec2RoleArn = `arn:aws:iam::${PROD}:role/Ec2Only`;
    const condLambdaArn = `arn:aws:iam::${PROD}:role/CondLambda`;
    const deniedLambdaArn = `arn:aws:iam::${PROD}:role/DeniedLambda`;
    const serviceCheck = graph(
      account({
        roles: [
          role(
            "Ec2Only",
            [{ Effect: "Allow", Principal: { Service: "ec2.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
          role(
            "CondLambda",
            [
              {
                Effect: "Allow",
                Principal: { Service: "lambda.amazonaws.com" },
                Action: "sts:AssumeRole",
                Condition: { StringEquals: { "aws:SourceAccount": PROD } },
              },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
          role(
            "DeniedLambda",
            [
              { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" },
              { Effect: "Deny", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" },
            ],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("wrong-service", [
            inline("pass", [statement("iam:PassRole", ec2RoleArn), statement("lambda:CreateFunction", "*")]),
          ]),
          user("cond-service", [
            inline("pass", [statement("iam:PassRole", condLambdaArn), statement("lambda:CreateFunction", "*")]),
          ]),
          user("denied-service", [
            inline("pass", [statement("iam:PassRole", deniedLambdaArn), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
      }),
      [LEDGER],
    );
    expect(serviceCheck.findings.filter((finding) => finding.who === "wrong-service")).toEqual([]);
    expect(serviceCheck.findings.filter((finding) => finding.who === "denied-service")).toEqual([]);
    expect(serviceCheck.findings.filter((finding) => finding.who === "cond-service")).toEqual([
      expect.objectContaining({ kind: "conditional", who: "cond-service", target: LEDGER }),
    ]);
  });

  it("keeps collapsed pivot and PassRole escalations unverified when downstream target access is conditional", () => {
    const cond = { Condition: { Bool: { "aws:MultiFactorAuthPresent": "true" } } };
    const peerAArn = `arn:aws:iam::${PROD}:user/peer-a`;
    const peerBArn = `arn:aws:iam::${PROD}:user/peer-b`;
    const solidPeerArn = `arn:aws:iam::${PROD}:user/peer-solid`;
    const gatedRoleArn = `arn:aws:iam::${PROD}:role/GatedReader`;

    // Collapsed multi-peer pivot: both peers only reach LEDGER conditionally (one directly, one via conditional assume).
    const allConditionalPivot = graph(
      account({
        roles: [
          role(
            "GatedReader",
            [{ Effect: "Allow", Principal: { AWS: peerBArn }, Action: "sts:AssumeRole", ...cond }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("peer-a", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`, cond)])]),
          user("peer-b", [inline("assume", [statement("sts:AssumeRole", gatedRoleArn)])]),
          user("pivoter", [
            inline("keys", [statement("iam:CreateAccessKey", [peerAArn, peerBArn])]),
          ]),
        ],
      }),
      [LEDGER],
    );
    const condEdge = rel(allConditionalPivot.diagram, `user-${PROD}-pivoter`, resourceId(LEDGER));
    expect(condEdge?.role).toBe("unverified");
    expect(condEdge?.label).toContain("(unverified)");
    expect(allConditionalPivot.findings.filter((finding) => finding.who === "pivoter")).toEqual([
      expect.objectContaining({ kind: "conditional", who: "pivoter", target: LEDGER }),
    ]);

    // Collapsed multi-peer pivot: adding one peer with unconditional reach keeps the collapsed edge solid.
    const mixedPivot = graph(
      account({
        users: [
          user("peer-a", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`, cond)])]),
          user("peer-solid", [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])]),
          user("pivoter", [
            inline("keys", [statement("iam:CreateAccessKey", [peerAArn, solidPeerArn])]),
          ]),
        ],
      }),
      [LEDGER],
    );
    const solidPivotEdge = rel(mixedPivot.diagram, `user-${PROD}-pivoter`, resourceId(LEDGER));
    expect(solidPivotEdge?.role).not.toBe("unverified");
    expect(mixedPivot.findings.filter((finding) => finding.who === "pivoter")).toEqual([
      expect.objectContaining({ kind: "escalation", who: "pivoter", target: LEDGER }),
    ]);

    // Collapsed PassRole (>4 roles): when all 5 roles reach LEDGER only conditionally, stay unverified.
    const condRoles = [1, 2, 3, 4, 5].map((n) =>
      role(
        `CondExec${n}`,
        [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
        [inline("read", [statement("s3:GetObject", `${LEDGER}/*`, cond)])],
      ),
    );
    const allConditionalPass = graph(
      account({
        roles: condRoles,
        users: [
          user("launcher", [
            inline("ship", [statement("iam:PassRole", "*"), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
      }),
      [LEDGER],
    );
    const condPassEdge = rel(allConditionalPass.diagram, `user-${PROD}-launcher`, resourceId(LEDGER));
    expect(condPassEdge?.role).toBe("unverified");
    expect(condPassEdge?.label).toContain("(unverified)");
    expect(allConditionalPass.findings.filter((finding) => finding.who === "launcher")).toEqual([
      expect.objectContaining({ kind: "conditional", who: "launcher", target: LEDGER }),
    ]);

    // Collapsed PassRole (>4 roles): if even one of the 5 roles has unconditional reach, stay solid escalation.
    const mixedPass = graph(
      account({
        roles: [
          ...condRoles.slice(0, 4),
          role(
            "SolidExec5",
            [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
            [inline("read", [statement("s3:GetObject", `${LEDGER}/*`)])],
          ),
        ],
        users: [
          user("launcher", [
            inline("ship", [statement("iam:PassRole", "*"), statement("lambda:CreateFunction", "*")]),
          ]),
        ],
      }),
      [LEDGER],
    );
    const solidPassEdge = rel(mixedPass.diagram, `user-${PROD}-launcher`, resourceId(LEDGER));
    expect(solidPassEdge?.role).not.toBe("unverified");
    expect(mixedPass.findings.filter((finding) => finding.who === "launcher")).toEqual([
      expect.objectContaining({ kind: "escalation", who: "launcher", target: LEDGER }),
    ]);
  });

  it("runs the access-graph command on the fixture", { timeout: 60_000 }, () => {
    const dir = tempDir("access-graph");
    const out = join(dir, "who.json");
    const bin = join(packageDir, "bin", "diagram-kit");
    execFileSync(
      bin,
      [
        "access-graph",
        "--aws",
        join(fixtureDir, "prod.iam.json"),
        "--aws",
        join(fixtureDir, "audit.iam.json"),
        "--okta",
        join(fixtureDir, "okta.json"),
        "--target",
        LEDGER,
        "-o",
        out,
        "--render",
        "--strict",
      ],
      { stdio: "pipe" },
    );
    const diagram = JSON.parse(readFileSync(out, "utf8")) as Diagram;
    expect(diagram.source?.tool).toBe("access-graph");
    expect(readFileSync(join(dir, "who.png")).byteLength).toBeGreaterThan(1000);
  });

  it("refuses a credential file without printing the secret", () => {
    const dir = tempDir("access-graph-secret");
    const secret = join(dir, "keys.json");
    writeFileSync(secret, '{"SecretAccessKey":"AKIAEXAMPLESECRET"}');
    const result = spawnSync(
      join(packageDir, "bin", "diagram-kit"),
      ["access-graph", "--aws", secret, "-o", join(dir, "no.json")],
      { encoding: "utf8" },
    );
    expect(result.status).not.toBe(0);
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    expect(output).toContain("credential");
    expect(output).not.toContain("AKIAEXAMPLESECRET");
  });
});

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
