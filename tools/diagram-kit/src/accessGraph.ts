import { createHash } from "node:crypto";

import { parseDiagram, type Diagram, type DiagramElement, type ShapeElement } from "./schema.js";

/**
 * Who can reach a resource, from files only.
 *
 * AWS input is the JSON from `aws iam get-account-authorization-details`
 * (policy documents may be objects or URL-encoded strings). Okta input is a
 * bundle an agent assembles from the groups, group members, apps, and app
 * group assignment APIs. Nothing in this module calls AWS or Okta.
 *
 * The picture is the focused view: only identities on a path to the named
 * resource, including one hop of privilege escalation and cross-account
 * assume-role. A large set of users who share the same path collapses to one
 * node. Findings still name every person.
 *
 * Out of scope, and named in `source.notes` when relevant: resource-based
 * policies, SCPs, session policies, conditional denies, service-linked roles,
 * and AWS managed policies that are not in the short list below. A condition
 * other than a SAML audience check is drawn as unverified rather than treated
 * as an allow. ARN matching is case-insensitive.
 */

export class AccessGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessGraphError";
  }
}

/** Launch actions paired with iam:PassRole. Not every AWS escalation. */
export const PASSROLE_LAUNCH_ACTIONS = [
  "lambda:CreateFunction",
  "lambda:UpdateFunctionConfiguration",
  "ec2:RunInstances",
  "ecs:RunTask",
  "ecs:StartTask",
  "glue:CreateDevEndpoint",
  "cloudformation:CreateStack",
  "datapipeline:CreatePipeline",
  "codebuild:CreateProject",
  "codebuild:StartBuild",
  "sagemaker:CreateNotebookInstance",
  "sagemaker:CreateTrainingJob",
  "emr:RunJobFlow",
  "batch:SubmitJob",
  "states:CreateStateMachine",
  "ssm:SendCommand",
] as const;

const LAUNCH_SERVICE_PRINCIPALS: Record<(typeof PASSROLE_LAUNCH_ACTIONS)[number], readonly string[]> = {
  "lambda:CreateFunction": ["lambda.amazonaws.com"],
  "lambda:UpdateFunctionConfiguration": ["lambda.amazonaws.com"],
  "ec2:RunInstances": ["ec2.amazonaws.com"],
  "ecs:RunTask": ["ecs-tasks.amazonaws.com", "ecs.amazonaws.com"],
  "ecs:StartTask": ["ecs-tasks.amazonaws.com", "ecs.amazonaws.com"],
  "glue:CreateDevEndpoint": ["glue.amazonaws.com"],
  "cloudformation:CreateStack": ["cloudformation.amazonaws.com"],
  "datapipeline:CreatePipeline": ["datapipeline.amazonaws.com"],
  "codebuild:CreateProject": ["codebuild.amazonaws.com"],
  "codebuild:StartBuild": ["codebuild.amazonaws.com"],
  "sagemaker:CreateNotebookInstance": ["sagemaker.amazonaws.com"],
  "sagemaker:CreateTrainingJob": ["sagemaker.amazonaws.com"],
  "emr:RunJobFlow": ["elasticmapreduce.amazonaws.com", "ec2.amazonaws.com"],
  "batch:SubmitJob": ["batch.amazonaws.com", "ecs-tasks.amazonaws.com"],
  "states:CreateStateMachine": ["states.amazonaws.com"],
  "ssm:SendCommand": ["ssm.amazonaws.com", "ec2.amazonaws.com"],
};

/** IAM write actions that can directly attach or create new permissions. */
const POLICY_ATTACH_ESCALATION_ACTIONS = [
  "iam:AttachUserPolicy",
  "iam:AttachRolePolicy",
  "iam:AttachGroupPolicy",
  "iam:PutUserPolicy",
  "iam:PutRolePolicy",
  "iam:PutGroupPolicy",
] as const;

/** IAM actions that pivot onto an existing target-reaching user, group, or role. */
const PIVOT_ESCALATION_ACTIONS = [
  "iam:AddUserToGroup",
  "iam:UpdateAssumeRolePolicy",
  "iam:CreateAccessKey",
  "iam:CreateLoginProfile",
  "iam:UpdateLoginProfile",
] as const;

const PIVOT_ACTION_KINDS: Record<(typeof PIVOT_ESCALATION_ACTIONS)[number], readonly NodeKind[]> = {
  "iam:AddUserToGroup": ["group"],
  "iam:UpdateAssumeRolePolicy": ["role"],
  "iam:CreateAccessKey": ["user", "service-account"],
  "iam:CreateLoginProfile": ["user", "service-account"],
  "iam:UpdateLoginProfile": ["user", "service-account"],
};

/** IAM actions that remove a permissions boundary; they only escalate when a boundary hides existing target access. */
const BOUNDARY_REMOVAL_ACTIONS = [
  "iam:DeleteRolePermissionsBoundary",
  "iam:DeleteUserPermissionsBoundary",
] as const;

const ESCALATION_ACTIONS = [
  ...POLICY_ATTACH_ESCALATION_ACTIONS,
  "iam:CreatePolicyVersion",
  "iam:SetDefaultPolicyVersion",
  ...PIVOT_ESCALATION_ACTIONS,
  ...BOUNDARY_REMOVAL_ACTIONS,
] as const;

const ASSUME_ACTIONS = ["sts:AssumeRole", "sts:AssumeRoleWithSAML", "sts:AssumeRoleWithWebIdentity"];

/** Users who share one path collapse above this count. */
const DEFAULT_COLLAPSE_AT = 6;
const MAX_NODES = 80;

export interface AccessFinding {
  kind: "direct" | "cross-account" | "escalation" | "conditional";
  /** Display name of a person, service account, or standing principal. */
  who: string;
  /** Labels from that identity to the resource. */
  via: string[];
  detail: string;
  target: string;
}

export interface AccessGraphInput {
  /** One payload, a list of payloads, or `{ accounts: [...] }`. */
  aws?: unknown;
  /** Okta bundle, or a raw groups array. */
  okta?: unknown;
  /** Resource ARNs or names. Empty draws admins and cross-account trusts. */
  targets?: readonly string[];
  /** Draw every user instead of collapsing a shared path. */
  expandUsers?: boolean;
  /** Include service-linked roles. */
  includeServiceLinked?: boolean;
  /** Collapse a shared user path above this count. Default 6. */
  collapseAt?: number;
  title?: string;
  /** File names recorded on the diagram as sources. */
  sources?: readonly string[];
}

export interface AccessGraphResult {
  diagram: Diagram;
  findings: AccessFinding[];
  /** Identities in the export with no path into the picture. */
  omitted: number;
}

type NodeKind = "user" | "service-account" | "group" | "role" | "resource" | "account-root";
type EdgeKind =
  | "member"
  | "assignment"
  | "direct"
  | "assume"
  | "cross-account"
  | "escalation"
  | "conditional";

interface Stmt {
  effect: "Allow" | "Deny";
  actions: string[];
  notActions: string[];
  resources: string[];
  notResources: string[];
  conditional: boolean;
  principals: PrincipalRef[];
}

interface Grant extends Stmt {
  policyName: string;
  shortLabel?: string;
  boundaryUnknown?: boolean;
  /** Where this grant came from, so escalation checks only clear denies the caller can actually remove. */
  sourceKind?: "inline" | "managed" | "boundary";
  /** ARN of the user, group, or role that carries this inline or attached managed policy. */
  ownerArn?: string;
  /** Additional boundary action constraints that must also match when neither pattern covered the other. */
  actionGates?: string[][];
  /** Additional boundary resource constraints that must also match when neither pattern covered the other. */
  resourceGates?: string[][];
}

interface PrincipalRef {
  type: "aws" | "federated" | "service" | "any";
  /** ARN, 12-digit account, or `*`. */
  id: string;
}

interface GNode {
  id: string;
  kind: NodeKind;
  label: string;
  subtitle: string;
  account?: string;
  arn?: string;
  /** Set when this node is only in the picture as a collapsed stand-in. */
  collapsedFrom?: string[];
}

interface GEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

interface Identity {
  node: GNode;
  /** Inline and managed policies before the permissions boundary. Trust is not included. */
  rawOwned: Grant[];
  /** `rawOwned` after the boundary. Trust is not included: a trust policy is not permission to call `sts:AssumeRole`. */
  owned: Grant[];
  /** The role trust policy, kept separate from `owned`. */
  trust: Grant[];
  /** Set when a permissions boundary is attached. `"missing"` means its document was not in the export. */
  boundary?: Grant[] | "missing";
  /** Owned plus IAM group policies, after this identity's boundary. Trust is not included. */
  effective: Grant[];
  /** ARNs of customer/AWS managed policies attached directly to this identity. */
  attachedPolicyArns: string[];
  groups: string[];
  serviceLinked: boolean;
}

const KNOWN_POLICIES: Record<string, { grants: Omit<Grant, "policyName">[]; shortLabel: string }> = {
  AdministratorAccess: {
    shortLabel: "admin (*)",
    grants: [allow(["*"], ["*"])],
  },
  IAMFullAccess: {
    shortLabel: "iam:*",
    grants: [allow(["iam:*"], ["*"])],
  },
  PowerUserAccess: {
    shortLabel: "power user (not iam)",
    grants: [allow(["*"], ["*"], { notActions: ["iam:*", "organizations:*"] })],
  },
  AmazonS3FullAccess: {
    shortLabel: "s3:*",
    grants: [allow(["s3:*"], ["*"])],
  },
  AmazonS3ReadOnlyAccess: {
    shortLabel: "s3 read",
    grants: [allow(["s3:Get*", "s3:List*"], ["*"])],
  },
  ReadOnlyAccess: {
    shortLabel: "read only",
    grants: [allow(["*:Get*", "*:List*", "*:Describe*"], ["*"])],
  },
};

function allow(
  actions: string[],
  resources: string[],
  extra: Partial<Omit<Grant, "policyName" | "effect" | "actions" | "resources">> = {},
): Omit<Grant, "policyName"> {
  return {
    effect: "Allow",
    actions,
    notActions: extra.notActions ?? [],
    resources,
    notResources: extra.notResources ?? [],
    conditional: extra.conditional ?? false,
    principals: extra.principals ?? [],
    shortLabel: extra.shortLabel,
    boundaryUnknown: extra.boundaryUnknown,
  };
}

export function buildAccessGraph(input: AccessGraphInput): AccessGraphResult {
  const notes: string[] = [];
  const targets = [...new Set((input.targets ?? []).map((target) => target.trim()).filter(Boolean))];
  const { identities, policies } = parseAws(input.aws, notes);
  const okta = parseOkta(input.okta, notes);
  if (identities.size === 0 && okta.groups.size === 0 && okta.users.size === 0)
    throw new AccessGraphError(
      "no identities in the input. Pass --aws with get-account-authorization-details JSON, --okta with a groups and app-assignment bundle, or both.",
    );

  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const addNode = (node: GNode): void => {
    if (!nodes.has(node.id)) nodes.set(node.id, node);
  };
  const addEdge = (edge: GEdge): void => {
    if (edge.from === edge.to) return;
    const existing = edges.find(
      (item) => item.from === edge.from && item.to === edge.to && item.kind === edge.kind,
    );
    if (!existing) edges.push(edge);
    else if (edge.label && existing.label && !existing.label.includes(edge.label))
      existing.label = `${existing.label}, ${edge.label}`;
    else existing.label ??= edge.label;
  };

  for (const identity of identities.values()) {
    if (identity.serviceLinked && !input.includeServiceLinked) continue;
    addNode(identity.node);
  }
  for (const user of okta.users.values()) addNode(user);
  for (const group of okta.groups.values()) addNode(group);

  const targetNodes = new Map<string, GNode>();
  for (const target of targets) {
    const node = resourceNode(target);
    targetNodes.set(target, node);
    addNode(node);
  }

  const roleByArn = new Map<string, Identity>();
  for (const identity of identities.values()) {
    if (identity.node.kind === "role" && identity.node.arn) roleByArn.set(identity.node.arn.toLowerCase(), identity);
  }

  // Direct grants, then assume-role, then one hop of escalation onto what can reach a target.
  const directLabel = new Map<string, { label: string; conditional: boolean }>();
  for (const identity of identities.values()) {
    if (identity.serviceLinked && !input.includeServiceLinked) continue;
    for (const [target, resource] of targetNodes) {
      const access = directAccess(identity.effective, target, identity.node.account);
      if (!access) continue;
      directLabel.set(`${identity.node.id}|${target}`, access);
      addEdge({
        from: identity.node.id,
        to: resource.id,
        kind: access.conditional ? "conditional" : "direct",
        label: access.label,
      });
    }
  }

  linkGroups(identities, targetNodes, addEdge, input.includeServiceLinked === true);
  linkAssume(identities, roleByArn, nodes, addNode, addEdge, notes, input.includeServiceLinked === true);
  linkEscalation(identities, roleByArn, policies, targetNodes, edges, addEdge, input.includeServiceLinked === true);
  linkOkta(okta, roleByArn, addEdge, notes, input.includeServiceLinked === true);

  const overview = targets.length === 0;
  if (overview) {
    notes.push(
      "No target was named. This picture shows admins and cross-account trusts, not every grant.",
    );
    seedOverview(identities, nodes, input.includeServiceLinked === true);
  }

  const seeds = overview
    ? overviewSeeds(nodes, edges)
    : [...targetNodes.values()].map((node) => node.id);
  const keep = backward(seeds, edges);
  const dropped = [...nodes.keys()].filter((id) => !keep.has(id));
  for (const id of dropped) nodes.delete(id);
  for (let i = edges.length - 1; i >= 0; i--) {
    const edge = edges[i]!;
    if (!keep.has(edge.from) || !keep.has(edge.to)) edges.splice(i, 1);
  }

  // Findings name every person. Collapse rewrites edges onto a stand-in, so the
  // path walk has to run on a copy of the edges first.
  const findings = overview
    ? []
    : findingsFor(
        [...nodes.values()],
        edges.map((edge) => ({ ...edge })),
        targetNodes,
      );
  // Count before collapse. The stand-in replaces the people, and they still have a path.
  const present = new Set(nodes.keys());
  collapse(nodes, edges, input.expandUsers === true, input.collapseAt ?? DEFAULT_COLLAPSE_AT);

  if (nodes.size > MAX_NODES)
    throw new AccessGraphError(
      `the focused graph has ${nodes.size} nodes, above ${MAX_NODES}. Pass --target for one resource, or split the export.`,
    );

  const omitted = countOmitted(identities, okta, present, input.includeServiceLinked === true);
  if (omitted > 0)
    notes.push(
      `${omitted} identities have no path into this picture${targets.length ? " (no path to the target)" : ""}.`,
    );
  if (policies.unevaluated.length)
    notes.push(
      `AWS managed policies not evaluated (document is not in the export, and there is no built-in summary): ${policies.unevaluated.join(", ")}.`,
    );
  if (policies.unreadable.length)
    notes.push(`Could not read policy documents: ${policies.unreadable.join(", ")}.`);
  notes.push(
    "Resource policies, SCPs, and session policies are not in these exports. Conditional denies are not applied. Service principals in a trust policy are not drawn. Escalation is one hop, and PassRole counts only together with a launch action.",
  );

  const title =
    input.title ??
    (targets.length === 1
      ? `Who can reach ${shortResource(targets[0]!)}`
      : targets.length > 1
        ? "Who can reach the named resources"
        : "Admins and cross-account trusts");

  const diagram = renderDiagramDocument({
    title,
    nodes: [...nodes.values()],
    edges,
    notes,
    findings,
    targets,
    sources: input.sources ?? [],
    omitted,
    empty: nodes.size === 0 || (targets.length > 0 && findings.length === 0 && !edges.some((edge) => targetNodesHas(targetNodes, edge.to))),
  });

  return { diagram, findings, omitted };
}

