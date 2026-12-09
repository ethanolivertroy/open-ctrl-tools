#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs, writeJsonFile } = require('./pqc-lib.cjs');

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'vendor', 'dist', 'build', 'out', 'target', '.venv', 'venv', '.terraform',
]);

const CERT_OR_KEY_EXTS = new Set(['.pem', '.crt', '.cer', '.der', '.pub']);
const SPECIAL_BASENAMES = new Set(['authorized_keys', 'known_hosts']);
const PEM_CERT_RE = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
const PRIVATE_KEY_RE = /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----/i;

function curveBitsFromName(curve) {
  const c = String(curve || '').toLowerCase();
  if (c.includes('256') || c.includes('25519')) return 256;
  if (c.includes('384')) return 384;
  if (c.includes('521')) return 521;
  if (c.includes('448')) return 448;
  return null;
}

function classifyPublicKey(keyObj) {
  const keyType = keyObj.asymmetricKeyType || 'unknown';
  const details = keyObj.asymmetricKeyDetails || {};
  let family = 'unknown';
  let algorithm = keyType;
  let keyBits = null;
  let parameters = '';
  let quantumStatus = 'unknown';

  if (keyType === 'rsa' || keyType === 'rsa-pss') {
    family = 'RSA';
    keyBits = details.modulusLength || null;
    algorithm = keyBits ? `RSA-${keyBits}` : 'RSA';
    parameters = keyBits ? `${keyBits}-bit modulus` : '';
    quantumStatus = 'vulnerable';
  } else if (keyType === 'ec') {
    family = 'ECDSA';
    parameters = details.namedCurve || '';
    keyBits = curveBitsFromName(parameters);
    algorithm = parameters ? `ECDSA ${parameters}` : 'ECDSA';
    quantumStatus = 'vulnerable';
  } else if (keyType === 'ed25519') {
    family = 'EdDSA';
    algorithm = 'Ed25519';
    keyBits = 256;
    parameters = 'Ed25519';
    quantumStatus = 'vulnerable';
  } else if (keyType === 'ed448') {
    family = 'EdDSA';
    algorithm = 'Ed448';
    keyBits = 448;
    parameters = 'Ed448';
    quantumStatus = 'vulnerable';
  } else if (keyType === 'dsa') {
    family = 'DSA';
    keyBits = details.modulusLength || null;
    algorithm = keyBits ? `DSA-${keyBits}` : 'DSA';
    quantumStatus = 'vulnerable';
  } else if (/ml-?dsa/i.test(keyType)) {
    family = 'ML-DSA';
    algorithm = keyType.toUpperCase();
    quantumStatus = 'post_quantum';
  } else if (/slh-?dsa/i.test(keyType)) {
    family = 'SLH-DSA';
    algorithm = keyType.toUpperCase();
    quantumStatus = 'post_quantum';
  }

  return { keyType, family, algorithm, keyBits, parameters, quantumStatus };
}

function parseSshWireLengthAndString(buf, offset) {
  if (offset + 4 > buf.length) return null;
  const len = buf.readUInt32BE(offset);
  if (offset + 4 + len > buf.length) return null;
  return { data: buf.subarray(offset + 4, offset + 4 + len), next: offset + 4 + len };
}

