import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import { importEraserCode } from "./eraser.js";
import { layoutDiagram } from "./layout.js";
import type { RelationshipElement, ShapeElement } from "./schema.js";

const code = `
title Workspace model
users [icon: user, color: blue] {
  id string pk
  displayName string
  teamId string fk
}
teams [icon: users] {
  id string pk
  name string
}
"CI/CD" [icon: settings, color: green] {
  id string pk
  ownerId string
}
audit { }
users.teamId > teams.id
"CI/CD".ownerId > users.id [color: red]
teams < members.teamId
users <> roles
teams - plans.teamId
`;

function shapes(code: string): Map<string, ShapeElement> {
  const diagram = importEraserCode(code, "erd");
  return new Map(
    diagram.elements
      .filter((element): element is ShapeElement => element.tag === "Shape")
      .map((shape) => [shape.id, shape]),
  );
}

function relationships(code: string): RelationshipElement[] {
  return importEraserCode(code, "erd").elements.filter(
    (element): element is RelationshipElement => element.tag === "Relationship",
  );
}

describe("importEraserCode (erd)", () => {
  it("draws each entity as a header over name and type cells", () => {
    const byId = shapes(code);
    expect(byId.get("users")).toMatchObject({
      icon: "user",
      color: "#3F72B8",
      height: 36,
      texts: [{ text: "users", fontWeight: 700 }],
    });
    const header = byId.get("users")!;
    const id = byId.get("users/id")!;
    const idType = byId.get("users/id:type")!;
    expect(id).toMatchObject({ texts: [{ text: "id", fontWeight: 600, hAlign: "left" }] });
    expect(idType).toMatchObject({ texts: [{ text: "string PK" }] });
    expect(byId.get("users/teamid:type")).toMatchObject({ texts: [{ text: "string FK" }] });
    expect(id.y).toBe(header.y! + header.height!);
    expect(id.x).toBe(header.x);
    expect(idType.x).toBe(id.x! + id.width!);
    expect(id.width! + idType.width!).toBe(header.width);
    expect(byId.get("users/displayname")!.y).toBe(id.y! + id.height!);
  });

  it("reads quoted names, empty entities, and entities and attributes named only in relationships", () => {
    const byId = shapes(code);
    expect(byId.get("ci-cd")).toMatchObject({ texts: [{ text: "CI/CD" }] });
    expect(byId.get("ci-cd/ownerid")).toBeDefined();
    expect(byId.get("audit")).toBeDefined();
    expect([...byId.keys()].filter((id) => id.startsWith("audit/"))).toEqual([]);
    expect(byId.get("members/teamid")).toBeDefined();
    expect(byId.get("roles")).toBeDefined();
  });

  it("keeps dots inside quoted entity and attribute names", () => {
    const dotted = `
"v1.users" {
  id string pk
  "team.id" string
}
"v1.teams" {
  id string pk
}
"v1.users"."team.id" > "v1.teams"
"v1.users" - audit.userId
`;
    const byId = shapes(dotted);
    expect([...byId.keys()].filter((id) => !id.includes("/"))).toEqual([
      "v1-users",
      "v1-teams",
      "audit",
    ]);
    expect(relationships(dotted)).toMatchObject([
      { from: "v1-users/team-id:type", to: "v1-teams" },
      { from: "v1-users", to: "audit/userid" },
    ]);
  });

  it("gives attributes that slug alike their own cells", async () => {
    const clash = `
users {
  user_id string pk
  user-id string
}
teams { id string pk }
users.user-id > teams.id
`;
    const diagram = importEraserCode(clash, "erd");
    const ids = diagram.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(shapes(clash).get("users/user-id-2")).toMatchObject({ texts: [{ text: "user-id" }] });
    expect(relationships(clash)[0]).toMatchObject({ from: "users/user-id-2:type", to: "teams/id" });
    expect(checkLayout(diagram, await layoutDiagram(diagram))).toEqual([]);
  });

  it("draws Chen cardinality by default and crow's feet on request", () => {
    const chen = relationships(code);
    expect(chen.map((edge) => [edge.startArrowhead, edge.endArrowhead])).toEqual([
      ["text:N", "text:1"],
      ["text:N", "text:1"],
      ["text:1", "text:N"],
      ["text:M", "text:N"],
      ["text:1", "text:1"],
    ]);
    const crow = relationships(`notation crows-feet\n${code}`);
    expect(crow.map((edge) => [edge.startArrowhead, edge.endArrowhead])).toEqual([
      ["many", "one"],
      ["many", "one"],
      ["one", "many"],
      ["many", "many"],
      ["one", "one"],
    ]);
    expect(chen[1]).toMatchObject({ color: "#D13212" });
  });

  it("puts the many side left of the one side and joins facing cells", () => {
    const byId = shapes(code);
    expect(byId.get("users")!.x!).toBeLessThan(byId.get("teams")!.x!);
    expect(byId.get("members")!.x!).toBeLessThan(byId.get("teams")!.x!);
    const [first] = relationships(code);
    expect(first).toMatchObject({
      from: "users/teamid:type",
      to: "teams/id",
      fromPort: "right",
      toPort: "left",
    });
    // An entity-level end attaches to the header.
    expect(relationships(code)[3]).toMatchObject({ from: "users", to: "roles" });
  });

  it("follows colorMode", () => {
    const bold = shapes(`colorMode bold\n${code}`);
    expect(bold.get("users")).toMatchObject({ bgColor: "#3F72B8", texts: [{ color: "#FFFFFF" }] });
    const outline = shapes(`colorMode outline\n${code}`);
    expect(outline.get("users")?.bgColor).toBe("transparent");
    expect(outline.get("users/id")?.bgColor).toBe("transparent");
  });

  it("renders without layout issues", async () => {
    const diagram = importEraserCode(code, "erd");
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout)).toEqual([]);
  });
});

