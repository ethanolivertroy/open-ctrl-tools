#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs, writeJsonFile } = require('./pqc-lib.cjs');

function safeExec(cmd, args, timeoutMs = 3000) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    cwd: os.tmpdir(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.error && res.error.code === 'ENOENT') {
    return { available: false, stdout: '', stderr: '' };
  }
  const stdout = String(res.stdout || '').trim();
  const stderr = String(res.stderr || '').trim();
  return {
    available: !res.error,
    stdout: stdout || stderr,
    stderr,
  };
}

function parseVersionNumbers(text) {
  const m = String(text || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3] || 0) };
}

function versionAtLeast(v, major, minor = 0) {
  if (!v) return false;
  return v.major > major || (v.major === major && v.minor >= minor);
}

function probeNodeCapabilities() {
  const nodeVer = parseVersionNumbers(process.version);
  const opensslStr = process.versions.openssl || '';
  const opensslVer = parseVersionNumbers(opensslStr);
  const ciphers = new Set(crypto.getCiphers().map((c) => c.toLowerCase()));
  const curves = new Set(crypto.getCurves());

  let nativeMlKem = false;
  let nativeMlDsa = false;
  let supportsX25519 = curves.has('X25519') || curves.has('x25519');
  try {
    crypto.generateKeyPairSync('ml-kem-768');
    nativeMlKem = true;
  } catch {
    nativeMlKem = false;
  }
  try {
    crypto.generateKeyPairSync('ml-dsa-65');
    nativeMlDsa = true;
  } catch {
    nativeMlDsa = false;
  }
  if (!supportsX25519) {
    try {
      crypto.generateKeyPairSync('x25519');
      supportsX25519 = true;
    } catch {
      supportsX25519 = false;
    }
  }

  return {
    node_version: process.version,
    openssl_version: opensslStr,
    openssl_3_5_plus: versionAtLeast(opensslVer, 3, 5),
    node_24_7_plus: versionAtLeast(nodeVer, 24, 7),
    native_ml_kem_api: nativeMlKem,
    native_ml_dsa_api: nativeMlDsa,
    supports_aes_256_gcm: ciphers.has('aes-256-gcm'),
    supports_chacha20_poly1305: ciphers.has('chacha20-poly1305'),
    supports_x25519_curve: supportsX25519,
    supports_p256_curve: curves.has('prime256v1'),
    supports_p384_curve: curves.has('secp384r1'),
  };
}

function inspectRuntime(options = {}) {
  const probeCli = options.probeCli !== false;
  const nodeCaps = probeNodeCapabilities();

  const cli = {};
  if (probeCli) {
    const ossl = safeExec('openssl', ['version']);
    const osslVer = ossl.available ? parseVersionNumbers(ossl.stdout) : null;
    let kemList = '';
    let sigList = '';
    if (ossl.available) {
      kemList = safeExec('openssl', ['list', '-kem-algorithms']).stdout;
      sigList = safeExec('openssl', ['list', '-signature-algorithms']).stdout;
    }
    cli.openssl = {
      available: ossl.available,
      version: ossl.stdout || null,
      openssl_3_5_plus: versionAtLeast(osslVer, 3, 5),
      has_ml_kem: /\bML-KEM-768\b/i.test(kemList),
      has_ml_dsa: /\bML-DSA-65\b/i.test(sigList),
      has_slh_dsa: /\bSLH-DSA/i.test(sigList),
    };

    const sshVerOut = safeExec('ssh', ['-V']);
    const sshKexOut = safeExec('ssh', ['-Q', 'kex']);
    const kexLines = sshKexOut.available ? sshKexOut.stdout.split(/\r?\n/) : [];
    cli.openssh = {
      available: sshVerOut.available,
      version: sshVerOut.stdout || null,
      supports_mlkem768x25519: kexLines.includes('mlkem768x25519-sha256'),
      supports_sntrup761x25519: kexLines.includes('sntrup761x25519-sha512'),
    };

    const goOut = safeExec('go', ['version']);
    const goVer = goOut.available ? parseVersionNumbers(goOut.stdout) : null;
    cli.go = {
      available: goOut.available,
      version: goOut.stdout || null,
      hybrid_tls_default_1_24_plus: versionAtLeast(goVer, 1, 24),
    };

    const pyOut = safeExec('python3', ['-I', '-c', 'import sys, ssl; print(sys.version.split()[0], "/", ssl.OPENSSL_VERSION)']);
    const pyOsslVer = pyOut.available ? parseVersionNumbers(pyOut.stdout.split('/')[1] || '') : null;
    cli.python = {
      available: pyOut.available,
      version: pyOut.stdout || null,
      openssl_3_5_plus: versionAtLeast(pyOsslVer, 3, 5),
    };

    const javaOut = safeExec('java', ['-version']);
    const javaVer = javaOut.available ? parseVersionNumbers(javaOut.stdout) : null;
    cli.java = {
      available: javaOut.available,
      version: javaOut.stdout ? javaOut.stdout.split(/\r?\n/)[0] : null,
      native_pqc_24_plus: versionAtLeast(javaVer, 24, 0),
    };

    const dotnetOut = safeExec('dotnet', ['--version']);
    const dotnetVer = dotnetOut.available ? parseVersionNumbers(dotnetOut.stdout) : null;
    cli.dotnet = {
      available: dotnetOut.available,
      version: dotnetOut.stdout || null,
      native_pqc_10_plus: versionAtLeast(dotnetVer, 10, 0),
    };
  }

  const summary = {
    local_node_pqc_ready: Boolean(nodeCaps.native_ml_kem_api && nodeCaps.native_ml_dsa_api),
    local_openssl_pqc_ready: Boolean(cli.openssl && cli.openssl.has_ml_kem && cli.openssl.has_ml_dsa),
    local_ssh_pqc_ready: Boolean(cli.openssh && cli.openssh.supports_mlkem768x25519),
    local_go_pqc_ready: Boolean(cli.go && cli.go.hybrid_tls_default_1_24_plus),
  };

  return {
    inspected_at: new Date().toISOString(),
    live: false,
    platform: process.platform,
    arch: process.arch,
    node: nodeCaps,
    cli,
    summary,
  };
}

