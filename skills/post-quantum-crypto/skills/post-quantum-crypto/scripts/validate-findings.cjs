#!/usr/bin/env node
'use strict';

const {
  VULNERABLE_FAMILIES,
  PQC_FAMILIES,
  CLASSICAL_FLAWS,
  PRE_STANDARD_PQC_PATTERN,
  isNonEmptyString,
  isPlainObject,
  isClassicalOnlyTargetList,
  parseArgs,
  readJsonFile,
} = require('./pqc-lib.cjs');

const FINGERPRINT_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/;
const AGENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const OID_RE = /^[0-9]+(\.[0-9]+)+$/;

const ENUMS = {
  verdict: new Set(['confirmed', 'needs_validation', 'rejected']),
  scopeKind: new Set(['repository', 'system', 'vendor', 'dependency']),
  family: new Set([
    'RSA', 'ECDSA', 'ECDH', 'EdDSA', 'X25519', 'X448', 'DH', 'DSA', 'ElGamal',
    'ML-KEM', 'ML-DSA', 'SLH-DSA', 'LMS-XMSS', 'HQC', 'FN-DSA', 'hybrid', 'symmetric', 'hash', 'other', 'unknown',
  ]),
  fn: new Set([
    'key_exchange', 'signature', 'public_key_encryption', 'encryption_at_rest',
    'symmetric_encryption', 'hash', 'mac', 'kdf', 'password_hashing', 'other',
  ]),
  quantumStatus: new Set(['vulnerable', 'hybrid', 'post_quantum', 'symmetric_review', 'not_affected', 'unknown']),
  evidenceKind: new Set(['source', 'config', 'observation', 'document', 'internal_document', 'attestation']),
  evidenceLevel: new Set(['live', 'code', 'stated']),
  provisionalBand: new Set(['high', 'medium', 'low']),
  reach: new Set(['single_system', 'multiple_systems', 'organization_wide', 'unknown']),
  hndl: new Set(['yes', 'no', 'unknown', 'not_applicable']),
  lifetime: new Set(['ephemeral', 'short', 'medium', 'long', 'unknown']),
  reachability: new Set(['public', 'partner', 'internal', 'local', 'unknown']),
  control: new Set(['first_party', 'configuration', 'dependency', 'vendor', 'unknown']),
  severityLevel: new Set(['high', 'medium', 'low', 'informational']),
  approach: new Set([
    'enable_hybrid', 'add_pq_alongside_classical', 'replace_with_pq', 'upgrade_dependency',
    'change_configuration', 'vendor_request', 'increase_symmetric_strength', 'retire',
    'accept_risk', 'wait_for_ecosystem',
  ]),
  effort: new Set(['small', 'medium', 'large', 'unknown']),
  remediationStatus: new Set(['open', 'planned', 'approved', 'in_progress', 'remediated', 'accepted_risk', 'blocked']),
  confidence: new Set(['high', 'medium', 'low']),
};

const ALLOWED_TOP_KEYS = new Set([
  'fingerprint', 'verdict', 'title', 'description', 'scope', 'asset', 'evidence',
  'evidence_level', 'provisional_band', 'on_by_default', 'blast_radius', 'exposure',
  'control', 'severity', 'compliance', 'migration', 'remediation_status',
  'remediation_evidence', 'confidence', 'found_by', 'also_found_by', 'verified_by',
  'related', 'blockers', 'validation_plan', 'reason',
]);

const ALLOWED_ASSET_KEYS = new Set([
  'family', 'algorithm', 'parameters', 'key_bits', 'function', 'protocol',
  'quantum_status', 'classical_flaw', 'oid',
]);

function validateEvidenceList(evidence, prefix, errors) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    errors.push(`${prefix}: evidence must be a non-empty array`);
    return { hasLive: false, hasCode: false, hasStated: false };
  }
  let hasLive = false;
  let hasCode = false;
  let hasStated = false;

  evidence.forEach((ev, idx) => {
    const ep = `${prefix}.evidence[${idx}]`;
    if (!isPlainObject(ev)) {
      errors.push(`${ep}: must be an object`);
      return;
    }
    if (!ENUMS.evidenceKind.has(ev.kind)) {
      errors.push(`${ep}: invalid kind "${ev.kind}"`);
    }
    if (!isNonEmptyString(ev.ref)) {
      errors.push(`${ep}: ref must be a non-empty string`);
    }
    if (!isNonEmptyString(ev.description)) {
      errors.push(`${ep}: description must be a non-empty string`);
    }
    if (ev.line !== undefined && (!Number.isInteger(ev.line) || ev.line < 1)) {
      errors.push(`${ep}: line must be a positive integer`);
    }
    if (ev.observed_at !== undefined && (typeof ev.observed_at !== 'string' || !ISO_DATE_RE.test(ev.observed_at))) {
      errors.push(`${ep}: observed_at must be an ISO 8601 date (YYYY-MM-DD...)`);
    }
    if (ev.kind === 'observation') {
      if (!isNonEmptyString(ev.method)) {
        errors.push(`${ep}: observation evidence requires a non-empty method`);
      }
      if (typeof ev.live !== 'boolean') {
        errors.push(`${ep}: observation evidence requires boolean live`);
      }
      if (ev.live === true) hasLive = true;
      else hasCode = true;
    } else if (ev.kind === 'source' || ev.kind === 'config') {
      hasCode = true;
    } else if (ev.kind === 'document' || ev.kind === 'internal_document' || ev.kind === 'attestation') {
      hasStated = true;
    }
  });

  return { hasLive, hasCode, hasStated };
}

