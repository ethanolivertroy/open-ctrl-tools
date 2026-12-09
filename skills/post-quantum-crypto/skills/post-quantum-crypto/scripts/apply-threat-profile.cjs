#!/usr/bin/env node
'use strict';

const { compareFindings, parseArgs, readJsonFile, writeJsonFile } = require('./pqc-lib.cjs');

const VALID_PROFILES = new Set(['accelerated', 'harvest-first']);

function applyThreatProfile(findings, profile, options = {}) {
  if (!VALID_PROFILES.has(profile)) {
    throw new Error(`Unsupported threat profile "${profile}". Expected "accelerated" or "harvest-first".`);
  }
  if (!Array.isArray(findings)) {
    throw new Error('Findings input must be a JSON array');
  }

  let adjustedCount = 0;

  const updated = findings.map((raw) => {
    const rec = structuredClone(raw);
    if (rec.verdict !== 'confirmed' || !rec.severity || !rec.asset) {
      return rec;
    }

    if (profile === 'harvest-first') {
      if (
        rec.asset.function === 'signature' &&
        rec.asset.quantum_status === 'vulnerable' &&
        rec.severity.level === 'high'
      ) {
        rec.severity.base_level = rec.severity.base_level || 'high';
        rec.severity.level = 'medium';
        rec.severity.adjusted_by_threat_profile = true;
        if (!rec.severity.rationale.includes('harvest-first')) {
          rec.severity.rationale = `${rec.severity.rationale} Lowered from high to medium under the harvest-first threat profile (signatures do not carry HNDL confidentiality risk).`;
        }
        adjustedCount += 1;
      }
    } else if (profile === 'accelerated') {
      if (rec.severity.adjusted_by_threat_profile && rec.severity.base_level) {
        rec.severity.level = rec.severity.base_level;
        delete rec.severity.base_level;
        delete rec.severity.adjusted_by_threat_profile;
        rec.severity.rationale = rec.severity.rationale.replace(
          /\s*Lowered from high to medium under the harvest-first threat profile \(signatures do not carry HNDL confidentiality risk\)\./,
          '',
        );
        adjustedCount += 1;
      }
    }

    return rec;
  });

  updated.sort((a, b) => compareFindings(a, b, { smallerKeysFirst: Boolean(options.smallerKeysFirst) }));
  return { findings: updated, adjustedCount };
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0 || !flags.profile) {
    console.log(
      'Usage: node apply-threat-profile.cjs <findings.json> --profile accelerated|harvest-first [--out <file>] [--smaller-keys-first]',
    );
    process.exit(flags.help ? 0 : 1);
  }

  const input = readJsonFile(positionals[0]);
  const { findings, adjustedCount } = applyThreatProfile(input, flags.profile, {
    smallerKeysFirst: Boolean(flags['smaller-keys-first']),
  });

  if (flags.out) {
    writeJsonFile(flags.out, findings);
    console.log(`Applied "${flags.profile}" profile (${adjustedCount} record(s) adjusted) -> ${flags.out}`);
    return;
  }

  process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  applyThreatProfile,
};
