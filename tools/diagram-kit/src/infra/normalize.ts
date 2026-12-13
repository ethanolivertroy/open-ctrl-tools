import type {
  Inventory,
  LoadBalancer,
  SecurityGroup,
  SecurityRule,
} from "./model.js";
import { uniqueById } from "./read.js";

const UNSPECIFIED = "unspecified";
const WORLD = new Set(["0.0.0.0/0", "::/0"]);

/**
 * Fills in regions and VPC ids from neighbors, attaches listeners and subnet
 * groups, marks subnets public when a route table sends them to an internet
 * gateway, and drops allow-all egress. Element ids are assigned later, so
 * this only makes the inventory complete and stable.
 */
export function normalize(inventory: Inventory): Inventory {
  const subnets = uniqueById(inventory.subnets, "subnet");
  const vpcs = uniqueById(inventory.vpcs, "VPC");
  const vpcById = new Map(vpcs.map((vpc) => [vpc.id, vpc]));
  const subnetById = new Map(subnets.map((subnet) => [subnet.id, subnet]));
  const internetTables = new Set(
    inventory.routeTables.filter((table) => table.routesToInternet).map((table) => table.id),
  );
  const associatedSubnets = new Set<string>();
  for (const association of inventory.routeTableAssociations) {
    associatedSubnets.add(association.subnetId);
    if (!internetTables.has(association.routeTableId)) continue;
    const subnet = subnetById.get(association.subnetId);
    if (subnet) subnet.public = true;
  }
  const mainInternetVpcs = new Set<string>();
  for (const table of inventory.routeTables) {
    if (table.main && table.routesToInternet && table.vpcId) mainInternetVpcs.add(table.vpcId);
  }
  for (const subnet of subnets) {
    if (subnet.public || associatedSubnets.has(subnet.id)) continue;
    if (mainInternetVpcs.has(subnet.vpcId)) subnet.public = true;
  }
  for (const subnet of subnets) {
    const vpc = vpcById.get(subnet.vpcId);
    if (vpc && subnet.region === UNSPECIFIED) subnet.region = vpc.region;
  }
  for (const vpc of vpcs) {
    if (vpc.region !== UNSPECIFIED) continue;
    const region = subnets
      .filter((subnet) => subnet.vpcId === vpc.id && subnet.region !== UNSPECIFIED)
      .map((subnet) => subnet.region)
      .sort()[0];
    if (region) vpc.region = region;
  }

  const groups = uniqueById(mergeGroups(inventory.securityGroups), "security group");
  for (const group of groups) inheritGroup(group, vpcById);

  const loadBalancers = uniqueById(inventory.loadBalancers, "load balancer").map((lb) =>
    attachListeners(lb, inventory.listeners),
  );
  for (const lb of loadBalancers) inheritPlacement(lb, subnetById, vpcById);

  const databases = uniqueById(inventory.databases, "database");
  for (const database of databases) {
    if (database.subnetIds.length === 0 && database.subnetGroup) {
      const group = inventory.subnetGroups.find((candidate) => candidate.name === database.subnetGroup);
      if (group) {
        database.subnetIds = [...group.subnetIds];
        database.vpcId = database.vpcId ?? group.vpcId;
      }
    }
    inheritPlacement(database, subnetById, vpcById);
  }

  const workloads = uniqueById(inventory.workloads, "workload");
  for (const workload of workloads) inheritPlacement(workload, subnetById, vpcById);

  let omittedEgress = inventory.omittedEgress;
  let omittedPrefixLists = inventory.omittedPrefixLists;
  for (const group of groups) {
    const egress = stripEgress(group.egress);
    omittedEgress += egress.omitted;
    group.egress = egress.rules;
    omittedPrefixLists += prefixLists(group.ingress) + prefixLists(group.egress);
    group.ingress = group.ingress.filter((rule) => hasTarget(rule));
    group.egress = group.egress.filter((rule) => hasTarget(rule));
  }

  const accounts = vpcs.flatMap((vpc) => (vpc.accountId ? [vpc.accountId] : []));
  const accountId = accounts.every((account) => account === accounts[0]) ? accounts[0] : undefined;

  return {
    ...inventory,
    accountId,
    vpcs: vpcs.sort(byId),
    subnets: subnets.sort(byId),
    securityGroups: groups.sort(byId),
    loadBalancers: loadBalancers.sort(byId),
    listeners: [],
    databases: databases.sort(byId),
    workloads: workloads.sort(byId),
    peers: [...inventory.peers].sort(byId),
    subnetGroups: [...inventory.subnetGroups].sort((a, b) => a.name.localeCompare(b.name)),
    routeTables: [],
    routeTableAssociations: [],
    omittedEgress,
    omittedPrefixLists,
    skipped: [...inventory.skipped].sort((a, b) => a.type.localeCompare(b.type)),
  };
}

