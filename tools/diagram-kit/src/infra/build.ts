import { parseDiagram, type Diagram, type DiagramElement, type IconElement, type RelationshipElement, type ShapeElement, type TextboxElement } from "../schema.js";
import {
  InventoryError,
  type Database,
  type Inventory,
  type LoadBalancer,
  type SecurityGroup,
  type SecurityRule,
  type Subnet,
  type Workload,
} from "./model.js";
import { slug } from "./read.js";

export type InfraKind = "boundary" | "network";

export interface BuildOptions {
  /** `boundary` folds subnets into public and private bands. `network` draws each subnet. */
  kind?: InfraKind;
  /** Name written on the authorization boundary. */
  name?: string;
  /** Inventory path recorded under audit.sources. */
  sourcePath?: string;
  /**
   * Drift still builds a boundary after the last crossing disappears, so the
   * report can list the paths that left. `import-infra` keeps refusing that
   * inventory and asks for `--kind network`.
   */
  forDrift?: boolean;
}

const BOUNDARY_COLOR = "#1f4e79";
const BOUNDARY_FILL = "#f7fafd";
const VPC_COLOR = "#4C1D95";
const VPC_FILL = "#F5F3FF";
const PUBLIC_COLOR = "#1e3a5f";
const PUBLIC_FILL = "#E8F1FB";
const PRIVATE_COLOR = "#14532d";
const PRIVATE_FILL = "#E8F6EE";
const CROSSING_COLOR = "#1f4e79";
const INTERNAL_COLOR = "#666666";
const FANOUT = 8;

type Purpose = "client" | "outbound" | "forward" | "database" | "public-db" | "peering";

interface Member {
  elementId: string;
  kind: "lb" | "db" | "workload" | "sg";
  listeners?: LoadBalancer["listeners"];
  engine?: string;
  port?: number;
}

interface ExternalNode {
  id: string;
  label: string;
  detail?: string;
  icon: string;
}

interface DraftEdge {
  from: string;
  to: string;
  protocol: string;
  purpose: Purpose;
}

/**
 * Builds a confidential boundary or network diagram from an inventory.
 * Element ids are stable (`vpc:`, `lb:`, `edge:`, and the rest) so a later
 * drift check can match them. Allow-all egress is not drawn.
 */
