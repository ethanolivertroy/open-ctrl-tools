import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { elementLabel } from "../audit.js";
import { renderDiagram } from "../index.js";
import type { Diagram, DiagramElement } from "../schema.js";
import { tempDir } from "../testFixtures.js";
import { isInfraElement } from "./build.js";
import { driftAgainstInventory, formatDrift, formatDriftMarkdown } from "./drift.js";
import { importInfra, parseInventory } from "./index.js";
import type { Inventory } from "./model.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixtureDir = join(packageDir, "examples", "fixtures", "infra");
const bin = join(packageDir, "bin", "diagram-kit");

const OPTIONS = { kind: "boundary" as const, name: "Northwind Payments" };

function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8")) as unknown;
}

function signature(diagram: Diagram): string[] {
  return diagram.elements.filter(isInfraElement).map((element) => {
    const container = "containerId" in element && element.containerId ? element.containerId : "";
    if (element.tag === "Relationship")
      return [element.id, element.from, element.to, element.protocol, element.label, container].join("|");
    return [element.id, elementLabel(element), container].join("|");
  });
}

function resource(type: string, name: string, values: Record<string, unknown>): Record<string, unknown> {
  return { mode: "managed", type, name, values };
}

function show(resources: Record<string, unknown>[]): unknown {
  return { values: { root_module: { resources } } };
}

function boundary(diagram: Diagram): DiagramElement | undefined {
  return diagram.elements.find(
    (element) => element.tag === "Group" && element.role === "authorization-boundary",
  );
}

