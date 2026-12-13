import {
  type Database,
  type Inventory,
  type Listener,
  type LoadBalancer,
  type PeerLink,
  type SecurityGroup,
  type SecurityRule,
  type Subnet,
  type Vpc,
  type Workload,
  emptyInventory,
  skipType,
} from "./model.js";
import {
  arnAccount,
  arnRegion,
  bool,
  isRecord,
  num,
  records,
  regionFromAz,
  str,
  strList,
  tagName,
} from "./read.js";

interface TfResource {
  type: string;
  name: string;
  values: Record<string, unknown>;
}

const UNSPECIFIED = "unspecified";

/**
 * Reads `terraform show -json` (`values.root_module` or `planned_values.root_module`)
 * and a state file of version 4 (`resources[].instances[].attributes`).
 */
export function parseTerraform(input: unknown): Inventory {
  const inventory = emptyInventory("terraform");
  for (const resource of terraformResources(input)) addResource(inventory, resource);
  return inventory;
}

export function isTerraformShow(input: unknown): boolean {
  if (!isRecord(input)) return false;
  const values = isRecord(input.values) ? input.values : undefined;
  const planned = isRecord(input.planned_values) ? input.planned_values : undefined;
  return (
    (values !== undefined && isRecord(values.root_module)) ||
    (planned !== undefined && isRecord(planned.root_module))
  );
}

export function isTerraformState(input: unknown): boolean {
  if (!isRecord(input) || !Array.isArray(input.resources)) return false;
  return input.resources.some(
    (resource) => isRecord(resource) && typeof resource.type === "string" && Array.isArray(resource.instances),
  );
}

function terraformResources(input: unknown): TfResource[] {
  if (!isRecord(input)) return [];
  if (isTerraformShow(input)) {
    const values = isRecord(input.values) ? input.values : undefined;
    const planned = isRecord(input.planned_values) ? input.planned_values : undefined;
    const root = (values && isRecord(values.root_module) ? values.root_module : undefined) ??
      (planned && isRecord(planned.root_module) ? planned.root_module : undefined);
    const found: TfResource[] = [];
    walkModule(root, found);
    return found;
  }
  const found: TfResource[] = [];
  for (const resource of records(input.resources)) {
    if (resource.mode !== undefined && resource.mode !== "managed") continue;
    const type = str(resource.type);
    const name = str(resource.name);
    if (!type || !name) continue;
    for (const instance of records(resource.instances)) {
      if (!isRecord(instance.attributes)) continue;
      found.push({ type, name, values: instance.attributes });
    }
  }
  return found;
}

function walkModule(module: unknown, found: TfResource[]): void {
  if (!isRecord(module)) return;
  for (const resource of records(module.resources)) {
    if (resource.mode !== undefined && resource.mode !== "managed") continue;
    const type = str(resource.type);
    const name = str(resource.name);
    if (!type || !name || !isRecord(resource.values)) continue;
    found.push({ type, name, values: resource.values });
  }
  for (const child of records(module.child_modules)) walkModule(child, found);
}

