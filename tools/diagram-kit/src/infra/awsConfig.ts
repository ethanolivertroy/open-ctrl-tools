import {
  type Database,
  type Inventory,
  type Listener,
  type LoadBalancer,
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

const UNSPECIFIED = "unspecified";

interface ConfigItem {
  resourceType: string;
  resourceId?: string;
  resourceName?: string;
  region: string;
  arn?: string;
  accountId?: string;
  configuration: Record<string, unknown>;
}

/**
 * Reads an AWS Config export: `aws configservice select-resource-config`
 * (`Results` is a list of JSON strings) or a `configurationItems` array.
 * `configuration` may be an object or a JSON string.
 */
export function parseAwsConfig(input: unknown): Inventory {
  const inventory = emptyInventory("aws-config");
  for (const item of configItems(input)) addItem(inventory, item);
  return inventory;
}

export function isAwsConfig(input: unknown): boolean {
  if (Array.isArray(input)) return input.some(isConfigItem);
  if (!isRecord(input)) return false;
  const results = input.Results ?? input.results;
  if (Array.isArray(results) && results.some((item) => typeof item === "string" || isConfigItem(item)))
    return true;
  const items = input.configurationItems ?? input.ConfigurationItems;
  return Array.isArray(items) && items.some(isConfigItem);
}

function isConfigItem(value: unknown): boolean {
  return isRecord(value) && typeof value.resourceType === "string";
}

function configItems(input: unknown): ConfigItem[] {
  const raw = Array.isArray(input)
    ? input
    : isRecord(input)
      ? (input.configurationItems ?? input.ConfigurationItems ?? input.Results ?? input.results ?? [])
      : [];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = typeof item === "string" ? parseJson(item) : toItem(item);
    return parsed ? [parsed] : [];
  });
}

