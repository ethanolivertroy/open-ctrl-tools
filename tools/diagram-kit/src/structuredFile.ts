import { readFileSync } from "node:fs";

/**
 * Reads a JSON or YAML file. YAML covers the subset an export needs: maps,
 * lists, quoted and plain scalars, and comments. It is not a general YAML
 * parser (no anchors, no block scalars).
 */

interface YamlLine {
  indent: number;
  text: string;
}

export function readStructuredFile(path: string): unknown {
  return parseStructured(readFileSync(path, "utf8"), path);
}

export function parseStructured(text: string, path: string): unknown {
  const source = text.replace(/^\uFEFF/, "");
  const trimmed = source.trim();
  if (!trimmed) throw new Error(`${path} is empty`);
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(source) as unknown;
    } catch (error) {
      throw new Error(`${path} is not valid JSON: ${(error as Error).message}`, { cause: error });
    }
  }
  const lines = yamlLines(source, path);
  if (lines.length === 0) throw new Error(`${path} is empty`);
  if (lines[0]!.indent !== 0) throw new Error(`${path}: the first line must not be indented`);
  const [value, next] = parseBlock(lines, 0, 0, path);
  if (next !== lines.length)
    throw new Error(`${path}: could not parse ${JSON.stringify(lines[next]?.text)} at the end of the file`);
  return value;
}

function yamlLines(source: string, path: string): YamlLine[] {
  if (source.includes("\t")) throw new Error(`${path}: tabs are not allowed; indent with spaces`);
  const lines: YamlLine[] = [];
  const rows = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i] ?? "";
    const hash = unquotedHash(raw);
    const cut = hash === -1 ? raw : raw.slice(0, hash);
    if (!cut.trim()) continue;
    const indent = cut.match(/^ */)?.[0].length ?? 0;
    if (indent % 2 !== 0)
      throw new Error(`${path}:${i + 1}: indent must be a multiple of 2 spaces`);
    lines.push({ indent, text: cut.trim() });
  }
  return lines;
}

function unquotedHash(line: string): number {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" && (i === 0 || line[i - 1] === " ")) return i;
  }
  return -1;
}

function parseBlock(lines: YamlLine[], index: number, indent: number, path: string): [unknown, number] {
  const line = lines[index];
  if (!line || line.indent !== indent)
    throw new Error(`${path}: expected a value indented ${indent} spaces`);
  if (line.text === "-" || line.text.startsWith("- ")) return parseList(lines, index, indent, path);
  return parseMap(lines, index, indent, path);
}

function parseMap(
  lines: YamlLine[],
  index: number,
  indent: number,
  path: string,
): [Record<string, unknown>, number] {
  const obj: Record<string, unknown> = {};
  while (index < lines.length && lines[index]!.indent === indent) {
    const text = lines[index]!.text;
    if (text === "-" || text.startsWith("- ")) break;
    const [key, value, next] = parseEntry(lines, index, indent, path);
    if (Object.prototype.hasOwnProperty.call(obj, key))
      throw new Error(`${path}: duplicate key ${JSON.stringify(key)}`);
    obj[key] = value;
    index = next;
  }
  return [obj, index];
}

function parseList(lines: YamlLine[], index: number, indent: number, path: string): [unknown[], number] {
  const items: unknown[] = [];
  while (index < lines.length && lines[index]!.indent === indent) {
    const text = lines[index]!.text;
    if (text !== "-" && !text.startsWith("- ")) break;
    const rest = text === "-" ? "" : text.slice(2).trim();
    index += 1;
    const childIndent = indent + 2;
    if (rest === "") {
      if (index < lines.length && lines[index]!.indent === childIndent) {
        const [value, next] = parseBlock(lines, index, childIndent, path);
        items.push(value);
        index = next;
      } else items.push(null);
      continue;
    }
    const keyed = splitKey(rest);
    if (!keyed) {
      items.push(scalar(rest, path));
      continue;
    }
    const obj: Record<string, unknown> = {};
    if (keyed.rest !== "") obj[keyed.key] = scalar(keyed.rest, path);
    else if (index < lines.length && lines[index]!.indent === childIndent + 2) {
      const [value, next] = parseBlock(lines, index, childIndent + 2, path);
      obj[keyed.key] = value;
      index = next;
    } else obj[keyed.key] = null;
    while (index < lines.length && lines[index]!.indent === childIndent) {
      const child = lines[index]!.text;
      if (child === "-" || child.startsWith("- ")) break;
      const [key, value, next] = parseEntry(lines, index, childIndent, path);
      if (Object.prototype.hasOwnProperty.call(obj, key))
        throw new Error(`${path}: duplicate key ${JSON.stringify(key)}`);
      obj[key] = value;
      index = next;
    }
    items.push(obj);
  }
  return [items, index];
}

function parseEntry(
  lines: YamlLine[],
  index: number,
  indent: number,
  path: string,
): [string, unknown, number] {
  const text = lines[index]!.text;
  const keyed = splitKey(text);
  if (!keyed) throw new Error(`${path}: expected "key: value" but got ${JSON.stringify(text)}`);
  index += 1;
  if (keyed.rest !== "") return [keyed.key, scalar(keyed.rest, path), index];
  if (index >= lines.length || lines[index]!.indent < indent + 2) return [keyed.key, null, index];
  if (lines[index]!.indent !== indent + 2)
    throw new Error(`${path}: nested value under ${keyed.key} must be indented 2 spaces`);
  const [value, next] = parseBlock(lines, index, indent + 2, path);
  return [keyed.key, value, next];
}

function splitKey(text: string): { key: string; rest: string } | null {
  const match = /^([A-Za-z][A-Za-z0-9_-]*):(.*)$/.exec(text);
  if (!match) return null;
  return { key: match[1]!, rest: (match[2] ?? "").trim() };
}

function scalar(text: string, path: string): unknown {
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  if (text === "[]") return [];
  if (text === "{}") return {};
  if ((text.startsWith("[") && text.endsWith("]")) || (text.startsWith("{") && text.endsWith("}"))) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new Error(`${path}: bad quoted string ${JSON.stringify(text)}`, { cause: error });
    }
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2)
    return text.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+$/.test(text)) return Number(text);
  if (/^-?\d+\.\d+$/.test(text)) return Number(text);
  return text;
}