function addResource(inventory: Inventory, resource: TfResource): void {
  const { type, name, values } = resource;
  switch (type) {
    case "aws_vpc":
      inventory.vpcs.push(readVpc(name, values));
      return;
    case "aws_subnet":
      inventory.subnets.push(readSubnet(name, values));
      return;
    case "aws_security_group":
      inventory.securityGroups.push(readSecurityGroup(name, values));
      return;
    case "aws_security_group_rule":
      addStandaloneRule(inventory, values);
      return;
    case "aws_vpc_security_group_ingress_rule":
      addVpcSecurityGroupRule(inventory, values, "ingress");
      return;
    case "aws_vpc_security_group_egress_rule":
      addVpcSecurityGroupRule(inventory, values, "egress");
      return;
    case "aws_lb":
    case "aws_alb":
      inventory.loadBalancers.push(readLoadBalancer(name, values, false));
      return;
    case "aws_elb":
      inventory.loadBalancers.push(readLoadBalancer(name, values, true));
      return;
    case "aws_lb_listener":
    case "aws_alb_listener": {
      const listener = readListener(values);
      if (listener) inventory.listeners.push(listener);
      return;
    }
    case "aws_db_instance":
    case "aws_rds_cluster":
      inventory.databases.push(readDatabase(name, values));
      return;
    case "aws_dynamodb_table":
      inventory.databases.push(readDynamoTable(name, values));
      return;
    case "aws_db_subnet_group":
      inventory.subnetGroups.push({
        name: str(values.name) ?? name,
        vpcId: str(values.vpc_id),
        subnetIds: strList(values.subnet_ids),
      });
      return;
    case "aws_instance":
      inventory.workloads.push(readInstance(name, values));
      return;
    case "aws_ecs_service":
      inventory.workloads.push(readEcsService(name, values));
      return;
    case "aws_vpc_peering_connection": {
      const peer = readPeer(values);
      if (peer) inventory.peers.push(peer);
      return;
    }
    case "aws_route_table":
      upsertRouteTable(inventory, {
        id: str(values.id) ?? name,
        vpcId: str(values.vpc_id),
        main: false,
        routesToInternet: records(values.route).some((route) => routesToInternet(route)),
      });
      return;
    case "aws_default_route_table":
      upsertRouteTable(inventory, {
        id: str(values.id) ?? str(values.default_route_table_id) ?? name,
        vpcId: str(values.vpc_id),
        main: true,
        routesToInternet: records(values.route).some((route) => routesToInternet(route)),
      });
      return;
    case "aws_route": {
      const routeTableId = str(values.route_table_id);
      if (routeTableId && routesToInternet(values)) markInternetRoute(inventory, routeTableId);
      return;
    }
    case "aws_main_route_table_association": {
      const routeTableId = str(values.route_table_id);
      if (routeTableId)
        upsertRouteTable(inventory, { id: routeTableId, vpcId: str(values.vpc_id), main: true });
      return;
    }
    case "aws_route_table_association": {
      const subnetId = str(values.subnet_id);
      const routeTableId = str(values.route_table_id);
      if (subnetId && routeTableId)
        inventory.routeTableAssociations.push({ subnetId, routeTableId });
      return;
    }
    case "aws_internet_gateway":
    case "aws_lb_target_group":
    case "aws_alb_target_group":
    case "aws_lb_target_group_attachment":
    case "aws_lb_listener_rule":
      return;
    default:
      skipType(inventory, type);
  }
}

function readVpc(name: string, values: Record<string, unknown>): Vpc {
  const arn = str(values.arn);
  return {
    id: str(values.id) ?? name,
    name: tagName(values.tags) ?? tagName(values.tags_all) ?? name,
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    cidr: str(values.cidr_block),
    accountId: arnAccount(arn),
  };
}

function readSubnet(name: string, values: Record<string, unknown>): Subnet {
  const az = str(values.availability_zone);
  const arn = str(values.arn);
  return {
    id: str(values.id) ?? name,
    name: tagName(values.tags) ?? tagName(values.tags_all) ?? name,
    vpcId: str(values.vpc_id) ?? "",
    region: regionFromAz(az) ?? arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    cidr: str(values.cidr_block),
    az,
    public: bool(values.map_public_ip_on_launch) ?? false,
  };
}

function readSecurityGroup(name: string, values: Record<string, unknown>): SecurityGroup {
  const arn = str(values.arn);
  const id = str(values.id) ?? name;
  return {
    id,
    name: str(values.name) ?? tagName(values.tags) ?? name,
    vpcId: str(values.vpc_id),
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    ingress: records(values.ingress).map((rule) => readTerraformRule(rule, id)),
    egress: records(values.egress).map((rule) => readTerraformRule(rule, id)),
  };
}

