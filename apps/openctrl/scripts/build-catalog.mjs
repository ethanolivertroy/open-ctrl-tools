#!/usr/bin/env node
// Builds the catalog the site, the Worker, and the MCP server all read.
//
// Sources of truth, in order:
//   1. The monorepo root README tables  -> which packages exist, their stack and one-line summary
//   2. Each package's README.md         -> the full documentation an agent reads
//   3. catalog/<slug>.json (this app)   -> curated, agent-facing metadata (use-when, quickstart, tags)
//   4. SKILL.md files inside packages   -> installable agent skills
//
// Outputs (both gitignored, regenerated on every dev/build/test run):
//   src/data/generated/catalog.json
//   public/.well-known/agent-skills/{index.json, <name>/SKILL.md, <name>.tar.gz}

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = resolve(APP_DIR, '..', '..');
const OVERLAY_DIR = join(APP_DIR, 'catalog');
const OUT_FILE = join(APP_DIR, 'src', 'data', 'generated', 'catalog.json');
const SKILLS_OUT_DIR = join(APP_DIR, 'public', '.well-known', 'agent-skills');
const SITE = JSON.parse(readFileSync(join(APP_DIR, 'src', 'data', 'site.json'), 'utf8'));

const CATEGORIES = ['apps', 'auditors', 'tools', 'skills', 'demos'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '__pycache__']);
const MAX_SKILL_DEPTH = 5;

function fail(message) {
  console.error(`build-catalog: ${message}`);
  process.exit(1);
}

const rootReadmePath = join(REPO_DIR, 'README.md');
if (!existsSync(rootReadmePath) || !CATEGORIES.every((c) => existsSync(join(REPO_DIR, c)))) {
  fail(
    `expected the open-ctrl-tools monorepo at ${REPO_DIR} (README.md plus ${CATEGORIES.join('/, ')}/). ` +
      'This app builds its catalog from the sibling packages, so it must be built from a full checkout.',
  );
}

// --- 1. Root README tables ----------------------------------------------------------------------

