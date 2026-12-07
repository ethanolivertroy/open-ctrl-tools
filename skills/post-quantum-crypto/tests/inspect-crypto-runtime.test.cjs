'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  inspectRuntime,
  formatMarkdown,
} = require('../skills/post-quantum-crypto/scripts/inspect-crypto-runtime.cjs');

test('inspectRuntime reports local Node.js, OpenSSL, AEAD, and toolchain PQC capabilities', () => {
  const report = inspectRuntime({ probeCli: true });

  assert.equal(report.live, false);
  assert.equal(report.node.node_version, process.version);
  assert.equal(typeof report.node.openssl_version, 'string');
  assert.equal(report.node.supports_aes_256_gcm, true);
  assert.equal(report.node.supports_x25519_curve, true);
  assert.equal(typeof report.node.native_ml_kem_api, 'boolean');
  assert.equal(typeof report.node.native_ml_dsa_api, 'boolean');
  assert.ok(report.cli && 'openssl' in report.cli && 'openssh' in report.cli && 'go' in report.cli);
  assert.equal(typeof report.summary.local_node_pqc_ready, 'boolean');

  const md = formatMarkdown(report);
  assert.match(md, /Local Cryptographic Runtime Capability Report/);
  assert.match(md, /Linked OpenSSL/);
  assert.match(md, /OpenSSL CLI/);
});