function readTerraformRule(value: Record<string, unknown>, groupId?: string): SecurityRule {
  const prefixLists = strList(value.prefix_list_ids).length;
  const rawSources = [
    ...strList(value.security_groups),
    ...strList(value.source_security_group_id ? [value.source_security_group_id] : []),
  ];
  const namesItself = groupId !== undefined && groupId !== "" && rawSources.includes(groupId);
  return {
    protocol: str(value.protocol) ?? "-1",
    fromPort: num(value.from_port),
    toPort: num(value.to_port),
    cidrs: [...strList(value.cidr_blocks), ...strList(value.ipv6_cidr_blocks)],
    sourceSecurityGroupIds: groupId ? rawSources.filter((id) => id !== groupId) : rawSources,
    self: (bool(value.self) ?? false) || namesItself,
    prefixLists,
  };
}

function addStandaloneRule(inventory: Inventory, values: Record<string, unknown>): void {
  const groupId = str(values.security_group_id);
  if (!groupId) return;
  const group = ensureSecurityGroup(inventory, groupId);
  const rule = readTerraformRule(values, groupId);
  const direction = str(values.type);
  if (direction === "egress") group.egress.push(rule);
  else group.ingress.push(rule);
}

function addVpcSecurityGroupRule(
  inventory: Inventory,
  values: Record<string, unknown>,
  direction: "ingress" | "egress",
): void {
  const groupId = str(values.security_group_id);
  if (!groupId) return;
  const group = ensureSecurityGroup(inventory, groupId);
  const referenced = str(values.referenced_security_group_id);
  const cidrs = [str(values.cidr_ipv4), str(values.cidr_ipv6)].filter(
    (cidr): cidr is string => cidr !== undefined,
  );
  const rule: SecurityRule = {
    protocol: str(values.ip_protocol) ?? "-1",
    fromPort: num(values.from_port),
    toPort: num(values.to_port),
    cidrs,
    sourceSecurityGroupIds: referenced && referenced !== groupId ? [referenced] : [],
    self: referenced === groupId,
    prefixLists: str(values.prefix_list_id) ? 1 : 0,
  };
  if (direction === "egress") group.egress.push(rule);
  else group.ingress.push(rule);
}

function ensureSecurityGroup(inventory: Inventory, groupId: string): SecurityGroup {
  const existing = inventory.securityGroups.find((candidate) => candidate.id === groupId);
  if (existing) return existing;
  const group: SecurityGroup = {
    id: groupId,
    name: groupId,
    region: UNSPECIFIED,
    ingress: [],
    egress: [],
  };
  inventory.securityGroups.push(group);
  return group;
}

function markInternetRoute(inventory: Inventory, routeTableId: string): void {
  upsertRouteTable(inventory, { id: routeTableId, routesToInternet: true });
}

function upsertRouteTable(
  inventory: Inventory,
  table: { id: string; vpcId?: string; main?: boolean; routesToInternet?: boolean },
): void {
  const existing = inventory.routeTables.find((item) => item.id === table.id);
  if (!existing) {
    inventory.routeTables.push({
      id: table.id,
      vpcId: table.vpcId,
      main: table.main ?? false,
      routesToInternet: table.routesToInternet ?? false,
    });
    return;
  }
  if (table.vpcId) existing.vpcId = table.vpcId;
  if (table.main) existing.main = true;
  if (table.routesToInternet) existing.routesToInternet = true;
}

function readLoadBalancer(name: string, values: Record<string, unknown>, classic: boolean): LoadBalancer {
  const arn = str(values.arn) ?? str(values.id);
  const internal = bool(values.internal);
  const scheme = str(values.scheme);
  const type = str(values.load_balancer_type);
  const listeners = classic
    ? records(values.listener).flatMap((listener) => {
        const port = num(listener.lb_port);
        const protocol = str(listener.lb_protocol);
        return port !== undefined && protocol ? [{ loadBalancerId: arn ?? name, protocol, port }] : [];
      })
    : [];
  return {
    id: str(values.id) ?? arn ?? name,
    arn,
    name: str(values.name) ?? name,
    vpcId: str(values.vpc_id),
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    subnetIds: [
      ...strList(values.subnets),
      ...records(values.subnet_mapping).flatMap((row) => {
        const subnet = str(row.subnet_id);
        return subnet ? [subnet] : [];
      }),
    ],
    securityGroupIds: strList(values.security_groups),
    scheme: scheme === "internet-facing" || scheme === "internal"
      ? scheme
      : internal === true
        ? "internal"
        : internal === false
          ? "internet-facing"
          : "unknown",
    kind: classic ? "classic" : type === "network" ? "network" : type === "gateway" ? "gateway" : "application",
    listeners,
  };
}

