import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import {
  DEFAULT_PLANTUML_JAR,
  isPinnedJar,
  PLANTUML_JAR_ENV,
  PLANTUML_JAR_SHA256,
  PLANTUML_JAR_URL,
  PLANTUML_VERSION,
  locatePlantuml,
} from "../src/engines/plantuml.js";

/**
 * Downloads the pinned MIT PlantUML jar from Maven Central into
 * vendor/plantuml/ (git-ignored) and checks its SHA-256.
 * `DIAGRAM_KIT_PLANTUML_JAR` writes it somewhere else instead.
 */
async function main(): Promise<void> {
  const target = process.env[PLANTUML_JAR_ENV] || DEFAULT_PLANTUML_JAR;
  if (isPinnedJar(target)) {
    console.error(`plantuml-mit-${PLANTUML_VERSION}.jar is already at ${target}`);
    return;
  }
  console.error(`downloading ${PLANTUML_JAR_URL}`);
  const response = await fetch(PLANTUML_JAR_URL);
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`);
  const jar = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(jar).digest("hex");
  if (digest !== PLANTUML_JAR_SHA256)
    throw new Error(`checksum mismatch: expected ${PLANTUML_JAR_SHA256}, got ${digest}; nothing was written`);
  mkdirSync(dirname(target), { recursive: true });
  const partial = `${target}.partial`;
  try {
    writeFileSync(partial, jar);
    renameSync(partial, target);
  } finally {
    rmSync(partial, { force: true });
  }
  console.error(`wrote ${target}`);
  const after = locatePlantuml({ jar: target });
  if ("reason" in after) console.error(`note: the plantuml engine is still off: ${after.reason}`);
}

main().catch((error: unknown) => {
  console.error(`fetch-plantuml: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