function targetNodesHas(targetNodes: Map<string, GNode>, id: string): boolean {
  for (const node of targetNodes.values()) if (node.id === id) return true;
  return false;
}

function countOmitted(
  identities: Map<string, Identity>,
  okta: OktaModel,
  drawn: Set<string>,
  includeServiceLinked: boolean,
): number {
  let omitted = 0;
  for (const identity of identities.values()) {
    if (identity.serviceLinked && !includeServiceLinked) continue;
    if (!drawn.has(identity.node.id)) omitted += 1;
  }
  for (const user of okta.users.values()) if (!drawn.has(user.id)) omitted += 1;
  for (const group of okta.groups.values()) if (!drawn.has(group.id)) omitted += 1;
  return omitted;
}

// --- policy matching -------------------------------------------------------

function isStar(pattern: string): boolean {
  const value = pattern.toLowerCase();
  return value === "*" || value === "*:*";
}

function patternCovers(broader: string, narrower: string): boolean {
  const left = broader.toLowerCase();
  const right = narrower.toLowerCase();
  if (isStar(left)) return true;
  if (left === right) return true;
  // `*:Get*` covers `s3:GetObject`. A narrower pattern keeps the prefix rule so
  // `s3:*` still intersects `s3:Get*` as `s3:Get*`.
  if (!/[*?]/.test(right) && wildcardEq(left, right)) return true;
  if (left.endsWith("*")) return right.startsWith(left.slice(0, -1));
  return false;
}

function wildcardEq(pattern: string, value: string): boolean {
  if (pattern.length > 512 || value.length > 2048) return false;
  const p = pattern.toLowerCase();
  const v = value.toLowerCase();
  let pi = 0;
  let vi = 0;
  let starPi = -1;
  let starVi = 0;
  while (vi < v.length) {
    if (pi < p.length && (p[pi] === "?" || p[pi] === v[vi])) {
      pi++;
      vi++;
    } else if (pi < p.length && p[pi] === "*") {
      starPi = pi++;
      starVi = vi;
    } else if (starPi !== -1) {
      pi = starPi + 1;
      vi = ++starVi;
    } else {
      return false;
    }
  }
  while (pi < p.length && p[pi] === "*") pi++;
  return pi === p.length;
}

/** True when two IAM `*`/`?` glob patterns match at least one common string. */
function patternsOverlap(left: string, right: string): boolean {
  if (left.length > 512 || right.length > 512) return false;
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  const cols = b.length + 1;
  let prev = new Uint8Array(cols);
  prev[0] = 1;
  for (let j = 0; j < b.length && b[j] === "*"; j++) prev[j + 1] = 1;
  for (let i = 0; i < a.length; i++) {
    const next = new Uint8Array(cols);
    const ac = a[i]!;
    if (ac === "*" && prev[0]) next[0] = 1;
    for (let j = 0; j < b.length; j++) {
      const bc = b[j]!;
      let ok = false;
      if (ac === "*" && (prev[j + 1] || next[j])) ok = true;
      else if (bc === "*" && (next[j] || prev[j + 1])) ok = true;
      else if (prev[j] && (ac === "?" || bc === "?" || ac === bc)) ok = true;
      if (ok) next[j + 1] = 1;
    }
    prev = next;
  }
  return prev[b.length] === 1;
}

function s3BucketArn(arn: string): string | undefined {
  const match = /^arn:aws:s3:::([^/]+)$/i.exec(arn) ?? /^arn:aws:s3:::([^/]+)\/.+$/i.exec(arn);
  return match ? `arn:aws:s3:::${match[1]}` : undefined;
}

function resourceMatches(pattern: string, target: string): boolean {
  if (wildcardEq(pattern, target)) return true;
  const bucket = s3BucketArn(target);
  if (!bucket) {
    if (!target.startsWith("arn:") && target.length >= 3 && pattern.toLowerCase().includes(target.toLowerCase()))
      return true;
    return false;
  }
  if (wildcardEq(pattern, bucket)) return true;
  if (target.toLowerCase() === bucket.toLowerCase()) return wildcardEq(pattern, `${bucket}/*`);
  return false;
}

function isSpecificResource(pattern: string, target: string): boolean {
  if (!resourceMatches(pattern, target) || isStar(pattern)) return false;
  const name = target.split(/[:/]/).filter(Boolean).at(-1) ?? "";
  if (name.length < 3) return false;
  const literal = pattern.replace(/[*?]/g, "").toLowerCase();
  return literal.includes(name.toLowerCase()) || literal.includes(name.slice(0, Math.min(8, name.length)).toLowerCase());
}

function serviceOfAction(action: string): string | undefined {
  if (isStar(action) || action.startsWith("*:")) return undefined;
  const service = action.split(":")[0];
  return service || undefined;
}

function serviceOfArn(arn: string): string | undefined {
  const parts = arn.split(":");
  return parts[0]?.toLowerCase() === "arn" ? parts[2]?.toLowerCase() : undefined;
}

/** 12-digit account ID embedded in a standard AWS ARN (`arn:partition:service:region:account:...`). */
function targetAccountOf(arn: string): string | undefined {
  const parts = arn.split(":");
  if (parts[0]?.toLowerCase() !== "arn" || parts.length < 6) return undefined;
  return /^\d{12}$/.test(parts[4] ?? "") ? parts[4] : undefined;
}

function sameAccountAsTarget(identityAccount: string | undefined, target: string): boolean {
  const targetAccount = targetAccountOf(target);
  return !identityAccount || !targetAccount || identityAccount === targetAccount;
}

/** Verbs that reach a resource even when the grant's resource is `*`. List and Describe do not. */
const REACH_VERBS =
  /:(Get|Put|Delete|Create|Update|Decrypt|Encrypt|Query|Scan|Invoke|Send|Receive|Publish|GenerateDataKey)/i;

function actionReaches(action: string, specific: boolean, target: string): boolean {
  if (specific) return true;
  const targetService = serviceOfArn(target);
  const actionService = serviceOfAction(action)?.toLowerCase();
  if (actionService && targetService && actionService !== targetService) return false;
  if (isStar(action)) return true;
  if (/:(List|Describe)/i.test(action)) return false;
  if (action.endsWith(":*") || action.startsWith("*:")) return action.endsWith(":*") || REACH_VERBS.test(action);
  return REACH_VERBS.test(action);
}

function resourceApplies(grant: Grant | Stmt, target: string): boolean {
  if (grant.notResources.some((pattern) => resourceMatches(pattern, target))) return false;
  const ok =
    grant.resources.length === 0
      ? grant.notResources.length > 0
      : grant.resources.some((pattern) => resourceMatches(pattern, target));
  if (!ok) return false;
  const gates = "resourceGates" in grant ? grant.resourceGates : undefined;
  if (gates)
    for (const gate of gates) if (!gate.some((pattern) => resourceMatches(pattern, target))) return false;
  return true;
}

function excludedForService(action: string, notActions: string[], service: string): boolean {
  return notActions.some((pattern) => {
    const excluded = serviceOfAction(pattern)?.toLowerCase();
    if (excluded !== service) return false;
    if (pattern.endsWith(":*")) return true;
    if (action.startsWith("*:")) return patternCovers(pattern, `${service}:${action.slice(2)}`);
    return false;
  });
}

function blockedByNot(action: string, notActions: string[], target?: string, grant?: Grant): boolean {
  if (notActions.some((pattern) => patternCovers(pattern, action))) return true;
  if (!target || (!isStar(action) && !action.startsWith("*:"))) return false;
  const named = serviceOfArn(target);
  const targetServices = grant ? servicesOnTarget(grant, target) : new Set(named ? [named] : []);
  if (targetServices.size === 0) return false;
  return [...targetServices].every((service) => excludedForService(action, notActions, service));
}

function gatedActionReaches(
  action: string,
  actionGates: string[][] | undefined,
  notActions: string[],
  specific: boolean,
  target: string,
  grant: Grant,
): boolean {
  if (!actionGates?.length) return actionReaches(action, specific, target);
  const targetService = serviceOfArn(target);
  const serviceAllowed = (pattern: string): boolean => {
    const svc = serviceOfAction(pattern)?.toLowerCase();
    return !svc || !targetService || svc === targetService;
  };
  if (!serviceAllowed(action)) return false;
  if (!specific && /:(List|Describe)/i.test(action)) return false;
  let anyReaches = actionReaches(action, specific, target);
  for (const gate of actionGates) {
    const usable = gate.filter(
      (pattern) =>
        patternsOverlap(action, pattern) &&
        !blockedByNot(pattern, notActions, target, grant) &&
        serviceAllowed(pattern) &&
        (specific || !/:(List|Describe)/i.test(pattern)),
    );
    if (!usable.length) return false;
    if (usable.some((pattern) => actionReaches(pattern, specific, target))) anyReaches = true;
  }
  return anyReaches;
}

function reachableActions(grant: Grant, target: string): string[] {
  if (grant.effect !== "Allow" || !resourceApplies(grant, target)) return [];
  const specific =
    grant.resources.some((pattern) => isSpecificResource(pattern, target)) ||
    (grant.resourceGates ?? []).some((gate) => gate.some((pattern) => isSpecificResource(pattern, target)));
  return grant.actions.filter(
    (action) =>
      !blockedByNot(action, grant.notActions, target, grant) &&
      gatedActionReaches(action, grant.actionGates, grant.notActions, specific, target, grant),
  );
}

function grantActionDenied(denies: Grant[], grant: Grant, action: string, target: string): boolean {
  return denies.some(
    (deny) =>
      denyBlocks(deny, action, target) ||
      (grant.actionGates ?? []).some((gate) => gate.every((pattern) => denyBlocks(deny, pattern, target))),
  );
}

function denyBlocks(deny: Grant, action: string, target: string): boolean {
  if (deny.effect !== "Deny" || deny.conditional || deny.boundaryUnknown) return false;
  if (!resourceApplies(deny, target)) return false;
  if (blockedByNot(action, deny.notActions, target, deny)) return false;
  if (deny.actions.some((pattern) => patternCovers(pattern, action))) return true;
  // Allow * is broader than Deny s3:*. The deny still removes that service on this target.
  if (!isStar(action) && !action.endsWith(":*")) return false;
  const targetServices = servicesOnTarget(deny, target);
  return deny.actions.some((pattern) => {
    if (isStar(pattern)) return true;
    if (!pattern.endsWith(":*")) return false;
    const denied = serviceOfAction(pattern)?.toLowerCase();
    return Boolean(denied && targetServices.has(denied));
  });
}

/** Service of an ARN target, or of a deny resource ARN that names a bare `--target`. */
function servicesOnTarget(deny: Grant, target: string): Set<string> {
  const services = new Set<string>();
  const named = serviceOfArn(target);
  if (named) {
    services.add(named);
    return services;
  }
  for (const pattern of deny.resources) {
    if (isStar(pattern) || !resourceMatches(pattern, target)) continue;
    const service = serviceOfArn(pattern);
    if (service) services.add(service);
  }
  return services;
}

function isFullAdmin(grant: Grant): boolean {
  return (
    grant.effect === "Allow" &&
    !grant.conditional &&
    !grant.boundaryUnknown &&
    grant.notActions.length === 0 &&
    grant.notResources.length === 0 &&
    !(grant.actionGates?.length) &&
    !(grant.resourceGates?.length) &&
    grant.actions.some((action) => isStar(action)) &&
    grant.resources.some((resource) => isStar(resource))
  );
}

/** Allows from one policy set, plus every Deny on the identity. IAM deny wins across user and group policies. */
function withOutsideDenies(allows: Grant[], combined: Grant[]): Grant[] {
  const denies = combined.filter((grant) => grant.effect === "Deny");
  return denies.length ? [...allows, ...denies] : allows;
}