function parseSshPublicKeyLine(line, relPath, lineNum) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;

  const tokens = trimmed.split(/\s+/);
  const keyTypeIdx = tokens.findIndex((t) =>
    /^(?:ssh-rsa|ssh-dss|ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)$/.test(t),
  );
  if (keyTypeIdx === -1 || !tokens[keyTypeIdx + 1]) return null;

  const sshType = tokens[keyTypeIdx];
  const b64 = tokens[keyTypeIdx + 1];
  const comment = tokens.slice(keyTypeIdx + 2).join(' ') || null;

  let buf;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    return null;
  }

  const fingerprintSha256 = `SHA256:${crypto.createHash('sha256').update(buf).digest('base64').replace(/=+$/, '')}`;
  let family = 'unknown';
  let algorithm = sshType;
  let keyBits = null;
  let parameters = sshType;

  if (sshType === 'ssh-rsa') {
    family = 'RSA';
    const typeField = parseSshWireLengthAndString(buf, 0);
    const expField = typeField ? parseSshWireLengthAndString(buf, typeField.next) : null;
    const modField = expField ? parseSshWireLengthAndString(buf, expField.next) : null;
    if (modField && modField.data.length > 0) {
      let mod = modField.data;
      while (mod.length > 1 && mod[0] === 0) mod = mod.subarray(1);
      const topByte = mod[0];
      const topBits = topByte === 0 ? 0 : Math.floor(Math.log2(topByte)) + 1;
      keyBits = (mod.length - 1) * 8 + topBits;
    }
    algorithm = keyBits ? `ssh-rsa (${keyBits}-bit)` : 'ssh-rsa';
  } else if (sshType.includes('nistp256')) {
    family = 'ECDSA';
    keyBits = 256;
    algorithm = sshType;
    parameters = 'P-256';
  } else if (sshType.includes('nistp384')) {
    family = 'ECDSA';
    keyBits = 384;
    algorithm = sshType;
    parameters = 'P-384';
  } else if (sshType.includes('nistp521')) {
    family = 'ECDSA';
    keyBits = 521;
    algorithm = sshType;
    parameters = 'P-521';
  } else if (sshType.includes('ed25519')) {
    family = 'EdDSA';
    keyBits = 256;
    algorithm = sshType;
    parameters = 'Ed25519';
  } else if (sshType === 'ssh-dss') {
    family = 'DSA';
    keyBits = 1024;
    algorithm = 'ssh-dss';
  }

  return {
    file: relPath,
    line: lineNum,
    kind: 'ssh_public_key',
    ssh_type: sshType,
    family,
    algorithm,
    key_bits: keyBits,
    parameters,
    quantum_status: 'vulnerable',
    fingerprint_sha256: fingerprintSha256,
    comment,
  };
}

function buildCertificateRecord(x509, relPath, chainIndex, now) {
  const pubInfo = classifyPublicKey(x509.publicKey);
  const validToMs = Date.parse(x509.validTo);
  const daysRemaining = Number.isFinite(validToMs)
    ? Math.floor((validToMs - now) / (1000 * 60 * 60 * 24))
    : null;

  return {
    file: relPath,
    chain_index: chainIndex,
    kind: 'x509_certificate',
    subject: x509.subject.replace(/\n/g, ', '),
    issuer: x509.issuer.replace(/\n/g, ', '),
    ca: Boolean(x509.ca),
    serial_number: x509.serialNumber,
    valid_from: x509.validFrom,
    valid_to: x509.validTo,
    expired: daysRemaining !== null ? daysRemaining < 0 : null,
    days_remaining: daysRemaining,
    family: pubInfo.family,
    algorithm: pubInfo.algorithm,
    key_bits: pubInfo.keyBits,
    parameters: pubInfo.parameters,
    quantum_status: pubInfo.quantumStatus,
    fingerprint_sha256: x509.fingerprint256,
  };
}

function inspectPemCertificates(text, relPath) {
  const certs = [];
  const matches = text.match(PEM_CERT_RE) || [];
  const now = Date.now();

  matches.forEach((pem, index) => {
    try {
      const x509 = new crypto.X509Certificate(pem);
      certs.push(buildCertificateRecord(x509, relPath, index, now));
    } catch (err) {
      certs.push({
        file: relPath,
        chain_index: index,
        kind: 'x509_certificate',
        parse_error: err.message,
      });
    }
  });

  return certs;
}

function tryInspectDerCertificate(buf, relPath) {
  try {
    const x509 = new crypto.X509Certificate(buf);
    return buildCertificateRecord(x509, relPath, 0, Date.now());
  } catch {
    return null;
  }
}

function collectCandidateFiles(targetPath, rootDir, acc = []) {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    acc.push({ absPath: targetPath, relPath: path.relative(rootDir, targetPath) || path.basename(targetPath) });
    return acc;
  }
  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      collectCandidateFiles(full, rootDir, acc);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (CERT_OR_KEY_EXTS.has(ext) || SPECIAL_BASENAMES.has(entry.name)) {
        acc.push({ absPath: full, relPath: path.relative(rootDir, full) });
      }
    }
  }
  return acc;
}

