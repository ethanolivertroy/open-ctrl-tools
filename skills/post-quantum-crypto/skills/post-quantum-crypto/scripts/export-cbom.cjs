#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const { defaultComplianceForFinding, parseArgs, readJsonFile, writeJsonFile } = require('./pqc-lib.cjs');

// Verified NIST CSOR & IETF OID Registry
const OID_TABLE = [
  // FIPS 203 ML-KEM
  [/\bML-KEM-512\b/i, '2.16.840.1.101.3.4.4.1'],
  [/\bML-KEM-768\b/i, '2.16.840.1.101.3.4.4.2'],
  [/\bML-KEM-1024\b/i, '2.16.840.1.101.3.4.4.3'],
  // FIPS 204 HashML-DSA (pre-hash, check before pure ML-DSA)
  [/\bHASH-?ML-DSA-44\b/i, '2.16.840.1.101.3.4.3.32'],
  [/\bHASH-?ML-DSA-65\b/i, '2.16.840.1.101.3.4.3.33'],
  [/\bHASH-?ML-DSA-87\b/i, '2.16.840.1.101.3.4.3.34'],
  // FIPS 204 ML-DSA (RFC 9881)
  [/\bML-DSA-44\b/i, '2.16.840.1.101.3.4.3.17'],
  [/\bML-DSA-65\b/i, '2.16.840.1.101.3.4.3.18'],
  [/\bML-DSA-87\b/i, '2.16.840.1.101.3.4.3.19'],
  // FIPS 205 HashSLH-DSA (check before pure SLH-DSA)
  [/\bHASH-?SLH-DSA-SHA2-128S\b/i, '2.16.840.1.101.3.4.3.35'],
  [/\bHASH-?SLH-DSA-SHA2-128F\b/i, '2.16.840.1.101.3.4.3.36'],
  [/\bHASH-?SLH-DSA-SHA2-192S\b/i, '2.16.840.1.101.3.4.3.37'],
  [/\bHASH-?SLH-DSA-SHA2-192F\b/i, '2.16.840.1.101.3.4.3.38'],
  [/\bHASH-?SLH-DSA-SHA2-256S\b/i, '2.16.840.1.101.3.4.3.39'],
  [/\bHASH-?SLH-DSA-SHA2-256F\b/i, '2.16.840.1.101.3.4.3.40'],
  [/\bHASH-?SLH-DSA-SHAKE-128S\b/i, '2.16.840.1.101.3.4.3.41'],
  [/\bHASH-?SLH-DSA-SHAKE-128F\b/i, '2.16.840.1.101.3.4.3.42'],
  [/\bHASH-?SLH-DSA-SHAKE-192S\b/i, '2.16.840.1.101.3.4.3.43'],
  [/\bHASH-?SLH-DSA-SHAKE-192F\b/i, '2.16.840.1.101.3.4.3.44'],
  [/\bHASH-?SLH-DSA-SHAKE-256S\b/i, '2.16.840.1.101.3.4.3.45'],
  [/\bHASH-?SLH-DSA-SHAKE-256F\b/i, '2.16.840.1.101.3.4.3.46'],
  // FIPS 205 Pure SLH-DSA (12 parameter sets)
  [/\bSLH-DSA-SHA2-128S\b/i, '2.16.840.1.101.3.4.3.20'],
  [/\bSLH-DSA-SHA2-128F\b/i, '2.16.840.1.101.3.4.3.21'],
  [/\bSLH-DSA-SHA2-192S\b/i, '2.16.840.1.101.3.4.3.22'],
  [/\bSLH-DSA-SHA2-192F\b/i, '2.16.840.1.101.3.4.3.23'],
  [/\bSLH-DSA-SHA2-256S\b/i, '2.16.840.1.101.3.4.3.24'],
  [/\bSLH-DSA-SHA2-256F\b/i, '2.16.840.1.101.3.4.3.25'],
  [/\bSLH-DSA-SHAKE-128S\b/i, '2.16.840.1.101.3.4.3.26'],
  [/\bSLH-DSA-SHAKE-128F\b/i, '2.16.840.1.101.3.4.3.27'],
  [/\bSLH-DSA-SHAKE-192S\b/i, '2.16.840.1.101.3.4.3.28'],
  [/\bSLH-DSA-SHAKE-192F\b/i, '2.16.840.1.101.3.4.3.29'],
  [/\bSLH-DSA-SHAKE-256S\b/i, '2.16.840.1.101.3.4.3.30'],
  [/\bSLH-DSA-SHAKE-256F\b/i, '2.16.840.1.101.3.4.3.31'],
  // Symmetric AES (NIST CSOR aes arc 2.16.840.1.101.3.4.1; exclude GCM-SIV from plain GCM OIDs)
  [/\bAES-128-ECB\b/i, '2.16.840.1.101.3.4.1.1'],
  [/\bAES-128-CBC\b/i, '2.16.840.1.101.3.4.1.2'],
  [/\bAES-128-GCM\b(?!-SIV\b)/i, '2.16.840.1.101.3.4.1.6'],
  [/\bAES-192-ECB\b/i, '2.16.840.1.101.3.4.1.21'],
  [/\bAES-192-CBC\b/i, '2.16.840.1.101.3.4.1.22'],
  [/\bAES-192-GCM\b(?!-SIV\b)/i, '2.16.840.1.101.3.4.1.26'],
  [/\bAES-256-ECB\b/i, '2.16.840.1.101.3.4.1.41'],
  [/\bAES-256-CBC\b/i, '2.16.840.1.101.3.4.1.42'],
  [/\bAES-256-GCM\b(?!-SIV\b)/i, '2.16.840.1.101.3.4.1.46'],
  [/\bCHACHA20-POLY1305\b/i, '1.2.840.113549.1.9.16.3.18'],
  // HMAC (match before underlying hashes; exclude composite KDFs like PBKDF2-HMAC-SHA256)
  [/\bHMAC[-_]?SHA-?256\b/i, '1.2.840.113549.2.9', { exclude: /\bPBKDF2\b/i, excludeFunctions: ['kdf'] }],
  [/\bHMAC[-_]?SHA-?384\b/i, '1.2.840.113549.2.10', { exclude: /\bPBKDF2\b/i, excludeFunctions: ['kdf'] }],
  [/\bHMAC[-_]?SHA-?512\b/i, '1.2.840.113549.2.11', { exclude: /\bPBKDF2\b/i, excludeFunctions: ['kdf'] }],
  [/\bHMAC[-_]?SHA-?1\b/i, '1.2.840.113549.2.7', { exclude: /\bPBKDF2\b/i, excludeFunctions: ['kdf'] }],
  // Standalone hashes (exclude composite signature/KEX/MAC/KDF algorithm names)
  [/^\s*SHA-?256\s*$/i, '2.16.840.1.101.3.4.2.1'],
  [/^\s*SHA-?384\s*$/i, '2.16.840.1.101.3.4.2.2'],
  [/^\s*SHA-?512\s*$/i, '2.16.840.1.101.3.4.2.3'],
  [/^\s*SHA3-256\s*$/i, '2.16.840.1.101.3.4.2.8'],
  [/^\s*SHA3-384\s*$/i, '2.16.840.1.101.3.4.2.9'],
  [/^\s*SHA3-512\s*$/i, '2.16.840.1.101.3.4.2.10'],
  [/^\s*SHA-?1\s*$/i, '1.3.14.3.2.26'],
  [/^\s*MD5\s*$/i, '1.2.840.113549.2.5'],
  // Classical ECC / EdDSA / X-curves
  [/\bED25519\b/i, '1.3.101.112'],
  [/\bED448\b/i, '1.3.101.113'],
  [/\bX448\b/i, '1.3.101.111'],
];

