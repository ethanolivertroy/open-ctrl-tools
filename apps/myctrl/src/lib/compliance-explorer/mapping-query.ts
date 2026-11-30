import { FRAMEWORK_CONFIGS, getBasePath } from '@/data/framework-configs';
import {
  getBridgeTargetsForControl,
  getControlUrl,
  getCrossFrameworkMappingsFromIndex,
  loadCrosswalkIndex,
  type CrossFrameworkMapping,
  type CrosswalkIndexPayload,
} from '@/lib/client-framework-data';
import { slugifyControlId } from '@/lib/slugify';
import { normalizeControlId } from '@/lib/search/control-id';
import { PREFIX_MAP } from '@/lib/search-constants';
import { mappingSource, type MappingSource } from './mapping-sources';

export interface MappingRef {
  frameworkId: string;
  controlId: string;
}
export interface MappingControl extends MappingRef {
  href: string;
}
export interface MappingGroup {
  frameworkId: string;
  controls: MappingControl[];
  source: MappingSource;
  derived: boolean;
}
export type MappingAnswer =
  | { kind: 'notice'; message: string }
  | { kind: 'frameworks'; from: string; to: string }
  | { kind: 'control'; control: MappingControl; groups: MappingGroup[] }
  | {
      kind: 'pair';
      left: MappingControl;
      right: MappingControl;
      relationship: 'direct' | 'derived' | 'none';
      source?: MappingSource;
    };

export function frameworkName(id: string) {
  return FRAMEWORK_CONFIGS[id]?.name || id;
}

export function isMappingQuestion(text: string): boolean {
  return /\b(?:cross[- ]?(?:walks?|mapp?ings?)|map(?:s|ped|ping|pings)?(?![-.])|(?:corresponds?|relates?|related)\s+to|aligns?\s+with|relationship\s+between|equivalent(?:s|\s+to)?)\b/i.test(
    text,
  );
}

// Treat the legal citation spellings as aliases while retaining each published ID in results.
function mappingId(id: string) {
  return normalizeControlId(id.replace(/^art(?:icle)?\.?\s+(?=\d)/i, 'Article '));
}

export function makeMappingCatalog(
  index: CrosswalkIndexPayload,
  published: Record<string, string[]>,
) {
  const byCode = new Map<string, Map<string, MappingControl>>();
  function add(frameworkId: string, controlId: string, hasPage: boolean) {
    const code = mappingId(controlId);
    const candidates = byCode.get(code) ?? new Map<string, MappingControl>();
    if (!hasPage && candidates.has(frameworkId)) return;
    const base = `${getBasePath(frameworkId)}/${frameworkId}`;
    let href = base;
    if (hasPage) href = getControlUrl(frameworkId, controlId);
    else if (
      published[frameworkId] &&
      frameworkId === 'nist-csf-v2' &&
      /^[A-Z]{2}(\.[A-Z]{2})?$/.test(controlId)
    ) {
      href = `${base}/family/${controlId.slice(0, 2).toLowerCase()}`;
    }
    candidates.set(frameworkId, { frameworkId, controlId, href });
    byCode.set(code, candidates);
  }
  for (const [fw, ids] of Object.entries(published)) for (const id of ids) add(fw, id, true);
  for (const [a, b, forward, reverse] of index.pairs) {
    for (const [id, targets] of Object.entries(forward)) {
      add(a, id, false);
      for (const target of targets) add(b, target, false);
    }
    for (const [id, targets] of Object.entries(reverse)) {
      add(b, id, false);
      for (const target of targets) add(a, target, false);
    }
  }
  for (const [fw, toBridge, fromBridge] of index.bridge) {
    for (const id of Object.keys(toBridge)) add(fw, id, false);
    for (const ids of Object.values(fromBridge)) for (const id of ids) add(fw, id, false);
  }
  return { index, byCode };
}
export type MappingCatalog = ReturnType<typeof makeMappingCatalog>;

