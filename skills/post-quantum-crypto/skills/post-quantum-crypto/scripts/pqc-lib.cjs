'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SKILL_ROOT = path.resolve(__dirname, '..');

const VULNERABLE_FAMILIES = new Set([
  'RSA',
  'ECDSA',
  'ECDH',
  'EdDSA',
  'X25519',
  'X448',
  'DH',
  'DSA',
  'ElGamal',
]);

const PQC_FAMILIES = new Set(['ML-KEM', 'ML-DSA', 'SLH-DSA', 'LMS-XMSS', 'HQC', 'FN-DSA']);

const CLASSICAL_FLAWS = new Set([
  'ecb_mode',
  'unauthenticated_cbc',
  'broken_cipher',
  'broken_hash',
  'nonce_reuse_risk',
  'weak_kdf',
  'weak_rng',
  'rsa_pkcs1v15',
  'jwt_alg_confusion',
  'cert_verification_disabled',
  'pre_standard_pqc_draft',
  'stateful_sig_state_risk',
  'missing_key_commitment',
  'other',
]);

const PRE_STANDARD_PQC_PATTERN =
  /\b(?:X25519Kyber768Draft00|P256Kyber768Draft00|Kyber(?:512|768|1024)(?:_r3|Draft\d*)?|Dilithium[235](?:_r3)?|SPHINCS\+)\b/i;

const CONFIDENTIALITY_FUNCTIONS = new Set([
  'key_exchange',
  'public_key_encryption',
  'encryption_at_rest',
]);

const SEVERITY_ORDER = {
  high: 0,
  medium: 1,
  low: 2,
  informational: 3,
};

const REACH_ORDER = {
  organization_wide: 0,
  multiple_systems: 1,
  single_system: 2,
  unknown: 3,
};

const LIFETIME_ORDER = {
  long: 0,
  medium: 1,
  short: 2,
  ephemeral: 3,
  unknown: 4,
};

const VERDICT_ORDER = {
  confirmed: 0,
  needs_validation: 1,
  rejected: 2,
};

const PQC_TARGET_PATTERNS = [
  /\bML-KEM(?:-(?:512|768|1024))?\b/i,
  /\bML-DSA(?:-(?:44|65|87))?\b/i,
  /\bSLH-DSA(?:-(?:SHA2|SHAKE)-(?:128|192|256)[sf])?\b/i,
  /\bHQC(?:-(?:128|192|256))?\b/i,
  /\bFIPS\s*(?:203|204|205|206)\b/i,
  /\bRFC\s*(?:10024|9881|9370)\b/i,
  /\b(?:X25519MLKEM768|SecP256r1MLKEM768|SecP384r1MLKEM1024)\b/i,
  /\bX[-_]?Wing\b/i,
  /\bmlkem768x25519-sha256\b/i,
  /\bsntrup761x25519-sha512\b/i,
  /\bRosenpass\b/i,
  /\b(?:LMS|XMSS|HSS|FN-DSA|FALCON)\b/i,
  /\bhybrid\b/i,
  /\bpost[- ]?quantum\b/i,
  /\bPQC\b/,
  /\bSYMMETRIC_DEFAULT\b/,
  /\bAES-256(?:-GCM(?:-SIV)?|-KW)?\b/i,
  /\b(?:X)?ChaCha20-Poly1305\b/i,
  /\bHMAC-SHA-(?:256|384|512)\b/i,
  /\bSHA-(?:256|384|512)\b/i,
  /\bSHA3-(?:256|384|512)\b/i,
  /\bArgon2id\b/i,
  /\bscrypt\b/i,
  /\bHKDF\b/i,
  /\bPBKDF2-HMAC-SHA(?:256|384|512)\b/i,
  /\bCSPRNG\b/i,
  /\bretire\b|\bremove\b|\bdecommission\b|\benable certificate verification\b/i,
];