export function buildInfraDiagram(inventory: Inventory, options: BuildOptions = {}): Diagram {
  const drawable =
    inventory.vpcs.length +
    inventory.subnets.length +
    inventory.securityGroups.length +
    inventory.loadBalancers.length +
    inventory.databases.length +
    inventory.workloads.length;
  if (drawable === 0)
    throw new InventoryError(
      "The export has no VPCs, subnets, security groups, load balancers, databases, or workloads to draw.",
    );

  const name = boundaryName(inventory, options);
  const groups = new Map(inventory.securityGroups.map((group) => [group.id, group]));
  const subnets = new Map(inventory.subnets.map((subnet) => [subnet.id, subnet]));
  const vpcIds = new Set(inventory.vpcs.map((vpc) => vpc.id));
  const lbKeys = keysFor(inventory.loadBalancers);
  const dbKeys = keysFor(inventory.databases);
  const workloadKeys = keysFor(inventory.workloads);

  const members = new Map<string, Member[]>();
  const remember = (groupIds: string[], member: Member): void => {
    for (const groupId of groupIds) {
      const list = members.get(groupId) ?? [];
      list.push(member);
      members.set(groupId, list);
    }
  };
  for (const lb of inventory.loadBalancers)
    remember(lb.securityGroupIds, {
      elementId: `lb:${must(lbKeys, lb.id)}`,
      kind: "lb",
      listeners: lb.listeners,
    });
  for (const database of inventory.databases)
    remember(database.securityGroupIds, {
      elementId: `db:${must(dbKeys, database.id)}`,
      kind: "db",
      engine: database.engine,
      port: database.port,
    });
  for (const workload of inventory.workloads)
    remember(workload.securityGroupIds, {
      elementId: `workload:${must(workloadKeys, workload.id)}`,
      kind: "workload",
    });

  const externals = new Map<string, ExternalNode>();
  const sgNodes = new Set<string>();
  const edges = new Map<string, DraftEdge>();
  let collapsed = 0;

  const ensureExternal = (node: ExternalNode): string => {
    const existing = externals.get(node.id);
    if (!existing) externals.set(node.id, node);
    else if (node.detail) {
      const parts = [
        ...new Set(
          [...(existing.detail ?? "").split(", "), ...node.detail.split(", ")].filter((part) => part !== ""),
        ),
      ].sort();
      existing.detail = parts.join(", ");
    }
    return `ext:${node.id}`;
  };
  const ensureGroup = (group: SecurityGroup): string => {
    const id = `sg:${slug(group.id)}`;
    sgNodes.add(group.id);
    return id;
  };
  const addEdge = (edge: DraftEdge): void => {
    if (edge.from === edge.to) return;
    const id = `${edge.from}\0${edge.to}\0${edge.protocol}`;
    if (!edges.has(id)) edges.set(id, edge);
  };

  for (const group of inventory.securityGroups) {
    const targetMembers = members.get(group.id) ?? [];
    const targetIds = targetMembers.map((member) => member.elementId);
    const targetGroup = `sg:${slug(group.id)}`;
    for (const rule of group.ingress)
      connectRule(rule, targetMembers, targetIds, targetGroup, group, "ingress");
    for (const rule of group.egress)
      connectRule(rule, targetMembers, targetIds, targetGroup, group, "egress");
  }

  for (const lb of inventory.loadBalancers) {
    if (lb.scheme !== "internet-facing") continue;
    const to = `lb:${must(lbKeys, lb.id)}`;
    const from = ensureExternal({
      id: "internet",
      label: "Internet",
      detail: "0.0.0.0/0",
      icon: "lucide:globe",
    });
    if (lb.listeners.length === 0) {
      addEdge({ from, to, protocol: "TCP", purpose: "client" });
      continue;
    }
    for (const listener of lb.listeners)
      addEdge({
        from,
        to,
        protocol: listenerProtocol(listener.protocol, listener.port),
        purpose: "client",
      });
  }

  for (const database of inventory.databases) {
    if (!database.publiclyAccessible) continue;
    addEdge({
      from: ensureExternal({ id: "internet", label: "Internet", detail: "0.0.0.0/0", icon: "lucide:globe" }),
      to: `db:${must(dbKeys, database.id)}`,
      protocol: engineProtocol(database.engine, database.port),
      purpose: "public-db",
    });
  }

  for (const peer of inventory.peers) {
    const leftIn = vpcIds.has(peer.vpcId);
    const rightIn = vpcIds.has(peer.otherVpcId);
    if (!leftIn && !rightIn) continue;
    if (leftIn && rightIn) {
      const ours = `vpc:${slug(peer.vpcId)}`;
      const other = `vpc:${slug(peer.otherVpcId)}`;
      const [from, to] = ours < other ? [ours, other] : [other, ours];
      addEdge({ from, to, protocol: "VPC peering", purpose: "peering" });
      continue;
    }
    const local = leftIn ? peer.vpcId : peer.otherVpcId;
    const remote = leftIn ? peer.otherVpcId : peer.vpcId;
    addEdge({
      from: ensureExternal({
        id: `peer-${slug(remote)}`,
        label: `VPC ${remote}`,
        detail: leftIn ? peer.otherRegion : undefined,
        icon: "lucide:share-2",
      }),
      to: `vpc:${slug(local)}`,
      protocol: "VPC peering",
      purpose: "peering",
    });
  }

  const crossings = [...edges.values()].filter(
    (edge) => edge.from.startsWith("ext:") || edge.to.startsWith("ext:"),
  ).length;
  if (options.kind === "boundary" && crossings === 0 && !options.forDrift)
    throw new InventoryError(
      "This inventory has no path across the authorization boundary: no internet-facing load balancer, public database, security group rule from outside the VPC, or peering to a VPC that is not in the export. Pass --kind network to draw the internal network.",
    );
  const kind: InfraKind = options.kind ?? (crossings > 0 ? "boundary" : "network");

  const elements: DiagramElement[] = [
    {
      tag: "Textbox",
      id: "classification",
      text: "CONFIDENTIAL · DRAFT",
      fontWeight: 700,
      color: "#6b1010",
      bgColor: "#f8cecc",
    },
  ];
  for (const external of [...externals.values()].sort((a, b) => a.id.localeCompare(b.id)))
    elements.push(externalShape(external));

  const account =
    inventory.accountId && !name.includes(inventory.accountId) ? ` · ${inventory.accountId}` : "";
  elements.push(
    frame("boundary", undefined, `Authorization boundary: ${name}${account}`, BOUNDARY_COLOR, BOUNDARY_FILL, {
      role: "authorization-boundary",
    }),
  );

  const regions = [
    ...new Set(
      [
        ...inventory.vpcs,
        ...inventory.subnets,
        ...inventory.securityGroups,
        ...inventory.loadBalancers,
        ...inventory.databases,
        ...inventory.workloads,
      ].flatMap((resource) => (resource.region && resource.region !== "unspecified" ? [resource.region] : [])),
    ),
  ].sort();
  for (const region of regions) {
    const regionId = `region:${slug(region)}`;
    elements.push(frame(regionId, "boundary", region, BOUNDARY_COLOR, "#ffffff", { icon: "aws:region" }));
    for (const vpc of inventory.vpcs.filter((candidate) => candidate.region === region)) {
      const vpcId = `vpc:${slug(vpc.id)}`;
      const cidr = vpc.cidr ? ` · ${vpc.cidr}` : "";
      elements.push(
        frame(vpcId, regionId, `${vpc.name}${cidr}`, VPC_COLOR, VPC_FILL, {
          icon: "aws:group-virtual-private-cloud-vpc",
        }),
      );
      elements.push(...subnetFrames(inventory, vpc.id, vpcId, kind));
    }
  }
  for (const vpc of inventory.vpcs.filter((candidate) => !regions.includes(candidate.region))) {
    const vpcId = `vpc:${slug(vpc.id)}`;
    const cidr = vpc.cidr ? ` · ${vpc.cidr}` : "";
    elements.push(
      frame(vpcId, "boundary", `${vpc.name}${cidr}`, VPC_COLOR, VPC_FILL, {
        icon: "aws:group-virtual-private-cloud-vpc",
      }),
    );
    elements.push(...subnetFrames(inventory, vpc.id, vpcId, kind));
  }

  for (const lb of inventory.loadBalancers)
    elements.push(
      resourceIcon(
        `lb:${must(lbKeys, lb.id)}`,
        containerFor(lb, subnets, kind),
        lbIcon(lb.kind),
        lb.name,
        lbSubtitle(lb, groups),
      ),
    );
  for (const database of inventory.databases)
    elements.push(
      resourceIcon(
        `db:${must(dbKeys, database.id)}`,
        containerFor(database, subnets, kind),
        dbIcon(database.engine),
        database.name,
        dbSubtitle(database, groups),
      ),
    );
  for (const workload of inventory.workloads)
    elements.push(
      resourceIcon(
        `workload:${must(workloadKeys, workload.id)}`,
        containerFor(workload, subnets, kind),
        workload.kind === "ecs" ? "aws:ecs" : "aws:ec2",
        workload.name,
        workloadSubtitle(workload, groups),
      ),
    );
  for (const groupId of [...sgNodes].sort()) {
    const group = groups.get(groupId);
    if (!group) continue;
    const id = `sg:${slug(group.id)}`;
    elements.push(securityGroupShape(id, groupContainer(group), group.name));
  }
  elements.push(...emptySubnetNotes(elements, inventory, kind));

  const ordered = [...edges.values()].sort(compareEdges);
  ordered.forEach((edge, index) => {
    const crossing = edge.from.startsWith("ext:") || edge.to.startsWith("ext:");
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: edgeId(edge.from, edge.to, edge.protocol),
      from: edge.from,
      to: edge.to,
      label: `I${index + 1}. ${purposeText(edge.purpose)} (${edge.protocol})`,
      protocol: edge.protocol,
      color: crossing ? CROSSING_COLOR : INTERNAL_COLOR,
      lineWidth: crossing ? 2 : 1.5,
    };
    elements.push(relationship);
  });

  const diagram: Diagram = {
    title: kind === "boundary" ? `${name} authorization boundary` : `${name} network`,
    description: describeInventory(inventory, collapsed),
    layout: { mode: "auto", direction: "right", nodeSpacing: 48, layerSpacing: 80 },
    audit: {
      type: kind,
      classification: "confidential",
      status: "draft",
      sources: [options.sourcePath ?? `${inventory.source} inventory`],
    },
    source: {
      importer: "import-infra",
      inventoryFormat: inventory.source,
      inventoryKind: kind,
      boundaryName: name,
    },
    elements,
  };
  return parseDiagram(diagram);

  function connectRule(
    rule: SecurityRule,
    targetMembers: Member[],
    targetIds: string[],
    targetGroup: string,
    group: SecurityGroup,
    direction: "ingress" | "egress",
  ): void {
    if (
      rule.self &&
      rule.cidrs.length === 0 &&
      rule.sourceSecurityGroupIds.length === 0 &&
      rule.prefixLists === 0
    )
      return;
    const protocol = protocolForTargets(rule, targetMembers);
    const sources = ruleSources(rule);
    const targets = targetIds.length > 0 ? targetIds : [ensureGroup(group)];
    const purpose: Purpose =
      direction === "egress"
        ? sources.some((source) => source.startsWith("ext:"))
          ? "outbound"
          : "forward"
        : sources.some((source) => source.startsWith("ext:"))
          ? "client"
          : targetMembers.some((member) => member.kind === "db")
            ? "database"
            : "forward";
    // Egress stores the members as the start of the arrow.
    const fromIds = direction === "egress" ? targets : sources;
    const toIds = direction === "egress" ? sources : targets;
    const pairs = pairEndpoints(
      fromIds,
      toIds,
      direction === "egress" ? targetGroup : undefined,
      direction === "ingress" ? targetGroup : undefined,
    );
    if (pairs.collapsed) {
      collapsed += 1;
      ensureGroup(group);
    }
    for (const pair of pairs.pairs) addEdge({ from: pair.from, to: pair.to, protocol, purpose });
  }

  function ruleSources(rule: SecurityRule): string[] {
    const sources: string[] = [];
    for (const cidr of [...rule.cidrs].sort()) {
      if (cidr === "0.0.0.0/0" || cidr === "::/0") {
        const existing = externals.get("internet");
        const detail = [existing?.detail, cidr].filter((part): part is string => part !== undefined);
        const unique = [...new Set(detail)].sort().join(", ");
        sources.push(
          ensureExternal({ id: "internet", label: "Internet", detail: unique || cidr, icon: "lucide:globe" }),
        );
        continue;
      }
      sources.push(ensureExternal({ id: slug(cidr), label: cidr, icon: "lucide:building-2" }));
    }
    for (const sourceId of [...rule.sourceSecurityGroupIds].sort()) {
      const source = groups.get(sourceId);
      if (!source) {
        sources.push(
          ensureExternal({
            id: `sg-${slug(sourceId)}`,
            label: sourceId,
            detail: "outside this export",
            icon: "lucide:shield",
          }),
        );
        continue;
      }
      const sourceMembers = (members.get(sourceId) ?? []).map((member) => member.elementId);
      if (sourceMembers.length === 0) sources.push(ensureGroup(source));
      else sources.push(...sourceMembers);
    }
    return [...new Set(sources)];
  }
}

