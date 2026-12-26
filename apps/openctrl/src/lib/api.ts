// Response bodies for the JSON API. The catalog and package documents are prerendered to static
// files; search is computed per request by the Worker.

import {
  checkoutCommands,
  frameworkFacets,
  interfaceFacets,
  packagePrompt,
  packages,
  packagesIn,
  repo,
  skillInstallCommand,
  skills,
  summaries,
  summarize,
  targetFacets,
} from './catalog';
import { portableReadme } from './documents';
import { searchCatalog, type SearchHit, type SearchOptions } from './search';
import { CATEGORIES, MCP_URL, SITE, SITE_URL } from './site';
import type { CatalogPackage } from './types';

export function catalogResponse() {
  return {
    name: SITE.name,
    description: SITE.description,
    url: SITE_URL,
    guide: `${SITE_URL}/start.md`,
    mcp: MCP_URL,
    license: SITE.license,
    repository: repo,
    count: packages.length,
    categories: CATEGORIES.map((category) => ({
      id: category.id,
      title: category.title,
      description: category.description,
      count: packagesIn(category.id).length,
      url: `${SITE_URL}/${category.id}/`,
      markdownUrl: `${SITE_URL}/${category.id}.md`,
    })),
    facets: { frameworks: frameworkFacets, targets: targetFacets, interfaces: interfaceFacets },
    packages: summaries,
    skills: skills.map((skill) => ({
      name: skill.name,
      description: skill.description,
      package: skill.package,
      path: skill.path,
      type: skill.type,
      url: `${SITE_URL}${skill.url}`,
      digest: skill.digest,
      install: skillInstallCommand(skill),
    })),
  };
}

export function packageResponse(pkg: CatalogPackage) {
  return {
    ...summarize(pkg),
    checkout: checkoutCommands(pkg),
    prompt: packagePrompt(pkg),
    readme: portableReadme(pkg, 'markdown'),
  };
}

export function runSearch(query: string, options: SearchOptions = {}): SearchHit<CatalogPackage>[] {
  return searchCatalog(packages, query, options);
}

export function searchResponse(query: string, hits: SearchHit<CatalogPackage>[]) {
  return {
    query,
    count: hits.length,
    results: hits.map((hit) => ({ score: hit.score, matched: hit.matched, package: summarize(hit.item) })),
  };
}