function mapPrimitive(asset) {
  const family = asset.family;
  const fn = asset.function;
  const alg = String(asset.algorithm || '');
  if (family === 'ML-DSA' || family === 'SLH-DSA' || family === 'LMS-XMSS' || family === 'FN-DSA' || fn === 'signature') {
    return 'signature';
  }
  if (family === 'ML-KEM' || family === 'HQC' || family === 'hybrid' || fn === 'key_exchange') {
    return family === 'ML-KEM' || family === 'HQC' || family === 'hybrid' ? 'kem' : 'key-agree';
  }
  if (fn === 'public_key_encryption' || fn === 'encryption_at_rest') {
    return 'pke';
  }
  if (fn === 'symmetric_encryption') {
    if (/GCM|POLY1305|CCM|SIV/i.test(alg)) return 'ae';
    if (/RC4/i.test(alg)) return 'stream-cipher';
    return 'block-cipher';
  }
  if (fn === 'kdf' || fn === 'password_hashing') return 'kdf';
  if (fn === 'hash') return 'hash';
  if (fn === 'mac') return 'mac';
  return 'other';
}

function mapCryptoFunctions(fn) {
  switch (fn) {
    case 'key_exchange':
      return ['keyderive', 'encapsulate'];
    case 'public_key_encryption':
    case 'encryption_at_rest':
      return ['encrypt', 'decrypt'];
    case 'signature':
      return ['sign', 'verify'];
    case 'symmetric_encryption':
      return ['encrypt', 'decrypt'];
    case 'kdf':
    case 'password_hashing':
      return ['keyderive'];
    case 'hash':
      return ['digest'];
    case 'mac':
      return ['tag'];
    default:
      return ['other'];
  }
}