let catalogPromise: Promise<MappingCatalog> | undefined;
export function loadMappingCatalog(): Promise<MappingCatalog> {
  catalogPromise ??= Promise.all([
    loadCrosswalkIndex(),
    fetch('/data/mapping-controls.json').then(async (res) => {
      if (!res.ok) throw new Error('Could not load control identifiers.');
      return (await res.json()) as Record<string, string[]>;
    }),
  ])
    .then(([index, ids]) => makeMappingCatalog(index, ids))
    .catch((error) => {
      catalogPromise = undefined;
      throw error;
    });
  return catalogPromise;
}

export function findMappingControl(catalog: MappingCatalog, ref: MappingRef) {
  const exact = catalog.byCode.get(mappingId(ref.controlId))?.get(ref.frameworkId);
  if (exact) return exact;
  // A voice session opened from a document supplies its URL slug.
  for (const candidates of catalog.byCode.values()) {
    const item = candidates.get(ref.frameworkId);
    if (item && slugifyControlId(item.controlId) === ref.controlId.toLowerCase()) return item;
  }
  return undefined;
}

export function lookupMappings(
  catalog: MappingCatalog,
  from: MappingRef,
  to?: MappingRef,
  targetFramework?: string,
): MappingAnswer {
  const left = findMappingControl(catalog, from);
  if (!left)
    return {
      kind: 'notice',
      message: `Unknown control ${from.controlId} in ${frameworkName(from.frameworkId)}.`,
    };
  const mappingsFor = (ref: MappingControl) =>
    getCrossFrameworkMappingsFromIndex({ index: catalog.index, ...ref });
  const groups = mappingsFor(left);
  const isDerived = (ref: MappingControl, group: CrossFrameworkMapping) =>
    Boolean(group.derived || [ref.frameworkId, group.frameworkId].includes('kubernetes-stig-v2r4'));
  if (to) {
    const right = findMappingControl(catalog, to);
    if (!right)
      return {
        kind: 'notice',
        message: `Unknown control ${to.controlId} in ${frameworkName(to.frameworkId)}.`,
      };
    const includes = (group: CrossFrameworkMapping, ref: MappingControl) =>
      group.frameworkId === ref.frameworkId &&
      group.controlIds.some((id) => mappingId(id) === mappingId(ref.controlId));
    const match =
      groups.find((group) => includes(group, right)) ??
      mappingsFor(right).find((group) => includes(group, left));
    const recordedPair = catalog.index.pairs.some(
      ([a, b]) =>
        (a === left.frameworkId && b === right.frameworkId) ||
        (b === left.frameworkId && a === right.frameworkId),
    );
    // A direct mapping to another control in this framework can hide a
    // bridge group in the one-control summary. Check the exact target here.
    const bridgeMatch =
      !match &&
      getBridgeTargetsForControl(
        catalog.index,
        left.frameworkId,
        left.controlId,
        right.frameworkId,
      ).some((id) => mappingId(id) === mappingId(right.controlId));
    const derived =
      bridgeMatch ||
      Boolean(
        match &&
        (match.derived || [left.frameworkId, right.frameworkId].includes('kubernetes-stig-v2r4')),
      );
    return {
      kind: 'pair',
      left,
      right,
      relationship: derived ? 'derived' : match ? 'direct' : 'none',
      source:
        match || derived || recordedPair
          ? mappingSource(left.frameworkId, right.frameworkId, derived)
          : undefined,
    };
  }
  return {
    kind: 'control',
    control: left,
    groups: groups
      .filter((group) => !targetFramework || group.frameworkId === targetFramework)
      .map((group) => ({
        frameworkId: group.frameworkId,
        controls: group.controlIds.map((controlId) =>
          findMappingControl(catalog, { frameworkId: group.frameworkId, controlId })!,
        ),
        source: mappingSource(left.frameworkId, group.frameworkId, isDerived(left, group)),
        derived: isDerived(left, group),
      })),
  };
}

