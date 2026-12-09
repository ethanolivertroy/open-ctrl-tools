'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateFindings } = require(
  '../skills/post-quantum-crypto/scripts/validate-findings.cjs',
);

function makeConfirmedFinding(overrides = {}) {
  return {
    fingerprint: 'repo:demo:key_exchange:tls-x25519',
    verdict: 'confirmed',
    title: 'TLS listener uses classical X25519',
    scope: { kind: 'repository', name: 'demo', unit: 'repo:demo' },
    asset: {
      family: 'X25519',
      algorithm: 'X25519',
      key_bits: 256,
      function: 'key_exchange',
      protocol: 'TLS 1.3',
      quantum_status: 'vulnerable',
    },
    evidence: [
      { kind: 'config', ref: 'nginx.conf', line: 10, description: 'Classical curve configured.' },
    ],
    evidence_level: 'code',
    on_by_default: true,
    blast_radius: { reach: 'single_system', rationale: 'Single edge listener.' },
    exposure: {
      harvest_now_decrypt_later: 'yes',
      data_lifetime: 'medium',
      rationale: 'Public traffic.',
    },
    control: 'configuration',
    severity: { level: 'high', rationale: 'Default public TLS listener.' },
    migration: {
      target: ['X25519MLKEM768'],
      approach: 'enable_hybrid',
      steps: ['Enable X25519MLKEM768 in TLS 1.3 groups.'],
      effort: 'small',
    },
    ...overrides,
  };
}

test('validateFindings accepts a valid confirmed finding and verifies ledger unit membership', () => {
  const ledger = {
    schema_version: '1.0',
    generated_at: '2026-12-04',
    units: [{ unit_id: 'repo:demo', kind: 'repository', area: 'product', name: 'demo', status: 'audited' }],
  };
  const res = validateFindings([makeConfirmedFinding()], { ledger });
  assert.equal(res.valid, true, res.errors.join('\n'));
});

test('validateFindings rejects classical-only migration targets but allows stopgap alongside PQC target', () => {
  const classicalOnly = makeConfirmedFinding({
    migration: {
      target: ['RSA-4096'],
      approach: 'change_configuration',
      steps: ['Increase RSA modulus to 4096.'],
      effort: 'small',
    },
  });
  const bad = validateFindings([classicalOnly]);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes('classical-only')));

  const withStopgap = makeConfirmedFinding({
    migration: {
      target: ['ML-KEM-768 hybrid'],
      approach: 'enable_hybrid',
      steps: ['Adopt ML-KEM-768 hybrid once OpenSSL 3.5 rolls out.'],
      stopgap: {
        change: 'Disable RSA-1024 fallback while upgrading runtime.',
        reason: 'OpenSSL 3.5 rollout pending next quarter.',
      },
      effort: 'medium',
    },
  });
  const good = validateFindings([withStopgap]);
  assert.equal(good.valid, true, good.errors.join('\n'));
});

test('validateFindings enforces live evidence honesty, signature HNDL rule, and duplicate fingerprints', () => {
  const fakeLive = makeConfirmedFinding({ evidence_level: 'live' });
  const r1 = validateFindings([fakeLive]);
  assert.equal(r1.valid, false);
  assert.ok(r1.errors.some((e) => e.includes('evidence_level "live"')));

  const badSigHndl = makeConfirmedFinding({
    fingerprint: 'repo:demo:signature:jwt-rs256',
    asset: {
      family: 'RSA',
      algorithm: 'RS256',
      key_bits: 2048,
      function: 'signature',
      quantum_status: 'vulnerable',
    },
    exposure: {
      harvest_now_decrypt_later: 'yes',
      data_lifetime: 'short',
      rationale: 'Incorrect HNDL flag on signature.',
    },
    migration: {
      target: ['ML-DSA-65'],
      approach: 'add_pq_alongside_classical',
      steps: ['Add ML-DSA-65 support.'],
      effort: 'medium',
    },
  });
  const r2 = validateFindings([badSigHndl]);
  assert.equal(r2.valid, false);
  assert.ok(r2.errors.some((e) => e.includes('harvest-now-decrypt-later')));

  const dup = validateFindings([makeConfirmedFinding(), makeConfirmedFinding()]);
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.some((e) => e.includes('duplicate fingerprint')));
});

