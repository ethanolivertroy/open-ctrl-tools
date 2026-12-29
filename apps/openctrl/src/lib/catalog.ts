import catalogData from '../data/generated/catalog.json';
import { CATEGORY_IDS, REPO, SITE_URL, skillInstallCommand } from './site';
import type { Catalog, CatalogPackage, CatalogSkill, CategoryId, PackageSummary } from './types';

const catalog = catalogData as unknown as Catalog;

const categoryRank = (category: CategoryId) => CATEGORY_IDS.indexOf(category);

/** All packages, ordered by category (see CATEGORIES) and then by slug. */
export const packages: CatalogPackage[] = [...catalog.packages].sort(
  (a, b) => categoryRank(a.category) - categoryRank(b.category) || a.slug.localeCompare(b.slug),
);
export const skills: CatalogSkill[] = catalog.skills;
export const repo = catalog.repo;

const bySlug = new Map(packages.map((pkg) => [pkg.slug, pkg]));

export function getPackage(slug: string): CatalogPackage | undefined {
  return bySlug.get(slug.trim().toLowerCase().replace(/^.*\//, ''));
}

export function packagesIn(category: CategoryId): CatalogPackage[] {
  return packages.filter((pkg) => pkg.category === category);
}

// --- URLs ----------------------------------------------------------------------------------------

export const pagePath = (pkg: Pick<CatalogPackage, 'path'>) => `/${pkg.path}/`;
export const markdownPath = (pkg: Pick<CatalogPackage, 'path'>) => `/${pkg.path}.md`;
export const jsonPath = (pkg: Pick<CatalogPackage, 'slug'>) => `/api/v1/packages/${pkg.slug}.json`;
export const sourceUrl = (pkg: Pick<CatalogPackage, 'path'>) => `${REPO.url}/tree/${REPO.branch}/${pkg.path}`;

export function summarize(pkg: CatalogPackage): PackageSummary {
  const { readme: _readme, ...rest } = pkg;
  return {
    ...rest,
    url: `${SITE_URL}${pagePath(pkg)}`,
    markdownUrl: `${SITE_URL}${markdownPath(pkg)}`,
    jsonUrl: `${SITE_URL}${jsonPath(pkg)}`,
    sourceUrl: sourceUrl(pkg),
  };
}

export const summaries: PackageSummary[] = packages.map(summarize);

export { skillInstallCommand };

// --- Things an agent needs spelled out ---------------------------------------------------------------

/** True when the package reads the rest of the repository, so a sparse checkout would break it. */
export const needsFullCheckout = (pkg: Pick<CatalogPackage, 'checkoutWith'>): boolean => pkg.checkoutWith.includes('*');

/**
 * Sparse checkout of a single package, so nobody clones the whole monorepo to run one script. Packages
 * that read sibling directories get those too, and one that reads the whole repository gets a full clone.
 */
export function checkoutCommands(pkg: Pick<CatalogPackage, 'path' | 'checkoutWith'>): string {
  if (needsFullCheckout(pkg)) {
    return [`git clone --depth 1 ${REPO.url}.git`, `cd ${REPO.name}/${pkg.path}`].join('\n');
  }
  return [
    `git clone --depth 1 --filter=blob:none --sparse ${REPO.url}.git`,
    `cd ${REPO.name}`,
    `git sparse-checkout set ${[pkg.path, ...pkg.checkoutWith].join(' ')}`,
    `cd ${pkg.path}`,
  ].join('\n');
}

/** One sentence saying what the checkout fetches, for the line above the commands. */
export function checkoutNote(pkg: Pick<CatalogPackage, 'checkoutWith'>): string {
  if (needsFullCheckout(pkg)) return 'This package reads the rest of the repository, so it needs a full clone:';
  if (pkg.checkoutWith.length) {
    return `The repository is a monorepo. A sparse checkout fetches only this package and what it needs from ${pkg.checkoutWith.join(', ')}:`;
  }
  return 'The repository is a monorepo. A sparse checkout fetches only this package:';
}

export function packagePrompt(pkg: Pick<CatalogPackage, 'path' | 'slug'>): string {
  return `Read ${SITE_URL}${markdownPath(pkg)}, then help me set up and run ${pkg.slug} step by step.`;
}

/** Always says something: a reader about to run a tool against a live system should not have to notice a gap. */
export function remoteChangeLabel(readOnly: boolean | null): string {
  if (readOnly === true) return 'Read-only against its target system';
  if (readOnly === false) return 'Can change remote state: confirm with the user before running';
  return 'Not stated: ask before running it against a live system';
}

// --- Facets --------------------------------------------------------------------------------------

function countValues(pick: (pkg: CatalogPackage) => string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const pkg of packages) for (const value of pick(pkg)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export const frameworkFacets = countValues((pkg) => pkg.frameworks);
export const targetFacets = countValues((pkg) => pkg.targets);
export const interfaceFacets = countValues((pkg) => pkg.interfaces);