describe("infrastructure inventory", () => {
  const terraform = readFixture("payments.terraform.json");
  const config = readFixture("payments.aws-config.json");
  const cartography = readFixture("payments.cartography.json");

  it("reads the same fictional system from Terraform, AWS Config, and Cartography", () => {
    const fromTerraform = importInfra(terraform, OPTIONS);
    const fromConfig = importInfra(config, OPTIONS);
    const fromCartography = importInfra(cartography, OPTIONS);
    expect(signature(fromConfig)).toEqual(signature(fromTerraform));
    expect(signature(fromCartography)).toEqual(signature(fromTerraform));
    expect(boundary(fromTerraform)?.tag).toBe("Group");
    const title = boundary(fromTerraform);
    expect(title && title.tag === "Group" && typeof title.title === "object" ? title.title.text : "").toContain(
      "Northwind Payments",
    );
    const protocols = fromTerraform.elements.flatMap((element) =>
      element.tag === "Relationship" && element.protocol ? [element.protocol] : [],
    );
    expect(protocols).toEqual(expect.arrayContaining(["HTTPS", "PostgreSQL"]));
    expect(fromTerraform.elements.some((element) => element.id === "ext:internet")).toBe(true);
    expect(fromTerraform.elements.some((element) => element.id === "ext:203.0.113.10-32")).toBe(true);
    expect(fromTerraform.audit).toMatchObject({
      type: "boundary",
      classification: "confidential",
      status: "draft",
    });
    expect(fromTerraform.description).toContain("allow-all egress");
    expect(fromTerraform.description).toContain("aws_iam_role");
  });

  it("marks a subnet public when its route table sends 0.0.0.0/0 to an internet gateway", () => {
    const diagram = importInfra(
      {
        values: {
          root_module: {
            resources: [
              {
                mode: "managed",
                type: "aws_vpc",
                name: "app",
                values: { id: "vpc-1", cidr_block: "10.1.0.0/16", tags: { Name: "app" }, arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1" },
              },
              {
                mode: "managed",
                type: "aws_subnet",
                name: "edge",
                values: {
                  id: "subnet-1",
                  vpc_id: "vpc-1",
                  cidr_block: "10.1.0.0/24",
                  availability_zone: "us-east-1a",
                  map_public_ip_on_launch: false,
                  tags: { Name: "edge" },
                },
              },
              {
                mode: "managed",
                type: "aws_route_table",
                name: "public",
                values: { id: "rtb-1", route: [{ cidr_block: "0.0.0.0/0", gateway_id: "igw-1" }] },
              },
              {
                mode: "managed",
                type: "aws_route_table_association",
                name: "edge",
                values: { subnet_id: "subnet-1", route_table_id: "rtb-1" },
              },
              {
                mode: "managed",
                type: "aws_lb",
                name: "web",
                values: {
                  id: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
                  arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
                  name: "web",
                  internal: false,
                  subnets: ["subnet-1"],
                  security_groups: [],
                },
              },
              {
                mode: "managed",
                type: "aws_lb_listener",
                name: "https",
                values: {
                  load_balancer_arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
                  port: 443,
                  protocol: "HTTPS",
                },
              },
            ],
          },
        },
      },
      { kind: "boundary", name: "App" },
    );
    expect(diagram.elements.some((element) => element.id === "subnet:vpc-1-public")).toBe(true);
    expect(diagram.elements.some((element) => element.id === "subnet:vpc-1-private")).toBe(false);
  });

  it("keeps wide inbound lists, regionless VPCs, accepter peering, standalone routes, and vpc rules", () => {
    const cidrs = Array.from({ length: 9 }, (_, index) => `203.0.113.${index}/32`);
    const wide = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_security_group", "edge", {
          id: "sg-1",
          name: "edge",
          vpc_id: "vpc-1",
          ingress: [{ protocol: "tcp", from_port: 443, to_port: 443, cidr_blocks: cidrs }],
          egress: [],
        }),
      ]),
      { kind: "boundary", name: "App" },
    );
    const outside = wide.elements.filter((element) => element.id.startsWith("ext:203.0.113."));
    expect(outside).toHaveLength(9);

    const regionless = importInfra(
      show([
        resource("aws_vpc", "app", { id: "vpc-1", cidr_block: "10.1.0.0/16", tags: { Name: "app" } }),
        resource("aws_subnet", "a", {
          id: "subnet-1",
          vpc_id: "vpc-1",
          cidr_block: "10.1.0.0/24",
          availability_zone: "us-east-1a",
          tags: { Name: "a" },
        }),
      ]),
      { kind: "network", name: "App" },
    );
    expect(regionless.elements.some((element) => element.id === "vpc:vpc-1")).toBe(true);
    expect(regionless.elements.some((element) => element.id === "region:us-east-1")).toBe(true);

    const peer = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_vpc_peering_connection", "peer", {
          id: "pcx-1",
          vpc_id: "vpc-remote",
          peer_vpc_id: "vpc-1",
        }),
      ]),
      { kind: "network", name: "App" },
    );
    expect(peer.elements.some((element) => element.id === "ext:peer-vpc-remote")).toBe(true);
    expect(
      peer.elements.some(
        (element) =>
          element.tag === "Relationship" && element.from === "ext:peer-vpc-remote" && element.to === "vpc:vpc-1",
      ),
    ).toBe(true);

    const standalone = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_subnet", "edge", {
          id: "subnet-1",
          vpc_id: "vpc-1",
          cidr_block: "10.1.0.0/24",
          availability_zone: "us-east-1a",
          map_public_ip_on_launch: false,
          tags: { Name: "edge" },
        }),
        resource("aws_route_table", "public", { id: "rtb-1", route: [] }),
        resource("aws_route", "default", {
          route_table_id: "rtb-1",
          destination_cidr_block: "0.0.0.0/0",
          gateway_id: "igw-1",
        }),
        resource("aws_route_table_association", "edge", { subnet_id: "subnet-1", route_table_id: "rtb-1" }),
        resource("aws_lb", "web", {
          id: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          name: "web",
          internal: false,
          subnets: ["subnet-1"],
          security_groups: [],
        }),
        resource("aws_lb_listener", "https", {
          load_balancer_arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          port: 443,
          protocol: "HTTPS",
        }),
      ]),
      { kind: "boundary", name: "App" },
    );
    expect(standalone.elements.some((element) => element.id === "subnet:vpc-1-public")).toBe(true);

    const standaloneV6 = importInfra(
      show([
        resource("aws_vpc", "app", { id: "vpc-1", cidr_block: "10.1.0.0/16", tags: { Name: "app" } }),
        resource("aws_subnet", "edge", {
          id: "subnet-1",
          vpc_id: "vpc-1",
          cidr_block: "10.1.0.0/24",
          availability_zone: "us-east-1a",
          map_public_ip_on_launch: false,
          tags: { Name: "edge" },
        }),
        resource("aws_route_table", "public", { id: "rtb-1", route: [] }),
        resource("aws_route", "default_v6", {
          route_table_id: "rtb-1",
          destination_cidr_block: "",
          destination_ipv6_cidr_block: "::/0",
          gateway_id: "igw-1",
        }),
        resource("aws_route_table_association", "edge", { subnet_id: "subnet-1", route_table_id: "rtb-1" }),
        resource("aws_lb", "web", {
          id: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          name: "web",
          internal: false,
          subnets: ["subnet-1"],
          security_groups: [],
        }),
        resource("aws_lb_listener", "https", {
          load_balancer_arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/web/x",
          port: 443,
          protocol: "HTTPS",
        }),
      ]),
      { kind: "boundary", name: "App" },
    );
    expect(standaloneV6.elements.some((element) => element.id === "subnet:vpc-1-public")).toBe(true);

    const modern = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_security_group", "edge", {
          id: "sg-1",
          name: "edge",
          vpc_id: "vpc-1",
          ingress: [],
          egress: [],
        }),
        resource("aws_vpc_security_group_ingress_rule", "partner", {
          security_group_id: "sg-1",
          ip_protocol: "tcp",
          from_port: 443,
          to_port: 443,
          cidr_ipv4: "198.51.100.10/32",
        }),
      ]),
      { kind: "boundary", name: "App" },
    );
    expect(modern.elements.some((element) => element.id === "ext:198.51.100.10-32")).toBe(true);
  });

  it("keeps one Internet label for dual-stack world routes and skips a Terraform self rule", () => {
    const dual = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_security_group", "edge", {
          id: "sg-1",
          name: "edge",
          vpc_id: "vpc-1",
          ingress: [
            { protocol: "tcp", from_port: 443, to_port: 443, cidr_blocks: ["0.0.0.0/0"], ipv6_cidr_blocks: ["::/0"] },
            { protocol: "tcp", from_port: 80, to_port: 80, cidr_blocks: ["0.0.0.0/0"] },
          ],
          egress: [],
        }),
      ]),
      { kind: "boundary", name: "App" },
    );
    const internet = dual.elements.find((element) => element.id === "ext:internet");
    expect(internet?.tag).toBe("Shape");
    if (internet?.tag === "Shape") expect(internet.texts?.map((text) => text.text)).toEqual(["Internet", "0.0.0.0/0, ::/0"]);

    const self = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_security_group", "app", {
          id: "sg-1",
          name: "app",
          vpc_id: "vpc-1",
          ingress: [{ protocol: "tcp", from_port: 443, to_port: 443, security_groups: ["sg-1"] }],
          egress: [],
        }),
        resource("aws_security_group_rule", "self", {
          security_group_id: "sg-1",
          type: "ingress",
          protocol: "tcp",
          from_port: 8443,
          to_port: 8443,
          source_security_group_id: "sg-1",
        }),
      ]),
      { kind: "network", name: "App" },
    );
    expect(self.elements.some((element) => element.tag === "Relationship")).toBe(false);
  });

  it("treats a Cartography self rule as self and a main route table as public for unassociated subnets", () => {
    const cartography = importInfra(
      {
        nodes: [
          {
            id: "vpc-1",
            labels: ["AWSVpc"],
            properties: { vpcid: "vpc-1", name: "app", region: "us-east-1", cidr_block: "10.1.0.0/16" },
          },
          {
            id: "sg-1",
            labels: ["EC2SecurityGroup"],
            properties: {
              groupid: "sg-1",
              name: "app",
              vpc_id: "vpc-1",
              region: "us-east-1",
              ingress: [{ protocol: "tcp", from_port: 443, to_port: 443, security_groups: ["sg-1"] }],
              egress: [],
            },
          },
        ],
        relationships: [],
      },
      { kind: "network", name: "App" },
    );
    expect(cartography.elements.some((element) => element.tag === "Relationship")).toBe(false);

    const inherited = importInfra(
      show([
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_subnet", "edge", {
          id: "subnet-1",
          vpc_id: "vpc-1",
          cidr_block: "10.1.0.0/24",
          availability_zone: "us-east-1a",
          map_public_ip_on_launch: false,
          tags: { Name: "edge" },
        }),
        resource("aws_subnet", "app", {
          id: "subnet-2",
          vpc_id: "vpc-1",
          cidr_block: "10.1.1.0/24",
          availability_zone: "us-east-1a",
          map_public_ip_on_launch: false,
          tags: { Name: "app" },
        }),
        resource("aws_default_route_table", "main", {
          id: "rtb-main",
          vpc_id: "vpc-1",
          route: [{ cidr_block: "0.0.0.0/0", gateway_id: "igw-1" }],
        }),
        resource("aws_route_table", "private", { id: "rtb-private", vpc_id: "vpc-1", route: [] }),
        resource("aws_route_table_association", "app", { subnet_id: "subnet-2", route_table_id: "rtb-private" }),
      ]),
      { kind: "network", name: "App" },
    );
    expect(inherited.elements.some((element) => element.id === "subnet:subnet-1")).toBe(true);
    const edge = inherited.elements.find((element) => element.id === "subnet:subnet-1");
    const app = inherited.elements.find((element) => element.id === "subnet:subnet-2");
    expect(edge?.tag).toBe("Group");
    expect(app?.tag).toBe("Group");
    if (edge?.tag === "Group") expect(edge.icon).toBe("aws:group-public-subnet");
    if (app?.tag === "Group") expect(app.icon).toBe("aws:group-private-subnet");

    const promoted = importInfra(
      show([
        resource("aws_main_route_table_association", "main", { vpc_id: "vpc-1", route_table_id: "rtb-1" }),
        resource("aws_vpc", "app", {
          id: "vpc-1",
          cidr_block: "10.1.0.0/16",
          arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-1",
          tags: { Name: "app" },
        }),
        resource("aws_subnet", "edge", {
          id: "subnet-1",
          vpc_id: "vpc-1",
          cidr_block: "10.1.0.0/24",
          availability_zone: "us-east-1a",
          map_public_ip_on_launch: false,
          tags: { Name: "edge" },
        }),
        resource("aws_route_table", "public", {
          id: "rtb-1",
          vpc_id: "vpc-1",
          route: [{ cidr_block: "0.0.0.0/0", gateway_id: "igw-1" }],
        }),
      ]),
      { kind: "network", name: "App" },
    );
    expect(promoted.elements.find((element) => element.id === "subnet:subnet-1")?.tag).toBe("Group");
    const promotedSubnet = promoted.elements.find((element) => element.id === "subnet:subnet-1");
    if (promotedSubnet?.tag === "Group") expect(promotedSubnet.icon).toBe("aws:group-public-subnet");

    const config = importInfra(
      {
        configurationItems: [
          {
            resourceType: "AWS::EC2::VPC",
            resourceId: "vpc-1",
            awsRegion: "us-east-1",
            configuration: { vpcId: "vpc-1", cidrBlock: "10.1.0.0/16" },
          },
          {
            resourceType: "AWS::EC2::Subnet",
            resourceId: "subnet-1",
            awsRegion: "us-east-1",
            configuration: {
              subnetId: "subnet-1",
              vpcId: "vpc-1",
              cidrBlock: "10.1.0.0/24",
              availabilityZone: "us-east-1a",
              mapPublicIpOnLaunch: false,
            },
          },
          {
            resourceType: "AWS::EC2::RouteTable",
            resourceId: "rtb-main",
            awsRegion: "us-east-1",
            configuration: {
              routeTableId: "rtb-main",
              vpcId: "vpc-1",
              routes: [{ gatewayId: "igw-1", destinationCidrBlock: "0.0.0.0/0" }],
              associations: [{ main: true, routeTableAssociationId: "rtbassoc-main" }],
            },
          },
        ],
      },
      { kind: "network", name: "App" },
    );
    const configSubnet = config.elements.find((element) => element.id === "subnet:subnet-1");
    expect(configSubnet?.tag).toBe("Group");
    if (configSubnet?.tag === "Group") expect(configSubnet.icon).toBe("aws:group-public-subnet");
  });

  it("normalizes AWS Config objects and skips a rule that names its own group", () => {
    const parsed = parseInventory({
      configurationItems: [
        {
          resourceType: "AWS::EC2::VPC",
          resourceId: "vpc-1",
          resourceName: "payments",
          awsRegion: "us-east-1",
          awsAccountId: "123456789012",
          configuration: JSON.stringify({ vpcId: "vpc-1", cidrBlock: "10.1.0.0/16" }),
        },
        {
          resourceType: "AWS::EC2::SecurityGroup",
          resourceId: "sg-1",
          awsRegion: "us-east-1",
          configuration: {
            groupId: "sg-1",
            groupName: "app",
            vpcId: "vpc-1",
            ipPermissions: [
              {
                ipProtocol: "tcp",
                fromPort: 443,
                toPort: 443,
                userIdGroupPairs: [{ groupId: "sg-1" }, { groupId: "sg-2" }],
              },
            ],
            ipPermissionsEgress: [],
          },
        },
      ],
    });
    expect(parsed.vpcs[0]).toMatchObject({ id: "vpc-1", cidr: "10.1.0.0/16", region: "us-east-1" });
    expect(parsed.securityGroups[0]?.ingress[0]).toMatchObject({
      self: true,
      sourceSecurityGroupIds: ["sg-2"],
    });
    const diagram = importInfra(
      {
        configurationItems: [
          {
            resourceType: "AWS::EC2::SecurityGroup",
            resourceId: "sg-1",
            awsRegion: "us-east-1",
            configuration: {
              groupId: "sg-1",
              groupName: "app",
              vpcId: "vpc-1",
              ipPermissions: [
                {
                  ipProtocol: "tcp",
                  fromPort: 443,
                  toPort: 443,
                  userIdGroupPairs: [{ groupId: "sg-1" }],
                },
              ],
              ipPermissionsEgress: [],
            },
          },
        ],
      },
      { kind: "network", name: "App" },
    );
    expect(diagram.elements.some((element) => element.tag === "Relationship")).toBe(false);
  });

  it("places an RDS cluster when Config stores the subnet group as a name", () => {
    const diagram = importInfra(
      {
        configurationItems: [
          {
            resourceType: "AWS::EC2::VPC",
            resourceId: "vpc-1",
            resourceName: "app",
            awsRegion: "us-east-1",
            configuration: { vpcId: "vpc-1", cidrBlock: "10.1.0.0/16" },
          },
          {
            resourceType: "AWS::EC2::Subnet",
            resourceId: "subnet-a",
            resourceName: "a",
            awsRegion: "us-east-1",
            configuration: {
              subnetId: "subnet-a",
              vpcId: "vpc-1",
              cidrBlock: "10.1.1.0/24",
              availabilityZone: "us-east-1a",
            },
          },
          {
            resourceType: "AWS::RDS::DBSubnetGroup",
            resourceId: "payments-subnets",
            resourceName: "payments-subnets",
            awsRegion: "us-east-1",
            configuration: {
              dBSubnetGroupName: "payments-subnets",
              vpcId: "vpc-1",
              subnets: [{ subnetIdentifier: "subnet-a" }],
            },
          },
          {
            resourceType: "AWS::RDS::DBCluster",
            resourceId: "cluster-1",
            resourceName: "payments",
            awsRegion: "us-east-1",
            configuration: {
              dbClusterIdentifier: "payments",
              engine: "aurora-postgresql",
              port: 5432,
              dBSubnetGroup: "payments-subnets",
            },
          },
        ],
      },
      { kind: "network", name: "App" },
    );
    const database = diagram.elements.find((element) => element.id === "db:payments");
    expect(database?.tag).toBe("Icon");
    if (database?.tag === "Icon") expect(database.containerId).toBe("subnet:subnet-a");
  });

  it("refuses a file that is none of the three exports", () => {
    expect(() => parseInventory({ hello: "world" })).toThrow(/Terraform state/);
  });

  it("reports added, removed, and changed components and ignores layout", () => {
    const diagram = importInfra(terraform, OPTIONS);
    const inventory = parseInventory(terraform);
    expect(driftAgainstInventory(diagram, inventory).drifted).toBe(false);
    expect(formatDrift(driftAgainstInventory(diagram, inventory))).toBe("no drift");

    const moved: Diagram = {
      ...diagram,
      elements: diagram.elements.map((element) =>
        element.tag === "Icon" ? { ...element, x: 400, y: 80 } : element,
      ),
    };
    expect(driftAgainstInventory(moved, inventory).drifted).toBe(false);

    const added: Inventory = {
      ...inventory,
      vpcs: [
        ...inventory.vpcs,
        { id: "vpc-0extra", name: "extra", region: "us-east-1", cidr: "10.50.0.0/16" },
      ],
    };
    const addedReport = driftAgainstInventory(diagram, added);
    expect(addedReport.drifted).toBe(true);
    expect(addedReport.added).toBeGreaterThan(0);
    expect(formatDrift(addedReport)).toContain("vpc:vpc-0extra");
    expect(formatDriftMarkdown(addedReport)).toContain("## Added");

    const removed: Inventory = {
      ...inventory,
      securityGroups: inventory.securityGroups.map((group) =>
        group.id === "sg-0alb"
          ? {
              ...group,
              ingress: group.ingress.map((rule) => ({
                ...rule,
                cidrs: rule.cidrs.filter((cidr) => cidr !== "203.0.113.10/32"),
              })),
            }
          : group,
      ),
    };
    const removedReport = driftAgainstInventory(diagram, removed);
    expect(removedReport.removed).toBeGreaterThan(0);
    expect(removedReport.changed).toBe(0);
    expect(formatDrift(removedReport)).toContain("ext:203.0.113.10-32");

    const closed: Inventory = {
      ...inventory,
      loadBalancers: inventory.loadBalancers.map((lb) => ({ ...lb, scheme: "internal" })),
      securityGroups: inventory.securityGroups.map((group) => ({
        ...group,
        ingress: group.ingress.map((rule) => ({ ...rule, cidrs: [] })),
        egress: group.egress.map((rule) => ({ ...rule, cidrs: [] })),
      })),
    };
    const closedReport = driftAgainstInventory(diagram, closed);
    expect(closedReport.drifted).toBe(true);
    expect(formatDrift(closedReport)).toContain("ext:internet");

    const changed: Inventory = {
      ...inventory,
      vpcs: inventory.vpcs.map((vpc) => (vpc.id === "vpc-0pay0001" ? { ...vpc, cidr: "10.99.0.0/16" } : vpc)),
    };
    const changedReport = driftAgainstInventory(diagram, changed);
    expect(changedReport.changed).toBeGreaterThan(0);
    expect(formatDrift(changedReport)).toContain("10.42.0.0/16");
    expect(formatDrift(changedReport)).toContain("10.99.0.0/16");
  });

  it("renders the fixture with no check issues", async () => {
    for (const kind of ["boundary", "network"] as const) {
      const diagram = importInfra(terraform, { ...OPTIONS, kind });
      const result = await renderDiagram(diagram, { baseDir: fixtureDir });
      expect(result.issues, kind).toEqual([]);
    }
  }, 60_000);

  it("exits non-zero from the drift command when the inventory differs", { timeout: 20_000 }, () => {
    const dir = tempDir("infra");
    const inventory = join(fixtureDir, "payments.terraform.json");
    const diagram = join(dir, "payments.json");
    execFileSync(bin, ["import-infra", inventory, "--kind", "boundary", "--name", "Northwind Payments", "-o", diagram], {
      stdio: "pipe",
    });
    const clean = execFileSync(bin, ["drift", diagram, inventory], { encoding: "utf8" });
    expect(clean.trim()).toBe("no drift");

    const extra = join(dir, "extra.json");
    const source = readFixture("payments.terraform.json") as {
      values: { root_module: { resources: Record<string, unknown>[] } };
    };
    source.values.root_module.resources.push({
      mode: "managed",
      type: "aws_vpc",
      name: "extra",
      values: {
        id: "vpc-0extra",
        cidr_block: "10.50.0.0/16",
        tags: { Name: "extra" },
        arn: "arn:aws:ec2:us-east-1:123456789012:vpc/vpc-0extra",
      },
    });
    writeFileSync(extra, JSON.stringify(source));
    const drifted = spawnSync(bin, ["drift", diagram, extra], { encoding: "utf8" });
    expect(drifted.status).toBe(1);
    expect(drifted.stdout).toContain("added");
    expect(drifted.stdout).toContain("vpc:vpc-0extra");
  });
});
