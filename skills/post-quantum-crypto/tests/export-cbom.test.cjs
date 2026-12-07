'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildCbom, lookupOid, estimateQuantumLevel } = require(
  '../skills/post-quantum-crypto/scripts/export-cbom.cjs',
);

test('buildCbom emits CycloneDX 1.6 CBOM with cryptoProperties and NIST/FIPS compliance metadata', () => {
  const findings = [
    {
      fingerprint: 'repo:svc:key_exchange:tls-x25519',
      verdict: 'confirmed',
      title: 'Classical TLS X25519',
      scope: { kind: 'repository', name: 'svc', unit: 'repo:svc' },
      asset: { family: 'X25519', algorithm: 'X25519', key_bits: 256, function: 'key_exchange', quantum_status: 'vulnerable' },
      evidence_level: 'code',
      severity: { level: 'high', rationale: 'Default edge TLS.' },
      blast_radius: { reach: 'single_system', rationale: 'Edge only.' },
      exposure: { harvest_now_decrypt_later: 'yes', data_lifetime: 'medium', rationale: 'Public.' },
      migration: { target: ['X25519MLKEM768'], approach: 'enable_hybrid', steps: ['Enable hybrid.'], effort: 'small' },
    },
    {
      fingerprint: 'repo:svc:sig:unverified',
      verdict: 'needs_validation',
      title: 'Unconfirmed cert',
      scope: { kind: 'repository', name: 'svc', unit: 'repo:svc' },
      asset: { family: 'unknown', algorithm: 'X.509', function: 'signature', quantum_status: 'unknown' },
      evidence_level: 'code',
      provisional_band: 'medium',
    },
  ];

  const cbom = buildCbom(findings, { targetName: 'svc', timestamp: '2026-12-04T00:00:00Z' });
  assert.equal(cbom.bomFormat, 'CycloneDX');
  assert.equal(cbom.specVersion, '1.6');
  assert.equal(cbom.metadata.component.name, 'svc');
  // Only confirmed findings are exported to CBOM
  assert.equal(cbom.components.length, 1);

  const comp = cbom.components[0];
  assert.equal(comp.type, 'cryptographic-asset');
  assert.equal(comp.cryptoProperties.assetType, 'algorithm');
  assert.equal(comp.cryptoProperties.algorithmProperties.primitive, 'key-agree');
  assert.equal(comp.cryptoProperties.algorithmProperties.nistQuantumSecurityLevel, 0);
  assert.equal(comp.cryptoProperties.oid, '1.3.101.110');

  const propMap = Object.fromEntries(comp.properties.map((p) => [p.name, p.value]));
  assert.equal(propMap['pqc:quantum_status'], 'vulnerable');
  assert.match(propMap['pqc:nist_800_53'], /SC-13/);
  assert.match(propMap['pqc:fips_standards'], /FIPS 203/);
});


test('buildCbom supports CycloneDX 1.7, verified NIST CSOR OIDs, ML-DSA-44 Cat 2, and classical_flaw metadata', () => {
  assert.equal(lookupOid({ family: 'ML-KEM', algorithm: 'ML-KEM-768' }), '2.16.840.1.101.3.4.4.2');
  assert.equal(lookupOid({ family: 'ML-DSA', algorithm: 'ML-DSA-44' }), '2.16.840.1.101.3.4.3.17');
  assert.equal(lookupOid({ family: 'ML-DSA', algorithm: 'HashML-DSA-65' }), '2.16.840.1.101.3.4.3.33');
  assert.equal(lookupOid({ family: 'SLH-DSA', algorithm: 'SLH-DSA-SHA2-128s' }), '2.16.840.1.101.3.4.3.20');
  assert.equal(lookupOid({ family: 'SLH-DSA', algorithm: 'SLH-DSA-SHAKE-256f' }), '2.16.840.1.101.3.4.3.31');
  assert.equal(lookupOid({ family: 'symmetric', algorithm: 'AES-256-GCM' }), '2.16.840.1.101.3.4.1.46');

  assert.equal(estimateQuantumLevel({ family: 'ML-DSA', algorithm: 'ML-DSA-44', quantum_status: 'post_quantum' }), 2);
  assert.equal(estimateQuantumLevel({ family: 'symmetric', algorithm: 'AES-256-GCM', key_bits: 256, quantum_status: 'not_affected' }), 5);

  const findings = [
    {
      fingerprint: 'repo:svc:sym:aes-ecb',
      verdict: 'confirmed',
      title: 'Legacy AES-256-ECB encryption',
      scope: { kind: 'repository', name: 'svc', unit: 'repo:svc' },
      asset: {
        family: 'symmetric',
        algorithm: 'AES-256-ECB',
        key_bits: 256,
        function: 'symmetric_encryption',
        quantum_status: 'symmetric_review',
        classical_flaw: 'ecb_mode',
      },
      evidence_level: 'code',
      severity: { level: 'high', rationale: 'ECB leaks plaintext blocks.' },
      blast_radius: { reach: 'single_system', rationale: 'Single service.' },
      exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'long', rationale: 'Classical break.' },
      migration: { target: ['AES-256-GCM-SIV'], approach: 'increase_symmetric_strength', steps: ['Switch to AEAD.'], effort: 'small' },
    },
  ];

  const cbom17 = buildCbom(findings, { specVersion: '1.7', targetName: 'svc', timestamp: '2026-12-04T00:00:00Z' });
  assert.equal(cbom17.specVersion, '1.7');
  const comp = cbom17.components[0];
  assert.equal(comp.cryptoProperties.algorithmProperties.primitive, 'block-cipher');
  assert.equal(comp.cryptoProperties.algorithmProperties.mode, 'ecb');
  assert.equal(comp.cryptoProperties.oid, '2.16.840.1.101.3.4.1.41');
  const propMap = Object.fromEntries(comp.properties.map((p) => [p.name, p.value]));
  assert.equal(propMap['pqc:classical_flaw'], 'ecb_mode');
});

