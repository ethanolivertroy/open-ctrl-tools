import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";

import {
  MAX_STRUCTURIZR_BYTES,
  type StructurizrImportOptions,
  type StructurizrSourceFormat,
  type StructurizrSourceOptions,
  exportStructurizrSource,
  importStructurizr,
  listStructurizrViews,
  type StructurizrViewSummary,
} from "./structurizr.js";
import type { Diagram } from "./schema.js";

/** True for a Structurizr DSL file, by extension. */
export function isStructurizrPath(path: string): boolean {
  return /\.dsl$/i.test(path);
}

/**
 * Reads `!include` and `workspace extends` targets for the workspace at
 * `workspacePath`. Targets resolve against the workspace's directory and must
 * stay inside it, after symbolic links are followed, so a workspace cannot
 * read files elsewhere on the machine.
 */
export function structurizrIncluder(workspacePath: string, read?: Set<string>): (target: string) => string {
  const root = realpathSync(dirname(resolve(workspacePath)));
  return (target: string): string => {
    if (isAbsolute(target)) throw new Error(`!include ${target} is an absolute path; use a path relative to the workspace`);
    let real: string;
    try {
      real = realpathSync(resolve(root, target));
    } catch {
      throw new Error(`!include ${target} was not found beside the workspace`);
    }
    const inside = relative(root, real);
    if (inside.startsWith("..") || isAbsolute(inside))
      throw new Error(`!include ${target} is outside the workspace's directory; diagram-kit reads only files beside the workspace`);
    const stat = statSync(real);
    if (stat.isDirectory()) throw new Error(`!include ${target} is a directory; include each .dsl file by name`);
    if (stat.size > MAX_STRUCTURIZR_BYTES) throw new Error(`!include ${target} is larger than ${MAX_STRUCTURIZR_BYTES / (1024 * 1024)} MiB`);
    read?.add(real);
    return readFileSync(real, "utf8");
  };
}

function readWorkspace(path: string): string {
  const size = statSync(path).size;
  if (size > MAX_STRUCTURIZR_BYTES) throw new Error(`${path} is larger than ${MAX_STRUCTURIZR_BYTES / (1024 * 1024)} MiB`);
  return readFileSync(path, "utf8");
}

/** Imports one view of a Structurizr DSL file, reading its includes from beside it. */
export function importStructurizrFile(path: string, options: Omit<StructurizrImportOptions, "include"> = {}): Diagram {
  return importStructurizr(readWorkspace(path), { ...options, include: structurizrIncluder(path) });
}

/**
 * The files a Structurizr DSL workspace reads, as real paths: the workspace and
 * every `!include` and `workspace extends` target. A workspace that does not
 * parse still lists the files it read before the error, and a missing one lists none.
 */
export function structurizrFileDependencies(path: string): string[] {
  const read = new Set<string>();
  try {
    read.add(realpathSync(path));
    listStructurizrViews(readWorkspace(path), { include: structurizrIncluder(path, read) });
  } catch {
    // The render reports the error; the files read so far are still worth watching.
  }
  return [...read];
}

/** The views a Structurizr DSL file defines. */
export function listStructurizrFileViews(path: string): StructurizrViewSummary[] {
  return listStructurizrViews(readWorkspace(path), { include: structurizrIncluder(path) });
}

/** One view of a Structurizr DSL file as DOT, D2, or C4-PlantUML text. */
export function exportStructurizrFileSource(
  path: string,
  format: StructurizrSourceFormat,
  options: Omit<StructurizrSourceOptions, "include"> = {},
): string {
  return exportStructurizrSource(readWorkspace(path), format, { ...options, include: structurizrIncluder(path) });
}
