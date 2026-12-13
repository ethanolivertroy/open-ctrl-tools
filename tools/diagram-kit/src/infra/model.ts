/**
 * A network inventory reduced to the resources a boundary diagram can show.
 * Parsers for Terraform, AWS Config, and Cartography all produce this shape.
 */

export type InventorySource = "terraform" | "aws-config" | "cartography";

export class InventoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryError";
  }
}

export interface SecurityRule {
  protocol: string;
  fromPort?: number;
  toPort?: number;
  cidrs: string[];
  sourceSecurityGroupIds: string[];
  self: boolean;
  prefixLists: number;
}

export interface Vpc {
  id: string;
  name: string;
  region: string;
  cidr?: string;
  accountId?: string;
}

export interface Subnet {
  id: string;
  name: string;
  vpcId: string;
  region: string;
  cidr?: string;
  az?: string;
  public: boolean;
}

export interface SecurityGroup {
  id: string;
  name: string;
  vpcId?: string;
  region: string;
  ingress: SecurityRule[];
  egress: SecurityRule[];
}

export interface Listener {
  loadBalancerId: string;
  protocol: string;
  port: number;
}

export interface LoadBalancer {
  id: string;
  arn?: string;
  name: string;
  vpcId?: string;
  region: string;
  subnetIds: string[];
  securityGroupIds: string[];
  scheme: "internet-facing" | "internal" | "unknown";
  kind: "application" | "network" | "gateway" | "classic";
  listeners: Listener[];
}

export interface Database {
  id: string;
  name: string;
  engine: string;
  vpcId?: string;
  region: string;
  subnetIds: string[];
  subnetGroup?: string;
  securityGroupIds: string[];
  publiclyAccessible: boolean;
  port?: number;
  encrypted?: boolean;
}

export interface Workload {
  id: string;
  name: string;
  kind: "ec2" | "ecs";
  vpcId?: string;
  region: string;
  subnetIds: string[];
  securityGroupIds: string[];
}

export interface PeerLink {
  id: string;
  vpcId: string;
  otherVpcId: string;
  otherRegion?: string;
}

export interface SubnetGroup {
  name: string;
  vpcId?: string;
  subnetIds: string[];
}

export interface RouteTable {
  id: string;
  vpcId?: string;
  /** The VPC's main route table. Subnets with no association use it. */
  main: boolean;
  routesToInternet: boolean;
}

export interface RouteTableAssociation {
  subnetId: string;
  routeTableId: string;
}

export interface SkippedType {
  type: string;
  count: number;
}

export interface Inventory {
  source: InventorySource;
  accountId?: string;
  vpcs: Vpc[];
  subnets: Subnet[];
  securityGroups: SecurityGroup[];
  loadBalancers: LoadBalancer[];
  listeners: Listener[];
  databases: Database[];
  workloads: Workload[];
  peers: PeerLink[];
  subnetGroups: SubnetGroup[];
  routeTables: RouteTable[];
  routeTableAssociations: RouteTableAssociation[];
  /** Egress rules that allow every address. They are not drawn. */
  omittedEgress: number;
  /** Rules whose only target was a prefix list, which this inventory does not resolve. */
  omittedPrefixLists: number;
  /** Managed resource types the file contained and this importer does not draw. */
  skipped: SkippedType[];
}

export function emptyInventory(source: InventorySource): Inventory {
  return {
    source,
    vpcs: [],
    subnets: [],
    securityGroups: [],
    loadBalancers: [],
    listeners: [],
    databases: [],
    workloads: [],
    peers: [],
    subnetGroups: [],
    routeTables: [],
    routeTableAssociations: [],
    omittedEgress: 0,
    omittedPrefixLists: 0,
    skipped: [],
  };
}

export function skipType(inventory: Inventory, type: string): void {
  const found = inventory.skipped.find((entry) => entry.type === type);
  if (found) found.count += 1;
  else inventory.skipped.push({ type, count: 1 });
}
