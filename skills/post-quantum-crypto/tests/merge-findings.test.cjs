'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { mergeFindingsLists } = require(
  '../skills/post-quantum-crypto/scripts/merge-findings.cjs',
);
const { validateFindings } = require(
  '../skills/post-quantum-crypto/scripts/validate-findings.cjs',
);

function makeItem(fp, overrides = {}) {
  return {
    fingerprint: fp,
    verdict: 'confirmed',
    title: `Title ${fp}`,
    scope: { kind: 'repository', name: 'app', unit: 'repo:app' },
    asset: {
      family: 'RSA',
      algorithm: 'RSA-2048',
      key_bits: 2048,
      function: 'encryption_at_rest',
      quantum_status: 'vulnerable',
    },
    evidence: [{ kind: 'source', ref: 'a.js', line: 1, description: 'Found in a.js' }],
    evidence_level: 'code',
    on_by_default: true,
    blast_radius: { reach: 'single_system', rationale: 'Single app.' },
    exposure: { harvest_now_decrypt_later: 'yes', data_lifetime: 'medium', rationale: 'Stored 5y.' },
    control: 'first_party',
    severity: { level: 'high', rationale: 'Default encryption.' },
    migration: {
      target: ['ML-KEM-768'],
      approach: 'replace_with_pq',
      steps: ['Migrate to ML-KEM-768.'],
      effort: 'medium',
    },
    found_by: 'helper-a',
    ...overrides,
  };
}

test('mergeFindingsLists deduplicates fingerprints, merges evidence, enriches compliance, and ranks properly', () => {
  const unit1 = [
    makeItem('repo:app:sig:low', {
      asset: { family: 'RSA', algorithm: 'RS256', key_bits: 2048, function: 'signature', quantum_status: 'vulnerable' },
      exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'ephemeral', rationale: '15m JWT.' },
      severity: { level: 'low', rationale: 'Short-lived token.' },
    }),
    makeItem('repo:app:enc:rsa-4096', {
      asset: { family: 'RSA', algorithm: 'RSA-4096', key_bits: 4096, function: 'encryption_at_rest', quantum_status: 'vulnerable' },
      found_by: 'helper-a',
    }),
  ];

  const unit2 = [
    makeItem('repo:app:enc:rsa-4096', {
      evidence: [
        { kind: 'config', ref: 'kms.tf', line: 3, description: 'Also in kms.tf' },
      ],
      found_by: 'helper-e',
    }),
    makeItem('repo:app:enc:rsa-1024', {
      asset: { family: 'RSA', algorithm: 'RSA-1024', key_bits: 1024, function: 'encryption_at_rest', quantum_status: 'vulnerable' },
      found_by: 'helper-b',
    }),
  ];

  const merged = mergeFindingsLists([unit1, unit2], {
    enrichCompliance: true,
    smallerKeysFirst: true,
  });

  assert.equal(merged.length, 3);
  assert.equal(merged[0].fingerprint, 'repo:app:enc:rsa-1024');
  assert.equal(merged[1].fingerprint, 'repo:app:enc:rsa-4096');
  assert.equal(merged[2].fingerprint, 'repo:app:sig:low');

  // Verify deduplicated entry merged evidence and provenance
  assert.equal(merged[1].evidence.length, 2);
  assert.deepEqual(merged[1].also_found_by, ['helper-e']);
  assert.ok(merged[1].compliance.nist_800_53.includes('SC-28'));
});

test('mergeFindingsLists preserves distinct live and non-live observations for the same ref and method', () => {
  const fp = 'sys:api.example.com:key_exchange:tls';
  const nonLiveFinding = makeItem(fp, {
    scope: { kind: 'system', name: 'api.example.com', unit: 'sys:api.example.com' },
    asset: { family: 'X25519', algorithm: 'X25519', key_bits: 256, function: 'key_exchange', quantum_status: 'vulnerable' },
    evidence: [
      {
        kind: 'observation',
        ref: 'https://api.example.com:443',
        method: 'openssl s_client',
        live: false,
        observed_at: '2026-12-01T00:00:00Z',
        description: 'Recorded staging capture',
      },
    ],
    evidence_level: 'code',
    found_by: 'helper-a',
  });

  const liveFinding = makeItem(fp, {
    scope: { kind: 'system', name: 'api.example.com', unit: 'sys:api.example.com' },
    asset: { family: 'X25519', algorithm: 'X25519', key_bits: 256, function: 'key_exchange', quantum_status: 'vulnerable' },
    evidence: [
      {
        kind: 'observation',
        ref: 'https://api.example.com:443',
        method: 'openssl s_client',
        live: true,
        observed_at: '2026-12-04T00:00:00Z',
        description: 'Live TLS handshake probe',
      },
    ],
    evidence_level: 'live',
    found_by: 'helper-b',
  });

  const merged = mergeFindingsLists([[nonLiveFinding], [liveFinding]]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].evidence_level, 'live');
  assert.equal(merged[0].evidence.length, 2);
  assert.ok(merged[0].evidence.some((e) => e.live === true));
  assert.ok(merged[0].evidence.some((e) => e.live === false));

  const validation = validateFindings(merged);
  assert.equal(validation.valid, true, validation.errors.join('\n'));
});