function parseJson(text: string): ConfigItem | undefined {
  try {
    return toItem(JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

function toItem(value: unknown): ConfigItem | undefined {
  if (!isRecord(value)) return undefined;
  const resourceType = str(value.resourceType);
  if (!resourceType) return undefined;
  const configuration = configurationOf(value.configuration);
  const arn = str(value.arn) ?? str(configuration.arn);
  const region =
    str(value.awsRegion) ??
    str(value.region) ??
    regionFromAz(str(configuration.availabilityZone)) ??
    arnRegion(arn) ??
    UNSPECIFIED;
  return {
    resourceType,
    resourceId: str(value.resourceId),
    resourceName: str(value.resourceName),
    region,
    arn,
    accountId: str(value.awsAccountId) ?? arnAccount(arn),
    configuration,
  };
}

function configurationOf(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function addItem(inventory: Inventory, item: ConfigItem): void {
  const configuration = item.configuration;
  switch (item.resourceType) {
    case "AWS::EC2::VPC":
      inventory.vpcs.push(readVpc(item, configuration));
      return;
    case "AWS::EC2::Subnet":
      inventory.subnets.push(readSubnet(item, configuration));
      return;
    case "AWS::EC2::SecurityGroup":
      inventory.securityGroups.push({
        id: str(configuration.groupId) ?? item.resourceId ?? item.resourceName ?? "security-group",
        name: str(configuration.groupName) ?? item.resourceName ?? item.resourceId ?? "security-group",
        vpcId: str(configuration.vpcId),
        region: item.region,
        ingress: records(configuration.ipPermissions).map((rule) =>
          readConfigRule(rule, str(configuration.groupId) ?? item.resourceId ?? ""),
        ),
        egress: records(configuration.ipPermissionsEgress).map((rule) =>
          readConfigRule(rule, str(configuration.groupId) ?? item.resourceId ?? ""),
        ),
      });
      return;
    case "AWS::ElasticLoadBalancingV2::LoadBalancer":
      inventory.loadBalancers.push(readLoadBalancer(item, configuration));
      return;
    case "AWS::ElasticLoadBalancing::LoadBalancer":
      inventory.loadBalancers.push(readClassicLoadBalancer(item, configuration));
      return;
    case "AWS::ElasticLoadBalancingV2::Listener": {
      const listener = readListener(configuration);
      if (listener) inventory.listeners.push(listener);
      return;
    }
    case "AWS::RDS::DBInstance":
    case "AWS::RDS::DBCluster":
      inventory.databases.push(readDatabase(item, configuration));
      return;
    case "AWS::DynamoDB::Table":
      inventory.databases.push({
        id: item.resourceId ?? item.arn ?? item.resourceName ?? "table",
        name: str(configuration.tableName) ?? item.resourceName ?? item.resourceId ?? "table",
        engine: "dynamodb",
        region: item.region,
        subnetIds: [],
        securityGroupIds: [],
        publiclyAccessible: false,
      });
      return;
    case "AWS::RDS::DBSubnetGroup":
      inventory.subnetGroups.push({
        name: str(configuration.dBSubnetGroupName) ?? str(configuration.dbSubnetGroupName) ?? item.resourceName ?? "subnets",
        vpcId: str(configuration.vpcId),
        subnetIds: records(configuration.subnets).flatMap((subnet) => {
          const id = str(subnet.subnetIdentifier) ?? str(subnet.subnetId);
          return id ? [id] : [];
        }),
      });
      return;
    case "AWS::EC2::Instance":
      inventory.workloads.push(readInstance(item, configuration));
      return;
    case "AWS::ECS::Service":
      inventory.workloads.push(readEcs(item, configuration));
      return;
    case "AWS::EC2::VPCPeeringConnection": {
      const id = str(configuration.vpcPeeringConnectionId) ?? item.resourceId;
      const vpcId = str(configuration.requesterVpcInfo && isRecord(configuration.requesterVpcInfo) ? configuration.requesterVpcInfo.vpcId : undefined);
      const other = isRecord(configuration.accepterVpcInfo) ? str(configuration.accepterVpcInfo.vpcId) : undefined;
      if (id && vpcId && other)
        inventory.peers.push({
          id,
          vpcId,
          otherVpcId: other,
          otherRegion: isRecord(configuration.accepterVpcInfo) ? str(configuration.accepterVpcInfo.region) : undefined,
        });
      return;
    }
    case "AWS::EC2::RouteTable":
      addRouteTable(inventory, item, configuration);
      return;
    case "AWS::EC2::InternetGateway":
    case "AWS::ElasticLoadBalancingV2::TargetGroup":
    case "AWS::ElasticLoadBalancingV2::ListenerRule":
      return;
    default:
      skipType(inventory, item.resourceType);
  }
}

function readVpc(item: ConfigItem, configuration: Record<string, unknown>): Vpc {
  return {
    id: str(configuration.vpcId) ?? item.resourceId ?? "vpc",
    name: item.resourceName ?? tagName(configuration.tags) ?? str(configuration.vpcId) ?? "vpc",
    region: item.region,
    cidr: str(configuration.cidrBlock),
    accountId: item.accountId,
  };
}

function readSubnet(item: ConfigItem, configuration: Record<string, unknown>): Subnet {
  const az = str(configuration.availabilityZone);
  return {
    id: str(configuration.subnetId) ?? item.resourceId ?? "subnet",
    name: item.resourceName ?? tagName(configuration.tags) ?? str(configuration.subnetId) ?? "subnet",
    vpcId: str(configuration.vpcId) ?? "",
    region: item.region !== UNSPECIFIED ? item.region : (regionFromAz(az) ?? UNSPECIFIED),
    cidr: str(configuration.cidrBlock),
    az,
    public: bool(configuration.mapPublicIpOnLaunch) ?? false,
  };
}

function readConfigRule(value: Record<string, unknown>, groupId: string): SecurityRule {
  const prefixLists = records(value.prefixListIds).length;
  const pairs = records(value.userIdGroupPairs);
  const self = groupId !== "" && pairs.some((pair) => str(pair.groupId) === groupId);
  return {
    protocol: str(value.ipProtocol) ?? str(value.protocol) ?? "-1",
    fromPort: num(value.fromPort),
    toPort: num(value.toPort),
    cidrs: [
      ...records(value.ipRanges).flatMap((range) => {
        const cidr = str(range.cidrIp);
        return cidr ? [cidr] : [];
      }),
      ...records(value.ipv6Ranges).flatMap((range) => {
        const cidr = str(range.cidrIpv6);
        return cidr ? [cidr] : [];
      }),
    ],
    sourceSecurityGroupIds: pairs.flatMap((pair) => {
      const id = str(pair.groupId);
      if (!id || id === groupId) return [];
      return [id];
    }),
    self,
    prefixLists,
  };
}

function readLoadBalancer(item: ConfigItem, configuration: Record<string, unknown>): LoadBalancer {
  const arn = str(configuration.loadBalancerArn) ?? item.arn ?? item.resourceId;
  const scheme = str(configuration.scheme);
  const type = str(configuration.type);
  return {
    id: arn ?? item.resourceName ?? "load-balancer",
    arn,
    name: str(configuration.loadBalancerName) ?? item.resourceName ?? "load-balancer",
    vpcId: str(configuration.vpcId),
    region: item.region,
    subnetIds: records(configuration.availabilityZones).flatMap((zone) => {
      const subnet = str(zone.subnetId);
      return subnet ? [subnet] : [];
    }),
    securityGroupIds: strList(configuration.securityGroups),
    scheme: scheme === "internet-facing" || scheme === "internal" ? scheme : "unknown",
    kind: type === "network" ? "network" : type === "gateway" ? "gateway" : "application",
    listeners: [],
  };
}

function readClassicLoadBalancer(item: ConfigItem, configuration: Record<string, unknown>): LoadBalancer {
  const scheme = str(configuration.scheme);
  return {
    id: item.resourceId ?? str(configuration.loadBalancerName) ?? "load-balancer",
    name: str(configuration.loadBalancerName) ?? item.resourceName ?? "load-balancer",
    vpcId: str(configuration.vpcId),
    region: item.region,
    subnetIds: strList(configuration.subnets),
    securityGroupIds: strList(configuration.securityGroups),
    scheme: scheme === "internet-facing" || scheme === "internal" ? scheme : "unknown",
    kind: "classic",
    listeners: records(configuration.listenerDescriptions).flatMap((row) => {
      const listener = isRecord(row.listener) ? row.listener : row;
      const port = num(listener.loadBalancerPort) ?? num(listener.lbPort);
      const protocol = str(listener.protocol) ?? str(listener.lbProtocol);
      return port !== undefined && protocol
        ? [{ loadBalancerId: item.resourceId ?? "load-balancer", protocol, port }]
        : [];
    }),
  };
}

function readListener(configuration: Record<string, unknown>): Listener | undefined {
  const loadBalancerId = str(configuration.loadBalancerArn);
  const port = num(configuration.port);
  const protocol = str(configuration.protocol);
  if (!loadBalancerId || port === undefined || !protocol) return undefined;
  return { loadBalancerId, protocol, port };
}

function readDatabase(item: ConfigItem, configuration: Record<string, unknown>): Database {
  const endpoint = isRecord(configuration.endpoint) ? configuration.endpoint : undefined;
  const rawGroup = configuration.dBSubnetGroup ?? configuration.dbSubnetGroup;
  const subnetGroup = isRecord(rawGroup) ? rawGroup : undefined;
  const subnetGroupName = subnetGroup
    ? str(subnetGroup.dBSubnetGroupName) ?? str(subnetGroup.dbSubnetGroupName)
    : str(rawGroup) ?? str(configuration.dBSubnetGroupName) ?? str(configuration.dbSubnetGroupName);
  return {
    id: item.resourceId ?? str(configuration.dBInstanceArn) ?? str(configuration.dbClusterArn) ?? item.arn ?? "database",
    name:
      str(configuration.dBInstanceIdentifier) ??
      str(configuration.dbClusterIdentifier) ??
      item.resourceName ??
      "database",
    engine: str(configuration.engine) ?? "database",
    vpcId: subnetGroup ? str(subnetGroup.vpcId) : undefined,
    region: item.region,
    subnetIds: subnetGroup
      ? records(subnetGroup.subnets).flatMap((subnet) => {
          const id = str(subnet.subnetIdentifier) ?? str(subnet.subnetId);
          return id ? [id] : [];
        })
      : [],
    subnetGroup: subnetGroupName,
    securityGroupIds: records(configuration.vpcSecurityGroups).flatMap((group) => {
      const id = str(group.vpcSecurityGroupId);
      return id ? [id] : [];
    }),
    publiclyAccessible: bool(configuration.publiclyAccessible) ?? false,
    port: num(endpoint?.port) ?? num(configuration.port),
    encrypted: bool(configuration.storageEncrypted),
  };
}

function readInstance(item: ConfigItem, configuration: Record<string, unknown>): Workload {
  const subnetId = str(configuration.subnetId);
  return {
    id: str(configuration.instanceId) ?? item.resourceId ?? "instance",
    name: item.resourceName ?? tagName(configuration.tags) ?? str(configuration.instanceId) ?? "instance",
    kind: "ec2",
    vpcId: str(configuration.vpcId),
    region: item.region,
    subnetIds: subnetId ? [subnetId] : [],
    securityGroupIds: records(configuration.securityGroups).flatMap((group) => {
      const id = str(group.groupId);
      return id ? [id] : [];
    }),
  };
}

function readEcs(item: ConfigItem, configuration: Record<string, unknown>): Workload {
  const network = isRecord(configuration.networkConfiguration) ? configuration.networkConfiguration : undefined;
  const awsvpc = network && isRecord(network.awsvpcConfiguration) ? network.awsvpcConfiguration : undefined;
  return {
    id: item.resourceId ?? str(configuration.serviceArn) ?? item.arn ?? "service",
    name: str(configuration.serviceName) ?? item.resourceName ?? "service",
    kind: "ecs",
    region: item.region,
    subnetIds: awsvpc ? strList(awsvpc.subnets) : [],
    securityGroupIds: awsvpc ? strList(awsvpc.securityGroups) : [],
  };
}

function addRouteTable(inventory: Inventory, item: ConfigItem, configuration: Record<string, unknown>): void {
  const id = str(configuration.routeTableId) ?? item.resourceId ?? "route-table";
  const routes = records(configuration.routes);
  const associations = records(configuration.associations);
  const main = associations.some((association) => bool(association.main) === true);
  const existing = inventory.routeTables.find((table) => table.id === id);
  const table = existing ?? {
    id,
    vpcId: str(configuration.vpcId),
    main,
    routesToInternet: false,
  };
  table.vpcId = str(configuration.vpcId) ?? table.vpcId;
  table.main = table.main || main;
  table.routesToInternet =
    table.routesToInternet ||
    routes.some((route) => {
      const gateway = str(route.gatewayId) ?? "";
      const destination = str(route.destinationCidrBlock) ?? str(route.destinationIpv6CidrBlock) ?? "";
      return gateway.startsWith("igw-") && (destination === "0.0.0.0/0" || destination === "::/0");
    });
  if (!existing) inventory.routeTables.push(table);
  for (const association of associations) {
    const subnetId = str(association.subnetId);
    if (subnetId) inventory.routeTableAssociations.push({ subnetId, routeTableId: id });
  }
}
