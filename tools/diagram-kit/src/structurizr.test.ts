import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { exportDrawio, placeForDrawio } from "./drawioExport.js";
import { diffDiagrams } from "./diff.js";
import { renderDiagram } from "./index.js";
import { layoutDiagram } from "./layout.js";
import type { Diagram, GroupElement, RelationshipElement, ShapeElement } from "./schema.js";
import {
  MAX_STRUCTURIZR_ELEMENTS,
  exportStructurizrSource,
  importStructurizr,
  listStructurizrViews,
  parseStructurizr,
} from "./structurizr.js";
import { importStructurizrFile, structurizrFileDependencies, structurizrIncluder } from "./structurizrFile.js";

const example = readFileSync(new URL("../examples/structurizr/evidence-vault.dsl", import.meta.url), "utf8");

const small = `workspace "Payments" {
  model {
    customer = person "Customer" "Buys things."
    pay = softwareSystem "Payments" "Takes card payments." {
      web = container "Checkout" "Card form." "React"
      api = container "Payments API" "Charges cards." "Go" {
        charge = component "Charger" "Talks to the processor." "Go"
      }
      db = container "Ledger" "Payment records." "PostgreSQL" "Database"
    }
    processor = softwareSystem "Card Processor" "Authorizes cards." "External"
    customer -> web "Pays with" "HTTPS"
    web -> charge "Submits payments to" "JSON/HTTPS"
    charge -> processor "Authorizes with" "ISO 8583"
    charge -> db "Records payments in" "SQL"
  }
  views {
    systemContext pay Context {
      include *
    }
    container pay Containers {
      include *
      autoLayout lr
    }
    component api Components {
      include *
    }
  }
}`;

function shape(diagram: Diagram, id: string): ShapeElement {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Shape") throw new Error(`no shape ${id}`);
  return element;
}

function group(diagram: Diagram, id: string): GroupElement {
  const element = diagram.elements.find((item) => item.id === id);
  if (!element || element.tag !== "Group") throw new Error(`no group ${id}`);
  return element;
}

function relationships(diagram: Diagram): RelationshipElement[] {
  return diagram.elements.filter((item): item is RelationshipElement => item.tag === "Relationship");
}

function notes(diagram: Diagram): string[] {
  const value = diagram.source?.notes;
  return Array.isArray(value) ? value.map(String) : [];
}

function catchError(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected an error");
}