// Match whole framework names before abbreviations, so the version in
// "CSF 2.0" or "NIST 800-53" cannot become a second control.
const aliases = new Map<string, string>();
for (const [name, id] of Object.entries(PREFIX_MAP)) aliases.set(name, id);
for (const [id, config] of Object.entries(FRAMEWORK_CONFIGS)) {
  aliases.set(id, id);
  if (!aliases.has(config.name.toLowerCase())) aliases.set(config.name.toLowerCase(), id);
}
for (const [name, id] of Object.entries({
  'nist 800-53': 'nist-800-53-r5',
  '800-53': 'nist-800-53-r5',
  'csf 2.0': 'nist-csf-v2',
  'nist csf 2.0': 'nist-csf-v2',
  'pci-dss': 'pci-dss-v4',
  'pci dss v4.0.1': 'pci-dss-v4',
  'pci-dss v4.0.1': 'pci-dss-v4',
  fedramp: 'fedramp-rev5',
  'nist 800-171': 'nist-800-171-r2',
  'nist 800-53 rev 5': 'nist-800-53-r5',
  'nist sp 800-53 rev 5': 'nist-800-53-r5',
  'nist ai rmf 1.0': 'nist-ai-rmf',
  'ai rmf': 'nist-ai-rmf',
  'cmmc 2.0': 'cmmc-v2',
  'cmmc v2': 'cmmc-v2',
  'cis v8': 'cis-controls-v8',
  'fedramp 20x': 'fedramp-20x-ksi',
  'iso 42001': 'iso-42001',
  'iso 23894': 'iso-23894',
  'iso 27001:2022': 'iso-27001-2022',
}))
  aliases.set(name, id);