function directAccess(
  grants: Grant[],
  target: string,
  identityAccount?: string,
): { label: string; conditional: boolean } | undefined {
  const crossAccount = !sameAccountAsTarget(identityAccount, target);
  const targetAccount = crossAccount ? targetAccountOf(target) : undefined;
  const grantTargetsAccount = (grant: Grant): boolean =>
    !crossAccount ||
    grant.resources.some((pattern) => targetAccountOf(pattern) === targetAccount && resourceMatches(pattern, target)) ||
    (grant.resourceGates ?? []).some((gate) =>
      gate.some((pattern) => targetAccountOf(pattern) === targetAccount && resourceMatches(pattern, target)),
    );
  const denies = grants.filter((grant) => grant.effect === "Deny");
  const summarize = (candidates: Grant[]): string | undefined => {
    const surviving = candidates.filter(
      (grant) =>
        grantTargetsAccount(grant) &&
        reachableActions(grant, target).some((action) => !grantActionDenied(denies, grant, action, target)),
    );
    if (!surviving.length) return undefined;
    if (!crossAccount && surviving.some((grant) => isFullAdmin(grant))) return "admin (*)";
    const shorts = [
      ...new Set(surviving.map((grant) => grant.shortLabel).filter((label): label is string => Boolean(label))),
    ];
    const custom = surviving.filter((grant) => !grant.shortLabel);
    if (shorts.length && custom.length === 0) return shorts.join(", ");
    const actions = [
      ...new Set(surviving.flatMap((grant) => reachableActions(grant, target)).filter((action) => !isStar(action) || !grantNot(surviving, action))),
    ];
    const shown = actions.filter((action) => !/:(List|Describe)/i.test(action));
    const picked = (shown.length ? shown : actions).slice(0, 2);
    if (!picked.length) return shorts[0] ?? "allow";
    const extra = actions.length - picked.length;
    return extra > 0 ? `${picked.join(", ")} +${extra}` : picked.join(", ");
  };
  if (crossAccount) {
    // An identity policy alone cannot prove cross-account access; the target account's resource policy is unverified.
    const dotted = summarize(grants);
    if (!dotted) return undefined;
    const label = dotted.includes("(unverified)") ? dotted : `${dotted} (unverified)`;
    return { label, conditional: true };
  }
  const unconditional = grants.filter((grant) => !grant.conditional && !grant.boundaryUnknown);
  const solid = summarize(unconditional);
  if (solid) return { label: solid, conditional: false };
  const dotted = summarize(grants.filter((grant) => grant.conditional || grant.boundaryUnknown));
  if (!dotted) return undefined;
  const label = dotted.includes("(unverified)") ? dotted : `${dotted} (unverified)`;
  return { label, conditional: true };
}

function grantNot(grants: Grant[], action: string): boolean {
  return grants.some((grant) => isStar(action) && grant.notActions.length > 0);
}

function constrain(identity: Grant[], boundary: Grant[] | "missing" | undefined): Grant[] {
  if (!boundary) return identity;
  if (boundary === "missing")
    return identity.map((grant) => (grant.effect === "Allow" ? { ...grant, boundaryUnknown: true } : grant));
  const gates = boundary.filter((grant) => grant.effect === "Allow");
  const denies = [
    ...identity.filter((grant) => grant.effect === "Deny"),
    ...boundary
      .filter((grant) => grant.effect === "Deny")
      .map((grant) => ({ ...grant, sourceKind: "boundary" as const })),
  ];
  const allows: Grant[] = [];
  for (const grant of identity) {
    if (grant.effect !== "Allow") continue;
    for (const gate of gates) {
      const actionSlices = patternSlices(grant.actions, gate.actions);
      // NotResource alone is every resource except those, same as grantPatterns.
      const resourceSlices = patternSlices(grantPatterns(grant), grantPatterns(gate));
      if (!actionSlices.length || !resourceSlices.length) continue;
      const notActions = [...grant.notActions, ...gate.notActions];
      const notResources = [...grant.notResources, ...gate.notResources];
      const baseActionGates = [...(grant.actionGates ?? []), ...(gate.actionGates ?? [])];
      const baseResourceGates = [...(grant.resourceGates ?? []), ...(gate.resourceGates ?? [])];
      for (const aSlice of actionSlices) {
        if (aSlice.patterns.every((action) => blockedByNot(action, notActions))) continue;
        const actionGates = [...baseActionGates, ...aSlice.gates];
        for (const rSlice of resourceSlices) {
          const resourceGates = [...baseResourceGates, ...rSlice.gates];
          allows.push({
            ...grant,
            actions: aSlice.patterns,
            resources: rSlice.patterns,
            notActions,
            notResources,
            ...(actionGates.length ? { actionGates } : {}),
            ...(resourceGates.length ? { resourceGates } : {}),
            conditional: grant.conditional || gate.conditional,
            shortLabel: grant.shortLabel && gate.shortLabel ? undefined : (grant.shortLabel ?? gate.shortLabel),
          });
        }
      }
    }
  }
  return [...allows, ...denies];
}