function parseRootReadme(markdown) {
  const rows = [];
  const rowPattern = /^\|\s*\[`([^`]+)`\]\(\.\/([a-z]+)\/([^)\s]+)\)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$/;
  for (const line of markdown.split('\n')) {
    const match = rowPattern.exec(line);
    if (!match) continue;
    const [, name, category, dir, stack, summary] = match;
    if (!CATEGORIES.includes(category)) continue;
    rows.push({
      slug: dir,
      name,
      category,
      stack: stack.split('/').map((part) => part.trim()).filter(Boolean),
      summary: summary.trim(),
    });
  }
  return rows;
}

const rootRows = parseRootReadme(readFileSync(rootReadmePath, 'utf8'));
if (rootRows.length === 0) fail('found no package rows in the root README tables.');

// --- 2 + 3. Package READMEs and curated overlays -------------------------------------------------

const OVERLAY_DEFAULTS = {
  title: null,
  tagline: null,
  useWhen: null,
  frameworks: [],
  targets: [],
  interfaces: [],
  requires: [],
  env: [],
  readOnly: null,
  quickstart: [],
  outputs: null,
  mcp: null,
  links: [],
  notes: null,
  supersededBy: null,
  companionOf: null,
  checkoutWith: [],
  skillFiles: {},
};

function readOverlay(slug, category) {
  const file = join(OVERLAY_DIR, `${slug}.json`);
  if (!existsSync(file)) return { ...OVERLAY_DEFAULTS };
  const overlay = JSON.parse(readFileSync(file, 'utf8'));
  if (overlay.slug !== slug) fail(`catalog/${slug}.json has slug "${overlay.slug}".`);
  if (overlay.category !== category) {
    fail(`catalog/${slug}.json says category "${overlay.category}" but the root README lists it under "${category}".`);
  }
  return { ...OVERLAY_DEFAULTS, ...overlay };
}

// --- 4. Skills ---------------------------------------------------------------------------------

function parseFrontmatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!match) return {};
  const data = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!top) continue;
    let value = top[2];
    if (/^[>|][+-]?$/.test(value)) {
      // Folded / literal block scalar: gather the indented lines that follow.
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[(i += 1)].trim());
      value = block.join(' ');
    }
    data[top[1]] = value.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
  }
  return data;
}

function walkFiles(dir, base = dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full, base));
    else if (entry.isFile()) files.push(relative(base, full).split(sep).join('/'));
  }
  return files;
}

/**
 * Files that make up a skill. Skill directories are published verbatim, so inside a git checkout only
 * tracked and not-ignored files count: a stray `.env` or `node_modules` on a developer machine must
 * never end up in a public archive.
 */
function listFiles(dir) {
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .split('\0')
      .filter((file) => file && existsSync(join(dir, file)));
  } catch {
    files = walkFiles(dir);
  }
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function findSkillDirs(dir, depth = 0) {
  if (depth > MAX_SKILL_DEPTH) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (existsSync(join(full, 'SKILL.md'))) found.push(full);
    else found.push(...findSkillDirs(full, depth + 1));
  }
  return found;
}

/** Minimal deterministic ustar writer: regular files only, fixed mtime/owner, no wrapper directory. */
function tarGz(entries) {
  const blocks = [];
  for (const { name, source } of entries) {
    const content = readFileSync(source);
    const header = Buffer.alloc(512);
    const nameBytes = Buffer.from(name, 'utf8');
    if (nameBytes.length > 100) fail(`skill file path too long for tar header: ${name}`);
    nameBytes.copy(header, 0);
    const executable = (statSync(source).mode & 0o111) !== 0;
    header.write(executable ? '0000755\0' : '0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii'); // uid
    header.write('0000000\0', 116, 'ascii'); // gid
    header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write('00000000000\0', 136, 'ascii'); // mtime = 0 for reproducible digests
    header.write('        ', 148, 'ascii'); // checksum placeholder
    header.write('0', 156, 'ascii'); // regular file
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    blocks.push(header, content, Buffer.alloc((512 - (content.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { level: 9 });
}

const sha256 = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

rmSync(SKILLS_OUT_DIR, { recursive: true, force: true });
mkdirSync(SKILLS_OUT_DIR, { recursive: true });

const skills = [];
const skillNames = new Set();

/**
 * `extraDirs` are package-root directories the skill reads but does not contain (references, scripts).
 * They go into the archive beside SKILL.md, at the same relative paths the skill uses for them.
 */
function addSkill(skillDir, packageSlug, packageDir, extraDirs = []) {
  const skillFile = join(skillDir, 'SKILL.md');
  const frontmatter = parseFrontmatter(readFileSync(skillFile, 'utf8'));
  const name = frontmatter.name;
  if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) fail(`${skillFile}: missing or invalid frontmatter "name".`);
  if (!frontmatter.description) fail(`${skillFile}: missing frontmatter "description".`);
  if (skillNames.has(name)) return null; // e.g. a skill mirrored into an agent-specific folder
  skillNames.add(name);

  const entries = listFiles(skillDir).map((file) => ({ name: file, source: join(skillDir, file) }));
  for (const extra of extraDirs) {
    const base = join(packageDir, extra);
    if (!/^[\w.-]+$/.test(extra) || !existsSync(base) || !statSync(base).isDirectory()) {
      fail(`catalog/${packageSlug}.json: skillFiles for "${name}" lists "${extra}", which is not a directory at the package root.`);
    }
    for (const file of listFiles(base)) {
      const entryName = `${extra}/${file}`;
      if (entries.some((entry) => entry.name === entryName)) fail(`${skillFile}: "${entryName}" exists in both the skill and the package root.`);
      entries.push({ name: entryName, source: join(base, file) });
    }
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const files = entries.map((entry) => entry.name);
  const single = files.length === 1;
  let artifact;
  let artifactPath;
  if (single) {
    artifact = readFileSync(skillFile);
    artifactPath = `${name}/SKILL.md`;
    mkdirSync(join(SKILLS_OUT_DIR, name), { recursive: true });
  } else {
    artifact = tarGz(entries);
    artifactPath = `${name}.tar.gz`;
  }
  writeFileSync(join(SKILLS_OUT_DIR, artifactPath), artifact);

  const skill = {
    name,
    description: frontmatter.description,
    package: packageSlug,
    path: relative(REPO_DIR, skillDir).split(sep).join('/'),
    type: single ? 'skill-md' : 'archive',
    url: `/.well-known/agent-skills/${artifactPath}`,
    digest: sha256(artifact),
    files,
    bundles: [...extraDirs],
  };
  skills.push(skill);
  return skill;
}

// --- Assemble ----------------------------------------------------------------------------------

const packages = [];
for (const row of rootRows) {
  const dir = join(REPO_DIR, row.category, row.slug);
  const readmePath = join(dir, 'README.md');
  if (!existsSync(readmePath)) fail(`root README lists ${row.category}/${row.slug} but it has no README.md.`);
  const overlay = readOverlay(row.slug, row.category);
  const packageSkills = findSkillDirs(dir)
    .map((skillDir) => {
      const skillName = parseFrontmatter(readFileSync(join(skillDir, 'SKILL.md'), 'utf8')).name;
      return addSkill(skillDir, row.slug, dir, overlay.skillFiles[skillName] ?? []);
    })
    .filter(Boolean)
    .map(({ name, description, path, type, url, bundles }) => ({ name, description, path, type, url, bundles }));
  for (const skillName of Object.keys(overlay.skillFiles)) {
    if (!packageSkills.some((skill) => skill.name === skillName)) {
      fail(`catalog/${row.slug}.json: skillFiles names "${skillName}", which is not a skill in ${row.category}/${row.slug}.`);
    }
  }

  packages.push({
    slug: row.slug,
    category: row.category,
    path: `${row.category}/${row.slug}`,
    title: overlay.title ?? row.name,
    tagline: overlay.tagline ?? row.summary.replace(/\.$/, ''),
    summary: row.summary,
    stack: row.stack,
    useWhen: overlay.useWhen,
    frameworks: overlay.frameworks,
    targets: overlay.targets,
    interfaces: overlay.interfaces,
    requires: overlay.requires,
    env: overlay.env,
    readOnly: overlay.readOnly,
    quickstart: overlay.quickstart,
    outputs: overlay.outputs,
    mcp: overlay.mcp,
    links: overlay.links,
    notes: overlay.notes,
    supersededBy: overlay.supersededBy,
    companionOf: overlay.companionOf,
    checkoutWith: overlay.checkoutWith,
    skills: packageSkills,
    readme: readFileSync(readmePath, 'utf8').replace(/\r\n/g, '\n').trim(),
  });
}

const slugs = new Set();
for (const pkg of packages) {
  if (slugs.has(pkg.slug)) fail(`duplicate package slug "${pkg.slug}" across categories.`);
  slugs.add(pkg.slug);
}
for (const pkg of packages) {
  for (const dir of pkg.checkoutWith) {
    if (dir !== '*' && (dir === pkg.path || !existsSync(join(REPO_DIR, dir)))) {
      fail(`catalog/${pkg.slug}.json: checkoutWith "${dir}" is not another directory in the repository.`);
    }
  }
  for (const field of ['supersededBy', 'companionOf']) {
    if (pkg[field] && (!slugs.has(pkg[field]) || pkg[field] === pkg.slug)) {
      fail(`catalog/${pkg.slug}.json: ${field} "${pkg[field]}" is not another package.`);
    }
  }
}
for (const file of readdirSync(OVERLAY_DIR)) {
  if (file.endsWith('.json') && !slugs.has(file.slice(0, -5))) {
    fail(`catalog/${file} has no matching row in the root README tables.`);
  }
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: REPO_DIR, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    return null;
  }
}

const catalog = {
  repo: {
    ...SITE.repo,
    commit: git(['rev-parse', '--short', 'HEAD']),
    updated: git(['log', '-1', '--format=%cs']),
  },
  packages,
  skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
};

mkdirSync(dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, `${JSON.stringify(catalog, null, 2)}\n`);

writeFileSync(
  join(SKILLS_OUT_DIR, 'index.json'),
  `${JSON.stringify(
    {
      $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
      skills: catalog.skills.map(({ name, type, description, url, digest }) => ({ name, type, description, url, digest })),
    },
    null,
    2,
  )}\n`,
);

const counts = CATEGORIES.map((c) => `${packages.filter((p) => p.category === c).length} ${c}`).join(', ');
console.log(`build-catalog: ${packages.length} packages (${counts}), ${skills.length} skills -> ${relative(APP_DIR, OUT_FILE)}`);
