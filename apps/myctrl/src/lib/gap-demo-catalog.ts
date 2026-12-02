/**
 * Builds the catalog the gap analysis demo renders. Runs at build time in
 * /assess so the island receives a slim payload (ids, titles, statements)
 * instead of shipping whole framework datasets to the browser.
 *
 * Only public-domain US government standards belong here: the demo is public
 * material, and licensed standards (SOC 2, PCI DSS, ISO) stay out of it.
 */
import { getAllControls, getFrameworkConfig } from '@/data/controls';
import { getFrameworkData } from '@/data/frameworks';
import { isFedRampKSIControl, type Control, type NistCSFControl } from '@/data/types';
import type { DemoFamily, DemoItem, DemoScope } from './gap-demo';

function toFamilies(
  frameworkId: string,
  controls: readonly Control[],
  toItem: (control: Control) => DemoItem,
): DemoFamily[] {
  const names = getFrameworkData(frameworkId).families;
  const byFamily = new Map<string, DemoItem[]>();
  for (const control of controls) {
    const items = byFamily.get(control.family) ?? [];
    items.push(toItem(control));
    byFamily.set(control.family, items);
  }
  // Keep the publisher's family order (CSF functions are not alphabetical).
  const ordered = [...Object.keys(names), ...byFamily.keys()];
  return [...new Set(ordered)]
    .filter((id) => byFamily.has(id))
    .map((id) => ({ id, name: names[id] ?? id, items: byFamily.get(id)! }));
}

function hrefFor(frameworkId: string, control: Control): string {
  return control.url ?? `/frameworks/${frameworkId}`;
}

function buildFedRamp20xScope(impact: 'low' | 'moderate'): DemoScope {
  const frameworkId = 'fedramp-20x-ksi';
  const version = getFrameworkData(frameworkId).framework.version;
  const controls = getAllControls(frameworkId).filter(
    (control) => isFedRampKSIControl(control) && (impact === 'low' ? control.impact_low : control.impact_moderate),
  );
  return {
    id: impact === 'low' ? 'fedramp-20x-low' : 'fedramp-20x-moderate',
    label: impact === 'low' ? 'FedRAMP 20x Class B (Low)' : 'FedRAMP 20x Class C (Moderate)',
    noun: 'KSIs',
    frameworkId,
    frameworkHref: `/frameworks/${frameworkId}`,
    sourceNote: `Key Security Indicators required for ${impact === 'low' ? 'Class B' : 'Class C'} in the FedRAMP Consolidated Rules, release ${version} (“${impact === 'low' ? 'Low' : 'Moderate'}” is legacy shorthand, not a FIPS 199 impact level).`,
    families: toFamilies(frameworkId, controls, (control) => ({
      id: control.control_id,
      title: control.title,
      description: control.description,
      href: hrefFor(frameworkId, control),
    })),
  };
}

function buildCsfScope(): DemoScope {
  const frameworkId = 'nist-csf-v2';
  const config = getFrameworkConfig(frameworkId);
  return {
    id: 'nist-csf-v2',
    label: `${config.name} ${config.version}`,
    noun: 'subcategories',
    frameworkId,
    frameworkHref: `/frameworks/${frameworkId}`,
    sourceNote: 'Subcategory outcomes from the NIST Cybersecurity Framework 2.0.',
    // A CSF subcategory's title is the outcome statement itself, so no separate description.
    families: toFamilies(frameworkId, getAllControls(frameworkId), (control) => {
      const csf = control as NistCSFControl;
      return {
        id: control.control_id,
        title: control.title,
        group: csf.category && csf.category_title ? `${csf.category} ${csf.category_title}` : undefined,
        href: hrefFor(frameworkId, control),
      };
    }),
  };
}

export function buildGapDemoCatalog(): DemoScope[] {
  return [buildFedRamp20xScope('low'), buildFedRamp20xScope('moderate'), buildCsfScope()];
}
