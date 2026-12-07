#!/usr/bin/env node
'use strict';

const {
  VERDICT_ORDER,
  compareFindings,
  defaultComplianceForFinding,
  parseArgs,
  readJsonFile,
  writeJsonFile,
} = require('./pqc-lib.cjs');

const EVIDENCE_LEVEL_RANK = {
  live: 0,
  code: 1,
  stated: 2,
};

function evidenceKey(ev) {
  const livePart = typeof ev.live === 'boolean' ? String(ev.live) : '';
  return `${ev.kind}|${ev.repository || ''}|${ev.ref}|${ev.line || ''}|${ev.method || ''}|${livePart}|${ev.observed_at || ''}`;
}

function mergeEvidence(baseList = [], incomingList = []) {
  const seen = new Map();
  for (const ev of [...baseList, ...incomingList]) {
    const key = evidenceKey(ev);
    if (!seen.has(key)) {
      seen.set(key, { ...ev });
    }
  }
  return Array.from(seen.values());
}

function mergeSinglePair(existing, incoming) {
  const existingRank = VERDICT_ORDER[existing.verdict] ?? 99;
  const incomingRank = VERDICT_ORDER[incoming.verdict] ?? 99;

  // Prefer higher-precedence verdict (confirmed > needs_validation > rejected)
  const primary = incomingRank < existingRank ? { ...incoming } : { ...existing };
  const secondary = incomingRank < existingRank ? existing : incoming;

  // Merge evidence arrays
  if (primary.evidence || secondary.evidence) {
    primary.evidence = mergeEvidence(primary.evidence, secondary.evidence);
  }

  // Upgrade evidence_level if combined evidence supports stronger level
  if (primary.evidence_level && secondary.evidence_level) {
    const pRank = EVIDENCE_LEVEL_RANK[primary.evidence_level] ?? 9;
    const sRank = EVIDENCE_LEVEL_RANK[secondary.evidence_level] ?? 9;
    if (sRank < pRank) {
      primary.evidence_level = secondary.evidence_level;
    }
  }

  // Track provenance
  const foundSet = new Set();
  if (primary.found_by) foundSet.add(primary.found_by);
  if (Array.isArray(primary.also_found_by)) primary.also_found_by.forEach((x) => foundSet.add(x));
  if (secondary.found_by) foundSet.add(secondary.found_by);
  if (Array.isArray(secondary.also_found_by)) secondary.also_found_by.forEach((x) => foundSet.add(x));

  if (primary.found_by) {
    foundSet.delete(primary.found_by);
  }
  if (foundSet.size > 0) {
    primary.also_found_by = Array.from(foundSet).sort();
  }

  // Merge related fingerprints
  if (primary.related || secondary.related) {
    const rel = new Set([...(primary.related || []), ...(secondary.related || [])]);
    rel.delete(primary.fingerprint);
    if (rel.size > 0) primary.related = Array.from(rel).sort();
  }

  return primary;
}

function mergeFindingsLists(lists, options = {}) {
  const byFingerprint = new Map();

  for (const list of lists) {
    if (!Array.isArray(list)) {
      throw new Error('Each input file must contain a JSON array of findings');
    }
    for (const rawRecord of list) {
      const record = structuredClone(rawRecord);
      const fp = record.fingerprint;
      if (!fp) {
        throw new Error('Cannot merge finding without a fingerprint');
      }
      if (byFingerprint.has(fp)) {
        byFingerprint.set(fp, mergeSinglePair(byFingerprint.get(fp), record));
      } else {
        byFingerprint.set(fp, record);
      }
    }
  }

  const merged = Array.from(byFingerprint.values()).map((rec) => {
    if (options.enrichCompliance && rec.verdict !== 'rejected' && !rec.compliance) {
      rec.compliance = defaultComplianceForFinding(rec);
    }
    return rec;
  });

  merged.sort((a, b) => compareFindings(a, b, { smallerKeysFirst: options.smallerKeysFirst }));
  return merged;
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log(
      'Usage: node merge-findings.cjs <input1.json> [input2.json ...] [--out <findings.json>] [--smaller-keys-first] [--enrich-compliance]',
    );
    process.exit(flags.help ? 0 : 1);
  }

  const inputs = positionals.map((filePath) => readJsonFile(filePath));
  const merged = mergeFindingsLists(inputs, {
    smallerKeysFirst: Boolean(flags['smaller-keys-first']),
    enrichCompliance: Boolean(flags['enrich-compliance']),
  });

  if (flags.out) {
    writeJsonFile(flags.out, merged);
    console.log(`Merged ${merged.length} finding(s) into ${flags.out}`);
    return;
  }

  process.stdout.write(`${JSON.stringify(merged, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  mergeFindingsLists,
};