function patternSlices(left: string[], right: string[]): { patterns: string[]; gates: string[][] }[] {
  const exact: string[] = [];
  const pairs: [string, string][] = [];
  const seenPairs = new Set<string>();
  for (const a of left)
    for (const b of right) {
      if (patternCovers(a, b)) exact.push(b);
      else if (patternCovers(b, a)) exact.push(a);
      else if (patternsOverlap(a, b)) {
        const key = `${a.toLowerCase()}\0${b.toLowerCase()}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          pairs.push([a, b]);
        }
      }
    }
  const out: { patterns: string[]; gates: string[][] }[] = [];
  if (exact.length) out.push({ patterns: [...new Set(exact)], gates: [] });
  for (const [a, b] of pairs) out.push({ patterns: [a], gates: [[b]] });
  return out;
}

interface ScopedPattern {
  pattern: string;
  conditional: boolean;
  notResources: string[];
  resourceGates?: string[][];
}

function grantPatterns(grant: Grant): string[] {
  if (grant.resources.length) return grant.resources;
  // NotResource alone means every resource except those. A missing Resource is not `*`.
  return grant.notResources.length ? ["*"] : [];
}

function patternDenied(
  grants: Grant[],
  action: string,
  pattern: string,
  resourceGates?: string[][],
): boolean {
  return (
    grants.some((deny) => denyBlocks(deny, action, pattern)) ||
    (resourceGates ?? []).some((gate) =>
      gate.every((candidate) => grants.some((deny) => denyBlocks(deny, action, candidate))),
    )
  );
}

function grantAllowsAction(grant: Grant, name: string): boolean {
  if (!grant.actions.some((action) => patternCovers(action, name))) return false;
  if (blockedByNot(name, grant.notActions)) return false;
  for (const gate of grant.actionGates ?? [])
    if (!gate.some((pattern) => patternCovers(pattern, name))) return false;
  return true;
}

/** An allow still in force after Deny. `solid` is false when only a condition remains. */
function actionStance(grants: Grant[], wanted: readonly string[]): { name: string; solid: boolean } | undefined {
  for (const name of wanted) {
    let solid = false;
    let conditional = false;
    for (const grant of grants) {
      if (grant.effect !== "Allow" || grant.boundaryUnknown || grant.policyName === "__trust__") continue;
      if (!grantAllowsAction(grant, name)) continue;
      const open = grantPatterns(grant).filter(
        (pattern) => !patternDenied(grants, name, pattern, grant.resourceGates),
      );
      if (!open.length) continue;
      if (grant.conditional) conditional = true;
      else solid = true;
    }
    if (solid || conditional) return { name, solid };
  }
  return undefined;
}

function hasAction(grants: Grant[], wanted: readonly string[]): string | undefined {
  return actionStance(grants, wanted)?.name;
}

function actionResources(grants: Grant[], wanted: readonly string[]): ScopedPattern[] {
  const out: ScopedPattern[] = [];
  for (const grant of grants) {
    // A trust policy has no Resource. It is not permission to call the action on *.
    if (grant.effect !== "Allow" || grant.boundaryUnknown || grant.policyName === "__trust__") continue;
    const names = wanted.filter((name) => grantAllowsAction(grant, name));
    if (!names.length) continue;
    for (const pattern of grantPatterns(grant)) {
      if (names.every((name) => patternDenied(grants, name, pattern, grant.resourceGates))) continue;
      out.push({
        pattern,
        conditional: grant.conditional,
        notResources: grant.notResources,
        ...(grant.resourceGates?.length ? { resourceGates: grant.resourceGates } : {}),
      });
    }
  }
  return out;
}

function resourceGranted(item: ScopedPattern, target: string): boolean {
  if (!resourceMatches(item.pattern, target)) return false;
  if (item.notResources.some((pattern) => resourceMatches(pattern, target))) return false;
  for (const gate of item.resourceGates ?? [])
    if (!gate.some((pattern) => resourceMatches(pattern, target))) return false;
  return true;
}

// --- graph linking ---------------------------------------------------------

function linkGroups(
  identities: Map<string, Identity>,
  targets: Map<string, GNode>,
  addEdge: (edge: GEdge) => void,
  includeServiceLinked: boolean,
): void {
  for (const identity of identities.values()) {
    if (identity.serviceLinked && !includeServiceLinked) continue;
    for (const groupId of identity.groups) {
      const group = identities.get(groupId);
      if (!group) continue;
      if (!groupContributes(identity, group, targets)) continue;
      addEdge({ from: identity.node.id, to: groupId, kind: "member" });
    }
  }
}

/** A membership edge is a path only when the group's grants still reach after this identity's boundary. */
function groupContributes(identity: Identity, group: Identity, targets: Map<string, GNode>): boolean {
  const inherited = constrain(group.rawOwned, identity.boundary);
  const visible = withOutsideDenies(inherited, identity.effective);
  if (targets.size === 0) return visible.some((grant) => isFullAdmin(grant)) && group.rawOwned.some((grant) => isFullAdmin(grant));
  for (const target of targets.keys()) if (directAccess(visible, target, identity.node.account)) return true;
  if (hasAction(visible, ESCALATION_ACTIONS)) return true;
  if (hasAction(visible, ["iam:PassRole"]) && hasAction(visible, PASSROLE_LAUNCH_ACTIONS)) return true;
  return actionResources(visible, ["sts:AssumeRole", "sts:*", "*"]).length > 0;
}

function linkAssume(
  identities: Map<string, Identity>,
  roleByArn: Map<string, Identity>,
  nodes: Map<string, GNode>,
  addNode: (node: GNode) => void,
  addEdge: (edge: GEdge) => void,
  notes: string[],
  includeServiceLinked: boolean,
): void {
  let services = 0;
  for (const role of identities.values()) {
    if (role.node.kind !== "role" || !role.node.arn) continue;
    if (role.serviceLinked && !includeServiceLinked) continue;
    const trust = trustStatements(role);
    const deniedByAction = new Map<string, Set<string>>(
      ASSUME_ACTIONS.map((name) => [name, new Set<string>()]),
    );
    for (const statement of trust) {
      if (statement.effect !== "Deny" || statement.conditional) continue;
      for (const name of ASSUME_ACTIONS) {
        if (!statementAppliesToAction(statement, name)) continue;
        const set = deniedByAction.get(name)!;
        for (const principal of statement.principals) set.add(principal.id.toLowerCase());
      }
    }
    const assumeDenied = (id: string): boolean => principalCovered(deniedByAction.get("sts:AssumeRole")!, id);
    for (const statement of trust) {
      if (statement.effect === "Deny") continue;
      const allowedActions = ASSUME_ACTIONS.filter((name) => statementAppliesToAction(statement, name));
      if (!allowedActions.length) continue;
      if (!statement.principals.length) continue;
      for (const principal of statement.principals) {
        if (principal.type === "service") {
          services += 1;
          continue;
        }
        if (principal.type === "any" || principal.id === "*") {
          if (allowedActions.every((name) => principalCovered(deniedByAction.get(name)!, principal.id))) continue;
          const node = standingNode("principal-any", "account-root", "Any AWS principal", "trust allows *");
          addNode(node);
          nodes.set(node.id, node);
          addEdge({
            from: node.id,
            to: role.node.id,
            kind: statement.conditional ? "conditional" : "escalation",
            label: statement.conditional ? "trust allows * (unverified)" : "trust allows *",
          });
          continue;
        }
        if (principal.type === "federated") continue;
        if (!allowedActions.includes("sts:AssumeRole")) continue;
        if (assumeDenied(principal.id)) continue;
        const account = accountOf(principal.id) ?? (principal.id.match(/^\d{12}$/) ? principal.id : undefined);
        const root = isRoot(principal.id);
        if (root && account) {
          const stance = (identity: Identity): "solid" | "conditional" | undefined => {
            if (!identity.node.arn || assumeDenied(identity.node.arn)) return undefined;
            if (canAssume(identity.effective, role.node.arn!)) return "solid";
            if (assumeIsConditional(identity.effective, role.node.arn!)) return "conditional";
            return undefined;
          };
          const locals = [...identities.values()].filter(
            (identity) => identity.node.account === account && identity.node.arn && !identity.serviceLinked && stance(identity),
          );
          if (locals.length) {
            for (const local of locals) {
              const conditional = statement.conditional || stance(local) === "conditional";
              addEdge(assumeEdge(local.node, role.node, conditional));
            }
            continue;
          }
          const accountInExport = [...identities.values()].some((identity) => identity.node.account === account && identity.node.arn);
          if (accountInExport) continue;
          const node = standingNode(
            `root-${account}`,
            "account-root",
            `Account ${account}`,
            "root trust, identity policies not in export",
            account,
          );
          addNode(node);
          addEdge({
            from: node.id,
            to: role.node.id,
            kind: "cross-account",
            label: "cross-account trust",
          });
          continue;
        }
        const known = roleByArn.get(principal.id.toLowerCase()) ?? identityByArn(identities, principal.id);
        if (known) {
          if (known.serviceLinked && !includeServiceLinked) continue;
          if (assumeDenied(known.node.arn ?? principal.id)) continue;
          const allowed = canAssume(known.effective, role.node.arn);
          const conditional = statement.conditional || !allowed || assumeIsConditional(known.effective, role.node.arn);
          if (!allowed && !statement.conditional) {
            addEdge({
              from: known.node.id,
              to: role.node.id,
              kind: "conditional",
              label: "trust only (unverified)",
            });
            continue;
          }
          addEdge(assumeEdge(known.node, role.node, conditional));
          continue;
        }
        const stub = standingNode(
          stableId("external", principal.id, principal.id),
          principal.id.includes(":role/") ? "role" : "user",
          shortArn(principal.id),
          "not in this export",
          account,
          principal.id,
        );
        addNode(stub);
        addEdge({
          from: stub.id,
          to: role.node.id,
          kind: accountsDiffer(account, role.node.account) ? "cross-account" : "conditional",
          label: accountsDiffer(account, role.node.account)
            ? "cross-account trust"
            : "trust only (unverified)",
        });
      }
    }
  }
  if (services > 0) notes.push(`${services} service principals in trust policies were not drawn.`);
}

function trustStatements(role: Identity): Stmt[] {
  return role.trust.map((grant) => ({
      effect: grant.effect,
      actions: grant.actions,
      notActions: grant.notActions,
      resources: grant.resources,
      notResources: grant.notResources,
      conditional: grant.conditional,
      principals: grant.principals,
    }));
}

function canAssume(grants: Grant[], roleArn: string): boolean {
  if (grants.some((grant) => denyBlocks(grant, "sts:AssumeRole", roleArn))) return false;
  return actionResources(
    grants.filter((grant) => !grant.conditional),
    ["sts:AssumeRole", "sts:*", "*"],
  ).some((item) => resourceGranted(item, roleArn));
}

function assumeIsConditional(grants: Grant[], roleArn: string): boolean {
  if (grants.some((grant) => denyBlocks(grant, "sts:AssumeRole", roleArn))) return false;
  if (canAssume(grants, roleArn)) return false;
  return actionResources(
    grants.filter((grant) => grant.effect === "Deny" || grant.conditional),
    ["sts:AssumeRole", "sts:*", "*"],
  ).some((item) => resourceGranted(item, roleArn));
}

function assumeEdge(from: GNode, role: GNode, conditional: boolean): GEdge {
  const cross = accountsDiffer(from.account, role.account);
  if (conditional)
    return {
      from: from.id,
      to: role.id,
      kind: "conditional",
      label: cross ? "cross-account assume (unverified)" : "assume role (unverified)",
    };
  if (cross) return { from: from.id, to: role.id, kind: "cross-account", label: "cross-account assume" };
  return { from: from.id, to: role.id, kind: "assume", label: "assume role" };
}

function accountsDiffer(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left !== right && left !== "okta" && right !== "okta");
}

function linkEscalation(
  identities: Map<string, Identity>,
  roleByArn: Map<string, Identity>,
  policies: PolicyIndex,
  targets: Map<string, GNode>,
  edges: GEdge[],
  addEdge: (edge: GEdge) => void,
  includeServiceLinked: boolean,
): void {
  if (targets.size === 0) return;
  const reachers = rolesThatReach(identities, edges, targets, includeServiceLinked);
  for (const identity of identities.values()) {
    if (identity.serviceLinked && !includeServiceLinked) continue;
    // `effective` includes IAM group policies. An admin through a group is already a direct path.
    if ([...targets.keys()].every((target) => isUnconditionalAdmin(identity.effective, target, identity.node.account)))
      continue;
    const launches = PASSROLE_LAUNCH_ACTIONS.flatMap((action) => {
      const stance = actionStance(identity.effective, [action]);
      return stance ? [{ name: action, solid: stance.solid }] : [];
    });
    const passRole = actionResources(identity.effective, ["iam:PassRole"]);
    if (launches.length && passRole.length) {
      const matched = matchRoles(passRole, reachers, roleByArn).flatMap((role) => {
        if (!role.node.arn) return [];
        if (accountsDiffer(identity.node.account, role.node.account)) return [];
        if (identity.effective.some((grant) => denyBlocks(grant, "iam:PassRole", role.node.arn!))) return [];
        const chosen = bestLaunchForRole(launches, role);
        return chosen ? [{ role, launch: chosen.launch, trustSolid: chosen.trustSolid }] : [];
      });
      const assumeWalk = (edge: GEdge): boolean => edge.kind === "assume" || edge.kind === "cross-account";
      if (matched.length > 0 && matched.length <= 4) {
        for (const entry of matched) {
          if (!reachesOpenTarget(identity, entry.role.node.id, edges, targets, assumeWalk)) continue;
          const passLabel = `PassRole + ${entry.launch.name.split(":")[1] ?? entry.launch.name}`;
          const conditional =
            !entry.launch.solid || !entry.trustSolid || passConditional(passRole, entry.role.node.arn!);
          addEdge({
            from: identity.node.id,
            to: entry.role.node.id,
            kind: conditional ? "conditional" : "escalation",
            label: escalationLabel(passLabel, conditional),
          });
        }
      } else if (matched.length > 4) {
        for (const resource of escalationTargets(identity, targets, false)) {
          const reaching = reachingIds(edges, resource.id, assumeWalk);
          const solidReaching = unconditionalReachingIds(edges, resource.id, assumeWalk);
          const hits = matched.filter((entry) => reaching.has(entry.role.node.id));
          if (!hits.length) continue;
          const solidHit = hits.find(
            (entry) =>
              solidReaching.has(entry.role.node.id) &&
              entry.launch.solid &&
              entry.trustSolid &&
              !passConditional(passRole, entry.role.node.arn!),
          );
          const chosen = solidHit ?? hits[0]!;
          const passLabel = `PassRole + ${chosen.launch.name.split(":")[1] ?? chosen.launch.name}`;
          const conditional = !solidHit;
          addEdge({
            from: identity.node.id,
            to: resource.id,
            kind: conditional ? "conditional" : "escalation",
            label: escalationLabel(passLabel, conditional),
          });
        }
      }
    }
    const coveredTargets = new Set<string>();
    const reaching = identitiesThatReach(identities, edges, targets, includeServiceLinked);
    const pivotMatches: { item: Identity; action: (typeof PIVOT_ESCALATION_ACTIONS)[number]; conditional: boolean }[] = [];
    for (const item of reaching) {
      if (item.node.id === identity.node.id || !item.node.arn) continue;
      if (accountsDiffer(identity.node.account, item.node.account)) continue;
      const arn = item.node.arn;
      let chosen: { action: (typeof PIVOT_ESCALATION_ACTIONS)[number]; conditional: boolean } | undefined;
      for (const action of PIVOT_ESCALATION_ACTIONS) {
        if (!PIVOT_ACTION_KINDS[action].includes(item.node.kind)) continue;
        const hits = actionResources(identity.effective, [action]).filter((hit) => resourceGranted(hit, arn));
        if (!hits.length) continue;
        if (identity.effective.some((grant) => denyBlocks(grant, action, arn))) continue;
        const conditional = hits.every((hit) => hit.conditional);
        if (!conditional) {
          chosen = { action, conditional: false };
          break;
        }
        chosen ??= { action, conditional: true };
      }
      if (chosen) pivotMatches.push({ item, ...chosen });
    }
    if (pivotMatches.length === 1 && pivotMatches[0]) {
      const match = pivotMatches[0];
      if (reachesOpenTarget(identity, match.item.node.id, edges, targets, carriesReach)) {
        const label = escalationActionLabel(identity.effective, [match.action]);
        addEdge({
          from: identity.node.id,
          to: match.item.node.id,
          kind: match.conditional ? "conditional" : "escalation",
          label: escalationLabel(label, match.conditional),
        });
        for (const [, resource] of targets)
          if (reachingIds(edges, resource.id, carriesReach).has(match.item.node.id))
            coveredTargets.add(resource.id);
      }
    } else if (pivotMatches.length > 1) {
      const identityWalk = carriesReach;
      for (const resource of escalationTargets(identity, targets, false)) {
        const reachingIdsForTarget = reachingIds(edges, resource.id, identityWalk);
        const solidReachingForTarget = unconditionalReachingIds(edges, resource.id, identityWalk);
        const hits = pivotMatches.filter((match) => reachingIdsForTarget.has(match.item.node.id));
        if (!hits.length) continue;
        const solidHit = hits.find(
          (match) => !match.conditional && solidReachingForTarget.has(match.item.node.id),
        );
        const chosen = solidHit ?? hits[0]!;
        const label = escalationActionLabel(identity.effective, [chosen.action]);
        const conditional = !solidHit;
        addEdge({
          from: identity.node.id,
          to: resource.id,
          kind: conditional ? "conditional" : "escalation",
          label: escalationLabel(label, conditional),
        });
        coveredTargets.add(resource.id);
      }
    }
    // Evaluate remaining mechanisms for any targets not already covered by a pivot.
    linkSelfPolicyWriteEscalation(identity, identities, targets, edges, addEdge, coveredTargets);
    linkPolicyVersionEscalation(identity, identities, policies, targets, edges, addEdge, coveredTargets);
    linkBoundaryRemovalEscalation(identity, identities, targets, edges, addEdge, coveredTargets);
  }
}

function servicePrincipalMatches(principalId: string, expected: readonly string[]): boolean {
  const lower = principalId.toLowerCase();
  return expected.some((service) => {
    if (lower === service || lower === `${service}.cn`) return true;
    const dot = service.indexOf(".");
    if (dot < 0) return false;
    const prefix = service.slice(0, dot);
    const suffix = service.slice(dot);
    return lower.startsWith(`${prefix}.`) && (lower.endsWith(suffix) || lower.endsWith(`${suffix}.cn`));
  });
}

function roleTrustsLaunchService(
  role: Identity,
  action: (typeof PASSROLE_LAUNCH_ACTIONS)[number],
): "solid" | "conditional" | undefined {
  const expected = LAUNCH_SERVICE_PRINCIPALS[action];
  const statements = trustStatements(role).filter((statement) =>
    statementAppliesToAction(statement, "sts:AssumeRole"),
  );
  const matchesService = (statement: Stmt): boolean =>
    statement.principals.some(
      (principal) =>
        principal.type === "any" ||
        principal.id === "*" ||
        (principal.type === "service" && servicePrincipalMatches(principal.id, expected)),
    );
  if (statements.some((statement) => statement.effect === "Deny" && !statement.conditional && matchesService(statement)))
    return undefined;
  const allows = statements.filter((statement) => statement.effect === "Allow" && matchesService(statement));
  if (!allows.length) return undefined;
  return allows.some((statement) => !statement.conditional) ? "solid" : "conditional";
}

function bestLaunchForRole(
  launches: readonly { name: (typeof PASSROLE_LAUNCH_ACTIONS)[number]; solid: boolean }[],
  role: Identity,
): { launch: { name: (typeof PASSROLE_LAUNCH_ACTIONS)[number]; solid: boolean }; trustSolid: boolean } | undefined {
  let fallback:
    | { launch: { name: (typeof PASSROLE_LAUNCH_ACTIONS)[number]; solid: boolean }; trustSolid: boolean }
    | undefined;
  for (const launch of launches) {
    const trust = roleTrustsLaunchService(role, launch.name);
    if (!trust) continue;
    const trustSolid = trust === "solid";
    if (launch.solid && trustSolid) return { launch, trustSolid: true };
    fallback ??= { launch, trustSolid };
  }
  return fallback;
}

const SYNTHETIC_ADMIN_GRANT: Grant = {
  ...allow(["*"], ["*"]),
  policyName: "__escalated__",
};

function assumeLinkTo(edges: GEdge[], fromId: string, toId: string): GEdge | undefined {
  return edges.find(
    (edge) =>
      edge.from === fromId &&
      edge.to === toId &&
      (edge.kind === "assume" || edge.kind === "cross-account" || edge.kind === "conditional"),
  );
}

function removalActionForDeny(deny: Grant): string | undefined {
  if (!deny.ownerArn || !deny.sourceKind || deny.sourceKind === "boundary") return undefined;
  const owner = deny.ownerArn.toLowerCase();
  if (owner.includes(":user/")) return deny.sourceKind === "inline" ? "iam:DeleteUserPolicy" : "iam:DetachUserPolicy";
  if (owner.includes(":role/")) return deny.sourceKind === "inline" ? "iam:DeleteRolePolicy" : "iam:DetachRolePolicy";
  if (owner.includes(":group/"))
    return deny.sourceKind === "inline" ? "iam:DeleteGroupPolicy" : "iam:DetachGroupPolicy";
  return undefined;
}

function canCallerRemoveDeny(caller: Identity, deny: Grant): boolean {
  const action = removalActionForDeny(deny);
  if (!action || !deny.ownerArn) return false;
  return (
    actionResources(caller.effective, [action]).some(
      (item) => !item.conditional && resourceGranted(item, deny.ownerArn!),
    ) && !caller.effective.some((grant) => denyBlocks(grant, action, deny.ownerArn!))
  );
}

function linkSelfPolicyWriteEscalation(
  identity: Identity,
  identities: Map<string, Identity>,
  targets: Map<string, GNode>,
  edges: GEdge[],
  addEdge: (edge: GEdge) => void,
  coveredTargets: Set<string>,
): void {
  const candidates: {
    targetArn: string;
    holder: Identity;
    actions: readonly string[];
    assumeCond: boolean;
  }[] = [];
  if (identity.node.arn) {
    if (identity.node.kind === "user" || identity.node.kind === "service-account")
      candidates.push({
        targetArn: identity.node.arn,
        holder: identity,
        actions: ["iam:PutUserPolicy", "iam:AttachUserPolicy"],
        assumeCond: false,
      });
    else if (identity.node.kind === "role")
      candidates.push({
        targetArn: identity.node.arn,
        holder: identity,
        actions: ["iam:PutRolePolicy", "iam:AttachRolePolicy"],
        assumeCond: false,
      });
  }
  for (const groupId of identity.groups) {
    const group = identities.get(groupId);
    if (group?.node.arn)
      candidates.push({
        targetArn: group.node.arn,
        holder: identity,
        actions: ["iam:PutGroupPolicy", "iam:AttachGroupPolicy"],
        assumeCond: false,
      });
  }
  for (const other of identities.values()) {
    if (other.node.id === identity.node.id || other.node.kind !== "role" || !other.node.arn) continue;
    const link = assumeLinkTo(edges, identity.node.id, other.node.id);
    if (!link) continue;
    candidates.push({
      targetArn: other.node.arn,
      holder: other,
      actions: ["iam:PutRolePolicy", "iam:AttachRolePolicy"],
      assumeCond: link.kind === "conditional",
    });
  }
  for (const candidate of candidates) {
    const holderDenies = candidate.holder.effective.filter(
      (grant) => grant.effect === "Deny" && !canCallerRemoveDeny(identity, grant),
    );
    const elevated = constrain([SYNTHETIC_ADMIN_GRANT, ...holderDenies], candidate.holder.boundary);
    for (const action of candidate.actions) {
      const matchingScope = actionResources(identity.effective, [action]).filter((item) =>
        resourceGranted(item, candidate.targetArn),
      );
      if (!matchingScope.length) continue;
      if (identity.effective.some((grant) => denyBlocks(grant, action, candidate.targetArn))) continue;
      const actionConditional = matchingScope.every((item) => item.conditional);
      const actionLabel = escalationActionLabel(identity.effective, [action]);
      for (const [target, resource] of targets) {
        if (coveredTargets.has(resource.id)) continue;
        if (isUnconditionalAdmin(identity.effective, target, identity.node.account)) continue;
        const after = directAccess(elevated, target, candidate.holder.node.account);
        if (!after) continue;
        coveredTargets.add(resource.id);
        const conditional = actionConditional || candidate.assumeCond || after.conditional;
        addEdge({
          from: identity.node.id,
          to: resource.id,
          kind: conditional ? "conditional" : "escalation",
          label: escalationLabel(actionLabel, conditional),
        });
      }
    }
  }
}

function usablePolicyHolders(
  identity: Identity,
  identities: Map<string, Identity>,
  edges: GEdge[],
): { holder: Identity; policyArns: string[]; assumeCond: boolean }[] {
  const customOnly = (arns: string[]): string[] =>
    [...new Set(arns)].filter((arn) => !/^arn:aws[^:]*:iam::aws:policy\//i.test(arn));
  const holders: { holder: Identity; policyArns: string[]; assumeCond: boolean }[] = [];
  const selfArns = [...identity.attachedPolicyArns];
  for (const groupId of identity.groups) {
    const group = identities.get(groupId);
    if (group) selfArns.push(...group.attachedPolicyArns);
  }
  const ownCustom = customOnly(selfArns);
  if (ownCustom.length) holders.push({ holder: identity, policyArns: ownCustom, assumeCond: false });
  for (const other of identities.values()) {
    if (other.node.id === identity.node.id || other.node.kind !== "role") continue;
    const roleCustom = customOnly(other.attachedPolicyArns);
    if (!roleCustom.length) continue;
    const link = assumeLinkTo(edges, identity.node.id, other.node.id);
    if (!link) continue;
    holders.push({ holder: other, policyArns: roleCustom, assumeCond: link.kind === "conditional" });
  }
  return holders;
}

function linkPolicyVersionEscalation(
  identity: Identity,
  identities: Map<string, Identity>,
  policies: PolicyIndex,
  targets: Map<string, GNode>,
  edges: GEdge[],
  addEdge: (edge: GEdge) => void,
  coveredTargets: Set<string>,
): void {
  const specs: readonly {
    action: "iam:CreatePolicyVersion" | "iam:SetDefaultPolicyVersion";
    versionsOf: (policyArn: string) => Grant[][];
  }[] = [
    { action: "iam:CreatePolicyVersion", versionsOf: () => [[SYNTHETIC_ADMIN_GRANT]] },
    {
      action: "iam:SetDefaultPolicyVersion",
      versionsOf: (policyArn) => policies.inactiveVersionsByArn.get(policyArn.toLowerCase()) ?? [],
    },
  ];
  const holders = usablePolicyHolders(identity, identities, edges);
  if (!holders.length) return;
  for (const { action, versionsOf } of specs) {
    const scope = actionResources(identity.effective, [action]);
    if (!scope.length) continue;
    const label = action.split(":")[1] ?? action;
    for (const { holder, policyArns, assumeCond } of holders) {
      const holderDenies = holder.effective.filter((grant) => grant.effect === "Deny");
      for (const policyArn of policyArns) {
        const matchingScope = scope.filter((item) => resourceGranted(item, policyArn));
        if (!matchingScope.length) continue;
        if (identity.effective.some((grant) => denyBlocks(grant, action, policyArn))) continue;
        const versionSets = versionsOf(policyArn);
        if (!versionSets.length) continue;
        const actionConditional = matchingScope.every((item) => item.conditional);
        for (const versionGrants of versionSets) {
          const candidate = constrain([...versionGrants, ...holderDenies], holder.boundary);
          for (const [target, resource] of targets) {
            if (coveredTargets.has(resource.id)) continue;
            if (isUnconditionalAdmin(identity.effective, target, identity.node.account)) continue;
            const before = directAccess(holder.effective, target, holder.node.account);
            if (before && !before.conditional) continue;
            const after = directAccess(candidate, target, holder.node.account);
            if (!after) continue;
            coveredTargets.add(resource.id);
            const conditional = actionConditional || assumeCond || after.conditional;
            addEdge({
              from: identity.node.id,
              to: resource.id,
              kind: conditional ? "conditional" : "escalation",
              label: escalationLabel(label, conditional),
            });
          }
        }
      }
    }
  }
}

function unboundedGrants(identity: Identity, identities: Map<string, Identity>): Grant[] {
  const grants = [...identity.rawOwned];
  for (const groupId of identity.groups) {
    const group = identities.get(groupId);
    if (group) grants.push(...group.rawOwned);
  }
  return grants;
}

function linkBoundaryRemovalEscalation(
  identity: Identity,
  identities: Map<string, Identity>,
  targets: Map<string, GNode>,
  edges: GEdge[],
  addEdge: (edge: GEdge) => void,
  coveredTargets: Set<string>,
): void {
  const pairs: readonly { action: (typeof BOUNDARY_REMOVAL_ACTIONS)[number]; kinds: readonly NodeKind[] }[] = [
    { action: "iam:DeleteUserPermissionsBoundary", kinds: ["user", "service-account"] },
    { action: "iam:DeleteRolePermissionsBoundary", kinds: ["role"] },
  ];
  for (const { action, kinds } of pairs) {
    const scope = actionResources(identity.effective, [action]);
    if (!scope.length) continue;
    for (const victim of identities.values()) {
      if (!victim.boundary || !victim.node.arn || !kinds.includes(victim.node.kind)) continue;
      const assumeLink =
        victim.node.id === identity.node.id ? undefined : assumeLinkTo(edges, identity.node.id, victim.node.id);
      if (victim.node.id !== identity.node.id && !assumeLink) continue;
      const matchingScope = scope.filter((item) => resourceGranted(item, victim.node.arn!));
      if (!matchingScope.length) continue;
      if (identity.effective.some((grant) => denyBlocks(grant, action, victim.node.arn!))) continue;
      const unbounded = unboundedGrants(victim, identities);
      const actionConditional = matchingScope.every((item) => item.conditional);
      const assumeCond = assumeLink?.kind === "conditional";
      for (const [target, resource] of targets) {
        if (coveredTargets.has(resource.id)) continue;
        if (isUnconditionalAdmin(identity.effective, target, identity.node.account)) continue;
        const before = directAccess(victim.effective, target, victim.node.account);
        if (before && !before.conditional) continue;
        const after = directAccess(unbounded, target, victim.node.account);
        if (!after) continue;
        coveredTargets.add(resource.id);
        const conditional = actionConditional || assumeCond || after.conditional;
        addEdge({
          from: identity.node.id,
          to: resource.id,
          kind: conditional ? "conditional" : "escalation",
          label: escalationLabel(action.split(":")[1] ?? action, conditional),
        });
      }
    }
  }
}

function carriesReach(edge: GEdge): boolean {
  return edge.kind !== "escalation" && edge.kind !== "member";
}

/** True when `nodeId` reaches a target this identity does not already administer. */
function reachesOpenTarget(
  identity: Identity,
  nodeId: string,
  edges: GEdge[],
  targets: Map<string, GNode>,
  walk: (edge: GEdge) => boolean,
): boolean {
  for (const [target, node] of targets) {
    if (isUnconditionalAdmin(identity.effective, target, identity.node.account)) continue;
    if (reachingIds(edges, node.id, walk).has(nodeId)) return true;
  }
  return false;
}

/** Escalation is a finding only on targets this identity does not already administer. */
function escalationTargets(
  identity: Identity,
  targets: Map<string, GNode>,
  sameAccountOnly: boolean,
): GNode[] {
  const open: GNode[] = [];
  for (const [target, node] of targets) {
    if (sameAccountOnly && !sameAccountAsTarget(identity.node.account, target)) continue;
    if (!isUnconditionalAdmin(identity.effective, target, identity.node.account)) open.push(node);
  }
  return open;
}

function escalationLabel(label: string, conditional: boolean): string {
  if (!conditional) return label;
  return label.includes("(unverified)") ? label : `${label} (unverified)`;
}

function escalationActionLabel(grants: Grant[], actions: readonly string[] = ESCALATION_ACTIONS): string {
  const hit = hasAction(grants, actions);
  if (!hit) return "iam change";
  if (grants.some((grant) => grant.actions.some((action) => isStar(action) || action.toLowerCase() === "iam:*")))
    return "iam:*";
  return hit.split(":")[1] ?? hit;
}

function passConditional(items: ScopedPattern[], roleArn: string): boolean {
  const matching = items.filter((item) => resourceGranted(item, roleArn));
  return matching.length > 0 && matching.every((item) => item.conditional);
}

function matchRoles(items: ScopedPattern[], reachers: Identity[], roleByArn: Map<string, Identity>): Identity[] {
  const matched = new Map<string, Identity>();
  for (const role of reachers) {
    if (!role.node.arn) continue;
    if (items.some((item) => resourceGranted(item, role.node.arn!))) matched.set(role.node.id, role);
  }
  // A write on a role ARN that reaches, even if the pattern is the role itself.
  for (const item of items) {
    const known = [...roleByArn.values()].find((role) => role.node.arn && resourceGranted(item, role.node.arn));
    if (known && reachers.some((role) => role.node.id === known.node.id)) matched.set(known.node.id, known);
  }
  return [...matched.values()];
}

/** Users, groups, and roles already on a path to a target. Escalation edges do not count, so one hop stays one hop. */
function identitiesThatReach(
  identities: Map<string, Identity>,
  edges: GEdge[],
  targets: Map<string, GNode>,
  includeServiceLinked: boolean,
): Identity[] {
  const targetIds = new Set([...targets.values()].map((node) => node.id));
  const reaching = new Set<string>();
  for (const edge of edges)
    if (targetIds.has(edge.to) && (edge.kind === "direct" || edge.kind === "conditional")) reaching.add(edge.from);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (edge.kind === "escalation" || edge.kind === "member" || !reaching.has(edge.to) || reaching.has(edge.from))
        continue;
      reaching.add(edge.from);
      grew = true;
    }
  }
  return [...identities.values()].filter(
    (identity) => reaching.has(identity.node.id) && (includeServiceLinked || !identity.serviceLinked),
  );
}

/** Identities with a direct or conditional edge to one target, plus the hops `walk` follows backward. */
function reachingIds(edges: GEdge[], targetId: string, walk: (edge: GEdge) => boolean): Set<string> {
  const reaching = new Set<string>();
  for (const edge of edges) {
    if (edge.to === targetId && (edge.kind === "direct" || edge.kind === "conditional")) reaching.add(edge.from);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (!walk(edge) || !reaching.has(edge.to) || reaching.has(edge.from)) continue;
      reaching.add(edge.from);
      grew = true;
    }
  }
  return reaching;
}

/** Identities with an unconditional path (`direct` at target, non-conditional hops along `walk`) to one target. */
function unconditionalReachingIds(edges: GEdge[], targetId: string, walk: (edge: GEdge) => boolean): Set<string> {
  const reaching = new Set<string>();
  for (const edge of edges) {
    if (edge.to === targetId && edge.kind === "direct") reaching.add(edge.from);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (!walk(edge) || edge.kind === "conditional" || !reaching.has(edge.to) || reaching.has(edge.from)) continue;
      reaching.add(edge.from);
      grew = true;
    }
  }
  return reaching;
}

function rolesThatReach(
  identities: Map<string, Identity>,
  edges: GEdge[],
  targets: Map<string, GNode>,
  includeServiceLinked: boolean,
): Identity[] {
  const targetIds = new Set([...targets.values()].map((node) => node.id));
  const reaching = new Set<string>();
  for (const edge of edges) if (targetIds.has(edge.to) && (edge.kind === "direct" || edge.kind === "conditional"))
    reaching.add(edge.from);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if ((edge.kind === "assume" || edge.kind === "cross-account") && reaching.has(edge.to) && !reaching.has(edge.from)) {
        reaching.add(edge.from);
        grew = true;
      }
    }
  }
  return [...identities.values()].filter(
    (identity) =>
      identity.node.kind === "role" &&
      reaching.has(identity.node.id) &&
      (includeServiceLinked || !identity.serviceLinked),
  );
}

function isUnconditionalAdmin(grants: Grant[], target: string, identityAccount?: string): boolean {
  const access = directAccess(grants, target, identityAccount);
  return Boolean(access && !access.conditional && access.label === "admin (*)");
}

interface OktaModel {
  users: Map<string, GNode>;
  groups: Map<string, GNode>;
  /** group id → user ids */
  members: Map<string, string[]>;
  /** group id or user id → role ARNs and whether the trust confirmed them */
  assignments: { from: string; roleArn: string; providerArn?: string; app: string }[];
}

function linkOkta(
  okta: OktaModel,
  roleByArn: Map<string, Identity>,
  addEdge: (edge: GEdge) => void,
  notes: string[],
  includeServiceLinked: boolean,
): void {
  for (const [groupId, users] of okta.members) {
    for (const userId of users) addEdge({ from: userId, to: groupId, kind: "member" });
  }
  let unmapped = 0;
  for (const assignment of okta.assignments) {
    const role = roleByArn.get(assignment.roleArn.toLowerCase());
    if (!role || (role.serviceLinked && !includeServiceLinked)) {
      unmapped += 1;
      continue;
    }
    if (trustDeniesAssignment(role, assignment.providerArn)) continue;
    const trusted = trustConfirmsAssignment(role, assignment.providerArn);
    addEdge({
      from: assignment.from,
      to: role.node.id,
      kind: trusted ? "assignment" : "conditional",
      label: trusted ? `SAML via ${assignment.app}` : `SAML via ${assignment.app} (unverified)`,
    });
  }
  if (unmapped > 0)
    notes.push(`${unmapped} Okta app assignments name a role that is not in the IAM export.`);
}

function statementAppliesToAction(statement: Stmt, actionName: string): boolean {
  if (blockedByNot(actionName, statement.notActions)) return false;
  if (!statement.actions.length) return true;
  return statement.actions.some((action) => patternCovers(action, actionName));
}

function statementMatchesFederated(statement: Stmt, providerArn: string | undefined): boolean {
  const federated = statement.principals
    .filter((principal) => principal.type === "federated")
    .map((principal) => principal.id.toLowerCase());
  if (!federated.length) return false;
  if (!providerArn) return true;
  return federated.includes(providerArn.toLowerCase());
}

/** True when an unconditional trust Deny prohibits SAML assumption for this provider. */
function trustDeniesAssignment(role: Identity, providerArn: string | undefined): boolean {
  const statements = trustStatements(role);
  const allowedProviders = providerArn
    ? [providerArn.toLowerCase()]
    : [
        ...new Set(
          statements
            .filter(
              (statement) =>
                statement.effect === "Allow" && statementAppliesToAction(statement, "sts:AssumeRoleWithSAML"),
            )
            .flatMap((statement) =>
              statement.principals
                .filter((principal) => principal.type === "federated")
                .map((principal) => principal.id.toLowerCase()),
            ),
        ),
      ];
  return statements.some((statement) => {
    if (
      statement.effect !== "Deny" ||
      statement.conditional ||
      !statementAppliesToAction(statement, "sts:AssumeRoleWithSAML")
    )
      return false;
    if (statement.principals.some((principal) => principal.type === "any" || principal.id === "*")) return true;
    const deniedFederated = new Set(
      statement.principals
        .filter((principal) => principal.type === "federated")
        .map((principal) => principal.id.toLowerCase()),
    );
    if (!deniedFederated.size) return false;
    if (providerArn) return deniedFederated.has(providerArn.toLowerCase());
    return allowedProviders.length > 0 && allowedProviders.every((provider) => deniedFederated.has(provider));
  });
}

/** Solid only when a matching trust allow has no condition beyond the SAML audience. */
function trustConfirmsAssignment(role: Identity, providerArn: string | undefined): boolean {
  const matched = trustStatements(role).filter(
    (statement) =>
      statement.effect === "Allow" &&
      statementAppliesToAction(statement, "sts:AssumeRoleWithSAML") &&
      statementMatchesFederated(statement, providerArn),
  );
  return matched.some((statement) => !statement.conditional);
}

function seedOverview(
  identities: Map<string, Identity>,
  nodes: Map<string, GNode>,
  includeServiceLinked: boolean,
): void {
  for (const identity of identities.values()) {
    if (identity.serviceLinked && !includeServiceLinked) continue;
    if (!identity.effective.some((grant) => isFullAdmin(grant))) continue;
    identity.node.subtitle = identity.node.subtitle.includes("· admin")
      ? identity.node.subtitle
      : `${identity.node.subtitle} · admin`;
    nodes.set(identity.node.id, identity.node);
  }
}

function overviewSeeds(nodes: Map<string, GNode>, edges: GEdge[]): string[] {
  const seeds = new Set<string>();
  for (const node of nodes.values()) if (node.subtitle.includes("admin") || node.kind === "account-root") seeds.add(node.id);
  for (const edge of edges) {
    if (edge.kind === "cross-account" || edge.kind === "escalation") {
      seeds.add(edge.from);
      seeds.add(edge.to);
    }
  }
  return [...seeds];
}

function backward(seeds: string[], edges: GEdge[]): Set<string> {
  const keep = new Set(seeds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (keep.has(edge.to) && !keep.has(edge.from)) {
        keep.add(edge.from);
        grew = true;
      }
    }
  }
  return keep;
}

function cohortId(key: string): string {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `members-${(hash >>> 0).toString(36)}`;
}

function collapse(nodes: Map<string, GNode>, edges: GEdge[], expand: boolean, collapseAt: number): void {
  if (expand) return;
  const incoming = new Map<string, number>();
  for (const edge of edges) incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  const groups = new Map<string, GNode[]>();
  for (const node of nodes.values()) {
    if (node.kind !== "user") continue;
    const out = edges.filter((edge) => edge.from === node.id).map((edge) => `${edge.kind}:${edge.to}`);
    if ((incoming.get(node.id) ?? 0) > 0) continue;
    if (!out.length) continue;
    const key = out.sort().join("|");
    const list = groups.get(key) ?? [];
    list.push(node);
    groups.set(key, list);
  }
  for (const [key, users] of groups) {
    if (users.length <= collapseAt) continue;
    const sorted = [...users].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    const standIn = sorted[0]!;
    const id = cohortId(key);
    const shown = sorted.slice(0, 3).map((user) => user.label);
    const extra = sorted.length - shown.length;
    const node: GNode = {
      id,
      kind: "user",
      label: `${sorted.length} users`,
      subtitle: extra > 0 ? `${shown.join(", ")}, and ${extra} more` : shown.join(", "),
      account: standIn.account,
      collapsedFrom: sorted.map((user) => user.label),
    };
    for (const user of sorted) nodes.delete(user.id);
    nodes.set(id, node);
    for (let i = edges.length - 1; i >= 0; i--) {
      const edge = edges[i]!;
      if (!sorted.some((user) => user.id === edge.from)) continue;
      edges.splice(i, 1);
      const kind = edge.kind;
      if (!edges.some((item) => item.from === id && item.to === edge.to && item.kind === kind))
        edges.push({ from: id, to: edge.to, kind, label: edge.label });
    }
  }
}

function findingsFor(nodes: GNode[], edges: GEdge[], targets: Map<string, GNode>): AccessFinding[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const leaves = nodes.filter(
    (node) =>
      node.kind === "user" ||
      node.kind === "service-account" ||
      node.kind === "account-root" ||
      (node.kind === "role" && !edges.some((edge) => edge.to === node.id && edge.from !== node.id)),
  );
  const findings: AccessFinding[] = [];
  for (const target of targets.values()) {
    for (const leaf of leaves) {
      const names = leaf.collapsedFrom ?? [leaf.label];
      const admin = edges.find(
        (edge) =>
          edge.from === leaf.id && edge.to === target.id && edge.kind === "direct" && edge.label === "admin (*)",
      );
      // A PassRole or IAM-write hop to a role that also reaches this resource scores
      // higher than the direct edge. Admin on this target stays admin.
      const path = admin
        ? { labels: [leaf.label, target.label], edges: [admin] }
        : bestPath(leaf.id, target.id, edges, byId);
      if (!path) continue;
      const kind = pathKind(path.edges);
      for (const who of names)
        findings.push({
          kind,
          who,
          via: path.labels,
          detail: path.edges.map((edge) => edge.label).filter((label): label is string => Boolean(label)).join(" · ") || kind,
          target: target.arn ?? target.label,
        });
    }
  }
  return findings.sort(
    (a, b) =>
      severity(b.kind) - severity(a.kind) ||
      a.who.localeCompare(b.who) ||
      a.target.localeCompare(b.target) ||
      a.detail.localeCompare(b.detail),
  );
}

function severity(kind: AccessFinding["kind"]): number {
  switch (kind) {
    case "escalation":
      return 4;
    case "cross-account":
      return 3;
    case "conditional":
      return 2;
    case "direct":
      return 1;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function pathKind(path: GEdge[]): AccessFinding["kind"] {
  if (path.some((edge) => edge.kind === "escalation")) return "escalation";
  if (path.some((edge) => edge.kind === "cross-account")) return "cross-account";
  if (path.some((edge) => edge.kind === "conditional")) return "conditional";
  return "direct";
}

function bestPath(
  from: string,
  to: string,
  edges: GEdge[],
  nodes: Map<string, GNode>,
): { labels: string[]; edges: GEdge[] } | undefined {
  const outgoing = new Map<string, GEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge);
    outgoing.set(edge.from, list);
  }
  type Item = { id: string; labels: string[]; edges: GEdge[]; score: number; viaMember: boolean };
  const queue: Item[] = [{ id: from, labels: [nodes.get(from)?.label ?? from], edges: [], score: 0, viaMember: false }];
  const seen = new Set<string>([from]);
  let best: Item | undefined;
  while (queue.length) {
    const item = queue.shift()!;
    if (item.id === to) {
      if (!best || item.score > best.score || (item.score === best.score && item.edges.length < best.edges.length))
        best = item;
      continue;
    }
    if (item.edges.length > 8) continue;
    for (const edge of outgoing.get(item.id) ?? []) {
      // An IAM group's resource edges belong to the group. A member's deny or
      // boundary is already on that member's own edges, so don't inherit them.
      // Okta membership is different: the next hop is an app assignment, and an
      // unverified SAML trust is drawn as conditional rather than assignment.
      if (item.viaMember && grantsAccess(edge.kind)) continue;
      const key = `${item.id}>${edge.to}:${edge.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const joined = nodes.get(edge.to);
      queue.push({
        id: edge.to,
        labels: [...item.labels, joined?.label ?? edge.to],
        edges: [...item.edges, edge],
        score: item.score + edgeScore(edge.kind),
        viaMember: edge.kind === "member" && joined?.kind === "group" && joined.account !== "okta",
      });
    }
  }
  return best ? { labels: best.labels, edges: best.edges } : undefined;
}

function grantsAccess(kind: EdgeKind): boolean {
  switch (kind) {
    case "direct":
    case "conditional":
    case "escalation":
    case "assume":
    case "cross-account":
      return true;
    case "member":
    case "assignment":
      return false;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function edgeScore(kind: EdgeKind): number {
  switch (kind) {
    case "escalation":
      return 4;
    case "cross-account":
      return 3;
    case "conditional":
      return 2;
    case "direct":
    case "assume":
      return 1;
    case "assignment":
    case "member":
      return 0;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

// --- drawing ---------------------------------------------------------------

function renderDiagramDocument(input: {
  title: string;
  nodes: GNode[];
  edges: GEdge[];
  notes: string[];
  findings: AccessFinding[];
  targets: string[];
  sources: readonly string[];
  omitted: number;
  empty: boolean;
}): Diagram {
  const elements: DiagramElement[] = [
    {
      tag: "Textbox",
      id: "classification",
      text: "CONFIDENTIAL · DRAFT",
      fontWeight: 700,
      fontSize: 13,
      color: "#6b1010",
      bgColor: "#f8cecc",
    },
  ];
  elements.push(legendGroup(), ...legendItems());
  if (input.empty)
    elements.push({
      tag: "Textbox",
      id: "no-path",
      text: "No identity in this export can reach the target.",
      fontSize: 14,
      color: "#232F3E",
      width: 360,
      wrap: true,
    });

  const kindOrder: Record<NodeKind, number> = {
    user: 0,
    "service-account": 1,
    group: 2,
    role: 3,
    "account-root": 4,
    resource: 5,
  };
  const drawn = [...input.nodes].sort(
    (a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
  );
  for (const node of drawn) elements.push(shapeFor(node));
  const relationships = [...input.edges].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.kind.localeCompare(b.kind),
  );
  relationships.forEach((edge, index) => elements.push(relationshipFor(edge, index)));

  const description = [
    input.title + ".",
    "Built from Okta app assignments and IAM authorization details.",
    "A dotted line is a condition this tool did not evaluate.",
    "A dashed purple line crosses AWS accounts.",
    "A red line is privilege escalation.",
  ].join(" ");

  return parseDiagram({
    title: input.title,
    description,
    layout: { mode: "auto", direction: "right", nodeSpacing: 28, layerSpacing: 80 },
    source: {
      tool: "access-graph",
      legend: { id: "legend", position: "bottom" },
      targets: input.targets,
      notes: input.notes,
      findings: input.findings,
      omitted: input.omitted,
    },
    audit: {
      classification: "confidential",
      status: "draft",
      ...(input.sources.length ? { sources: [...input.sources] } : {}),
    },
    elements,
  });
}

function shapeFor(node: GNode): ShapeElement {
  const palette = nodePalette(node.kind, node.arn);
  return {
    tag: "Shape",
    id: node.id,
    shape: "rounded",
    icon: palette.icon,
    iconColor: palette.stroke,
    color: palette.stroke,
    bgColor: palette.bg,
    texts: [
      { text: node.label, fontWeight: 600, fontSize: 14, color: "#232F3E" },
      { text: node.subtitle, fontSize: 12, color: "#232F3E" },
    ],
  };
}

function nodePalette(kind: NodeKind, arn: string | undefined): { bg: string; stroke: string; icon: string } {
  switch (kind) {
    case "user":
      return { bg: "#f5f5f5", stroke: "#666666", icon: "lucide:user" };
    case "service-account":
      return { bg: "#f6f0fa", stroke: "#6a4c80", icon: "lucide:bot" };
    case "group":
      return { bg: "#dae8fc", stroke: "#1f4e79", icon: "lucide:users" };
    case "role":
      return { bg: "#fff2cc", stroke: "#8a6a12", icon: "lucide:shield" };
    case "resource":
      return { bg: "#f8cecc", stroke: "#b85450", icon: resourceIcon(arn) };
    case "account-root":
      return { bg: "#f5f5f5", stroke: "#666666", icon: "lucide:cloud" };
    default: {
      const exhaustive: never = kind;
      throw new Error(`unknown node ${String(exhaustive)}`);
    }
  }
}

function resourceIcon(arn: string | undefined): string {
  const service = arn ? serviceOfArn(arn) : undefined;
  switch (service) {
    case "s3":
      return "aws:s3";
    case "kms":
      return "aws:kms";
    case "iam":
      return "aws:iam";
    case undefined:
      return "lucide:database";
    default:
      return "lucide:database";
  }
}

function relationshipFor(edge: GEdge, index: number): DiagramElement {
  const style = edgeStyle(edge.kind);
  return {
    tag: "Relationship",
    id: `e${index}-${edge.kind}-${slug(edge.from)}-${slug(edge.to)}`.slice(0, 120),
    from: edge.from,
    to: edge.to,
    ...(edge.label ? { label: edge.label } : {}),
    textSize: "small",
    ...style,
  };
}

function edgeStyle(kind: EdgeKind): {
  color: string;
  lineWidth: number;
  lineStyle?: "dashed" | "dotted";
  role?: "external" | "unverified";
} {
  switch (kind) {
    case "member":
      return { color: "#777777", lineWidth: 1.25 };
    case "assignment":
      return { color: "#2f6fad", lineWidth: 1.5 };
    case "direct":
    case "assume":
      return { color: "#1f4e79", lineWidth: 1.75 };
    case "cross-account":
      return { color: "#9673a6", lineWidth: 2, lineStyle: "dashed", role: "external" };
    case "escalation":
      return { color: "#b85450", lineWidth: 2.25 };
    case "conditional":
      return { color: "#b85450", lineWidth: 1.75, lineStyle: "dotted", role: "unverified" };
    default: {
      const exhaustive: never = kind;
      throw new Error(`unknown edge ${String(exhaustive)}`);
    }
  }
}

function legendGroup(): DiagramElement {
  return {
    tag: "Group",
    id: "legend",
    title: "Legend",
    color: "#666666",
    bgColor: "#ffffff",
  };
}

function legendItems(): ShapeElement[] {
  const item = (
    id: string,
    text: string,
    stroke: string,
    bg: string,
    extra: Partial<ShapeElement> = {},
  ): ShapeElement => ({
    tag: "Shape",
    id,
    containerId: "legend",
    shape: "rounded",
    color: stroke,
    bgColor: bg,
    texts: [{ text, fontSize: 12, color: "#232F3E" }],
    ...extra,
  });
  return [
    item("legend-direct", "Direct allow", "#1f4e79", "#dae8fc"),
    item("legend-cross", "Cross-account assume", "#9673a6", "#f6f0fa", {
      borderStyle: "dashed",
      role: "external",
    }),
    item("legend-escalation", "Privilege escalation", "#b85450", "#f8cecc"),
    item("legend-condition", "Condition (unverified)", "#b85450", "#ffffff", {
      borderStyle: "dotted",
      role: "unverified",
    }),
    item("legend-member", "Membership", "#777777", "#f5f5f5"),
  ];
}

function resourceNode(target: string): GNode {
  return {
    id: stableId("resource", target, target),
    kind: "resource",
    label: shortResource(target),
    subtitle: target.startsWith("arn:") ? (serviceOfArn(target)?.toUpperCase() ?? "resource") : "resource",
    arn: target,
  };
}

function standingNode(
  id: string,
  kind: NodeKind,
  label: string,
  subtitle: string,
  account?: string,
  arn?: string,
): GNode {
  return { id, kind, label, subtitle, ...(account ? { account } : {}), ...(arn ? { arn } : {}) };
}

function shortResource(target: string): string {
  const piece = target.split(/[:/]/).filter(Boolean).at(-1);
  return piece && piece.length > 0 ? piece : target;
}

function shortArn(arn: string): string {
  return shortResource(arn);
}

// --- parsers ---------------------------------------------------------------

interface PolicyIndex {
  byArn: Map<string, Grant[]>;
  inactiveVersionsByArn: Map<string, Grant[][]>;
  unevaluated: string[];
  unreadable: string[];
}

function parseAws(
  value: unknown,
  notes: string[],
): { identities: Map<string, Identity>; policies: PolicyIndex } {
  const identities = new Map<string, Identity>();
  const policies: PolicyIndex = {
    byArn: new Map(),
    inactiveVersionsByArn: new Map(),
    unevaluated: [],
    unreadable: [],
  };
  const payloads = payloadList(value).map((payload) => validateAccountPayload(payload, notes));
  for (const payload of payloads) indexPolicies(payload.Policies, policies);
  for (const payload of payloads) readAccountIdentities(payload, identities, policies, notes);
  inheritGroups(identities);
  policies.unevaluated = [...new Set(policies.unevaluated)].sort();
  policies.unreadable = [...new Set(policies.unreadable)].sort();
  return { identities, policies };
}

function payloadList(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.accounts)) return value.accounts;
  return [value];
}

function validateAccountPayload(payload: unknown, notes: string[]): Record<string, unknown> {
  if (!isRecord(payload))
    throw new AccessGraphError(
      "expected get-account-authorization-details JSON with UserDetailList, GroupDetailList, RoleDetailList, or Policies",
    );
  if (payload.IsTruncated === true)
    notes.push("An IAM export is truncated (IsTruncated is true). The picture is missing principals from later pages.");
  const recognized =
    "UserDetailList" in payload ||
    "GroupDetailList" in payload ||
    "RoleDetailList" in payload ||
    "Policies" in payload;
  if (!recognized)
    throw new AccessGraphError(
      "expected get-account-authorization-details JSON with UserDetailList, GroupDetailList, RoleDetailList, or Policies",
    );
  return payload;
}

function readAccountIdentities(
  payload: Record<string, unknown>,
  identities: Map<string, Identity>,
  policies: PolicyIndex,
  notes: string[],
): void {
  for (const group of asList(payload.GroupDetailList)) addIamGroup(group, identities, policies);
  for (const user of asList(payload.UserDetailList)) addIamUser(user, identities, policies);
  for (const role of asList(payload.RoleDetailList)) addIamRole(role, identities, policies, notes);
}

function indexPolicies(value: unknown, policies: PolicyIndex): void {
  for (const policy of asList(value)) {
    if (!isRecord(policy)) continue;
    const arn = asString(policy.Arn);
    const name = asString(policy.PolicyName) ?? arn ?? "policy";
    const versions = asList(policy.PolicyVersionList).filter(isRecord);
    const wanted = asString(policy.DefaultVersionId);
    const version =
      versions.find((item) => item.IsDefaultVersion === true) ??
      versions.find((item) => asString(item.VersionId) === wanted) ??
      versions[0];
    const document = version ? parsePolicyDocument(version.Document) : undefined;
    if (!document) {
      policies.unreadable.push(name);
      continue;
    }
    if (arn) {
      const key = arn.toLowerCase();
      policies.byArn.set(key, grantsFrom(document, name));
      const inactive: Grant[][] = [];
      for (const candidate of versions) {
        if (candidate === version) continue;
        const parsed = parsePolicyDocument(candidate.Document);
        if (parsed) inactive.push(grantsFrom(parsed, name));
      }
      if (inactive.length) policies.inactiveVersionsByArn.set(key, inactive);
    }
  }
}

function attachedPolicyArnsOf(value: Record<string, unknown>): string[] {
  const arns: string[] = [];
  for (const attached of asList(value.AttachedManagedPolicies)) {
    if (!isRecord(attached)) continue;
    const arn = asString(attached.PolicyArn);
    if (arn) arns.push(arn);
  }
  return arns;
}

function addIamGroup(value: unknown, identities: Map<string, Identity>, policies: PolicyIndex): void {
  if (!isRecord(value)) return;
  const name = asString(value.GroupName);
  const arn = asString(value.Arn);
  if (!name || !arn) return;
  const account = accountOf(arn);
  const id = iamId("group", account, name);
  identities.set(
    id,
    finishIdentity({
      node: {
        id,
        kind: "group",
        label: name,
        subtitle: "IAM group",
        ...(account ? { account } : {}),
        arn,
      },
      rawOwned: attachGrants(value, "GroupPolicyList", policies, arn),
      attachedPolicyArns: attachedPolicyArnsOf(value),
      groups: [],
      serviceLinked: false,
    }),
  );
}

function addIamUser(value: unknown, identities: Map<string, Identity>, policies: PolicyIndex): void {
  if (!isRecord(value)) return;
  const name = asString(value.UserName);
  const arn = asString(value.Arn);
  if (!name || !arn) return;
  const account = accountOf(arn);
  const path = asString(value.Path) ?? "/";
  const service = /service/i.test(path) || /^(svc|sa)[-_]/i.test(name);
  const id = iamId("user", account, name, arn);
  const groups = asList(value.GroupList).map((item) => (typeof item === "string" ? item : "")).filter(Boolean);
  identities.set(
    id,
    finishIdentity({
      node: {
        id,
        kind: service ? "service-account" : "user",
        label: name,
        subtitle: service ? "Service account" : "IAM user",
        ...(account ? { account } : {}),
        arn,
      },
      rawOwned: attachGrants(value, "UserPolicyList", policies, arn),
      attachedPolicyArns: attachedPolicyArnsOf(value),
      boundary: boundaryOf(value, policies),
      groups: groups.map((group) => iamId("group", account, group)),
      serviceLinked: false,
    }),
  );
}

function addIamRole(
  value: unknown,
  identities: Map<string, Identity>,
  policies: PolicyIndex,
  notes: string[],
): void {
  if (!isRecord(value)) return;
  const name = asString(value.RoleName);
  const arn = asString(value.Arn);
  if (!name || !arn) return;
  const account = accountOf(arn);
  const path = asString(value.Path) ?? "/";
  const id = iamId("role", account, name, arn);
  const trustDoc = parsePolicyDocument(value.AssumeRolePolicyDocument);
  const trust = trustDoc ? grantsFrom(trustDoc, "__trust__") : [];
  if (mentionsNotPrincipal(value.AssumeRolePolicyDocument))
    notes.push(`${name}: NotPrincipal in the trust policy was not evaluated.`);
  identities.set(
    id,
    finishIdentity({
      node: {
        id,
        kind: "role",
        label: name,
        subtitle: "IAM role",
        ...(account ? { account } : {}),
        arn,
      },
      rawOwned: attachGrants(value, "RolePolicyList", policies, arn),
      attachedPolicyArns: attachedPolicyArnsOf(value),
      trust,
      boundary: boundaryOf(value, policies),
      groups: [],
      serviceLinked: path.startsWith("/aws-service-role/") || name.startsWith("AWSServiceRole"),
    }),
  );
}

function finishIdentity(partial: {
  node: GNode;
  rawOwned: Grant[];
  attachedPolicyArns: string[];
  trust?: Grant[];
  boundary?: Grant[] | "missing";
  groups: string[];
  serviceLinked: boolean;
}): Identity {
  const trust = partial.trust ?? [];
  const owned = constrain(partial.rawOwned, partial.boundary);
  return {
    node: partial.node,
    rawOwned: partial.rawOwned,
    owned,
    trust,
    ...(partial.boundary !== undefined ? { boundary: partial.boundary } : {}),
    effective: owned,
    attachedPolicyArns: partial.attachedPolicyArns,
    groups: partial.groups,
    serviceLinked: partial.serviceLinked,
  };
}

function inheritGroups(identities: Map<string, Identity>): void {
  for (const item of identities.values()) {
    if (!item.groups.length) continue;
    const inherited = item.groups.flatMap((id) => identities.get(id)?.rawOwned ?? []);
    item.effective = constrain([...item.rawOwned, ...inherited], item.boundary);
  }
}

function mentionsNotPrincipal(value: unknown): boolean {
  const parsed = decodeDocument(value);
  return statementList(isRecord(parsed) ? parsed.Statement : undefined).some(
    (item) => isRecord(item) && "NotPrincipal" in item && item.NotPrincipal != null,
  );
}

function boundaryOf(value: Record<string, unknown>, policies: PolicyIndex): Grant[] | "missing" | undefined {
  const boundary = isRecord(value.PermissionsBoundary) ? value.PermissionsBoundary : undefined;
  if (!boundary) return undefined;
  const arn = asString(boundary.PermissionsBoundaryArn);
  if (!arn) return "missing";
  const known = policyGrants(arn, policies);
  return known ?? "missing";
}

function attachGrants(
  value: Record<string, unknown>,
  inlineKey: string,
  policies: PolicyIndex,
  ownerArn: string,
): Grant[] {
  const grants: Grant[] = [];
  for (const inline of asList(value[inlineKey])) {
    if (!isRecord(inline)) continue;
    const name = asString(inline.PolicyName) ?? "inline";
    const document = parsePolicyDocument(inline.PolicyDocument);
    if (!document) {
      policies.unreadable.push(name);
      continue;
    }
    grants.push(
      ...grantsFrom(document, name).map((grant) => ({
        ...grant,
        sourceKind: "inline" as const,
        ownerArn,
      })),
    );
  }
  for (const attached of asList(value.AttachedManagedPolicies)) {
    if (!isRecord(attached)) continue;
    const arn = asString(attached.PolicyArn);
    const name = asString(attached.PolicyName) ?? arn ?? "managed";
    if (!arn) continue;
    const known = policyGrants(arn, policies);
    if (!known) {
      if (arn.toLowerCase().includes(":aws:policy/") || arn.toLowerCase().includes(":policy/"))
        policies.unevaluated.push(name);
      continue;
    }
    grants.push(
      ...known.map((grant) => ({
        ...grant,
        policyName: name,
        shortLabel: grant.shortLabel,
        sourceKind: "managed" as const,
        ownerArn,
      })),
    );
  }
  return grants;
}

/** The export's own document wins. The built-in summary applies only to an AWS managed policy that has no document. */
function policyGrants(arn: string, policies: PolicyIndex): Grant[] | undefined {
  const documented = policies.byArn.get(arn.toLowerCase());
  if (documented) return documented;
  if (!/:iam::aws:policy\//i.test(arn)) return undefined;
  return knownGrants(arn);
}

function knownGrants(arn: string): Grant[] | undefined {
  const name = arn.split("/").at(-1);
  if (!name || !KNOWN_POLICIES[name]) return undefined;
  const known = KNOWN_POLICIES[name];
  return known.grants.map((grant) => ({ ...grant, policyName: name, shortLabel: known.shortLabel }));
}

function grantsFrom(statements: Stmt[], policyName: string): Grant[] {
  return statements.map((statement) => ({ ...statement, policyName }));
}

function parsePolicyDocument(value: unknown): Stmt[] | undefined {
  const parsed = decodeDocument(value);
  if (!parsed) return undefined;
  const statements = isRecord(parsed) ? parsed.Statement : undefined;
  return statementList(statements).flatMap((item) => {
    const statement = parseStatement(item);
    return statement ? [statement] : [];
  });
}

function decodeDocument(value: unknown): unknown {
  if (isRecord(value) || Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const texts = [value];
  try {
    texts.push(decodeURIComponent(value.replace(/\+/g, " ")));
  } catch {
    // Not URL-encoded. The plain JSON parse below still runs.
  }
  for (const text of texts) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (isRecord(parsed) || Array.isArray(parsed)) return parsed;
    } catch {
      // Try the next spelling.
    }
  }
  return undefined;
}

function parseStatement(value: unknown): Stmt | undefined {
  if (!isRecord(value)) return undefined;
  const effect = value.Effect === "Deny" ? "Deny" : value.Effect === "Allow" ? "Allow" : undefined;
  if (!effect) return undefined;
  const actions = stringList(value.Action);
  const notActions = stringList(value.NotAction);
  if (!actions.length && !notActions.length) return undefined;
  return {
    effect,
    actions: actions.length ? actions : ["*"],
    notActions,
    resources: stringList(value.Resource),
    notResources: stringList(value.NotResource),
    conditional: isConditional(value.Condition),
    principals: principalsOf(value.Principal),
  };
}

function isConditional(condition: unknown): boolean {
  if (!isRecord(condition)) return false;
  const keys: string[] = [];
  for (const operator of Object.values(condition)) {
    if (isRecord(operator)) keys.push(...Object.keys(operator));
  }
  if (!keys.length) return false;
  // A SAML audience check is the normal Okta trust. Any other key, including
  // SAML:sub or SAML:iss, is unverified.
  return !keys.every((key) => /^saml:aud$/i.test(key));
}

function principalsOf(value: unknown): PrincipalRef[] {
  if (value === "*") return [{ type: "any", id: "*" }];
  if (typeof value === "string") return [{ type: "aws", id: value }];
  if (!isRecord(value)) return [];
  const refs: PrincipalRef[] = [];
  const take = (type: PrincipalRef["type"], item: unknown): void => {
    for (const id of stringList(item)) refs.push({ type: id === "*" ? "any" : type, id });
  };
  take("aws", value.AWS);
  take("federated", value.Federated);
  take("service", value.Service);
  return refs;
}

function parseOkta(value: unknown, notes: string[]): OktaModel {
  const users = new Map<string, GNode>();
  const groups = new Map<string, GNode>();
  const members = new Map<string, string[]>();
  const assignments: OktaModel["assignments"] = [];
  /** Okta id, group name, or login → the node id drawn on the diagram. */
  const alias = new Map<string, string>();
  const remember = (key: string | undefined, id: string): void => {
    if (key) alias.set(key, id);
  };
  const rememberUser = (value: unknown, person: GNode): void => {
    users.set(person.id, person);
    if (!isRecord(value)) return;
    remember(asString(value.id), person.id);
    const profile = isRecord(value.profile) ? value.profile : value;
    if (!isRecord(profile)) return;
    remember(asString(profile.login), person.id);
    remember(asString(profile.email), person.id);
  };
  if (value === undefined) return { users, groups, members, assignments };
  const bundle = normalizeOkta(value);
  for (const group of bundle.groups) {
    const node = oktaGroup(group);
    if (!node) continue;
    groups.set(node.id, node);
    if (isRecord(group)) {
      remember(asString(group.id), node.id);
      remember(asString(group.name), node.id);
      const profile = isRecord(group.profile) ? group.profile : undefined;
      remember(profile ? asString(profile.name) : undefined, node.id);
    }
    const nested = [
      ...asList(isRecord(group) ? group.users : undefined),
      ...asList(isRecord(group) ? group.members : undefined),
      ...asList(isRecord(group) && isRecord(group._embedded) ? group._embedded.users : undefined),
    ];
    for (const user of nested) {
      const person = oktaUser(user, alias);
      if (!person) continue;
      rememberUser(user, person);
      const list = members.get(node.id) ?? [];
      if (!list.includes(person.id)) list.push(person.id);
      members.set(node.id, list);
    }
  }
  for (const user of bundle.users) {
    const person = oktaUser(user, alias);
    if (!person) continue;
    rememberUser(user, person);
    const record = isRecord(user) ? user : undefined;
    const groupIds = [...stringList(record?.groupIds), ...stringList(record?.groups)];
    for (const groupId of groupIds) {
      const id = alias.get(groupId) ?? (groups.has(groupId) ? groupId : undefined);
      if (!id) continue;
      const list = members.get(id) ?? [];
      if (!list.includes(person.id)) list.push(person.id);
      members.set(id, list);
    }
  }
  for (const assignment of bundle.assignments) {
    const from =
      (assignment.groupId ? alias.get(assignment.groupId) : undefined) ??
      (assignment.groupName ? alias.get(assignment.groupName) : undefined) ??
      (assignment.userId ? alias.get(assignment.userId) : undefined) ??
      (assignment.groupId ? groups.get(assignment.groupId)?.id : undefined) ??
      (assignment.userId ? users.get(assignment.userId)?.id : undefined);
    if (!from) {
      notes.push("An Okta app assignment did not match a group or user in the export.");
      continue;
    }
    for (const roleArn of assignment.roleArns)
      assignments.push({ from, roleArn, providerArn: assignment.providerArn, app: assignment.app });
  }
  return { users, groups, members, assignments };
}

interface OktaBundle {
  groups: unknown[];
  users: unknown[];
  assignments: {
    groupId?: string;
    groupName?: string;
    userId?: string;
    roleArns: string[];
    providerArn?: string;
    app: string;
  }[];
}

function normalizeOkta(value: unknown): OktaBundle {
  if (Array.isArray(value)) return { groups: value, users: [], assignments: [] };
  if (!isRecord(value))
    throw new AccessGraphError(
      "expected an Okta bundle with groups, users, and apps, or a JSON array of Okta groups",
    );
  const groups = asList(value.groups);
  const users = asList(value.users);
  const apps = asList(value.apps);
  const assignments: OktaBundle["assignments"] = [];
  for (const app of apps) {
    if (!isRecord(app)) continue;
    const appName = asString(app.label) ?? asString(app.name) ?? "Okta app";
    const provider = oktaProvider(app);
    for (const assignment of [
      ...asList(app.groups),
      ...asList(app.assignments),
      ...asList(app.groupAssignments),
    ])
      assignments.push(oktaAssignment(assignment, appName, provider, "group"));
    for (const assignment of asList(app.users))
      assignments.push(oktaAssignment(assignment, appName, provider, "user"));
  }
  for (const assignment of asList(value.appGroups))
    assignments.push(oktaAssignment(assignment, appLabel(assignment, apps), providerOn(assignment, apps), "group"));
  for (const assignment of asList(value.appUsers))
    assignments.push(oktaAssignment(assignment, appLabel(assignment, apps), providerOn(assignment, apps), "user"));
  if (!groups.length && !users.length && !apps.length && !assignments.length)
    throw new AccessGraphError(
      "expected an Okta bundle with groups, users, and apps, or a JSON array of Okta groups",
    );
  return { groups, users, assignments: assignments.filter((item) => item.roleArns.length > 0) };
}

function oktaAssignment(
  value: unknown,
  app: string,
  providerArn: string | undefined,
  expect: "group" | "user",
): OktaBundle["assignments"][number] {
  const record = isRecord(value) ? value : {};
  const profile = isRecord(record.profile) ? record.profile : record;
  const extracted = roleArnsIn(profile);
  const groupId = expect === "group" ? asString(record.groupId) ?? asString(record.id) : undefined;
  const userId = expect === "user" ? asString(record.userId) ?? asString(record.id) : asString(record.userId);
  const provider = providerArn ?? extracted.providerArn;
  return {
    ...(groupId ? { groupId } : {}),
    ...(asString(record.groupName) ? { groupName: asString(record.groupName) } : {}),
    ...(userId && expect === "user" ? { userId } : {}),
    roleArns: extracted.roleArns,
    ...(provider ? { providerArn: provider } : {}),
    app,
  };
}

/**
 * Okta's AWS app stores `roleArn,samlProviderArn` in one profile string, so a
 * comma ends a role ARN here. A comma inside a real IAM role name would split
 * the pair. The SAML provider ARN is kept when the app has no identityProviderArn.
 */
function roleArnsIn(value: unknown): { roleArns: string[]; providerArn?: string } {
  const found = new Set<string>();
  const providers = new Set<string>();
  const visit = (item: unknown): void => {
    if (typeof item === "string") {
      for (const match of item.matchAll(/arn:aws:iam::\d{12}:role\/[A-Za-z0-9_+=.@/-]+/g)) found.add(match[0]);
      for (const match of item.matchAll(/arn:aws:iam::\d{12}:saml-provider\/[A-Za-z0-9_+=.@/-]+/g))
        providers.add(match[0]);
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (isRecord(item)) Object.values(item).forEach(visit);
  };
  visit(value);
  const providerArn = [...providers].sort()[0];
  return { roleArns: [...found].sort(), ...(providerArn ? { providerArn } : {}) };
}

function oktaProvider(app: unknown): string | undefined {
  if (!isRecord(app) || !isRecord(app.settings) || !isRecord(app.settings.app)) return undefined;
  return asString(app.settings.app.identityProviderArn);
}

function appLabel(assignment: unknown, apps: unknown[]): string {
  const id = isRecord(assignment) ? asString(assignment.appId) : undefined;
  const app = apps.find((item) => isRecord(item) && item.id === id);
  return (isRecord(app) && (asString(app.label) ?? asString(app.name))) || "Okta app";
}

function providerOn(assignment: unknown, apps: unknown[]): string | undefined {
  const id = isRecord(assignment) ? asString(assignment.appId) : undefined;
  const app = apps.find((item) => isRecord(item) && item.id === id);
  return oktaProvider(app);
}

function oktaGroup(value: unknown): GNode | undefined {
  if (!isRecord(value)) return undefined;
  const profile = isRecord(value.profile) ? value.profile : undefined;
  const name = (profile && asString(profile.name)) ?? asString(value.name);
  const providerId = asString(value.id);
  if (!name) return undefined;
  return {
    id: stableId("okta-group", name, providerId ?? name),
    kind: "group",
    label: name,
    subtitle: "Okta group",
    account: "okta",
  };
}

function oktaUser(value: unknown, alias?: ReadonlyMap<string, string>): GNode | undefined {
  if (!isRecord(value)) return undefined;
  const profile = isRecord(value.profile) ? value.profile : value;
  if (!isRecord(profile)) return undefined;
  const login = asString(profile.login) ?? asString(profile.email);
  if (!login) return undefined;
  const providerId = asString(value.id);
  const existingId = (providerId ? alias?.get(providerId) : undefined) ?? alias?.get(login);
  const first = asString(profile.firstName);
  const last = asString(profile.lastName);
  const label = first && last ? `${first} ${last}` : login;
  const userType = asString(profile.userType) ?? "";
  const service = /service/i.test(userType) || /^(svc|sa)[-_]/i.test(login);
  return {
    id: existingId ?? stableId("okta-user", login, providerId ?? login),
    kind: service ? "service-account" : "user",
    label,
    subtitle: service ? "Service account" : "Okta user",
    account: "okta",
  };
}

function identityByArn(identities: Map<string, Identity>, arn: string): Identity | undefined {
  const wanted = arn.toLowerCase();
  return [...identities.values()].find((identity) => identity.node.arn?.toLowerCase() === wanted);
}

function isRoot(id: string): boolean {
  return rootAccount(id) !== undefined;
}

/** 12-digit account id and `arn:aws*:iam::account:root` are the same principal. */
function rootAccount(id: string): string | undefined {
  const bare = /^(\d{12})$/.exec(id.trim())?.[1];
  if (bare) return bare;
  return /^arn:aws[^:]*:iam::(\d{12}):root$/i.exec(id.trim())?.[1];
}

function principalAccount(id: string): string | undefined {
  return rootAccount(id) ?? /^arn:aws[^:]*:iam::(\d{12}):/i.exec(id.trim())?.[1];
}

/** A trust Deny for either root form covers that principal and every identity in the account. */
function principalCovered(denied: ReadonlySet<string>, id: string): boolean {
  const candidate = id.trim().toLowerCase();
  if (denied.has("*") || denied.has(candidate)) return true;
  const account = principalAccount(candidate);
  if (!account) return false;
  for (const item of denied) {
    const root = rootAccount(item);
    if (root && root === account) return true;
  }
  return false;
}

function accountOf(arn: string): string | undefined {
  return /arn:aws[^:]*:iam::(\d{12}):/i.exec(arn)?.[1];
}

const LOSSLESS_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function shortHash(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 10);
}

/**
 * Deterministic, collision-safe element ID. Keeps `<prefix>-<slug>` when the
 * canonical key is already a lossless single-hyphen slug matching `label`;
 * otherwise appends `--<hash>` of the full canonical key (double-hyphen never
 * occurs in lossless slugs, so the two forms cannot collide).
 */
function stableId(prefix: string, label: string, key: string): string {
  const normalized = key.toLowerCase();
  if (normalized.length <= 63 && LOSSLESS_SLUG.test(normalized) && normalized === label.toLowerCase())
    return `${prefix}-${normalized}`;
  return `${prefix}-${slug(label).slice(0, 60)}--${shortHash(normalized)}`;
}

function iamId(
  kind: "group" | "user" | "role",
  account: string | undefined,
  name: string,
  arn?: string,
): string {
  const prefix = `${kind}-${account ?? "iam"}`;
  const standardArn = account ? `arn:aws:iam::${account}:${kind}/${name}`.toLowerCase() : undefined;
  const key = arn && arn.toLowerCase() !== standardArn ? arn : name;
  return stableId(prefix, name, key);
}

function slug(value: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (cleaned || "node").slice(0, 72);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** IAM allows `Statement` to be one object or an array. Other lists stay arrays only. */
function statementList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isRecord(value)) return [value];
  return [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim());
}