describe("parseStructurizr", () => {
  it("reads people, systems, containers, components, and relationships", () => {
    const ws = parseStructurizr(small);
    expect(ws.name).toBe("Payments");
    expect(ws.elements.map((element) => [element.kind, element.name])).toEqual([
      ["person", "Customer"],
      ["softwareSystem", "Payments"],
      ["container", "Checkout"],
      ["container", "Payments API"],
      ["component", "Charger"],
      ["container", "Ledger"],
      ["softwareSystem", "Card Processor"],
    ]);
    expect(ws.relationships).toHaveLength(4);
    const ledger = ws.elements.find((element) => element.name === "Ledger")!;
    expect(ledger.technology).toBe("PostgreSQL");
    expect(ledger.tags).toContain("Database");
    expect(ledger.tags).toContain("Container");
  });

  it("resolves hierarchical identifiers and `this` inside an element block", () => {
    const ws = parseStructurizr(`workspace {
      !identifiers hierarchical
      model {
        s = softwareSystem "S" {
          a = container "A"
          b = container "B" {
            this -> a "Calls"
          }
        }
        s.a -> s.b "Answers"
      }
    }`);
    const names = ws.relationships.map((rel) => `${rel.source.name}->${rel.destination.name}`);
    expect(names).toEqual(["B->A", "A->B"]);
  });

  it("skips healthCheck and instances blocks without leaking their statements into the element", () => {
    const ws = parseStructurizr(`workspace {
      model {
        s = softwareSystem "S" {
          url https://s.example.com
          c = container "C" {
            healthCheck "Ping" {
              url https://c.example.com/health
            }
            instances 2 {
              url https://c.example.com/other
            }
          }
        }
      }
    }`);
    const container = ws.elements.find((element) => element.path === "c")!;
    expect(container.url).toBeUndefined();
    expect(ws.elements.find((element) => element.path === "s")!.url).toBe("https://s.example.com");
  });

  it("substitutes !const values", () => {
    const ws = parseStructurizr(`workspace {
      !const ORG "Acme"
      model {
        s = softwareSystem "\${ORG} Vault"
      }
    }`);
    expect(ws.elements[0]!.name).toBe("Acme Vault");
  });

  it("refuses an element under the wrong parent and an unknown identifier", () => {
    expect(
      catchError(() => parseStructurizr(`workspace {\nmodel {\np = person "P" {\nc = container "C"\n}\n}\n}`)).message,
    ).toMatch(/Container cannot sit inside/);
    expect(
      catchError(() => parseStructurizr(`workspace {\nmodel {\na = person "A"\na -> nobody "Uses"\n}\n}`)).message,
    ).toMatch(/nobody/);
  });

  it("refuses !include and workspace extends that point at URLs, and includes without a reader", () => {
    expect(catchError(() => parseStructurizr(`workspace {\n!include https://example.com/model.dsl\n}`)).message).toMatch(
      /URL/,
    );
    expect(
      catchError(() => parseStructurizr(`workspace extends https://example.com/base.dsl {\n}`)).message,
    ).toMatch(/URL/);
    expect(catchError(() => parseStructurizr(`workspace {\n!include model.dsl\n}`)).message).toMatch(/file reader/);
  });

  it("reads !include through the caller's reader", () => {
    const ws = parseStructurizr(`workspace {\nmodel {\n!include people.dsl\n}\n}`, {
      include: (path) => {
        expect(path).toBe("people.dsl");
        return `alice = person "Alice"`;
      },
    });
    expect(ws.elements.map((element) => element.name)).toEqual(["Alice"]);
  });

  it("reads a lone # after a statement as a trailing comment, and keeps # colors", () => {
    const ws = parseStructurizr(
      `workspace {\nmodel {\nb = softwareSystem "B" # note\na = person "A" "Desc" "Tag1" #\na -> b "Uses" # rel note\n}\n` +
        `views {\nstyles {\nelement "Tag1" {\nbackground #ff0000 # red\n}\n}\n}\n}`,
    );
    expect(ws.elements.map((element) => [element.name, element.description, element.tags])).toEqual([
      ["B", undefined, ["Element", "Software System"]],
      ["A", "Desc", ["Element", "Person", "Tag1"]],
    ]);
    expect(ws.relationships.map((rel) => [rel.description, rel.technology, rel.tags])).toEqual([
      ["Uses", undefined, ["Relationship"]],
    ]);
    expect(ws.elementStyles.get("Tag1")).toEqual({ background: "#FF0000" });
  });

  it("refuses an unclosed block comment instead of dropping the rest of the file", () => {
    expect(
      catchError(() => parseStructurizr(`workspace {\nmodel {\na = person "A"\n/* stray\nb = person "B"\n}\n}`)).message,
    ).toBe('line 4: unclosed "/*" comment');
  });

  it("names the included file when a relationship or view scope in it is unknown", () => {
    const include = (path: string) =>
      path === "rels.dsl" ? `a = person "A"\n\na -> nobody "Uses"` : `container missing "Containers" {\ninclude *\n}`;
    expect(
      catchError(() => parseStructurizr(`workspace {\nmodel {\n!include rels.dsl\n}\n}`, { include })).message,
    ).toBe('rels.dsl line 3: relationship destination "nobody" is not a known element');
    expect(
      catchError(() =>
        parseStructurizr(`workspace {\nmodel {\na = person "A"\n}\nviews {\n!include views.dsl\n}\n}`, { include }),
      ).message,
    ).toBe('views.dsl line 1: view Containers is scoped to unknown element "missing"');
  });

  it("caps the number of elements", () => {
    const people = Array.from({ length: MAX_STRUCTURIZR_ELEMENTS + 1 }, (_, n) => `p${n} = person "P${n}"`).join("\n");
    expect(catchError(() => parseStructurizr(`workspace {\nmodel {\n${people}\n}\n}`)).message).toMatch(/elements/);
  });
});

