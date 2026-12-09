'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
  inspectCertificatesAndKeys,
  parseSshPublicKeyLine,
  formatMarkdown,
} = require('../skills/post-quantum-crypto/scripts/check-certs.cjs');

function encodeSshString(buf) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function buildSyntheticSshRsaPub(bits) {
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  const jwk = publicKey.export({ format: 'jwk' });
  const eBuf = Buffer.from(jwk.e, 'base64url');
  let nBuf = Buffer.from(jwk.n, 'base64url');
  if (nBuf[0] & 0x80) nBuf = Buffer.concat([Buffer.from([0x00]), nBuf]);
  const wire = Buffer.concat([
    encodeSshString(Buffer.from('ssh-rsa')),
    encodeSshString(eBuf),
    encodeSshString(nBuf),
  ]);
  return `ssh-rsa ${wire.toString('base64')} test-rsa-${bits}@example.com`;
}

function buildSyntheticSshEd25519Pub() {
  const { publicKey } = crypto.generateKeyPairSync('ed25519');
  const rawPub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const wire = Buffer.concat([
    encodeSshString(Buffer.from('ssh-ed25519')),
    encodeSshString(rawPub),
  ]);
  return `ssh-ed25519 ${wire.toString('base64')} deploy@example.com`;
}

test('parseSshPublicKeyLine extracts exact RSA bit length and Ed25519 metadata from wire format', () => {
  const rsaLine = buildSyntheticSshRsaPub(2048);
  const rsa = parseSshPublicKeyLine(rsaLine, 'keys/id_rsa.pub', 1);
  assert.equal(rsa.family, 'RSA');
  assert.equal(rsa.key_bits, 2048);
  assert.equal(rsa.quantum_status, 'vulnerable');
  assert.match(rsa.fingerprint_sha256, /^SHA256:/);
  assert.equal(rsa.comment, 'test-rsa-2048@example.com');

  const edLine = buildSyntheticSshEd25519Pub();
  const ed = parseSshPublicKeyLine(edLine, 'keys/id_ed25519.pub', 1);
  assert.equal(ed.family, 'EdDSA');
  assert.equal(ed.key_bits, 256);
  assert.equal(ed.quantum_status, 'vulnerable');
});

test('inspectCertificatesAndKeys parses X.509 certs, SSH pubkeys, and warns on private keys without leaking content', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-certs-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'deploy.pub'), `${buildSyntheticSshRsaPub(3072)}\n${buildSyntheticSshEd25519Pub()}\n`, 'utf8');
    // Synthetic header-only placeholder (no real key material)
    fs.writeFileSync(
      path.join(tmpDir, 'leaked.pem'),
      '-----BEGIN RSA PRIVATE KEY-----\nPLACEHOLDER_NOT_A_REAL_KEY\n-----END RSA PRIVATE KEY-----\n',
      'utf8',
    );

    // Generate an ephemeral self-signed X.509 cert if openssl CLI is available
    let generatedCert = false;
    try {
      const certPath = path.join(tmpDir, 'service.crt');
      const derCertPath = path.join(tmpDir, 'service.cer');
      const keyTmp = path.join(tmpDir, '.ephemeral.tmp');
      execFileSync(
        'openssl',
        [
          'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
          '-keyout', keyTmp, '-out', certPath, '-days', '30', '-nodes',
          '-subj', '/CN=test-pqc.example.internal',
        ],
        { stdio: 'ignore' },
      );
      execFileSync(
        'openssl',
        ['x509', '-in', certPath, '-outform', 'der', '-out', derCertPath],
        { stdio: 'ignore' },
      );
      fs.unlinkSync(keyTmp);
      generatedCert = true;
    } catch {
      generatedCert = false;
    }

    const res = inspectCertificatesAndKeys(tmpDir);
    assert.equal(res.ssh_public_keys.length, 2);
    assert.equal(res.ssh_public_keys[0].key_bits, 3072);
    assert.equal(res.private_key_warnings.length, 1);
    assert.equal(res.private_key_warnings[0].file, 'leaked.pem');
    assert.ok(!JSON.stringify(res).includes('PLACEHOLDER_NOT_A_REAL_KEY'));

    if (generatedCert) {
      assert.equal(res.certificates.length, 2);
      const certFiles = new Set(res.certificates.map((c) => c.file));
      assert.ok(certFiles.has('service.crt'));
      assert.ok(certFiles.has('service.cer'));
      for (const cert of res.certificates) {
        assert.equal(cert.family, 'ECDSA');
        assert.equal(cert.key_bits, 256);
        assert.equal(cert.quantum_status, 'vulnerable');
        assert.equal(cert.expired, false);
      }
    }

    const md = formatMarkdown(res);
    assert.match(md, /Certificate & SSH Public Key Inventory/);
    assert.match(md, /Private Key Hygiene Warnings/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