describe("importEraserCode (erd fidelity)", () => {
  const legendCode = (position = "") => `
users [color: blue] {
  id string pk
  teamId string fk
}
teams {
  id string pk
}
users.teamId > teams.id
legend${position} {
  [label: Core table, color: blue]
  [label: Lookup, color: gray]
}
`;

  it("draws a legend block as a legend, not an entity", () => {
    const diagram = importEraserCode(legendCode(), "erd");
    const ids = diagram.elements.map((element) => element.id);
    expect(ids).toContain("legend");
    expect(ids).toEqual(expect.arrayContaining(["legend-1", "legend-2"]));
    expect(diagram.elements.find((element) => element.id === "legend")).toMatchObject({ tag: "Group" });
    expect(
      diagram.elements.filter(
        (element) => element.tag === "Shape" && element.texts?.[0]?.text === "legend",
      ),
    ).toEqual([]);
  });

  it("places the legend on the side its position names", () => {
    const right = importEraserCode(legendCode(), "erd").elements;
    const left = importEraserCode(legendCode(" [position: bottom-left]"), "erd").elements;
    const x = (elements: typeof right, id: string) =>
      (elements.find((element) => element.id === id) as { x: number }).x;
    expect(x(right, "legend")).toBeGreaterThan(x(right, "teams"));
    expect(x(left, "legend")).toBeLessThan(x(left, "users"));
  });

  it("lays out a left legend without layout errors", async () => {
    const diagram = importEraserCode(legendCode(" [position: left]"), "erd");
    const x = (id: string) =>
      (diagram.elements.find((element) => element.id === id) as { x: number }).x;
    expect(diagram.elements.map((element) => element.id)).toContain("legend-1");
    expect(x("legend")).toBeLessThan(x("users"));
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout).filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("keeps a relationship's color when the label follows the bracket", () => {
    const diagram = importEraserCode(
      'users { id string pk }\nteams { id string pk }\nusers.id > teams.id [color: green]: "member of"',
      "erd",
    );
    const edge = diagram.elements.find(
      (element): element is RelationshipElement => element.tag === "Relationship",
    )!;
    expect(edge.label).toBe("member of");
    expect(edge.color).toBe("#2E8B57");
  });

  it("honors entity colorMode and links", () => {
    const diagram = importEraserCode(
      "users [color: blue, colorMode: bold, link: https://wiki.example.com/users] { id string pk }\nteams [color: blue] { id string pk }",
      "erd",
    );
    const users = diagram.elements.find((element) => element.id === "users") as ShapeElement;
    const teams = diagram.elements.find((element) => element.id === "teams") as ShapeElement;
    expect(users.bgColor).toBe(users.color);
    expect(users.link).toBe("https://wiki.example.com/users");
    expect(teams.bgColor).not.toBe(teams.color);
  });

  it("rejects Mermaid relationships with the line number", () => {
    expect(() => importEraserCode("users { id string pk }\nusers.id -> teams.id", "erd")).toThrow(
      /line 2: .*Mermaid/,
    );
    expect(() => importEraserCode("erDiagram\nusers { id string pk }", "erd")).toThrow(
      /line 1: .*Mermaid/,
    );
  });
});