const CLASSICAL_ONLY_TARGET_PATTERN =
  /\b(RSA(?:[-_ ]?\d{3,4})?|ECDSA|ECDH|Ed25519|Ed448|X25519|X448|P-?(?:256|384|521)|secp\d+[rk]1|DH|DSA|ElGamal|RS(?:256|384|512)|ES(?:256|384|512)|PS(?:256|384|512))\b/i;

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        const key = token.slice(2, eq);
        const val = token.slice(eq + 1);
        flags[key] = val;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasPqcOrNonAsymmetricTarget(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return false;
  return targets.some((entry) => {
    if (typeof entry !== 'string') return false;
    return PQC_TARGET_PATTERNS.some((pattern) => pattern.test(entry));
  });
}

function isClassicalOnlyTargetList(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return false;
  if (hasPqcOrNonAsymmetricTarget(targets)) return false;
  return targets.some((entry) => typeof entry === 'string' && CLASSICAL_ONLY_TARGET_PATTERN.test(entry));
}

function defaultComplianceForFinding(record) {
  const fn = record.asset && record.asset.function;
  const scopeKind = record.scope && record.scope.kind;
  const nist80053 = new Set(['SC-13', 'SC-12']);
  const nistCsf = new Set(['PR.DS-02', 'ID.RA-01']);
  const fips = new Set();
  let cnsaCategory = 'General Cryptographic Asset';

  if (fn === 'key_exchange') {
    nist80053.add('SC-8');
    nist80053.add('SC-23');
    nistCsf.add('PR.DS-02');
    fips.add('FIPS 203 (ML-KEM)');
    fips.add('NIST SP 800-227 (KEMs)');
    cnsaCategory = 'Key Establishment (ML-KEM-1024 / RFC 10024 Hybrid X25519MLKEM768)';
  } else if (fn === 'public_key_encryption' || fn === 'encryption_at_rest') {
    nist80053.add('SC-28');
    nistCsf.add('PR.DS-01');
    fips.add('FIPS 203 (ML-KEM)');
    fips.add('NIST SP 800-227 (KEMs)');
    cnsaCategory = 'Key Establishment / Data Protection (ML-KEM / X-Wing + AES-256-GCM)';
  } else if (fn === 'signature') {
    nist80053.add('IA-5');
    nist80053.add('SI-7');
    nistCsf.add('PR.AA-01');
    fips.add('FIPS 204 (ML-DSA)');
    fips.add('FIPS 205 (SLH-DSA)');
    cnsaCategory = 'Digital Signatures (ML-DSA-87 / LMS-XMSS for firmware)';
  } else if (fn === 'symmetric_encryption' || fn === 'hash' || fn === 'mac') {
    nist80053.add('SC-13');
    nist80053.add('SC-28');
    nistCsf.add('PR.DS-01');
    fips.add('FIPS 197 (AES-256)');
    fips.add('NIST SP 800-38D (AES-GCM)');
    fips.add('FIPS 180-4 / FIPS 202 (SHA-384/SHA-512)');
    cnsaCategory = 'Symmetric / Hash (AES-256, SHA-384+)';
  } else if (fn === 'kdf' || fn === 'password_hashing') {
    nist80053.add('IA-5');
    nist80053.add('SC-12');
    nistCsf.add('PR.AA-01');
    fips.add('NIST SP 800-56C (KDFs)');
    fips.add('NIST SP 800-132 (PBKDF2) / RFC 9106 (Argon2id)');
    cnsaCategory = 'Key Derivation & Credential Protection (HKDF / Argon2id)';
  }

  if (scopeKind === 'vendor' || scopeKind === 'dependency') {
    nist80053.add('SR-3');
    nist80053.add('SR-6');
    nistCsf.add('GV.SC-03');
  } else {
    nist80053.add('CM-6');
  }

  return {
    nist_800_53: Array.from(nist80053).sort(),
    nist_csf: Array.from(nistCsf).sort(),
    fips_standards: Array.from(fips),
    cnsa_2_0_category: cnsaCategory,
    cmvp_check_needed:
      record.asset &&
      (record.asset.quantum_status === 'vulnerable' ||
        record.asset.quantum_status === 'hybrid' ||
        record.asset.quantum_status === 'post_quantum' ||
        record.asset.quantum_status === 'symmetric_review'),
  };
}