function formatMarkdown(report) {
  const lines = [
    '# Local Cryptographic Runtime Capability Report',
    '',
    `- **Observed At:** ${report.inspected_at} (\`live: false\`)`,
    `- **Platform:** \`${report.platform}/${report.arch}\``,
    '',
    '## Node.js Runtime',
    '',
    `- **Version:** \`${report.node.node_version}\` (24.7+ native PQC: \`${report.node.node_24_7_plus}\`)`,
    `- **Linked OpenSSL:** \`${report.node.openssl_version}\` (3.5+ LTS: \`${report.node.openssl_3_5_plus}\`)`,
    `- **Native \`ML-KEM-768\` API:** \`${report.node.native_ml_kem_api}\``,
    `- **Native \`ML-DSA-65\` API:** \`${report.node.native_ml_dsa_api}\``,
    `- **AEAD Ciphers:** AES-256-GCM (\`${report.node.supports_aes_256_gcm}\`), ChaCha20-Poly1305 (\`${report.node.supports_chacha20_poly1305}\`)`,
    '',
    '## Local Toolchains',
    '',
    '| Tool | Available | Version | PQC Readiness |',
    '| --- | :---: | --- | --- |',
  ];

  const c = report.cli || {};
  if (c.openssl) {
    lines.push(
      `| OpenSSL CLI | ${c.openssl.available ? 'yes' : 'no'} | \`${c.openssl.version || 'n/a'}\` | ML-KEM: \`${c.openssl.has_ml_kem}\`, ML-DSA: \`${c.openssl.has_ml_dsa}\`, SLH-DSA: \`${c.openssl.has_slh_dsa}\` |`,
    );
  }
  if (c.openssh) {
    lines.push(
      `| OpenSSH | ${c.openssh.available ? 'yes' : 'no'} | \`${c.openssh.version || 'n/a'}\` | mlkem768x25519: \`${c.openssh.supports_mlkem768x25519}\`, sntrup761: \`${c.openssh.supports_sntrup761x25519}\` |`,
    );
  }
  if (c.go) {
    lines.push(`| Go | ${c.go.available ? 'yes' : 'no'} | \`${c.go.version || 'n/a'}\` | 1.24+ default hybrid TLS: \`${c.go.hybrid_tls_default_1_24_plus}\` |`);
  }
  if (c.python) {
    lines.push(`| Python 3 | ${c.python.available ? 'yes' : 'no'} | \`${c.python.version || 'n/a'}\` | OpenSSL 3.5+: \`${c.python.openssl_3_5_plus}\` |`);
  }
  if (c.java) {
    lines.push(`| Java | ${c.java.available ? 'yes' : 'no'} | \`${c.java.version || 'n/a'}\` | JDK 24+ JEP 496/497: \`${c.java.native_pqc_24_plus}\` |`);
  }
  if (c.dotnet) {
    lines.push(`| .NET | ${c.dotnet.available ? 'yes' : 'no'} | \`${c.dotnet.version || 'n/a'}\` | .NET 10+ PQC APIs: \`${c.dotnet.native_pqc_10_plus}\` |`);
  }

  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const { flags } = parseArgs(argv);
  if (flags.help) {
    console.log('Usage: node inspect-crypto-runtime.cjs [--format json|markdown] [--out <file>] [--no-cli]');
    process.exit(0);
  }

  const report = inspectRuntime({ probeCli: !flags['no-cli'] });
  const format = flags.format || 'json';

  if (flags.out) {
    if (format === 'markdown') {
      fs.mkdirSync(path.dirname(flags.out), { recursive: true });
      fs.writeFileSync(flags.out, formatMarkdown(report), 'utf8');
    } else {
      writeJsonFile(flags.out, report);
    }
    return;
  }

  process.stdout.write(format === 'markdown' ? formatMarkdown(report) : `${JSON.stringify(report, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  inspectRuntime,
  probeNodeCapabilities,
  formatMarkdown,
};