function detectMode(asset) {
  const text = `${asset.algorithm || ''} ${asset.parameters || ''}`;
  if (/\bGCM-SIV\b/i.test(text)) return 'gcm';
  if (/\bGCM\b/i.test(text)) return 'gcm';
  if (/\bCBC\b/i.test(text)) return 'cbc';
  if (/\bECB\b/i.test(text)) return 'ecb';
  if (/\bCTR\b/i.test(text)) return 'ctr';
  if (/\bCCM\b/i.test(text)) return 'ccm';
  return undefined;
}

function detectPadding(asset) {
  const text = `${asset.algorithm || ''} ${asset.parameters || ''}`;
  if (/\bOAEP\b/i.test(text)) return 'oaep';
  if (/\bPKCS1v15|PKCS1_PADDING|RS256|RS384|RS512\b/i.test(text)) return 'pkcs1v15';
  if (/\bPSS|PS256|PS384|PS512\b/i.test(text)) return 'other';
  return undefined;
}

function detectCurve(asset) {
  const text = `${asset.algorithm || ''} ${asset.parameters || ''}`;
  if (/\b(?:secp256k1|ES256K)\b/i.test(text)) return 'secp256k1';
  if (/\b(?:P-?256|secp256r1|prime256v1|ES256)\b/i.test(text)) return 'secp256r1';
  if (/\b(?:P-?384|secp384r1|ES384)\b/i.test(text)) return 'secp384r1';
  if (/\b(?:P-?521|secp521r1|ES512)\b/i.test(text)) return 'secp521r1';
  if (/\b(?:X25519|Ed25519|curve25519)\b/i.test(text)) return 'curve25519';
  if (/\b(?:X448|Ed448|curve448)\b/i.test(text)) return 'curve448';
  return undefined;
}

function estimateQuantumLevel(asset) {
  if (asset.quantum_status === 'vulnerable') return 0;
  const alg = String(asset.algorithm || '');
  if (/ML-KEM-1024|ML-DSA-87|SLH-DSA.*256|SecP384r1MLKEM1024|HQC-256/i.test(alg)) return 5;
  if (/ML-KEM-768|ML-DSA-65|SLH-DSA.*192|X25519MLKEM768|SecP256r1MLKEM768|mlkem768|X-?Wing|HQC-192/i.test(alg)) return 3;
  if (/ML-DSA-44/i.test(alg)) return 2;
  if (/ML-KEM-512|SLH-DSA.*128|HQC-128/i.test(alg)) return 1;
  if (asset.family === 'symmetric') {
    if (asset.key_bits >= 256 || /AES-256|ChaCha20/i.test(alg)) return 5;
    if (asset.key_bits >= 192 || /AES-192/i.test(alg)) return 3;
    if (asset.key_bits >= 128 || /AES-128/i.test(alg)) return 1;
    return 0;
  }
  if (asset.family === 'hash') {
    if (/SHA-?512|SHA3-512/i.test(alg)) return 5;
    if (/SHA-?384|SHA3-384/i.test(alg)) return 3;
    if (/SHA-?256|SHA3-256/i.test(alg)) return 1;
    if (/MD5|SHA-?1/i.test(alg)) return 0;
  }
  if (asset.quantum_status === 'hybrid' || asset.quantum_status === 'post_quantum') return 3;
  return undefined;
}