test('lookupOid resolves HMAC OIDs before hashes and avoids assigning hash OIDs to composite algorithms', () => {
  assert.equal(lookupOid({ family: 'hash', algorithm: 'HMAC-SHA-256', function: 'mac' }), '1.2.840.113549.2.9');
  assert.equal(lookupOid({ family: 'hash', algorithm: 'HMAC-SHA-384', function: 'mac' }), '1.2.840.113549.2.10');
  assert.equal(lookupOid({ family: 'hash', algorithm: 'HMAC-SHA-512', function: 'mac' }), '1.2.840.113549.2.11');
  assert.equal(lookupOid({ family: 'hash', algorithm: 'HMAC-SHA-1', function: 'mac' }), '1.2.840.113549.2.7');

  assert.equal(lookupOid({ family: 'hash', algorithm: 'SHA-256', function: 'hash' }), '2.16.840.1.101.3.4.2.1');
  assert.equal(lookupOid({ family: 'hash', algorithm: 'SHA-384', function: 'hash' }), '2.16.840.1.101.3.4.2.2');
  assert.equal(lookupOid({ family: 'hash', algorithm: 'SHA-512', function: 'hash' }), '2.16.840.1.101.3.4.2.3');

  assert.equal(lookupOid({ family: 'X25519', algorithm: 'curve25519-sha256', function: 'key_exchange' }), undefined);
  assert.equal(
    lookupOid({ family: 'RSA', algorithm: 'RS256 (RSASSA-PKCS1-v1_5 SHA-256)', function: 'signature' }),
    '1.2.840.113549.1.1.1',
  );
  assert.equal(lookupOid({ family: 'hash', algorithm: 'PBKDF2-HMAC-SHA256', function: 'kdf' }), undefined);
  assert.equal(lookupOid({ family: 'symmetric', algorithm: 'AES-128-GCM-SIV', function: 'symmetric_encryption' }), undefined);
  assert.equal(lookupOid({ family: 'symmetric', algorithm: 'AES-192-GCM-SIV', function: 'symmetric_encryption' }), undefined);
  assert.equal(lookupOid({ family: 'symmetric', algorithm: 'AES-256-GCM-SIV', function: 'symmetric_encryption' }), undefined);

  assert.equal(lookupOid({ family: 'ECDSA', algorithm: 'ECDSA secp256k1', key_bits: 256 }), '1.3.132.0.10');
  assert.equal(lookupOid({ family: 'ECDSA', algorithm: 'ES256K', key_bits: 256 }), '1.3.132.0.10');
  assert.equal(lookupOid({ family: 'ECDSA', algorithm: 'ECDSA P-256', key_bits: 256 }), '1.2.840.10045.3.1.7');
  assert.equal(lookupOid({ family: 'ECDH', algorithm: 'ECDH', parameters: 'secp384r1', key_bits: 384 }), '1.3.132.0.34');
  assert.equal(lookupOid({ family: 'ECDSA', algorithm: 'ECDSA', key_bits: 256 }), undefined);
  assert.equal(lookupOid({ family: 'ECDSA', algorithm: 'ECDSA brainpoolP256r1', key_bits: 256 }), undefined);
});

test('buildCbom classifies hybrid signature assets with primitive signature rather than kem', () => {
  const cbom = buildCbom(
    [
      {
        fingerprint: 'repo:svc:sig:composite-mldsa-ed25519',
        verdict: 'confirmed',
        title: 'Composite ML-DSA-65 + Ed25519 artifact signing',
        scope: { kind: 'repository', name: 'svc', unit: 'repo:svc' },
        asset: {
          family: 'hybrid',
          algorithm: 'Composite ML-DSA-65 + Ed25519',
          function: 'signature',
          quantum_status: 'hybrid',
        },
        evidence_level: 'code',
        severity: { level: 'informational', rationale: 'Hybrid post-quantum signature active.' },
        blast_radius: { reach: 'single_system', rationale: 'Artifact signing service.' },
        exposure: { harvest_now_decrypt_later: 'not_applicable', data_lifetime: 'long', rationale: 'Signatures only.' },
      },
    ],
    { targetName: 'svc', timestamp: '2026-12-04T00:00:00Z' },
  );

  assert.equal(cbom.components.length, 1);
  const algProps = cbom.components[0].cryptoProperties.algorithmProperties;
  assert.equal(algProps.primitive, 'signature');
  assert.deepEqual(algProps.cryptoFunctions, ['sign', 'verify']);
  assert.equal(cbom.components[0].cryptoProperties.oid, undefined);
  assert.equal(lookupOid({ family: 'hybrid', algorithm: 'ML-KEM-768 + X25519', function: 'key_exchange' }), undefined);
});
