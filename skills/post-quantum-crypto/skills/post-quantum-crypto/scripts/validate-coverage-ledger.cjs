#!/usr/bin/env node
'use strict';

const { isNonEmptyString, isPlainObject, parseArgs, readJsonFile } = require('./pqc-lib.cjs');

const UNIT_ID_RE = /^[a-z0-9][a-z0-9._:-]{0,95}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

const VALID_KINDS = new Set(['repository', 'system', 'vendor', 'dependency']);
const VALID_AREAS = new Set([
  'product',
  'build_and_release',
  'cloud_infrastructure',
  'corporate_systems',
  'vendors',
]);
const VALID_STATUSES = new Set(['audited', 'partial', 'blocked', 'out_of_scope']);
const VALID_EVIDENCE_LEVELS = new Set(['live', 'code', 'stated', 'none']);

const ALLOWED_UNIT_KEYS = new Set([
  'unit_id',
  'kind',
  'area',
  'name',
  'status',
  'evidence_level',
  'modules_examined',
  'exclusions',
  'reason',
  'owner',
  'findings_count',
]);

function validateCoverageLedger(ledger) {
  const errors = [];

  if (!isPlainObject(ledger)) {
    return { valid: false, errors: ['Root value must be a JSON object'] };
  }

  if (ledger.schema_version !== '1.0') {
    errors.push(`schema_version must be "1.0" (got "${ledger.schema_version}")`);
  }
  if (typeof ledger.generated_at !== 'string' || !ISO_DATE_RE.test(ledger.generated_at)) {
    errors.push('generated_at must be an ISO 8601 date string (YYYY-MM-DD...)');
  }
  if (!Array.isArray(ledger.units) || ledger.units.length === 0) {
    errors.push('units must be a non-empty array');
    return { valid: false, errors };
  }

  const seenIds = new Set();

  ledger.units.forEach((unit, idx) => {
    const prefix = `units[${idx}]${unit && unit.unit_id ? ` (${unit.unit_id})` : ''}`;
    if (!isPlainObject(unit)) {
      errors.push(`${prefix}: must be an object`);
      return;
    }

    for (const key of Object.keys(unit)) {
      if (!ALLOWED_UNIT_KEYS.has(key)) {
        errors.push(`${prefix}: unknown property "${key}"`);
      }
    }

    if (!isNonEmptyString(unit.unit_id) || !UNIT_ID_RE.test(unit.unit_id)) {
      errors.push(`${prefix}: unit_id must match ${UNIT_ID_RE}`);
    } else if (seenIds.has(unit.unit_id)) {
      errors.push(`${prefix}: duplicate unit_id "${unit.unit_id}"`);
    } else {
      seenIds.add(unit.unit_id);
    }

    if (!VALID_KINDS.has(unit.kind)) {
      errors.push(`${prefix}: invalid kind "${unit.kind}"`);
    }
    if (!VALID_AREAS.has(unit.area)) {
      errors.push(`${prefix}: invalid area "${unit.area}"`);
    }
    if (!isNonEmptyString(unit.name)) {
      errors.push(`${prefix}: name must be a non-empty string`);
    }
    if (!VALID_STATUSES.has(unit.status)) {
      errors.push(`${prefix}: invalid status "${unit.status}"`);
    }

    if (unit.evidence_level !== undefined && !VALID_EVIDENCE_LEVELS.has(unit.evidence_level)) {
      errors.push(`${prefix}: invalid evidence_level "${unit.evidence_level}"`);
    }

    if (unit.status !== 'audited' && !isNonEmptyString(unit.reason)) {
      errors.push(`${prefix}: status "${unit.status}" requires a non-empty reason`);
    }

    if (unit.modules_examined !== undefined) {
      if (!Array.isArray(unit.modules_examined) || unit.modules_examined.some((m) => !isNonEmptyString(m))) {
        errors.push(`${prefix}: modules_examined must be an array of non-empty strings`);
      }
    }
    if (unit.exclusions !== undefined) {
      if (!Array.isArray(unit.exclusions) || unit.exclusions.some((m) => !isNonEmptyString(m))) {
        errors.push(`${prefix}: exclusions must be an array of non-empty strings`);
      }
    }
    if (unit.findings_count !== undefined && (!Number.isInteger(unit.findings_count) || unit.findings_count < 0)) {
      errors.push(`${prefix}: findings_count must be a non-negative integer`);
    }
  });

  return {
    valid: errors.length === 0,
    count: ledger.units.length,
    errors,
  };
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log('Usage: node validate-coverage-ledger.cjs <coverage-ledger.json>');
    process.exit(flags.help ? 0 : 1);
  }

  const ledger = readJsonFile(positionals[0]);
  const result = validateCoverageLedger(ledger);
  if (!result.valid) {
    console.error(`Coverage ledger validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }

  console.log(`OK: ${result.count} coverage unit(s) validated.`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  validateCoverageLedger,
};