function estimateClassicalBits(asset) {
  if (asset.family === 'RSA') {
    if (asset.key_bits >= 4096) return 152;
    if (asset.key_bits >= 3072) return 128;
    if (asset.key_bits >= 2048) return 112;
    if (asset.key_bits >= 1024) return 80;
  }
  if (['ECDSA', 'ECDH', 'EdDSA', 'X25519', 'X448'].includes(asset.family)) {
    if (asset.key_bits >= 512) return 256;
    if (asset.key_bits >= 384) return 192;
    if (asset.key_bits >= 255) return 128;
  }
  if (asset.family === 'symmetric' && typeof asset.key_bits === 'number') {
    return asset.key_bits;
  }
  return undefined;
}

function lookupOid(asset) {
  if (asset.oid) return asset.oid;
  const alg = String(asset.algorithm || '');
  const upper = alg.toUpperCase();
  // Do not assign a single constituent algorithm's OID to a hybrid or composite asset
  if (asset.family === 'hybrid' || /\b(?:composite|hybrid)\b|\+/i.test(alg)) {
    return undefined;
  }
  for (const [pattern, oid, rule] of OID_TABLE) {
    if (rule) {
      if (rule.exclude && rule.exclude.test(alg)) continue;
      if (rule.excludeFunctions && asset.function && rule.excludeFunctions.includes(asset.function)) continue;
    }
    if (pattern.test(alg)) return oid;
  }
  if (upper.includes('X25519') && !upper.includes('MLKEM') && !upper.includes('WING')) return '1.3.101.110';
  if (asset.family === 'RSA') return '1.2.840.113549.1.1.1';
  if (asset.family === 'ECDSA' || asset.family === 'ECDH') {
    const curve = detectCurve(asset);
    if (curve === 'secp256r1') return '1.2.840.10045.3.1.7';
    if (curve === 'secp384r1') return '1.3.132.0.34';
    if (curve === 'secp521r1') return '1.3.132.0.35';
    if (curve === 'secp256k1') return '1.3.132.0.10';
  }
  return undefined;
}