function readListener(values: Record<string, unknown>): Listener | undefined {
  const loadBalancerId = str(values.load_balancer_arn);
  const port = num(values.port);
  const protocol = str(values.protocol);
  if (!loadBalancerId || port === undefined || !protocol) return undefined;
  return { loadBalancerId, protocol, port };
}

function readDatabase(name: string, values: Record<string, unknown>): Database {
  const arn = str(values.arn);
  const endpoint = isRecord(values.endpoint) ? values.endpoint : undefined;
  return {
    id: str(values.id) ?? str(values.identifier) ?? name,
    name: str(values.identifier) ?? str(values.cluster_identifier) ?? name,
    engine: str(values.engine) ?? "database",
    vpcId: str(values.vpc_id),
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    subnetIds: strList(values.subnet_ids),
    subnetGroup: str(values.db_subnet_group_name),
    securityGroupIds: strList(values.vpc_security_group_ids),
    publiclyAccessible: bool(values.publicly_accessible) ?? false,
    port: num(values.port) ?? num(endpoint?.port),
    encrypted: bool(values.storage_encrypted),
  };
}

function readDynamoTable(name: string, values: Record<string, unknown>): Database {
  const arn = str(values.arn);
  return {
    id: str(values.id) ?? name,
    name: str(values.name) ?? name,
    engine: "dynamodb",
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    subnetIds: [],
    securityGroupIds: [],
    publiclyAccessible: false,
  };
}

function readInstance(name: string, values: Record<string, unknown>): Workload {
  const arn = str(values.arn);
  const subnetId = str(values.subnet_id);
  return {
    id: str(values.id) ?? name,
    name: tagName(values.tags) ?? tagName(values.tags_all) ?? name,
    kind: "ec2",
    vpcId: str(values.vpc_id),
    region: regionFromAz(str(values.availability_zone)) ?? arnRegion(arn) ?? UNSPECIFIED,
    subnetIds: subnetId ? [subnetId] : [],
    securityGroupIds: strList(values.vpc_security_group_ids),
  };
}

function readEcsService(name: string, values: Record<string, unknown>): Workload {
  const network = records(values.network_configuration)[0];
  const arn = str(values.arn) ?? str(values.id);
  return {
    id: str(values.id) ?? name,
    name: str(values.name) ?? name,
    kind: "ecs",
    region: arnRegion(arn) ?? str(values.region) ?? UNSPECIFIED,
    subnetIds: network ? strList(network.subnets) : [],
    securityGroupIds: network ? strList(network.security_groups) : [],
  };
}

function readPeer(values: Record<string, unknown>): PeerLink | undefined {
  const id = str(values.id);
  const vpcId = str(values.vpc_id);
  const other = str(values.peer_vpc_id);
  if (!id || !vpcId || !other) return undefined;
  return {
    id,
    vpcId,
    otherVpcId: other,
    otherRegion: str(values.peer_region),
  };
}

function routesToInternet(route: Record<string, unknown>): boolean {
  const gateway = str(route.gateway_id) ?? "";
  const destination =
    str(route.destination_cidr_block) ??
    str(route.destination_ipv6_cidr_block) ??
    str(route.cidr_block) ??
    str(route.ipv6_cidr_block) ??
    "";
  return gateway.startsWith("igw-") && (destination === "0.0.0.0/0" || destination === "::/0");
}