describe("listStructurizrViews", () => {
  it("lists the static views with keys, scopes, and titles", () => {
    expect(listStructurizrViews(small)).toEqual([
      { number: 1, key: "Context", kind: "systemContext", scope: "Payments", title: "System Context: Payments" },
      { number: 2, key: "Containers", kind: "container", scope: "Payments", title: "Container: Payments" },
      { number: 3, key: "Components", kind: "component", scope: "Payments API", title: "Component: Payments API" },
    ]);
  });

  it("offers a landscape view when the workspace defines none", () => {
    const views = listStructurizrViews(`workspace {\nmodel {\na = person "A"\n}\n}`);
    expect(views.map((view) => view.kind)).toEqual(["systemLandscape"]);
  });
});

describe("importStructurizr", () => {
  it("draws a container view with the system as a boundary and implied relationships", () => {
    const diagram = importStructurizr(small, { view: "Containers" });
    expect(diagram.title).toBe("Container: Payments");
    expect(diagram.layout?.direction).toBe("right");
    expect(group(diagram, "pay").title).toBe("Payments [Software System]");
    for (const id of ["web", "api", "db"]) expect(shape(diagram, id).containerId).toBe("pay");
    expect(shape(diagram, "db").shape).toBe("cylinder");
    expect(shape(diagram, "web").texts?.map((line) => line.text)).toEqual(["Checkout", "[Container: React]", "Card form."]);
    // `web -> charge` and `charge -> db` lift to the containers they live in.
    const pairs = relationships(diagram).map((rel) => `${rel.from}->${rel.to}`);
    expect(pairs).toEqual(expect.arrayContaining(["customer->web", "web->api", "api->db", "api->processor"]));
    expect(diagram.elements.some((element) => element.id === "charge")).toBe(false);
  });

  it("picks a view by number and defaults to the first", () => {
    expect(importStructurizr(small, { view: "3" }).title).toBe("Component: Payments API");
    expect(importStructurizr(small).title).toBe("System Context: Payments");
    expect(catchError(() => importStructurizr(small, { view: "Nope" })).message).toMatch(/Context, Containers, Components/);
  });

  it("draws a system context view without the system's insides", () => {
    const diagram = importStructurizr(small, { view: "Context" });
    const ids = diagram.elements.filter((element) => element.tag === "Shape").map((element) => element.id);
    expect(ids.sort()).toEqual(["customer", "pay", "processor"]);
  });

  it("maps tags, properties, and styles onto GRC roles, data classes, and colors", () => {
    const diagram = importStructurizr(example, { view: "Containers" });
    expect(shape(diagram, "ticketing").role).toBe("external");
    expect(shape(diagram, "vault-api").controlIds).toEqual(["AM-006"]);
    expect(shape(diagram, "vault-web").bgColor).toBe("#2B6CB0");
    const toIdp = relationships(diagram).find((rel) => rel.to === "idp")!;
    expect(toIdp.dataClass).toBe("credentials");
    expect(diagram.audit).toMatchObject({ classification: "internal", status: "draft", owner: "GRC Engineering" });
    expect(diagram.elements.find((element) => element.id === "classification")).toMatchObject({
      tag: "Textbox",
      text: "INTERNAL · DRAFT",
    });
  });

  it("turns a group named as a trust boundary into a boundary group", () => {
    const diagram = importStructurizr(`workspace {
      model {
        group "Production trust boundary" {
          s = softwareSystem "S"
        }
        u = person "U"
        u -> s "Uses"
      }
    }`);
    const boundary = diagram.elements.find((element) => element.tag === "Group")!;
    expect(boundary.tag === "Group" && boundary.role).toBe("trust-boundary");
  });

  it("drops styles with ignoreStyles", () => {
    const diagram = importStructurizr(example, { view: "Containers", ignoreStyles: true });
    expect(shape(diagram, "vault-web").bgColor).toBeUndefined();
  });

  it("notes what it skips instead of failing", () => {
    const diagram = importStructurizr(`workspace {
      model {
        a = person "A"
        deploymentEnvironment "Live" {
          deploymentNode "Server" {
          }
        }
      }
      views {
        systemLandscape {
          include *
        }
        dynamic * {
          a -> a "Thinks"
        }
        theme https://example.com/theme.json
      }
    }`);
    expect(notes(diagram).join("\n")).toMatch(/deployment/);
    expect(notes(diagram).join("\n")).toMatch(/dynamic/);
    expect(notes(diagram).join("\n")).toMatch(/themes are not loaded/);
  });

  it("filters views with include and exclude expressions", () => {
    const diagram = importStructurizr(`workspace {
      model {
        a = person "A"
        b = softwareSystem "B" "" "Internal"
        c = softwareSystem "C" "" "External"
        a -> b "Uses"
        b -> c "Calls"
      }
      views {
        systemLandscape L {
          include *
          exclude element.tag==External
        }
      }
    }`);
    const ids = diagram.elements.filter((element) => element.tag === "Shape").map((element) => element.id);
    expect(ids.sort()).toEqual(["a", "b"]);
  });

  it("matches custom elements with element.type==Custom", () => {
    const diagram = importStructurizr(`workspace {
      model {
        a = person "A"
        k = element "Kiosk" "Hardware"
        a -> k "Uses"
      }
      views {
        systemLandscape L {
          include element.type==Custom
        }
      }
    }`);
    expect(diagram.elements.filter((element) => element.tag === "Shape").map((element) => element.id)).toEqual(["k"]);
  });

  it("marks every import as a draft, even without audit properties", () => {
    expect(importStructurizr(`workspace {\nmodel {\na = person "A"\n}\n}`).audit).toEqual({ status: "draft" });
  });

  it("keeps an element named classification apart from the classification banner", () => {
    const diagram = importStructurizr(`workspace {
      properties {
        "classification" "internal"
      }
      model {
        classification = softwareSystem "Classification"
      }
    }`);
    const ids = diagram.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("classification");
    expect(ids).toContain("classification-2");
  });

  it("keeps a named relationship's id apart from element, group, and banner ids", () => {
    const diagram = importStructurizr(`workspace {
      properties {
        "classification" "internal"
      }
      model {
        group "Core" {
          api = softwareSystem "API"
        }
        db = softwareSystem "DB"
        classification = api -> db "Reads"
        group-core = db -> api "Replies"
      }
    }`);
    const ids = diagram.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["classification", "api", "db", "group-core"]));
    const relationships = diagram.elements.filter((element) => element.tag === "Relationship");
    expect(relationships.map((element) => element.id)).toEqual(["classification-2", "group-core-2"]);
  });

  it("resolves a short view reference inside the view's scope and notes one it cannot place", () => {
    const code = `workspace {
      !identifiers hierarchical
      model {
        a = softwareSystem "A" {
          api = container "A API"
          web = container "A Web"
        }
        b = softwareSystem "B" {
          api = container "B API"
        }
        a.web -> a.api "Calls"
        a.web -> b.api "Calls"
      }
      views {
        container b B {
          include *
          exclude api
        }
        systemLandscape L {
          include a b
          exclude api
        }
      }
    }`;
    const scoped = importStructurizr(code, { view: "B" });
    expect(scoped.elements.some((element) => element.id === "b-api")).toBe(false);
    expect(scoped.elements.some((element) => element.id === "a")).toBe(true);
    const unscoped = importStructurizr(code, { view: "L" });
    expect(notes(unscoped).join("\n")).toMatch(/could be a\.api or b\.api/);
  });

  it("ignores a relationship exclude whose endpoint it cannot place instead of treating it as *", () => {
    const diagram = importStructurizr(`workspace {
      !identifiers hierarchical
      model {
        u = person "U"
        a = softwareSystem "A" {
          api = container "A API"
        }
        b = softwareSystem "B" {
          api = container "B API"
        }
        u -> a "Uses"
        u -> b "Uses"
      }
      views {
        systemLandscape L {
          include *
          exclude api -> *
          exclude * -> nothing
        }
      }
    }`);
    expect(relationships(diagram)).toHaveLength(2);
    expect(notes(diagram).join("\n")).toMatch(/names no single element/);
  });

  it("renders the example's views through the native engine without errors", async () => {
    for (const view of listStructurizrViews(example)) {
      const result = await renderDiagram(importStructurizr(example, { view: view.key }), { format: "svg" });
      expect(result.issues.filter((issue) => issue.level === "error")).toEqual([]);
      expect(result.svg).toContain("<svg");
    }
  });

  it("exports to .drawio and diffs view against view", async () => {
    const containers = importStructurizr(example, { view: "Containers" });
    const layout = await layoutDiagram(containers);
    const xml = exportDrawio(placeForDrawio(containers, layout), { title: containers.title });
    expect(xml).toContain("<mxfile");
    expect(xml).toContain("Evidence API");
    const context = importStructurizr(example, { view: "Context" });
    const diff = diffDiagrams(context, containers);
    expect(diff.added.length).toBeGreaterThan(0);
    expect(diffDiagrams(containers, importStructurizr(example, { view: "Containers" })).changed).toEqual([]);
  });
});

