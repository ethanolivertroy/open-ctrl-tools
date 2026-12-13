import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkAudit } from "./audit.js";
import {
  AttackTreeError,
  importAttackTree,
  layoutAttackTree,
  parseAttackTreeDocument,
  parseAttackTreeText,
  pytmDocument,
  threatDragonDocument,
  type AttackTreeDocument,
} from "./attackTree.js";
import { checkLayout } from "./check.js";
import { importEraserCode } from "./eraser.js";
import { layoutDiagram } from "./layout.js";
import type { ShapeElement } from "./schema.js";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "attack-tree");
const read = (name: string): string => readFileSync(join(examples, name), "utf8");

const AUDIT_TODAY = new Date("2026-10-22T00:00:00Z");

async function issuesOf(diagram: ReturnType<typeof importAttackTree>) {
  const layout = await layoutDiagram(diagram);
  return checkLayout(diagram, layout).map((issue) => `${issue.code} ${issue.ids.join(",")}: ${issue.message}`);
}

function shapes(diagram: ReturnType<typeof importAttackTree>): ShapeElement[] {
  return diagram.elements.filter((element): element is ShapeElement => element.tag === "Shape");
}

function wideTree(): AttackTreeDocument {
  const groups = ["north", "east", "south", "west"].map((name) => ({
    label: `Reach the ${name} register`,
    gate: "or" as const,
    children: Array.from({ length: 7 }, (_, index) => ({
      label: `${name} step ${index + 1}: submit a forged balance`,
      ...(index === 0
        ? { mitigations: [{ label: "Require the second factor", controlIds: ["AM-002"] }] }
        : {}),
    })),
  }));
  return {
    goal: "Empty the fictional clearing ledger",
    gate: "or",
    description: "Fictional ledger used to test a wide attack tree.",
    children: groups,
  };
}

describe("attack tree syntax", () => {
  const checkout = read("checkout.attack-tree.txt");

  it("parses the fictional shop, including gates, attributes, and control IDs", () => {
    const document = parseAttackTreeText(checkout);
    expect(document.goal).toBe("Take over a paid shopper account");
    expect(document.gate).toBeUndefined();
    expect(document.children?.map((child) => child.gate)).toEqual(["or", "and", "or"]);
    const replay = document.children?.[0]?.children?.[0];
    expect(replay).toMatchObject({
      skill: "low",
      cost: "$",
      likelihood: "high",
      mitigations: [{ label: "Require a fresh login", controlIds: ["AM-002"] }],
    });
    expect(document.children?.[0]?.children?.[1]?.likelihood).toBe("med");
    expect(document.children?.[0]?.children?.[1]?.mitigations?.[0]?.controlIds).toEqual(["AM-002"]);
  });

  it("parses the JSON document the same way", () => {
    const fromText = parseAttackTreeText(checkout);
    const fromJson = parseAttackTreeDocument(JSON.parse(read("checkout.attack-tree.json")));
    expect(fromJson.children).toEqual(fromText.children);
    expect(fromJson.audit?.type).toBe("attack-tree");
  });

  it("rejects empty input, tabs, a second root, a bare and, a leaf with children, a control on a step, and an unknown field", () => {
    expect(() => parseAttackTreeText("   \n# only a comment\n")).toThrow(/empty/);
    expect(() => parseAttackTreeText("goal Take over\n\tand Oops")).toThrow(/tabs/);
    expect(() => parseAttackTreeText("goal One\ngoal Two")).toThrow(/goal is the root/);
    expect(() => parseAttackTreeText("and Alone")).toThrow(/starts with goal/);
    expect(() => parseAttackTreeText("goal Take over\n  and Missing")).toThrow(/needs at least one child/);
    expect(() => parseAttackTreeText("goal Take over\n  leaf Parent\n    leaf Child")).toThrow(/leaf has no children/);
    expect(() => parseAttackTreeText("goal Take over [AM-002]")).toThrow(/mitigate line/);
    expect(() => parseAttackTreeDocument({ goal: "Take over", notes: [] })).toThrow(/unknown field/);
    expect(() => parseAttackTreeText("goal Take over [mood: grim]")).toThrow(/unknown attribute/);
    expect(() => importAttackTree("{")).toThrow(AttackTreeError);
  });

  it("accepts a goal gate and keeps two mitigations that share a control as one tag", async () => {
    const diagram = importAttackTree(
      "goal Open the lock [gate: and]\n  leaf Pick it\n    mitigate A padlock [AM-002]\n    mitigate The same padlock [control: AM-002]\n  leaf Force it\n",
    );
    const goal = shapes(diagram).find((shape) => shape.id.startsWith("goal-"));
    expect(goal?.texts?.[0]?.text.startsWith("Goal (AND)")).toBe(true);
    const tags = shapes(diagram).filter((shape) => shape.text === "AM-002");
    expect(tags).toHaveLength(1);
    expect(tags[0]?.hostId).toBeTruthy();
    const host = shapes(diagram).find((shape) => shape.id === tags[0]?.hostId);
    expect(host?.controlIds).toEqual(["AM-002"]);
    expect(await issuesOf(diagram)).toEqual([]);
  });
});