export function isInfraElement(element: DiagramElement): boolean {
  if (element.id === "boundary") return true;
  if (element.tag === "Relationship") return element.id.startsWith("edge:");
  return /^(?:region|vpc|subnet-note|subnet|lb|db|workload|sg|ext):/.test(element.id);
}

function boundaryName(inventory: Inventory, options: BuildOptions): string {
  const given = options.name?.trim();
  if (given) return given;
  if (inventory.vpcs.length === 1) return inventory.vpcs[0]!.name;
  if (inventory.accountId) return `account ${inventory.accountId}`;
  return "Infrastructure";
}

function must(map: Map<string, string>, id: string): string {
  const value = map.get(id);
  if (value === undefined) throw new InventoryError(`missing id for ${id}`);
  return value;
}

function keysFor(items: { id: string; name: string; region: string }[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const base = slug(item.name);
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  const assigned = new Map<string, string>();
  const used = new Set<string>();
  for (const item of items) {
    const base = slug(item.name);
    let key = (counts.get(base) ?? 0) > 1 ? `${base}-${slug(item.region)}` : base;
    if (used.has(key)) key = `${base}-${slug(item.id)}`;
    if (used.has(key)) throw new InventoryError(`two resources would share the id ${key}`);
    used.add(key);
    assigned.set(item.id, key);
  }
  return assigned;
}

function pairEndpoints(
  sources: string[],
  targets: string[],
  sourceGroup: string | undefined,
  targetGroup: string | undefined,
): { pairs: { from: string; to: string }[]; collapsed: boolean } {
  if (sources.length === 0 || targets.length === 0) return { pairs: [], collapsed: false };
  if (sources.length * targets.length <= FANOUT)
    return {
      pairs: sources.flatMap((from) => targets.map((to) => ({ from, to }))),
      collapsed: false,
    };
  // Fold a wide side onto its security group. Endpoints with no group stay,
  // even when that is more than FANOUT, so a long CIDR list is not dropped.
  const foldSources = sources.length > 1 && sourceGroup !== undefined;
  const foldTargets = targets.length > 1 && targetGroup !== undefined;
  const froms = foldSources && sourceGroup ? [sourceGroup] : sources;
  const tos = foldTargets && targetGroup ? [targetGroup] : targets;
  return {
    pairs: froms.flatMap((from) => tos.map((to) => ({ from, to }))),
    collapsed: foldSources || foldTargets,
  };
}

function containerFor(
  resource: { vpcId?: string; region: string; subnetIds: string[] },
  subnets: Map<string, Subnet>,
  kind: InfraKind,
): string {
  const known = resource.subnetIds.flatMap((id) => {
    const subnet = subnets.get(id);
    return subnet ? [subnet] : [];
  });
  if (kind === "network" && known.length === 1) return `subnet:${slug(known[0]!.id)}`;
  if (kind === "boundary" && known.length > 0) {
    const vpcId = known[0]!.vpcId;
    const flag = known[0]!.public;
    if (known.every((subnet) => subnet.vpcId === vpcId && subnet.public === flag))
      return `subnet:${slug(vpcId)}-${flag ? "public" : "private"}`;
  }
  if (resource.vpcId) return `vpc:${slug(resource.vpcId)}`;
  if (resource.region && resource.region !== "unspecified") return `region:${slug(resource.region)}`;
  return "boundary";
}

function groupContainer(group: SecurityGroup): string {
  if (group.vpcId) return `vpc:${slug(group.vpcId)}`;
  if (group.region !== "unspecified") return `region:${slug(group.region)}`;
  return "boundary";
}

function subnetFrames(inventory: Inventory, vpcId: string, parent: string, kind: InfraKind): DiagramElement[] {
  const owned = inventory.subnets.filter((subnet) => subnet.vpcId === vpcId);
  if (kind === "network") {
    return [...owned]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((subnet) => {
        const cidr = subnet.cidr ? ` · ${subnet.cidr}` : "";
        const tone = subnet.public
          ? { color: PUBLIC_COLOR, fill: PUBLIC_FILL, icon: "aws:group-public-subnet" }
          : { color: PRIVATE_COLOR, fill: PRIVATE_FILL, icon: "aws:group-private-subnet" };
        return frame(`subnet:${slug(subnet.id)}`, parent, `${subnet.name}${cidr}`, tone.color, tone.fill, {
          icon: tone.icon,
        });
      });
  }
  const frames: DiagramElement[] = [];
  for (const isPublic of [true, false]) {
    const band = owned.filter((subnet) => subnet.public === isPublic);
    if (band.length === 0) continue;
    const cidrs = band.flatMap((subnet) => (subnet.cidr ? [subnet.cidr] : [])).sort();
    const label = isPublic ? "Public" : "Private";
    const title = cidrs.length > 0 && cidrs.length <= 4 ? `${label} · ${cidrs.join(", ")}` : `${label} subnets`;
    frames.push(
      frame(`subnet:${slug(vpcId)}-${isPublic ? "public" : "private"}`, parent, title, isPublic ? PUBLIC_COLOR : PRIVATE_COLOR, isPublic ? PUBLIC_FILL : PRIVATE_FILL, {
        icon: isPublic ? "aws:group-public-subnet" : "aws:group-private-subnet",
      }),
    );
  }
  return frames;
}

function emptySubnetNotes(elements: DiagramElement[], inventory: Inventory, kind: InfraKind): TextboxElement[] {
  const parents = new Set(
    elements.flatMap((element) =>
      element.tag !== "Relationship" && element.containerId ? [element.containerId] : [],
    ),
  );
  const notes: TextboxElement[] = [];
  if (kind === "network") {
    for (const subnet of inventory.subnets) {
      const id = `subnet:${slug(subnet.id)}`;
      if (parents.has(id)) continue;
      notes.push(note(`subnet-note:${slug(subnet.id)}`, id, subnet.az ?? subnet.cidr ?? subnet.name));
    }
    return notes;
  }
  for (const vpc of inventory.vpcs) {
    for (const isPublic of [true, false]) {
      const id = `subnet:${slug(vpc.id)}-${isPublic ? "public" : "private"}`;
      if (!elements.some((element) => element.id === id) || parents.has(id)) continue;
      const azs = [
        ...new Set(
          inventory.subnets
            .filter((subnet) => subnet.vpcId === vpc.id && subnet.public === isPublic)
            .flatMap((subnet) => (subnet.az ? [subnet.az] : [])),
        ),
      ].sort();
      if (azs.length === 0) continue;
      notes.push(note(`subnet-note:${id.replace(/:/g, "_")}`, id, azs.join(", ")));
    }
  }
  return notes;
}

function note(id: string, containerId: string, text: string): TextboxElement {
  return { tag: "Textbox", id, containerId, text, fontSize: 12, color: "#1a1a1a" };
}

function frame(
  id: string,
  containerId: string | undefined,
  title: string,
  color: string,
  bgColor: string,
  extra: { role?: "authorization-boundary"; icon?: string },
): DiagramElement {
  return {
    tag: "Group",
    id,
    ...(containerId ? { containerId } : {}),
    title: { text: title, color, fontSize: 14, fontWeight: 700 },
    color,
    bgColor,
    borderWidth: id === "boundary" ? 2.5 : 2,
    ...(extra.icon ? { icon: extra.icon } : {}),
    ...(extra.role ? { role: extra.role } : {}),
  };
}

function resourceIcon(id: string, containerId: string, icon: string, title: string, subtitle: string): IconElement {
  return {
    tag: "Icon",
    id,
    containerId,
    icon,
    texts: [{ text: title }, { text: subtitle }],
  };
}

function externalShape(node: ExternalNode): ShapeElement {
  return {
    tag: "Shape",
    id: `ext:${node.id}`,
    shape: "rounded",
    role: "external",
    borderStyle: "dashed",
    color: "#666666",
    bgColor: "#f5f5f5",
    icon: node.icon,
    texts: node.detail
      ? [
          { text: node.label, color: "#1a1a1a", fontWeight: 600 },
          { text: node.detail, color: "#333333", fontSize: 12 },
        ]
      : [{ text: node.label, color: "#1a1a1a", fontWeight: 600 }],
  };
}

function securityGroupShape(id: string, containerId: string, name: string): ShapeElement {
  return {
    tag: "Shape",
    id,
    containerId,
    shape: "rounded",
    color: "#1e3a5f",
    bgColor: "#E8F1FB",
    icon: "lucide:shield",
    texts: [
      { text: name, color: "#1a1a1a", fontWeight: 600 },
      { text: "security group", color: "#333333", fontSize: 12 },
    ],
  };
}

function lbIcon(kind: LoadBalancer["kind"]): string {
  switch (kind) {
    case "network":
      return "aws:nlb";
    case "gateway":
      return "aws:elastic-load-balancing-gateway-load-balancer";
    case "classic":
      return "aws:elastic-load-balancing-classic-load-balancer";
    case "application":
      return "aws:alb";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function dbIcon(engine: string): string {
  const name = engine.toLowerCase();
  if (name.includes("aurora")) return "aws:aurora";
  if (name.includes("dynamo")) return "aws:dynamodb";
  return "aws:rds";
}

function lbSubtitle(lb: LoadBalancer, groups: Map<string, SecurityGroup>): string {
  const ports = lb.listeners.map((listener) => {
    const protocol = listenerProtocol(listener.protocol, listener.port);
    return protocol.includes("/") || protocol === "TCP" ? protocol : `${protocol} ${listener.port}`;
  });
  const head = ports.length > 0 ? ports.join(", ") : lb.kind;
  const names = namesOf(lb.securityGroupIds, groups);
  return names ? `${head} · ${names}` : head;
}

function dbSubtitle(database: Database, groups: Map<string, SecurityGroup>): string {
  const bits = [database.engine];
  if (database.encrypted === true) bits.push("encrypted at rest");
  if (database.encrypted === false) bits.push("not encrypted at rest");
  const names = namesOf(database.securityGroupIds, groups);
  if (names) bits.push(names);
  return bits.join(" · ");
}

function workloadSubtitle(workload: Workload, groups: Map<string, SecurityGroup>): string {
  const kind = workload.kind === "ecs" ? "ECS" : "EC2";
  const names = namesOf(workload.securityGroupIds, groups);
  return names ? `${kind} · ${names}` : kind;
}

function namesOf(ids: string[], groups: Map<string, SecurityGroup>): string {
  return ids
    .map((id) => groups.get(id)?.name ?? id)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}

function listenerProtocol(protocol: string, port: number): string {
  const name = protocol.toUpperCase();
  if (name === "HTTPS" || name === "HTTP" || name === "TLS" || name === "TCP" || name === "UDP")
    return name === "TCP" || name === "UDP" ? `${name}/${port}` : name;
  return `${name}/${port}`;
}

function engineProtocol(engine: string, port: number | undefined): string {
  const name = engine.toLowerCase();
  if (name.includes("postgres")) return "PostgreSQL";
  if (name.includes("mysql") || name.includes("mariadb")) return "MySQL";
  if (name.includes("redis")) return "Redis";
  if (name.includes("oracle")) return "Oracle";
  if (name.includes("sqlserver") || name.includes("sql-server")) return "TDS";
  if (port !== undefined) return `TCP/${port}`;
  return engine;
}

function namedPort(protocol: string, fromPort: number | undefined, toPort: number | undefined): string {
  const proto = protocol.toLowerCase();
  if (proto === "-1" || proto === "all" || proto === "*") return "all";
  if (proto === "icmp" || proto === "1") return "ICMP";
  if (proto === "https") return "HTTPS";
  if (proto === "http") return "HTTP";
  const udp = proto === "udp" || proto === "17";
  const tcp = proto === "tcp" || proto === "6" || udp;
  if (tcp && fromPort !== undefined && toPort !== undefined && fromPort === toPort)
    return `${udp ? "UDP" : "TCP"}/${fromPort}`;
  if (tcp && fromPort !== undefined && toPort !== undefined) return `${udp ? "UDP" : "TCP"}/${fromPort}-${toPort}`;
  return protocol.toUpperCase();
}

function protocolFor(rule: SecurityRule, target: Member | undefined): string {
  if (
    target?.kind === "lb" &&
    target.listeners &&
    rule.fromPort !== undefined &&
    rule.fromPort === rule.toPort
  ) {
    const listener = target.listeners.find((item) => item.port === rule.fromPort);
    if (listener) return listenerProtocol(listener.protocol, listener.port);
  }
  if (target?.kind === "db" && target.engine && rule.fromPort !== undefined && rule.fromPort === rule.toPort) {
    if (target.port === undefined || target.port === rule.fromPort)
      return engineProtocol(target.engine, rule.fromPort);
  }
  return namedPort(rule.protocol, rule.fromPort, rule.toPort);
}

function protocolForTargets(rule: SecurityRule, targets: Member[]): string {
  const labels = new Set(targets.map((target) => protocolFor(rule, target)));
  if (labels.size === 1) return [...labels][0]!;
  return namedPort(rule.protocol, rule.fromPort, rule.toPort);
}

function purposeText(purpose: Purpose): string {
  switch (purpose) {
    case "client":
      return "Client traffic";
    case "outbound":
      return "Outbound traffic";
    case "forward":
      return "Forwarded traffic";
    case "database":
      return "Database queries";
    case "public-db":
      return "Database access";
    case "peering":
      return "Peered network";
    default: {
      const exhaustive: never = purpose;
      return exhaustive;
    }
  }
}

function compareEdges(a: DraftEdge, b: DraftEdge): number {
  const rank = (edge: DraftEdge): number => (edge.from.startsWith("ext:") || edge.to.startsWith("ext:") ? 0 : 1);
  const internet = (edge: DraftEdge): number =>
    edge.from === "ext:internet" || edge.to === "ext:internet" ? 0 : 1;
  return (
    rank(a) - rank(b) ||
    internet(a) - internet(b) ||
    a.from.localeCompare(b.from) ||
    a.to.localeCompare(b.to) ||
    a.protocol.localeCompare(b.protocol)
  );
}

function edgeId(from: string, to: string, protocol: string): string {
  const clean = (value: string) => value.replace(/:/g, "_");
  return `edge:${clean(from)}__${clean(to)}__${slug(protocol)}`;
}

function describeInventory(inventory: Inventory, collapsed: number): string {
  const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
  const summary = [
    count(inventory.vpcs.length, "VPC"),
    count(inventory.subnets.length, "subnet"),
    count(inventory.securityGroups.length, "security group"),
    count(inventory.loadBalancers.length, "load balancer"),
    count(inventory.databases.length, "database"),
    count(inventory.workloads.length, "workload"),
  ].join(", ");
  const notes: string[] = [];
  if (inventory.omittedEgress > 0)
    notes.push(
      `${count(inventory.omittedEgress, "allow-all egress rule")} not drawn`,
    );
  if (inventory.omittedPrefixLists > 0)
    notes.push(`${count(inventory.omittedPrefixLists, "prefix list")} not drawn`);
  if (collapsed > 0)
    notes.push(
      `${count(collapsed, "security-group path")} drawn group to group because each covered more than ${FANOUT} pairs`,
    );
  if (inventory.skipped.length > 0) {
    const shown = inventory.skipped.slice(0, 8).map((entry) => `${entry.type} (${entry.count})`);
    const more = inventory.skipped.length > 8 ? `, and ${inventory.skipped.length - 8} more` : "";
    notes.push(`not drawn: ${shown.join(", ")}${more}`);
  }
  const omitted = notes.length > 0 ? ` ${notes.join(". ")}.` : "";
  return `${inventory.source} inventory. ${summary}.${omitted} A subnet is public when it auto-assigns public addresses or a route sends 0.0.0.0/0 to an internet gateway. Connections are security group rules, listeners on internet-facing load balancers, public databases, and VPC peering.`;
}