function effectiveBand(record) {
  if (record.verdict === 'confirmed' && record.severity && record.severity.level) {
    return record.severity.level;
  }
  if (record.verdict === 'needs_validation' && record.provisional_band) {
    return record.provisional_band;
  }
  return 'informational';
}

function compareFindings(a, b, options = {}) {
  const smallerKeysFirst = Boolean(options.smallerKeysFirst);

  // Rejected records always sort last
  const aRej = a.verdict === 'rejected' ? 1 : 0;
  const bRej = b.verdict === 'rejected' ? 1 : 0;
  if (aRej !== bRej) return aRej - bRej;

  // 1. Severity band (or provisional_band for needs_validation)
  const bandDiff =
    (SEVERITY_ORDER[effectiveBand(a)] ?? 99) - (SEVERITY_ORDER[effectiveBand(b)] ?? 99);
  if (bandDiff !== 0) return bandDiff;

  // 2. Confirmed before needs_validation within the same band
  const verdictDiff = (VERDICT_ORDER[a.verdict] ?? 99) - (VERDICT_ORDER[b.verdict] ?? 99);
  if (verdictDiff !== 0) return verdictDiff;

  // 3. Wider blast radius first
  const aReach = a.blast_radius && a.blast_radius.reach ? a.blast_radius.reach : 'unknown';
  const bReach = b.blast_radius && b.blast_radius.reach ? b.blast_radius.reach : 'unknown';
  const reachDiff = (REACH_ORDER[aReach] ?? 99) - (REACH_ORDER[bReach] ?? 99);
  if (reachDiff !== 0) return reachDiff;

  // 4. On by default before optional
  const aDefault = a.on_by_default === true ? 0 : 1;
  const bDefault = b.on_by_default === true ? 0 : 1;
  if (aDefault !== bDefault) return aDefault - bDefault;

  // 5. Optional tie-break: smaller classical keys first (within same family/role)
  if (smallerKeysFirst) {
    const aBits = a.asset && typeof a.asset.key_bits === 'number' ? a.asset.key_bits : Infinity;
    const bBits = b.asset && typeof b.asset.key_bits === 'number' ? b.asset.key_bits : Infinity;
    if (aBits !== bBits) return aBits - bBits;
  }

  // 6. Confidentiality (HNDL) before signatures
  const aConf = a.asset && CONFIDENTIALITY_FUNCTIONS.has(a.asset.function) ? 0 : 1;
  const bConf = b.asset && CONFIDENTIALITY_FUNCTIONS.has(b.asset.function) ? 0 : 1;
  if (aConf !== bConf) return aConf - bConf;

  // 7. Longer data lifetime first
  const aLife = a.exposure && a.exposure.data_lifetime ? a.exposure.data_lifetime : 'unknown';
  const bLife = b.exposure && b.exposure.data_lifetime ? b.exposure.data_lifetime : 'unknown';
  const lifeDiff = (LIFETIME_ORDER[aLife] ?? 99) - (LIFETIME_ORDER[bLife] ?? 99);
  if (lifeDiff !== 0) return lifeDiff;

  // 8. In-tree repositories before external/vendor/dependency
  const scopeRank = { repository: 0, system: 1, dependency: 2, vendor: 3 };
  const aScope = scopeRank[a.scope && a.scope.kind] ?? 9;
  const bScope = scopeRank[b.scope && b.scope.kind] ?? 9;
  if (aScope !== bScope) return aScope - bScope;

  // 9. Deterministic fallback by fingerprint
  return String(a.fingerprint || '').localeCompare(String(b.fingerprint || ''));
}

module.exports = {
  SKILL_ROOT,
  VULNERABLE_FAMILIES,
  PQC_FAMILIES,
  CLASSICAL_FLAWS,
  PRE_STANDARD_PQC_PATTERN,
  CONFIDENTIALITY_FUNCTIONS,
  SEVERITY_ORDER,
  REACH_ORDER,
  LIFETIME_ORDER,
  VERDICT_ORDER,
  readJsonFile,
  writeJsonFile,
  parseArgs,
  isNonEmptyString,
  isPlainObject,
  hasPqcOrNonAsymmetricTarget,
  isClassicalOnlyTargetList,
  defaultComplianceForFinding,
  effectiveBand,
  compareFindings,
};