const escapedNames = [...aliases.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const frameworkPattern = new RegExp(`(?<![\\w.-])(?:${escapedNames.join('|')})(?![\\w.-])`, 'gi');
const identifierPattern =
  /\bart(?:icle)?\.?\s+\d+(?:\([\da-z]+\))*|(?:§\s*)?[a-z\d]+(?:[._/-][a-z\d]+)*(?:\s*(?:\([a-z\d]+\)|\[[a-z\d]+\]))*/gi;

// Speech recognizers often dictate "AC two" or "PR dot AA zero one".
// Keep these substitutions inside control-shaped phrases.
function normalizeSpokenIds(text: string): string {
  const digits: Record<string, string> = {
    zero: '0',
    oh: '0',
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9',
    ten: '10',
  };
  const number = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((word) => digits[word] ?? word)
      .join('');
  const spokenNumber =
    '(?:[0-9]+|(?:zero |oh )?(?:zero|one|two|three|four|five|six|seven|eight|nine|ten))';
  const nistId = new RegExp(
    `\\b(AC|AT|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|PT|RA|SA|SC|SI|SR)\\s+(?:dash )?(${spokenNumber})\\b`,
    'gi',
  );
  const csfId = new RegExp(
    `\\b(GV|ID|PR|DE|RS|RC)(?:\\s+(?:dot\\s+)?|\\.)([a-z]{2})(?:\\s+(?:dash\\s+)?|-)(${spokenNumber})\\b`,
    'gi',
  );
  return text
    .replace(csfId, (_, fn, category, num) => `${fn}.${category}-${number(num)}`)
    .replace(nistId, (_, family, num) => `${family}-${number(num)}`);
}

export function answerMappingQuestion(
  question: string,
  catalog: MappingCatalog,
  hints: MappingRef[] = [],
): MappingAnswer {
  question = normalizeSpokenIds(question.replace(/[‐‑–—]/g, '-'));
  const mentions = [...question.matchAll(frameworkPattern)].map((match) => ({
    id: aliases.get(match[0].toLowerCase())!,
    start: match.index!,
    end: match.index! + match[0].length,
  }));
  const withoutFrameworks = question.replace(frameworkPattern, (name) => ' '.repeat(name.length));
  const refs: MappingControl[] = [];
  for (const match of withoutFrameworks.matchAll(identifierPattern)) {
    const raw = match[0].trim();
    if (!/\d/.test(raw) && !/^[A-Z][A-Z.]{1,5}$/.test(raw) && !/^KSI-/i.test(raw)) continue;
    const choices = catalog.byCode.get(mappingId(raw));
    if (!choices) {
      if (/\d/.test(raw) && /[a-z.(\-]/i.test(raw))
        return {
          kind: 'notice',
          message: `I couldn’t find ${raw}. Check the control ID or include its framework.`,
        };
      continue;
    }
    const start = match.index!,
      end = start + match[0].length;
    const before = mentions.find(
      (m) =>
        m.end <= start &&
        /^\s*(?:control|requirement|clause)?\s*$/i.test(question.slice(m.end, start)),
    );
    const after = mentions.find(
      (m) => m.start >= end && /^\s+(?:in|from|of)\s+$/i.test(question.slice(end, m.start)),
    );
    const fw = (before ?? after)?.id;
    const hinted = hints.find(
      (hint) =>
        mappingId(hint.controlId) === mappingId(raw) &&
        !refs.some(
          (ref) =>
            ref.frameworkId === hint.frameworkId &&
            mappingId(ref.controlId) === mappingId(raw),
        ),
    );
    const ref = fw
      ? choices.get(fw)
      : hinted
        ? choices.get(hinted.frameworkId)
        : choices.size === 1
          ? choices.values().next().value
          : choices.get('nist-800-53-r5');
    if (!ref)
      return {
        kind: 'notice',
        message: fw
          ? `I couldn’t find ${raw} in ${frameworkName(fw)}.`
          : `Which framework contains ${raw}? Include a framework name, such as ${frameworkName(choices.keys().next().value!)}.`,
      };
    if (!refs.some((item) => item === ref)) refs.push(ref);
  }
  const frameworks = [...new Set(mentions.map((m) => m.id))];
  if (!refs.length && frameworks.length === 2)
    return { kind: 'frameworks', from: frameworks[0], to: frameworks[1] };
  if (!refs.length || refs.length > 2)
    return {
      kind: 'notice',
      message: 'Include one control ID to see its mappings, or two to check their relationship.',
    };
  const target = frameworks.find((id) => id !== refs[0].frameworkId);
  if (
    refs.length === 1 &&
    !target &&
    /\bbetween\b.*\band\b|\b(?:map(?:s)? to|and)\s+\S+/i.test(question)
  ) {
    return {
      kind: 'notice',
      message: 'Include the second control ID or the name of the target framework.',
    };
  }
  return lookupMappings(catalog, refs[0], refs[1], target);
}

export function mappingSummary(answer: MappingAnswer): string {
  if (answer.kind === 'notice') return answer.message;
  if (answer.kind === 'frameworks')
    return `Mappings between ${frameworkName(answer.from)} and ${frameworkName(answer.to)}`;
  if (answer.kind === 'control')
    return answer.groups.length
      ? `${answer.control.controlId} has mappings in ${answer.groups.map((g) => frameworkName(g.frameworkId)).join(', ')}.`
      : `No recorded mappings found for ${answer.control.controlId} in this lookup.`;
  if (answer.relationship === 'none') return 'No direct mapping found in the crosswalk data.';
  return answer.relationship === 'direct'
    ? 'Direct mapping found.'
    : 'An indirect mapping connects these controls.';
}

export const VOICE_MAPPING_EVENT = 'myctrl:voice-mapping';
export function showVoiceMapping(question: string, answer: MappingAnswer) {
  document.dispatchEvent(new CustomEvent(VOICE_MAPPING_EVENT, { detail: { question, answer } }));
}