test('validateFindings validates needs_validation, rejected, and remediated records', () => {
  const needsVal = {
    fingerprint: 'repo:demo:signature:cert-live',
    verdict: 'needs_validation',
    title: 'Unknown leaf cert',
    scope: { kind: 'repository', name: 'demo', unit: 'repo:demo' },
    asset: { family: 'unknown', algorithm: 'X.509', function: 'signature', quantum_status: 'unknown' },
    evidence: [{ kind: 'config', ref: 'nginx.conf', line: 4, description: 'External cert path.' }],
    evidence_level: 'code',
    provisional_band: 'medium',
    validation_plan: ['Inspect live cert with openssl s_client.'],
  };
  const rejected = {
    fingerprint: 'repo:demo:hash:sha256-cache',
    verdict: 'rejected',
    title: 'SHA-256 cache key',
    scope: { kind: 'repository', name: 'demo', unit: 'repo:demo' },
    reason: 'Non-cryptographic cache key digest; not quantum-vulnerable.',
  };
  const ok = validateFindings([needsVal, rejected]);
  assert.equal(ok.valid, true, ok.errors.join('\n'));

  const badRemediated = makeConfirmedFinding({ remediation_status: 'remediated' });
  const r3 = validateFindings([badRemediated]);
  assert.equal(r3.valid, false);
  assert.ok(r3.errors.some((e) => e.includes('remediation_evidence')));
});


test('validateFindings rejects pre-standard PQC drafts marked post_quantum and validates classical_flaw and symmetric_review rules', () => {
  const preStd = makeConfirmedFinding({
    fingerprint: 'repo:demo:key_exchange:kyber-draft',
    asset: {
      family: 'hybrid',
      algorithm: 'X25519Kyber768Draft00',
      function: 'key_exchange',
      quantum_status: 'post_quantum',
    },
    severity: { level: 'informational', rationale: 'Incorrectly marked finalized.' },
  });
  const r1 = validateFindings([preStd]);
  assert.equal(r1.valid, false);
  assert.ok(r1.errors.some((e) => e.includes('pre-standard PQC draft')));

  const ecbNoMigration = makeConfirmedFinding({
    fingerprint: 'repo:demo:sym:aes-ecb',
    asset: {
      family: 'symmetric',
      algorithm: 'AES-256-ECB',
      key_bits: 256,
      function: 'symmetric_encryption',
      quantum_status: 'symmetric_review',
      classical_flaw: 'ecb_mode',
    },
    exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'long', rationale: 'Classical mode flaw.' },
    migration: undefined,
  });
  const r2 = validateFindings([ecbNoMigration]);
  assert.equal(r2.valid, false);
  assert.ok(r2.errors.some((e) => e.includes('require migration')));

  const kdfOk = makeConfirmedFinding({
    fingerprint: 'repo:demo:kdf:pbkdf2-weak',
    asset: {
      family: 'hash',
      algorithm: 'PBKDF2-HMAC-SHA1',
      function: 'password_hashing',
      quantum_status: 'symmetric_review',
      classical_flaw: 'weak_kdf',
    },
    exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'long', rationale: 'Weak password KDF.' },
    migration: {
      target: ['Argon2id'],
      approach: 'increase_symmetric_strength',
      steps: ['Migrate password hashing to Argon2id (RFC 9106).'],
      effort: 'medium',
    },
  });
  const r3 = validateFindings([kdfOk]);
  assert.equal(r3.valid, true, r3.errors.join('\n'));

  const hybridFlawNoMigration = makeConfirmedFinding({
    fingerprint: 'repo:demo:tls:hybrid-cert-verify-disabled',
    asset: {
      family: 'hybrid',
      algorithm: 'X25519MLKEM768',
      function: 'key_exchange',
      quantum_status: 'hybrid',
      classical_flaw: 'cert_verification_disabled',
    },
    severity: { level: 'high', rationale: 'TLS certificate verification disabled.' },
    exposure: { harvest_now_decrypt_later: 'no', data_lifetime: 'short', rationale: 'MITM exposure.' },
    migration: undefined,
  });
  const r4 = validateFindings([hybridFlawNoMigration]);
  assert.equal(r4.valid, false);
  assert.ok(r4.errors.some((e) => e.includes('require migration')));

  const hybridFlawWithMigration = {
    ...hybridFlawNoMigration,
    migration: {
      target: ['Enable certificate verification with X25519MLKEM768'],
      approach: 'change_configuration',
      steps: ['Remove InsecureSkipVerify: true from TLS client configuration.'],
      effort: 'small',
    },
  };
  const r5 = validateFindings([hybridFlawWithMigration]);
  assert.equal(r5.valid, true, r5.errors.join('\n'));
});
