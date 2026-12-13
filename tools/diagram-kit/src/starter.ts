import { DATA_CLASS_COLORS } from "./audit.js";
import type { DataClass, Diagram, RelationshipElement } from "./schema.js";

function flow(
  id: string,
  from: string,
  to: string,
  label: string,
  dataClass: DataClass,
  protection: string,
): RelationshipElement {
  return {
    tag: "Relationship",
    id,
    from,
    to,
    label,
    dataClass,
    protection,
    color: DATA_CLASS_COLORS[dataClass],
    lineWidth: 2,
  };
}

/**
 * Written by `diagram-kit init`: a small data flow in the house style, with a
 * classification banner, a trust boundary, and numbered flows colored by data
 * class. Nodes have no coordinates, so it uses automatic layout.
 */
export const STARTER_DIAGRAM: Diagram = {
  title: "Example: data flow for a web app on AWS",
  layout: { mode: "auto", direction: "right" },
  audit: { type: "data-flow", classification: "internal", status: "draft" },
  elements: [
    {
      tag: "Textbox",
      id: "classification",
      text: "INTERNAL · DRAFT",
      fontWeight: 700,
      color: "#5c4400",
      bgColor: "#fff2cc",
    },
    {
      tag: "Icon",
      id: "customers",
      icon: "lucide:users",
      texts: [{ text: "Customers" }, { text: "browser" }],
    },
    {
      tag: "Group",
      id: "boundary",
      title: "Trust boundary: example AWS account",
      role: "trust-boundary",
      color: "#b85450",
      borderStyle: "dashed",
    },
    {
      tag: "Icon",
      id: "alb",
      icon: "aws:alb",
      containerId: "boundary",
      texts: [{ text: "Load balancer" }],
    },
    {
      tag: "Group",
      id: "vpc",
      containerId: "boundary",
      title: "VPC, private subnets",
      icon: "aws:group-virtual-private-cloud-vpc",
      color: "#8C4FFF",
    },
    {
      tag: "Icon",
      id: "api",
      icon: "aws:ecs",
      containerId: "vpc",
      texts: [{ text: "API service" }, { text: "ECS on Fargate" }],
    },
    {
      tag: "Icon",
      id: "db",
      icon: "aws:aurora",
      containerId: "vpc",
      texts: [{ text: "Aurora Postgres" }, { text: "accounts, encrypted (KMS)" }],
    },
    {
      tag: "Icon",
      id: "files",
      icon: "aws:s3",
      containerId: "boundary",
      texts: [{ text: "Uploads bucket" }, { text: "customer files (SSE-KMS)" }],
    },
    {
      tag: "Icon",
      id: "monitoring",
      icon: "brand:datadog",
      role: "external",
      texts: [{ text: "Datadog" }, { text: "third party" }],
    },
    flow(
      "f1",
      "customers",
      "alb",
      "1. Requests and uploads (TLS 1.2+)",
      "customer-content",
      "TLS 1.2+",
    ),
    flow("f2", "alb", "api", "2. Requests (TLS)", "customer-content", "TLS"),
    flow("f3", "api", "db", "3. Account records (TLS)", "personal", "TLS"),
    flow("f4", "api", "files", "4. Customer files (TLS)", "customer-content", "TLS"),
    flow("f5", "api", "monitoring", "5. Metrics and logs, no content (TLS)", "telemetry", "TLS"),
  ],
};