describe("exportStructurizrSource", () => {
  it("writes DOT with clusters for boundaries", () => {
    const dot = exportStructurizrSource(small, "dot", { view: "Containers" });
    expect(dot).toMatch(/^digraph "Container: Payments" \{/);
    expect(dot).toContain('subgraph "cluster_pay"');
    expect(dot).toContain('"web" -> "api"');
    expect(dot).toContain("shape=cylinder");
  });

  it("writes D2 with nested containers", () => {
    const d2 = exportStructurizrSource(small, "d2", { view: "Containers" });
    expect(d2).toContain("direction: right");
    expect(d2).toMatch(/"pay": "Payments\\n\[Software System\]" \{/);
    expect(d2).toContain('"pay"."web" -> "pay"."api"');
  });

  it("leaves the text color off a D2 person, whose label sits outside the shape", () => {
    const d2 = exportStructurizrSource(example, "d2", { view: "Containers" });
    const auditor = d2.slice(d2.indexOf('"auditor":'), d2.indexOf("}", d2.indexOf('"auditor":')));
    expect(auditor).toContain("shape: person");
    expect(auditor).toContain('style.fill: "#666666"');
    expect(auditor).not.toContain("font-color");
    expect(d2).toMatch(/"ticketing": [^\n]*\{[^}]*style\.font-color: "#FFFFFF"/);
  });

  it("writes C4-PlantUML from the bundled stdlib", () => {
    const puml = exportStructurizrSource(small, "plantuml", { view: "Containers" });
    expect(puml).toContain("!include <C4/C4_Container>");
    expect(puml).toContain('System_Boundary(pay, "Payments")');
    expect(puml).toContain('ContainerDb(db, "Ledger", "PostgreSQL", "Payment records.")');
    expect(puml).toContain('System_Ext(processor, "Card Processor"');
    expect(puml).toContain('Rel(web, api, "Submits payments to", "JSON/HTTPS")');
    expect(puml).toMatch(/@enduml\n$/);
  });

  it("reports the import's notes, which the text has no place for", () => {
    const code = `workspace {\nmodel {\na = person "A"\n}\nviews {\ndynamic * {\n}\n}\n}`;
    const notes: string[] = [];
    exportStructurizrSource(code, "dot", { onNote: (note) => notes.push(note) });
    expect(notes.join("\n")).toMatch(/dynamic/);
  });

  it("escapes quotes and newlines in names", () => {
    const code = `workspace {\nmodel {\na = person "Say \\"hi\\""\n}\n}`;
    expect(exportStructurizrSource(code, "dot")).toContain('Say \\"hi\\"');
    expect(exportStructurizrSource(code, "plantuml")).not.toContain('"Say "hi""');
  });
});

describe("structurizrIncluder", () => {
  function workspaceDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "structurizr-"));
    mkdirSync(join(dir, "model"));
    writeFileSync(join(dir, "model", "people.dsl"), `alice = person "Alice"\n`);
    writeFileSync(join(dir, "workspace.dsl"), `workspace {\nmodel {\n!include model/people.dsl\n}\n}\n`);
    return dir;
  }

  it("reads includes beside the workspace", () => {
    const dir = workspaceDir();
    const diagram = importStructurizrFile(join(dir, "workspace.dsl"));
    expect(diagram.elements.some((element) => element.id === "alice")).toBe(true);
  });

  it("lists the files a workspace reads, including what it read before a parse error", () => {
    const dir = workspaceDir();
    writeFileSync(join(dir, "model", "people.dsl"), `alice = person "Alice"\n!include roles.dsl\n`);
    writeFileSync(join(dir, "model", "roles.dsl"), `bob = person "Bob"\n`);
    writeFileSync(join(dir, "unused.dsl"), `carol = person "Carol"\n`);
    const real = realpathSync(dir);
    expect(structurizrFileDependencies(join(dir, "workspace.dsl")).sort()).toEqual(
      [join(real, "workspace.dsl"), join(real, "model", "people.dsl"), join(real, "model", "roles.dsl")].sort(),
    );
    writeFileSync(join(dir, "model", "roles.dsl"), `bob = person "Bob"\nbob -> nobody "Uses"\n`);
    expect(structurizrFileDependencies(join(dir, "workspace.dsl"))).toContain(join(real, "model", "roles.dsl"));
    expect(structurizrFileDependencies(join(dir, "missing.dsl"))).toEqual([]);
  });

  it("resolves a nested include against the file that contains it", () => {
    const dir = workspaceDir();
    writeFileSync(join(dir, "model", "people.dsl"), `alice = person "Alice"\n!include roles.dsl\n`);
    writeFileSync(join(dir, "model", "roles.dsl"), `bob = person "Bob"\n`);
    writeFileSync(join(dir, "roles.dsl"), `mallory = person "Mallory"\n`);
    const ids = importStructurizrFile(join(dir, "workspace.dsl")).elements.map((element) => element.id);
    expect(ids).toContain("bob");
    expect(ids).not.toContain("mallory");
  });

  it("refuses paths that leave the workspace's directory, directly or through a link", () => {
    const dir = workspaceDir();
    const outside = mkdtempSync(join(tmpdir(), "structurizr-outside-"));
    writeFileSync(join(outside, "secret.dsl"), `bob = person "Bob"\n`);
    symlinkSync(join(outside, "secret.dsl"), join(dir, "linked.dsl"));
    const include = structurizrIncluder(join(dir, "workspace.dsl"));
    expect(catchError(() => include("../" + outside.split("/").pop() + "/secret.dsl")).message).toMatch(/outside/);
    expect(catchError(() => include("linked.dsl")).message).toMatch(/outside/);
    expect(catchError(() => include(join(outside, "secret.dsl"))).message).toMatch(/absolute/);
    expect(catchError(() => include("model")).message).toMatch(/directory/);
    expect(catchError(() => include("missing.dsl")).message).toMatch(/not found/);
  });
});
