'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { applyThreatProfile } = require(
  '../skills/post-quantum-crypto/scripts/apply-threat-profile.cjs',
);

test('applyThreatProfile lowers high signatures under harvest-first and cleanly restores under accelerated', () => {
  const input = [
    {
      fingerprint: 'org:root-ca:signature:rsa-4096',
      verdict: 'confirmed',
      title: 'Organization root CA uses RSA-4096',
      scope: { kind: 'system', name: 'pki', unit: 'system:pki' },
      asset: { family: 'RSA', algorithm: 'RSA-4096', key_bits: 4096, function: 'signature', quantum_status: 'vulnerable' },
      evidence: [{ kind: 'config', ref: 'ca.tf', line: 1, description: 'Root CA.' }],
      evidence_level: 'code',
      on_by_default: true,
      blast_radius: { reach: 'organization_wide', rationale: 'Pinned across fleet.' },
      exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'long', rationale: '10y root.' },
      control: 'configuration',
      severity: { level: 'high', rationale: 'Long-lived pinned trust anchor.' },
      migration: { target: ['ML-DSA-87'], approach: 'add_pq_alongside_classical', steps: ['Plan dual-root PKI.'], effort: 'large' },
    },
    {
      fingerprint: 'repo:api:key_exchange:tls-x25519',
      verdict: 'confirmed',
      title: 'Public TLS listener uses X25519 only',
      scope: { kind: 'repository', name: 'api', unit: 'repo:api' },
      asset: { family: 'X25519', algorithm: 'X25519', key_bits: 256, function: 'key_exchange', quantum_status: 'vulnerable' },
      evidence: [{ kind: 'config', ref: 'nginx.conf', line: 8, description: 'Classical curve.' }],
      evidence_level: 'code',
      on_by_default: true,
      blast_radius: { reach: 'single_system', rationale: 'API edge.' },
      exposure: { harvest_now_decrypt_later: 'yes', data_lifetime: 'medium', rationale: 'Public traffic.' },
      control: 'configuration',
      severity: { level: 'high', rationale: 'Default public TLS listener.' },
      migration: { target: ['X25519MLKEM768'], approach: 'enable_hybrid', steps: ['Enable hybrid group.'], effort: 'small' },
    },
  ];

  const harvest = applyThreatProfile(input, 'harvest-first');
  assert.equal(harvest.adjustedCount, 1);
  // Confidentiality high finding now sorts ahead of lowered signature finding
  assert.equal(harvest.findings[0].fingerprint, 'repo:api:key_exchange:tls-x25519');
  assert.equal(harvest.findings[1].fingerprint, 'org:root-ca:signature:rsa-4096');
  assert.equal(harvest.findings[1].severity.level, 'medium');
  assert.equal(harvest.findings[1].severity.base_level, 'high');
  assert.equal(harvest.findings[1].severity.adjusted_by_threat_profile, true);

  const restored = applyThreatProfile(harvest.findings, 'accelerated');
  assert.equal(restored.adjustedCount, 1);
  const sig = restored.findings.find((r) => r.fingerprint === 'org:root-ca:signature:rsa-4096');
  assert.equal(sig.severity.level, 'high');
  assert.equal(sig.severity.base_level, undefined);
  assert.equal(sig.severity.adjusted_by_threat_profile, undefined);
});