function deterministicUuid(seedText) {
  const hash = crypto.createHash('sha256').update(seedText).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

function buildCbom(findings, options = {}) {
  const specVersion = options.specVersion === '1.7' ? '1.7' : '1.6';
  const confirmed = findings.filter((rec) => rec.verdict === 'confirmed' && rec.asset);
  const seed = confirmed.map((r) => r.fingerprint).join('|') || 'empty-cbom';
  const timestamp = options.timestamp || new Date().toISOString();

  const components = confirmed.map((rec) => {
    const asset = rec.asset;
    const compliance = rec.compliance || defaultComplianceForFinding(rec);
    const algorithmProperties = {
      primitive: mapPrimitive(asset),
      cryptoFunctions: mapCryptoFunctions(asset.function),
    };

    if (asset.parameters) {
      algorithmProperties.parameterSetIdentifier = asset.parameters;
    } else if (typeof asset.key_bits === 'number') {
      algorithmProperties.parameterSetIdentifier = String(asset.key_bits);
    }

    const mode = detectMode(asset);
    if (mode) algorithmProperties.mode = mode;

    const padding = detectPadding(asset);
    if (padding) algorithmProperties.padding = padding;

    const curve = detectCurve(asset);
    if (curve) algorithmProperties.curve = curve;

    const classicalBits = estimateClassicalBits(asset);
    if (classicalBits !== undefined) {
      algorithmProperties.classicalSecurityLevel = classicalBits;
    }

    const quantumLevel = estimateQuantumLevel(asset);
    if (quantumLevel !== undefined) {
      algorithmProperties.nistQuantumSecurityLevel = quantumLevel;
    }

    const cryptoProperties = {
      assetType: 'algorithm',
      algorithmProperties,
    };

    const oid = lookupOid(asset);
    if (oid) {
      cryptoProperties.oid = oid;
    }

    const properties = [
      { name: 'pqc:fingerprint', value: rec.fingerprint },
      { name: 'pqc:scope_kind', value: rec.scope.kind },
      { name: 'pqc:scope_name', value: rec.scope.name },
      { name: 'pqc:unit', value: rec.scope.unit },
      { name: 'pqc:quantum_status', value: asset.quantum_status },
      { name: 'pqc:evidence_level', value: rec.evidence_level },
    ];

    if (asset.classical_flaw) {
      properties.push({ name: 'pqc:classical_flaw', value: asset.classical_flaw });
    }
    if (rec.severity && rec.severity.level) {
      properties.push({ name: 'pqc:severity', value: rec.severity.level });
    }
    if (rec.blast_radius && rec.blast_radius.reach) {
      properties.push({ name: 'pqc:blast_radius', value: rec.blast_radius.reach });
    }
    if (rec.exposure && rec.exposure.harvest_now_decrypt_later) {
      properties.push({ name: 'pqc:hndl', value: rec.exposure.harvest_now_decrypt_later });
    }
    if (rec.migration && Array.isArray(rec.migration.target) && rec.migration.target.length > 0) {
      properties.push({ name: 'pqc:migration_target', value: rec.migration.target.join(', ') });
    }
    if (compliance.nist_800_53 && compliance.nist_800_53.length > 0) {
      properties.push({ name: 'pqc:nist_800_53', value: compliance.nist_800_53.join(', ') });
    }
    if (compliance.nist_csf && compliance.nist_csf.length > 0) {
      properties.push({ name: 'pqc:nist_csf', value: compliance.nist_csf.join(', ') });
    }
    if (compliance.fips_standards && compliance.fips_standards.length > 0) {
      properties.push({ name: 'pqc:fips_standards', value: compliance.fips_standards.join(', ') });
    }

    return {
      type: 'cryptographic-asset',
      'bom-ref': `crypto:${rec.fingerprint}`,
      name: asset.algorithm,
      description: rec.title,
      cryptoProperties,
      properties,
    };
  });

  return {
    bomFormat: 'CycloneDX',
    specVersion,
    serialNumber: `urn:uuid:${deterministicUuid(seed)}`,
    version: 1,
    metadata: {
      timestamp,
      tools: {
        components: [
          {
            type: 'application',
            name: 'open-ctrl-tools/post-quantum-crypto',
            version: '0.1.0',
          },
        ],
      },
      component: {
        type: 'application',
        name: options.targetName || 'audited-system',
      },
    },
    components,
  };
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log(
      'Usage: node export-cbom.cjs <findings.json> [--out <cbom.json>] [--target-name <name>] [--spec-version 1.6|1.7] [--timestamp <iso>]',
    );
    process.exit(flags.help ? 0 : 1);
  }

  const findings = readJsonFile(positionals[0]);
  const cbom = buildCbom(findings, {
    targetName: typeof flags['target-name'] === 'string' ? flags['target-name'] : undefined,
    specVersion: typeof flags['spec-version'] === 'string' ? flags['spec-version'] : '1.6',
    timestamp: typeof flags.timestamp === 'string' ? flags.timestamp : undefined,
  });

  if (flags.out) {
    writeJsonFile(flags.out, cbom);
    console.log(`Exported CycloneDX ${cbom.specVersion} CBOM (${cbom.components.length} asset(s)) to ${flags.out}`);
    return;
  }

  process.stdout.write(`${JSON.stringify(cbom, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  buildCbom,
  lookupOid,
  estimateQuantumLevel,
};
