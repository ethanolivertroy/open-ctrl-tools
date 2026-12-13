import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { onTestFinished } from "vitest";

import type { Diagram } from "./schema.js";

/** A new directory under the system temp directory, deleted when the current test finishes. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `diagram-kit-${prefix}-`));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A small fixed-layout diagram with a nested group, labels, and a connector that must detour. */
export function fixedDiagram(): Diagram {
  return {
    title: "Fixture",
    elements: [
      { tag: "Textbox", id: "title", text: "Order pipeline", x: 20, y: 10, fontSize: 20 },
      {
        tag: "Group",
        id: "cloud",
        x: 20,
        y: 60,
        width: 620,
        height: 260,
        title: { text: "Cloud account", icon: "aws-cloud" },
        color: "#232F3E",
      },
      {
        tag: "Icon",
        id: "api",
        icon: "aws-ecs",
        x: 80,
        y: 150,
        containerId: "cloud",
        texts: [{ text: "API" }, { text: "containers" }],
      },
      {
        tag: "Icon",
        id: "blocker",
        icon: "lock",
        x: 300,
        y: 150,
        containerId: "cloud",
        texts: [{ text: "Blocker" }],
      },
      {
        tag: "Icon",
        id: "db",
        icon: "aws-aurora",
        x: 520,
        y: 150,
        containerId: "cloud",
        texts: [{ text: "Database" }],
      },
      {
        tag: "Relationship",
        id: "api-db",
        from: "api",
        to: "db",
        fromPort: "right",
        toPort: "left",
        label: "SQL over TLS",
      },
    ],
  };
}

/** No coordinates anywhere, so layout runs ELK. */
export function autoDiagram(): Diagram {
  return {
    title: "Auto fixture",
    layout: { mode: "auto", direction: "right" },
    elements: [
      { tag: "Icon", id: "user", icon: "users", texts: [{ text: "Users" }] },
      {
        tag: "Group",
        id: "vpc",
        title: "Private network",
        color: "#8C4FFF",
        borderStyle: "dashed",
      },
      {
        tag: "Icon",
        id: "svc",
        icon: "aws:lambda",
        containerId: "vpc",
        texts: [{ text: "Function" }],
      },
      { tag: "Icon", id: "store", icon: "aws:s3", containerId: "vpc", texts: [{ text: "Bucket" }] },
      { tag: "Shape", id: "note", shape: "document", text: "Audit trail" },
      { tag: "Relationship", id: "e1", from: "user", to: "svc", label: "HTTPS" },
      { tag: "Relationship", id: "e2", from: "svc", to: "store", label: "PutObject" },
      { tag: "Relationship", id: "e3", from: "svc", to: "note", lineStyle: "dashed" },
    ],
  };
}