function inspectCertificatesAndKeys(targetPath) {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target path does not exist: ${resolved}`);
  }
  const rootDir = fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
  const candidates = collectCandidateFiles(resolved, rootDir);

  const certificates = [];
  const sshPublicKeys = [];
  const privateKeyWarnings = [];

  for (const file of candidates) {
    let buf;
    try {
      buf = fs.readFileSync(file.absPath);
    } catch {
      continue;
    }

    if (buf.includes(0)) {
      const derCert = tryInspectDerCertificate(buf, file.relPath);
      if (derCert) certificates.push(derCert);
      continue;
    }

    const text = buf.toString('utf8');
    let parsedAny = false;

    // Secret hygiene: never parse or copy private key material; emit path-only warning
    if (PRIVATE_KEY_RE.test(text)) {
      privateKeyWarnings.push({
        file: file.relPath,
        warning: 'Private key PEM header detected in repository path — content intentionally skipped.',
      });
      parsedAny = true;
    }

    if (text.includes('-----BEGIN CERTIFICATE-----')) {
      certificates.push(...inspectPemCertificates(text, file.relPath));
      parsedAny = true;
    }

    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const parsed = parseSshPublicKeyLine(line, file.relPath, idx + 1);
      if (parsed) {
        sshPublicKeys.push(parsed);
        parsedAny = true;
      }
    });

    if (!parsedAny && buf[0] === 0x30) {
      const derCert = tryInspectDerCertificate(buf, file.relPath);
      if (derCert) certificates.push(derCert);
    }
  }

  return {
    target: resolved,
    inspected_at: new Date().toISOString(),
    files_checked: candidates.length,
    certificates,
    ssh_public_keys: sshPublicKeys,
    private_key_warnings: privateKeyWarnings,
  };
}

function formatMarkdown(result) {
  const lines = [
    '# Certificate & SSH Public Key Inventory',
    '',
    `- **Target:** \`${result.target}\``,
    `- **Candidate files checked:** ${result.files_checked}`,
    `- **X.509 certificates parsed:** ${result.certificates.length}`,
    `- **SSH public keys parsed:** ${result.ssh_public_keys.length}`,
    `- **Private key warnings (skipped):** ${result.private_key_warnings.length}`,
    '',
  ];

  if (result.private_key_warnings.length > 0) {
    lines.push('## Private Key Hygiene Warnings', '');
    for (const w of result.private_key_warnings) {
      lines.push(`- \`${w.file}\`: ${w.warning}`);
    }
    lines.push('');
  }

  lines.push('## X.509 Certificates', '', '| File | Subject | Algorithm | Key Bits | CA | Expires | Quantum Status |', '| --- | --- | --- | ---: | :---: | --- | --- |');
  for (const c of result.certificates) {
    if (c.parse_error) {
      lines.push(`| \`${c.file}\` | _(parse error)_ | - | - | - | - | \`error\` |`);
    } else {
      lines.push(
        `| \`${c.file}\` | ${c.subject} | \`${c.algorithm}\` | ${c.key_bits ?? 'n/a'} | ${c.ca ? 'yes' : 'no'} | ${c.valid_to} | \`${c.quantum_status}\` |`,
      );
    }
  }
  if (result.certificates.length === 0) {
    lines.push('| _(none)_ | - | - | - | - | - | - |');
  }

  lines.push('', '## SSH Public Keys', '', '| File | Line | Algorithm | Key Bits | Quantum Status | Fingerprint |', '| --- | ---: | --- | ---: | --- | --- |');
  for (const k of result.ssh_public_keys) {
    lines.push(
      `| \`${k.file}\` | ${k.line} | \`${k.algorithm}\` | ${k.key_bits ?? 'n/a'} | \`${k.quantum_status}\` | \`${k.fingerprint_sha256}\` |`,
    );
  }
  if (result.ssh_public_keys.length === 0) {
    lines.push('| _(none)_ | - | - | - | - | - |');
  }

  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log('Usage: node check-certs.cjs <path> [--format json|markdown] [--out <file>]');
    process.exit(flags.help ? 0 : 1);
  }

  const result = inspectCertificatesAndKeys(positionals[0]);
  const format = flags.format || 'json';

  if (flags.out) {
    if (format === 'markdown') {
      fs.mkdirSync(path.dirname(flags.out), { recursive: true });
      fs.writeFileSync(flags.out, formatMarkdown(result), 'utf8');
    } else {
      writeJsonFile(flags.out, result);
    }
    return;
  }

  process.stdout.write(format === 'markdown' ? formatMarkdown(result) : `${JSON.stringify(result, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  inspectCertificatesAndKeys,
  inspectPemCertificates,
  parseSshPublicKeyLine,
  formatMarkdown,
};