describe("attack tree importers", () => {
  it("groups pytm findings by target and does not throw on an odd severity", () => {
    const document = pytmDocument(JSON.parse(read("pytm-checkout.json")));
    expect(document.goal).toBe("Fictional shop checkout");
    expect(document.gate).toBe("or");
    expect(document.children?.map((child) => child.label).sort()).toEqual(["Checkout API", "Support desk"]);
    const checkout = document.children?.find((child) => child.label === "Checkout API");
    const replay = checkout?.children?.find((child) => child.label === "Replay a captured charge");
    expect(replay?.likelihood).toBe("med");
    expect(replay?.mitigations?.[0]?.controlIds).toEqual(["IR-005"]);
    const guessed = checkout?.children?.find((child) => child.label === "Guess the password");
    expect(guessed?.likelihood).toBe("low");
    expect(document.notes?.join(" ")).toMatch(/pytm/);
    expect(document.notes?.join(" ")).toMatch(/python <model>\.py --json/);
  });

  it("reads Threat Dragon v2 and a v1 model with diagrams at the top", () => {
    const v2 = threatDragonDocument(JSON.parse(read("threat-dragon-checkout.json")));
    expect(v2.goal).toBe("Fictional shop");
    const leaf = v2.children?.[0]?.children?.[0];
    expect(leaf?.label).toBe("Repudiation: Replay a captured charge");
    expect(leaf?.likelihood).toBe("high");
    expect(leaf?.mitigations?.[0]?.controlIds).toEqual(["IR-005"]);
    expect(v2.notes?.join(" ")).toMatch(/Threat Dragon/);

    const v1 = threatDragonDocument({
      diagrams: [
        {
          title: "Checkout",
          cells: [
            {
              data: {
                name: "Ledger",
                threats: [{ title: "Spoofing: Pretend to be the shopper", type: "Spoofing", severity: "weird" }],
              },
            },
          ],
        },
      ],
    });
    expect(v1.goal).toBe("Ledger");
    expect(v1.children?.[0]?.label).toBe("Spoofing: Pretend to be the shopper");
    expect(v1.children?.[0]?.likelihood).toBeUndefined();

    const saved = threatDragonDocument({
      summary: { title: "Fictional shop" },
      detail: {
        diagrams: [
          {
            title: "Checkout",
            diagramType: "STRIDE",
            id: 0,
            diagramJson: {
              cells: [
                {
                  type: "tm.Process",
                  threats: [
                    {
                      title: "Replay a captured charge",
                      type: "Repudiation",
                      severity: "High",
                      mitigation: "Detect the duplicate charge (IR-005)",
                    },
                  ],
                  attrs: { text: { text: "Checkout API" } },
                },
              ],
            },
          },
        ],
      },
    });
    expect(saved.goal).toBe("Fictional shop");
    expect(saved.children?.[0]?.label).toBe("Checkout API");
    const replay = saved.children?.[0]?.children?.[0];
    expect(replay?.label).toBe("Repudiation: Replay a captured charge");
    expect(replay?.likelihood).toBe("high");
    expect(replay?.mitigations?.[0]?.controlIds).toEqual(["IR-005"]);
  });

  it("imports the indented syntax through import-eraser --syntax attack-tree", () => {
    const diagram = importEraserCode(read("checkout.attack-tree.txt"), "attack-tree");
    expect(diagram.audit).toBeUndefined();
    expect(shapes(diagram).some((shape) => shape.texts?.[0]?.text.includes("Replay a stolen cookie"))).toBe(true);
  });
});

