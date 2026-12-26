export type CategoryId = 'apps' | 'auditors' | 'tools' | 'skills' | 'demos';

export interface QuickstartStep {
  label: string;
  lang: string;
  code: string;
}

export interface PackageSkillRef {
  name: string;
  description: string;
  /** Repository-relative directory that holds the skill. */
  path: string;
  type: 'skill-md' | 'archive';
  /** Site-relative URL of the published artifact. */
  url: string;
  /** Package-root directories the published archive carries besides the skill's own folder. */
  bundles: string[];
}

export interface CatalogPackage {
  slug: string;
  category: CategoryId;
  /** Repository-relative path, `<category>/<slug>`. Also the site path. */
  path: string;
  title: string;
  tagline: string;
  summary: string;
  stack: string[];
  useWhen: string | null;
  frameworks: string[];
  targets: string[];
  interfaces: string[];
  requires: string[];
  env: { name: string; purpose: string }[];
  /** true: only reads from its target. false: can change remote state. null: not applicable or unstated. */
  readOnly: boolean | null;
  quickstart: QuickstartStep[];
  outputs: string | null;
  mcp: string | null;
  links: { label: string; url: string }[];
  notes: string | null;
  /** Slug of the package that replaces this one, when it is kept only for reference. */
  supersededBy: string | null;
  /** Slug of the package this one is an add-on for (a client, plugin, or demo of it). */
  companionOf: string | null;
  /** Other repository directories this package needs checked out beside it; `*` means the whole repository. */
  checkoutWith: string[];
  skills: PackageSkillRef[];
  readme: string;
}

export interface CatalogSkill extends PackageSkillRef {
  /** Slug of the package the skill ships in. */
  package: string;
  digest: string;
  files: string[];
}

export interface Catalog {
  repo: {
    owner: string;
    name: string;
    url: string;
    branch: string;
    commit: string | null;
    updated: string | null;
  };
  packages: CatalogPackage[];
  skills: CatalogSkill[];
}

/** A package without its README: what list endpoints, cards, and the in-browser index carry. */
export type PackageSummary = Omit<CatalogPackage, 'readme'> & {
  url: string;
  markdownUrl: string;
  jsonUrl: string;
  sourceUrl: string;
};
