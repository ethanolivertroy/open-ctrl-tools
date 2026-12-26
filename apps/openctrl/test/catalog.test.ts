import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { packages, skills } from '../src/lib/catalog';
import { CATEGORY_IDS, INTERFACE_LABELS } from '../src/lib/site';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(APP, '..', '..');

describe('catalog', () => {
  it('lists every package directory in the repository', () => {
    const onDisk = CATEGORY_IDS.flatMap((category) =>
      readdirSync(join(REPO, category), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(REPO, category, entry.name, 'README.md')))
        .map((entry) => `${category}/${entry.name}`),
    ).sort();
    // A package missing here has no row in the root README tables, which is where the catalog comes from.
    expect(packages.map((pkg) => pkg.path).sort()).toEqual(onDisk);
  });

  it('has curated agent-facing metadata for every package', () => {
    const missing = packages.filter((pkg) => !existsSync(join(APP, 'catalog', `${pkg.slug}.json`))).map((pkg) => pkg.slug);
    expect(missing, 'add apps/openctrl/catalog/<slug>.json for these packages').toEqual([]);
  });

  it.each(packages.map((pkg) => [pkg.slug, pkg] as const))('%s: quickstart commands appear verbatim in its README', (_slug, pkg) => {
    const readmeLines = new Set(pkg.readme.split('\n').map((line) => line.trim()));
    const invented = pkg.quickstart
      .flatMap((step) => step.code.split('\n'))
      .map((line) => line.trim())
      .filter((line) => line && !readmeLines.has(line));
    // The site must never show a command the package's own README does not.
    expect(invented).toEqual([]);
  });

  it.each(packages.map((pkg) => [pkg.slug, pkg] as const))('%s: metadata is well formed', (_slug, pkg) => {
    expect(pkg.title.length).toBeGreaterThan(0);
    expect(pkg.tagline.length).toBeGreaterThan(10);
    expect(pkg.tagline.length).toBeLessThanOrEqual(90);
    expect(pkg.tagline.endsWith('.')).toBe(false);
    expect(pkg.useWhen).toMatch(/^Use when /);
    expect(pkg.stack.length).toBeGreaterThan(0);
    expect(pkg.interfaces.length).toBeGreaterThan(0);
    for (const id of pkg.interfaces) expect(Object.keys(INTERFACE_LABELS)).toContain(id);
    for (const link of pkg.links) expect(link.url).toMatch(/^https:\/\//);
    for (const step of pkg.quickstart) {
      expect(step.label.length).toBeGreaterThan(0);
      expect(step.code.trim().length).toBeGreaterThan(0);
    }
    expect([true, false, null]).toContain(pkg.readOnly);
    for (const dir of pkg.checkoutWith) {
      if (dir !== '*') expect(existsSync(join(REPO, dir)), `checkoutWith ${dir}`).toBe(true);
    }
  });

  it('gives every package that reaches outside its directory a checkout that includes it', () => {
    const missing = packages
      .filter((pkg) => !pkg.checkoutWith.includes('*'))
      .flatMap((pkg) =>
        pkg.quickstart
          .flatMap((step) => [...step.code.matchAll(/(?:^|\s)((?:\.\.\/)+)([\w.-]+\/[\w.-]+)/g)])
          // Only paths that climb to the repository root name another package directory.
          .filter((match) => match[1] === '../../')
          .map((match) => match[2])
          .filter((dir) => !pkg.checkoutWith.includes(dir))
          .map((dir) => `${pkg.slug} needs ${dir}`),
      );
    expect([...new Set(missing)]).toEqual([]);
  });
});

describe('skills', () => {
  const outDir = join(APP, 'public', '.well-known', 'agent-skills');

  /** Skills that work inside a checkout of their package and are not meant to stand alone. */
  const CHECKOUT_BOUND = new Set(['myctrl-local-standards']);

  it('publishes the files a skill reads from its package root', () => {
    const nist = skills.find((skill) => skill.name === 'nist-cybersecurity-skills')!;
    expect(nist.type).toBe('archive');
    for (const file of ['SKILL.md', 'references/800-53/ac.md', 'scripts/lookup.py', 'assets/control-families.json']) {
      expect(nist.files, file).toContain(file);
    }

    // A skill that names a directory which exists at its package root but is missing from its artifact
    // cannot do what its instructions say once it is installed on its own.
    const incomplete = skills
      .filter((skill) => !CHECKOUT_BOUND.has(skill.name))
      .flatMap((skill) => {
        const pkg = packages.find((entry) => entry.slug === skill.package)!;
        const text = readFileSync(join(REPO, skill.path, 'SKILL.md'), 'utf8');
        const dirs = new Set([...text.matchAll(/(?<![\w/.-])(references|scripts|assets)\//g)].map((match) => match[1]));
        return [...dirs]
          .filter((dir) => existsSync(join(REPO, pkg.path, dir)) && !skill.files.some((file) => file.startsWith(`${dir}/`)))
          .map((dir) => `${skill.name} reads ${dir}/ from ${pkg.path}`);
      });
    expect(incomplete, 'list these under skillFiles in the package catalog entry').toEqual([]);
  });

  it('have unique, valid names', () => {
    const names = skills.map((skill) => skill.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(names).toContain('openctrl');
  });

  it.each(skills.map((skill) => [skill.name, skill] as const))('%s: published artifact matches its digest', (_name, skill) => {
    const bytes = readFileSync(join(outDir, skill.url.replace('/.well-known/agent-skills/', '')));
    expect(`sha256:${createHash('sha256').update(bytes).digest('hex')}`).toBe(skill.digest);
    if (skill.type === 'archive') {
      // First tar header: the archive root holds SKILL.md directly, with no wrapper directory.
      const tar = gunzipSync(bytes);
      const names: string[] = [];
      for (let offset = 0; offset + 512 <= tar.length; ) {
        const name = tar.subarray(offset, offset + 100).toString('utf8').replace(/\0.*$/, '');
        if (!name) break;
        const size = Number.parseInt(tar.subarray(offset + 124, offset + 135).toString('ascii'), 8);
        names.push(name);
        offset += 512 + Math.ceil(size / 512) * 512;
      }
      expect(names).toContain('SKILL.md');
      expect(names.sort()).toEqual([...skill.files].sort());
      expect(names.some((name) => name.includes('..') || name.startsWith('/') || name.includes('node_modules'))).toBe(false);
    } else {
      expect(bytes.toString('utf8')).toMatch(/^---\nname: /);
    }
  });

  it('publishes a discovery index that matches the catalog', () => {
    const index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8'));
    expect(index.$schema).toBe('https://schemas.agentskills.io/discovery/0.2.0/schema.json');
    expect(index.skills.map((skill: { name: string }) => skill.name).sort()).toEqual(skills.map((skill) => skill.name).sort());
    for (const entry of index.skills) {
      expect(Object.keys(entry).sort()).toEqual(['description', 'digest', 'name', 'type', 'url']);
      expect(entry.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
  });
});
