import {
  type Inventory,
  type SecurityRule,
  emptyInventory,
  skipType,
} from "./model.js";
import {
  bool,
  isRecord,
  num,
  records,
  regionFromAz,
  str,
  strList,
} from "./read.js";

const UNSPECIFIED = "unspecified";

/**
 * Reads a Cartography-style export: `{ nodes, relationships }`.
 * Nodes carry `labels` (or `label`) and `properties`. Membership is a
 * relationship (`MEMBER_OF_AWS_VPC`, `MEMBER_OF_EC2_SUBNET`,
 * `MEMBER_OF_EC2_SECURITY_GROUP`). Security group rules are `ingress` and
 * `egress` arrays on the group, because a Neo4j permission graph has no
 * single shape this importer could guess.
 */
export function parseCartography(input: unknown): Inventory {
  const inventory = emptyInventory("cartography");
  if (!isRecord(input)) return inventory;
  const nodes = records(input.nodes);
  const byId = new Map<string, { labels: string[]; properties: Record<string, unknown> }>();
  for (const node of nodes) {
    const id = str(node.id);
    const properties = isRecord(node.properties) ? node.properties : {};
    const labels = nodeLabels(node);
    if (!id || labels.length === 0) continue;
    byId.set(id, { labels, properties });
  }
  const vpcOf = new Map<string, string>();
  const subnetsOf = new Map<string, string[]>();
  const groupsOf = new Map<string, string[]>();
  for (const relationship of records(input.relationships)) {
    const from = str(relationship.start) ?? str(relationship.from) ?? str(relationship.source);
    const to = str(relationship.end) ?? str(relationship.to) ?? str(relationship.target);
    const type = (str(relationship.type) ?? str(relationship.label) ?? "").toUpperCase();
    if (!from || !to) continue;
    if (type === "MEMBER_OF_AWS_VPC" || type === "VPC") vpcOf.set(from, to);
    if (type === "MEMBER_OF_EC2_SUBNET" || type === "SUBNET") push(subnetsOf, from, to);
    if (type === "MEMBER_OF_EC2_SECURITY_GROUP" || type === "SECURITY_GROUP") push(groupsOf, from, to);
  }
  for (const [id, node] of byId) addNode(inventory, id, node.labels, node.properties, vpcOf, subnetsOf, groupsOf);
  return inventory;
}

export function isCartography(input: unknown): boolean {
  if (!isRecord(input) || !Array.isArray(input.nodes)) return false;
  return input.nodes.some(
    (node) => isRecord(node) && isRecord(node.properties) && (node.label !== undefined || node.labels !== undefined),
  );
}

function nodeLabels(node: Record<string, unknown>): string[] {
  if (Array.isArray(node.labels)) return strList(node.labels);
  const label = str(node.label);
  return label ? [label] : [];
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key) ?? [];
  if (!list.includes(value)) list.push(value);
  map.set(key, list);
}