function validateFindings(records, options = {}) {
  const errors = [];
  if (!Array.isArray(records)) {
    return { valid: false, errors: ['Root value must be a JSON array of finding records'] };
  }

  const ledgerUnitIds = options.ledger && Array.isArray(options.ledger.units)
    ? new Set(options.ledger.units.map((u) => u.unit_id))
    : null;

  const seenFingerprints = new Set();

  records.forEach((rec, index) => {
    const prefix = `findings[${index}]${rec && rec.fingerprint ? ` (${rec.fingerprint})` : ''}`;
    if (!isPlainObject(rec)) {
      errors.push(`${prefix}: record must be a JSON object`);
      return;
    }

    for (const key of Object.keys(rec)) {
      if (!ALLOWED_TOP_KEYS.has(key)) {
        errors.push(`${prefix}: unknown property "${key}"`);
      }
    }

    // Required base fields
    if (!isNonEmptyString(rec.fingerprint) || !FINGERPRINT_RE.test(rec.fingerprint)) {
      errors.push(`${prefix}: fingerprint must match ${FINGERPRINT_RE}`);
    } else if (seenFingerprints.has(rec.fingerprint)) {
      errors.push(`${prefix}: duplicate fingerprint "${rec.fingerprint}"`);
    } else {
      seenFingerprints.add(rec.fingerprint);
    }

    if (!ENUMS.verdict.has(rec.verdict)) {
      errors.push(`${prefix}: invalid verdict "${rec.verdict}"`);
    }
    if (!isNonEmptyString(rec.title)) {
      errors.push(`${prefix}: title must be a non-empty string`);
    }

    if (!isPlainObject(rec.scope)) {
      errors.push(`${prefix}: scope must be an object`);
    } else {
      if (!ENUMS.scopeKind.has(rec.scope.kind)) {
        errors.push(`${prefix}: invalid scope.kind "${rec.scope.kind}"`);
      }
      if (!isNonEmptyString(rec.scope.name)) {
        errors.push(`${prefix}: scope.name must be a non-empty string`);
      }
      if (!isNonEmptyString(rec.scope.unit)) {
        errors.push(`${prefix}: scope.unit must be a non-empty string`);
      } else if (ledgerUnitIds && !ledgerUnitIds.has(rec.scope.unit)) {
        errors.push(`${prefix}: scope.unit "${rec.scope.unit}" not found in coverage ledger`);
      }
    }

    // Optional agent provenance checks
    if (rec.found_by !== undefined && (typeof rec.found_by !== 'string' || !AGENT_ID_RE.test(rec.found_by))) {
      errors.push(`${prefix}: invalid found_by "${rec.found_by}"`);
    }
    if (rec.verified_by !== undefined && (typeof rec.verified_by !== 'string' || !AGENT_ID_RE.test(rec.verified_by))) {
      errors.push(`${prefix}: invalid verified_by "${rec.verified_by}"`);
    }
    if (rec.also_found_by !== undefined) {
      if (!Array.isArray(rec.also_found_by) || rec.also_found_by.some((a) => typeof a !== 'string' || !AGENT_ID_RE.test(a))) {
        errors.push(`${prefix}: also_found_by must be an array of valid agent IDs`);
      }
    }

    // Verdict-specific rules
    if (rec.verdict === 'rejected') {
      if (!isNonEmptyString(rec.reason)) {
        errors.push(`${prefix}: rejected records require a non-empty reason`);
      }
      if (rec.severity !== undefined) {
        errors.push(`${prefix}: rejected records must not include severity`);
      }
      if (rec.provisional_band !== undefined) {
        errors.push(`${prefix}: rejected records must not include provisional_band`);
      }
      return;
    }

    // Both confirmed and needs_validation require asset and evidence
    if (!isPlainObject(rec.asset)) {
      errors.push(`${prefix}: asset must be an object`);
    } else {
      for (const aKey of Object.keys(rec.asset)) {
        if (!ALLOWED_ASSET_KEYS.has(aKey)) {
          errors.push(`${prefix}: unknown asset property "${aKey}"`);
        }
      }
      if (!ENUMS.family.has(rec.asset.family)) {
        errors.push(`${prefix}: invalid asset.family "${rec.asset.family}"`);
      }
      if (!isNonEmptyString(rec.asset.algorithm)) {
        errors.push(`${prefix}: asset.algorithm must be a non-empty string`);
      }
      if (!ENUMS.fn.has(rec.asset.function)) {
        errors.push(`${prefix}: invalid asset.function "${rec.asset.function}"`);
      }
      if (!ENUMS.quantumStatus.has(rec.asset.quantum_status)) {
        errors.push(`${prefix}: invalid asset.quantum_status "${rec.asset.quantum_status}"`);
      }
      if (rec.asset.classical_flaw !== undefined && !CLASSICAL_FLAWS.has(rec.asset.classical_flaw)) {
        errors.push(`${prefix}: invalid asset.classical_flaw "${rec.asset.classical_flaw}"`);
      }
      if (rec.asset.oid !== undefined && (typeof rec.asset.oid !== 'string' || !OID_RE.test(rec.asset.oid))) {
        errors.push(`${prefix}: asset.oid must be a valid dotted ASN.1 OID`);
      }
      if (rec.asset.key_bits !== undefined && rec.asset.key_bits !== null) {
        if (!Number.isInteger(rec.asset.key_bits) || rec.asset.key_bits < 1) {
          errors.push(`${prefix}: asset.key_bits must be a positive integer or null`);
        }
      }
      if (rec.verdict === 'confirmed' && rec.asset.quantum_status === 'unknown') {
        errors.push(`${prefix}: confirmed records cannot have quantum_status "unknown"`);
      }
      if (VULNERABLE_FAMILIES.has(rec.asset.family) && rec.asset.quantum_status === 'post_quantum') {
        errors.push(`${prefix}: classical family "${rec.asset.family}" cannot have quantum_status "post_quantum"`);
      }
      if (PQC_FAMILIES.has(rec.asset.family) && rec.asset.quantum_status === 'vulnerable') {
        errors.push(`${prefix}: PQC family "${rec.asset.family}" cannot have quantum_status "vulnerable"`);
      }
      if (
        isNonEmptyString(rec.asset.algorithm) &&
        PRE_STANDARD_PQC_PATTERN.test(rec.asset.algorithm) &&
        rec.asset.quantum_status === 'post_quantum'
      ) {
        errors.push(
          `${prefix}: pre-standard PQC draft "${rec.asset.algorithm}" is wire-incompatible with finalized FIPS 203/204/RFC 10024 and cannot be marked quantum_status "post_quantum"`,
        );
      }
    }

    const evStats = validateEvidenceList(rec.evidence, prefix, errors);

    if (!ENUMS.evidenceLevel.has(rec.evidence_level)) {
      errors.push(`${prefix}: evidence_level must be one of live, code, stated`);
    } else {
      if (rec.evidence_level === 'live' && !evStats.hasLive) {
        errors.push(`${prefix}: evidence_level "live" requires at least one observation with live: true`);
      }
      if (rec.evidence_level === 'code' && !evStats.hasCode && !evStats.hasLive) {
        errors.push(`${prefix}: evidence_level "code" requires source, config, or observation evidence`);
      }
    }

    if (rec.verdict === 'needs_validation') {
      if (!ENUMS.provisionalBand.has(rec.provisional_band)) {
        errors.push(`${prefix}: needs_validation records require provisional_band (high, medium, or low)`);
      }
      if (rec.severity !== undefined) {
        errors.push(`${prefix}: needs_validation records must use provisional_band instead of severity`);
      }
      if (!Array.isArray(rec.validation_plan) || rec.validation_plan.length === 0) {
        errors.push(`${prefix}: needs_validation records require a non-empty validation_plan array`);
      }
      return;
    }

    // Confirmed record rules
    if (rec.provisional_band !== undefined) {
      errors.push(`${prefix}: confirmed records must not set provisional_band`);
    }

    if (rec.asset && rec.asset.quantum_status === 'vulnerable') {
      if (!Object.prototype.hasOwnProperty.call(rec.asset, 'key_bits')) {
        errors.push(`${prefix}: confirmed vulnerable records must include asset.key_bits (integer or null)`);
      }
    }

    if (!isPlainObject(rec.severity)) {
      errors.push(`${prefix}: confirmed records require severity`);
    } else {
      if (!ENUMS.severityLevel.has(rec.severity.level)) {
        errors.push(`${prefix}: invalid severity.level "${rec.severity.level}"`);
      }
      if (!isNonEmptyString(rec.severity.rationale)) {
        errors.push(`${prefix}: severity.rationale must be a non-empty string`);
      }
      if (
        rec.asset &&
        (rec.asset.quantum_status === 'hybrid' || rec.asset.quantum_status === 'post_quantum') &&
        !rec.asset.classical_flaw &&
        rec.severity.level !== 'informational'
      ) {
        errors.push(`${prefix}: already hybrid/post_quantum records without classical_flaw must have severity.level "informational"`);
      }
    }

    if (!isPlainObject(rec.exposure)) {
      errors.push(`${prefix}: confirmed records require exposure`);
    } else {
      if (!ENUMS.hndl.has(rec.exposure.harvest_now_decrypt_later)) {
        errors.push(`${prefix}: invalid exposure.harvest_now_decrypt_later`);
      }
      if (!ENUMS.lifetime.has(rec.exposure.data_lifetime)) {
        errors.push(`${prefix}: invalid exposure.data_lifetime`);
      }
      if (!isNonEmptyString(rec.exposure.rationale)) {
        errors.push(`${prefix}: exposure.rationale must be a non-empty string`);
      }
      if (
        rec.asset &&
        rec.asset.function === 'signature' &&
        rec.exposure.harvest_now_decrypt_later === 'yes'
      ) {
        errors.push(`${prefix}: signature assets are not subject to harvest-now-decrypt-later (use "not_applicable")`);
      }
    }

    if (!isPlainObject(rec.blast_radius)) {
      errors.push(`${prefix}: confirmed records require blast_radius`);
    } else {
      if (!ENUMS.reach.has(rec.blast_radius.reach)) {
        errors.push(`${prefix}: invalid blast_radius.reach "${rec.blast_radius.reach}"`);
      }
      if (!isNonEmptyString(rec.blast_radius.rationale)) {
        errors.push(`${prefix}: blast_radius.rationale must be a non-empty string`);
      }
    }

    if (!ENUMS.control.has(rec.control)) {
      errors.push(`${prefix}: confirmed records require valid control`);
    }

    const requiresMigration =
      rec.asset &&
      (rec.asset.quantum_status === 'vulnerable' ||
        ((rec.asset.quantum_status === 'symmetric_review' || Boolean(rec.asset.classical_flaw)) &&
          rec.severity &&
          rec.severity.level !== 'informational'));

    if (requiresMigration) {
      if (!isPlainObject(rec.migration)) {
        const reasonLabel = rec.asset.classical_flaw
          ? `${rec.asset.quantum_status} (classical_flaw: ${rec.asset.classical_flaw})`
          : rec.asset.quantum_status;
        errors.push(`${prefix}: confirmed ${reasonLabel} records require migration`);
      } else {
        if (!Array.isArray(rec.migration.target) || rec.migration.target.length === 0) {
          errors.push(`${prefix}: migration.target must be a non-empty array`);
        } else if (isClassicalOnlyTargetList(rec.migration.target)) {
          errors.push(
            `${prefix}: migration.target cannot list classical-only algorithms (${rec.migration.target.join(', ')}); use a PQC or hybrid target and put interim classical upgrades in migration.stopgap`,
          );
        }
        if (!ENUMS.approach.has(rec.migration.approach)) {
          errors.push(`${prefix}: invalid migration.approach "${rec.migration.approach}"`);
        }
        if (!Array.isArray(rec.migration.steps) || rec.migration.steps.length === 0) {
          errors.push(`${prefix}: migration.steps must be a non-empty array`);
        }
        if (!ENUMS.effort.has(rec.migration.effort)) {
          errors.push(`${prefix}: invalid migration.effort "${rec.migration.effort}"`);
        }
        if (rec.migration.stopgap !== undefined) {
          if (
            !isPlainObject(rec.migration.stopgap) ||
            !isNonEmptyString(rec.migration.stopgap.change) ||
            !isNonEmptyString(rec.migration.stopgap.reason)
          ) {
            errors.push(`${prefix}: migration.stopgap requires non-empty change and reason`);
          }
        }
      }
    }

    if (rec.remediation_status !== undefined && !ENUMS.remediationStatus.has(rec.remediation_status)) {
      errors.push(`${prefix}: invalid remediation_status "${rec.remediation_status}"`);
    }
    if (rec.remediation_status === 'remediated' && !isNonEmptyString(rec.remediation_evidence)) {
      errors.push(`${prefix}: remediation_status "remediated" requires non-empty remediation_evidence`);
    }
  });

  return {
    valid: errors.length === 0,
    count: records.length,
    errors,
  };
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log('Usage: node validate-findings.cjs <findings.json> [--ledger <coverage-ledger.json>]');
    process.exit(flags.help ? 0 : 1);
  }

  const findings = readJsonFile(positionals[0]);
  const ledger = typeof flags.ledger === 'string' ? readJsonFile(flags.ledger) : null;
  const result = validateFindings(findings, { ledger });

  if (!result.valid) {
    console.error(`Validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }

  console.log(`OK: ${result.count} finding record(s) validated.`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  validateFindings,
};