describe("attack tree layout", () => {
  it("lays out the fictional shop without the layout failures", async () => {
    const document = parseAttackTreeDocument(JSON.parse(read("checkout.attack-tree.json")));
    const diagram = layoutAttackTree(document);
    expect(diagram.description).toMatch(/[Ff]ictional shop/);
    expect(diagram.layout).toEqual({ mode: "fixed" });
    expect(diagram.routing).toEqual({ mode: "preserve" });
    expect(await issuesOf(diagram)).toEqual([]);

    const tags = shapes(diagram).filter((shape) => shape.shape === "pill");
    expect(tags.map((tag) => tag.text).sort()).toEqual(["AM-002", "AM-002", "AM-004", "CRY-002", "IR-005", "IR-005"]);
    for (const tag of tags) {
      const host = shapes(diagram).find((shape) => shape.id === tag.hostId);
      expect(host?.controlIds).toContain(tag.text);
      expect(host?.hostId).toBeUndefined();
    }
    const counters = shapes(diagram).filter((shape) => shape.texts?.[0]?.text.startsWith("Counter:"));
    expect(counters.length).toBeGreaterThan(0);
    for (const counter of counters) expect(counter.hostId).toBeTruthy();

    const audit = checkAudit(diagram, { today: AUDIT_TODAY }).filter((issue) => issue.level === "error");
    expect(audit).toEqual([]);
    const banner = diagram.elements.find((element) => element.tag === "Textbox");
    expect(banner && banner.tag === "Textbox" ? banner.text : "").toBe("INTERNAL · DRAFT");
  });

  it("does not give an edge the id of a step named E1", async () => {
    const diagram = importAttackTree("goal Steal the till\n  leaf E1\n");
    const ids = diagram.elements.flatMap((element) => (element.id ? [element.id] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("e1");
    const edge = diagram.elements.find((element) => element.tag === "Relationship");
    expect(edge?.id).not.toBe("e1");
    expect(await issuesOf(diagram)).toEqual([]);
  });

  it("keeps the classification banner off a step named Classification", () => {
    const diagram = layoutAttackTree(
      parseAttackTreeDocument({
        goal: "Take the till",
        children: [{ label: "Classification" }],
        audit: {
          type: "attack-tree",
          classification: "internal",
          status: "draft",
          owner: "grc",
          lastVerified: "2026-10-01",
          expires: "2027-09-01",
          sources: ["examples/attack-tree/checkout.attack-tree.txt"],
        },
      }),
    );
    const ids = diagram.elements.flatMap((element) => (element.id ? [element.id] : []));
    expect(new Set(ids).size).toBe(ids.length);
    const banner = diagram.elements.find((element) => element.tag === "Textbox");
    expect(banner?.id).toBe("classification");
    const edge = diagram.elements.find((element) => element.tag === "Relationship");
    expect(edge && edge.tag === "Relationship" ? edge.to : "").toBe("classification-2");
  });

  it("is deterministic", () => {
    const once = importAttackTree(read("checkout.attack-tree.txt"));
    const twice = importAttackTree(read("checkout.attack-tree.txt"));
    expect(twice).toEqual(once);
  });

  it("keeps a 33-node tree inside the layout checks", async () => {
    const document = wideTree();
    const nodes =
      1 +
      (document.children?.length ?? 0) +
      (document.children?.reduce((sum, child) => sum + (child.children?.length ?? 0), 0) ?? 0);
    expect(nodes).toBeGreaterThanOrEqual(33);
    const diagram = layoutAttackTree(document);
    const notes = (diagram.source as { notes?: string[] } | undefined)?.notes ?? [];
    expect(notes.some((note) => note.includes("top to bottom") || note.includes("left to right"))).toBe(true);
    expect(await issuesOf(diagram)).toEqual([]);
  });
});