function addNode(
  inventory: Inventory,
  id: string,
  labels: string[],
  properties: Record<string, unknown>,
  vpcOf: Map<string, string>,
  subnetsOf: Map<string, string[]>,
  groupsOf: Map<string, string[]>,
): void {
  const label = labels.find((candidate) => HANDLED.has(candidate));
  if (!label) {
    if (!IGNORED.has(labels[0] ?? "")) skipType(inventory, labels[0] ?? "node");
    return;
  }
  const region = str(properties.region) ?? regionFromAz(str(properties.availability_zone)) ?? UNSPECIFIED;
  switch (label) {
    case "AWSVpc":
      inventory.vpcs.push({
        id: str(properties.vpcid) ?? str(properties.id) ?? id,
        name: str(properties.name) ?? str(properties.vpcid) ?? id,
        region,
        cidr: str(properties.cidr_block) ?? str(properties.primary_cidr_block),
        accountId: str(properties.account_id) ?? str(properties.accountid),
      });
      return;
    case "EC2Subnet":
      inventory.subnets.push({
        id: str(properties.subnetid) ?? str(properties.id) ?? id,
        name: str(properties.name) ?? str(properties.subnetid) ?? id,
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id) ?? "",
        region,
        cidr: str(properties.cidr_block),
        az: str(properties.availability_zone),
        public: bool(properties.map_public_ip_on_launch) ?? false,
      });
      return;
    case "EC2SecurityGroup": {
      const groupId = str(properties.groupid) ?? str(properties.id) ?? id;
      inventory.securityGroups.push({
        id: groupId,
        name: str(properties.name) ?? str(properties.groupname) ?? groupId,
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id),
        region,
        ingress: rulesOf(properties.ingress, groupId),
        egress: rulesOf(properties.egress, groupId),
      });
      return;
    }
    case "LoadBalancer":
    case "ELBv2LoadBalancer":
    case "AWSLoadBalancer": {
      const lbId = str(properties.id) ?? str(properties.arn) ?? id;
      const scheme = str(properties.scheme);
      const type = str(properties.type);
      inventory.loadBalancers.push({
        id: lbId,
        arn: str(properties.arn) ?? (lbId.startsWith("arn:") ? lbId : undefined),
        name: str(properties.name) ?? str(properties.dnsname) ?? lbId,
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id),
        region,
        subnetIds: [...strList(properties.subnets), ...(subnetsOf.get(id) ?? [])],
        securityGroupIds: [...strList(properties.security_groups), ...(groupsOf.get(id) ?? [])],
        scheme: scheme === "internet-facing" || scheme === "internal" ? scheme : "unknown",
        kind: type === "network" ? "network" : type === "gateway" ? "gateway" : "application",
        listeners: records(properties.listeners).flatMap((listener) => {
          const port = num(listener.port);
          const protocol = str(listener.protocol);
          return port !== undefined && protocol ? [{ loadBalancerId: lbId, protocol, port }] : [];
        }),
      });
      return;
    }
    case "RDSInstance":
    case "RDSCluster":
      inventory.databases.push({
        id: str(properties.id) ?? str(properties.arn) ?? id,
        name: str(properties.db_instance_identifier) ?? str(properties.name) ?? id,
        engine: str(properties.engine) ?? "database",
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id),
        region,
        subnetIds: [...strList(properties.subnets), ...(subnetsOf.get(id) ?? [])],
        securityGroupIds: [...strList(properties.security_groups), ...(groupsOf.get(id) ?? [])],
        publiclyAccessible: bool(properties.publicly_accessible) ?? false,
        port: num(properties.port) ?? num(properties.instance_port),
        encrypted: bool(properties.storage_encrypted),
      });
      return;
    case "DynamoDBTable":
      inventory.databases.push({
        id: str(properties.id) ?? str(properties.arn) ?? id,
        name: str(properties.name) ?? id,
        engine: "dynamodb",
        region,
        subnetIds: [],
        securityGroupIds: [],
        publiclyAccessible: false,
      });
      return;
    case "EC2Instance": {
      const subnetId = str(properties.subnet_id);
      inventory.workloads.push({
        id: str(properties.instanceid) ?? str(properties.id) ?? id,
        name: str(properties.name) ?? str(properties.instanceid) ?? id,
        kind: "ec2",
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id),
        region,
        subnetIds: [...(subnetId ? [subnetId] : []), ...(subnetsOf.get(id) ?? [])],
        securityGroupIds: [...strList(properties.security_groups), ...(groupsOf.get(id) ?? [])],
      });
      return;
    }
    case "ECSService":
      inventory.workloads.push({
        id: str(properties.id) ?? str(properties.arn) ?? id,
        name: str(properties.name) ?? id,
        kind: "ecs",
        vpcId: str(properties.vpc_id) ?? vpcOf.get(id),
        region,
        subnetIds: [...strList(properties.subnets), ...(subnetsOf.get(id) ?? [])],
        securityGroupIds: [...strList(properties.security_groups), ...(groupsOf.get(id) ?? [])],
      });
      return;
    case "AWSPeeringConnection":
    case "VPCPeering": {
      const vpcId = str(properties.vpc_id) ?? vpcOf.get(id);
      const other = str(properties.peer_vpc_id);
      if (vpcId && other)
        inventory.peers.push({ id, vpcId, otherVpcId: other, otherRegion: str(properties.peer_region) });
      return;
    }
    default:
      skipType(inventory, label);
  }
}

const HANDLED = new Set([
  "AWSVpc",
  "EC2Subnet",
  "EC2SecurityGroup",
  "LoadBalancer",
  "ELBv2LoadBalancer",
  "AWSLoadBalancer",
  "RDSInstance",
  "RDSCluster",
  "DynamoDBTable",
  "EC2Instance",
  "ECSService",
  "AWSPeeringConnection",
  "VPCPeering",
]);

const IGNORED = new Set(["IpRange", "IpPermissionInbound", "IpPermissionEgress"]);

function rulesOf(value: unknown, groupId: string): SecurityRule[] {
  return records(value).map((rule) => {
    const sources = strList(rule.security_groups);
    const namesItself = sources.includes(groupId);
    return {
      protocol: str(rule.protocol) ?? "-1",
      fromPort: num(rule.from_port) ?? num(rule.fromport),
      toPort: num(rule.to_port) ?? num(rule.toport),
      cidrs: [...strList(rule.cidrs), ...strList(rule.cidr)],
      sourceSecurityGroupIds: sources.filter((id) => id !== groupId),
      self: (bool(rule.self) ?? false) || namesItself,
      prefixLists: Array.isArray(rule.prefix_lists) ? rule.prefix_lists.length : 0,
    };
  });
}