function byId<T extends { id: string }>(a: T, b: T): number {
  return a.id.localeCompare(b.id);
}

/** Standalone rules may have created a stub group that the group resource replaces. */
function mergeGroups(groups: SecurityGroup[]): SecurityGroup[] {
  const byKey = new Map<string, SecurityGroup>();
  for (const group of groups) {
    const existing = byKey.get(group.id);
    if (!existing) {
      byKey.set(group.id, {
        ...group,
        ingress: [...group.ingress],
        egress: [...group.egress],
      });
      continue;
    }
    existing.ingress.push(...group.ingress);
    existing.egress.push(...group.egress);
    if (existing.name === existing.id && group.name !== group.id) existing.name = group.name;
    existing.vpcId = existing.vpcId ?? group.vpcId;
    if (existing.region === UNSPECIFIED) existing.region = group.region;
  }
  return [...byKey.values()];
}

function inheritGroup(group: SecurityGroup, vpcs: Map<string, { region: string }>): void {
  if (group.vpcId && group.region === UNSPECIFIED) {
    const vpc = vpcs.get(group.vpcId);
    if (vpc) group.region = vpc.region;
  }
}

function inheritPlacement(
  resource: { vpcId?: string; region: string; subnetIds: string[] },
  subnets: Map<string, { vpcId: string; region: string }>,
  vpcs: Map<string, { region: string }>,
): void {
  if (!resource.vpcId) {
    for (const subnetId of resource.subnetIds) {
      const subnet = subnets.get(subnetId);
      if (subnet?.vpcId) {
        resource.vpcId = subnet.vpcId;
        break;
      }
    }
  }
  if (resource.region === UNSPECIFIED) {
    const subnet = resource.subnetIds.map((id) => subnets.get(id)).find((candidate) => candidate);
    const vpc = resource.vpcId ? vpcs.get(resource.vpcId) : undefined;
    resource.region = subnet?.region ?? vpc?.region ?? UNSPECIFIED;
  }
}

function attachListeners(lb: LoadBalancer, listeners: Inventory["listeners"]): LoadBalancer {
  const keys = new Set([lb.id, lb.arn].filter((key): key is string => key !== undefined));
  const attached = listeners.filter((listener) => keys.has(listener.loadBalancerId));
  const seen = new Set(lb.listeners.map((listener) => `${listener.protocol}:${listener.port}`));
  const merged = [...lb.listeners];
  for (const listener of attached) {
    const key = `${listener.protocol}:${listener.port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(listener);
  }
  merged.sort((a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol));
  return { ...lb, listeners: merged };
}

function stripEgress(rules: SecurityRule[]): { rules: SecurityRule[]; omitted: number } {
  let omitted = 0;
  const kept: SecurityRule[] = [];
  for (const rule of rules) {
    if (isAllowAll(rule)) {
      omitted += 1;
      continue;
    }
    kept.push(rule);
  }
  return { rules: kept, omitted };
}

function isAllowAll(rule: SecurityRule): boolean {
  const protocol = rule.protocol.toLowerCase();
  const everyProtocol = protocol === "-1" || protocol === "all" || protocol === "*";
  return (
    everyProtocol &&
    rule.sourceSecurityGroupIds.length === 0 &&
    !rule.self &&
    rule.cidrs.length > 0 &&
    rule.cidrs.every((cidr) => WORLD.has(cidr))
  );
}

function hasTarget(rule: SecurityRule): boolean {
  return rule.cidrs.length > 0 || rule.sourceSecurityGroupIds.length > 0 || rule.self;
}

function prefixLists(rules: SecurityRule[]): number {
  return rules.reduce((sum, rule) => sum + rule.prefixLists, 0);
}
