#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { SKILL_ROOT, parseArgs, readJsonFile, writeJsonFile } = require('./pqc-lib.cjs');

const DEFAULT_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.venv',
  'venv',
  '__pycache__',
  '.terraform',
  'coverage',
]);

const TEST_DIR_PATTERN = /(^|\/)(?:__tests__|tests?|spec|specs|fixtures?|testdata|mocks?)(\/|$)/i;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[^.]+$|_test\.go$|(^|\/)test_[^/]+\.py$/i;

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.pdf', '.zip',
  '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.woff', '.woff2', '.ttf',
  '.otf', '.eot', '.mp3', '.mp4', '.mov', '.webm', '.wav', '.exe', '.dll',
  '.so', '.dylib', '.bin', '.o', '.a', '.class', '.jar', '.pyc', '.wasm',
  '.sqlite', '.db',
]);

const MAX_FILE_BYTES = 1024 * 1024; // 1 MiB

function isTestPath(relPath) {
  return TEST_DIR_PATTERN.test(relPath) || TEST_FILE_PATTERN.test(relPath);
}

function moduleBucket(relPath) {
  const parts = relPath.split('/');
  if (parts.length === 1) return '(root)';
  if (parts.length === 2) return parts[0];
  return `${parts[0]}/${parts[1]}`;
}

function parseSemverPair(raw) {
  const m = String(raw || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2] || 0),
    patch: Number(m[3] || 0),
  };
}

function assessRuntimeReadiness(runtime, versionStr) {
  const v = parseSemverPair(versionStr);
  if (!v) return { status: 'verify', note: 'Unable to parse version automatically; verify PQC/TLS defaults manually.' };

  if (runtime === 'go') {
    if (v.major > 1 || (v.major === 1 && v.minor >= 24)) {
      return { status: 'ready', note: 'Go 1.24+ includes crypto/mlkem and negotiates X25519MLKEM768 by default unless CurvePreferences overrides it.' };
    }
    return { status: 'upgrade_recommended', note: 'Go <1.24 lacks default X25519MLKEM768 TLS 1.3 hybrid key exchange; upgrade to Go 1.24+.' };
  }
  if (runtime === 'node') {
    if (v.major > 24 || (v.major === 24 && v.minor >= 7)) {
      return { status: 'ready', note: 'Node.js 24.7+ supports native ML-KEM & ML-DSA in node:crypto and ships OpenSSL 3.5+.' };
    }
    return { status: 'upgrade_recommended', note: 'Node.js <24.7 lacks native ML-KEM/ML-DSA APIs; verify linked OpenSSL version (3.5+ required for native hybrid TLS).' };
  }
  if (runtime === 'dotnet') {
    if (v.major >= 10) {
      return { status: 'ready', note: '.NET 10+ includes native MLKem, MLDsa, SlhDsa, and CompositeMLDsa (requires OpenSSL 3.5+ on Linux or Windows CNG).' };
    }
    return { status: 'upgrade_recommended', note: '.NET <10 lacks native System.Security.Cryptography PQC APIs; upgrade to .NET 10+.' };
  }
  if (runtime === 'java') {
    if (v.major >= 24) {
      return { status: 'ready', note: 'Java 24+ includes JEP 496 (ML-KEM) and JEP 497 (ML-DSA) natively in core JDK.' };
    }
    return { status: 'upgrade_recommended', note: 'Java <24 lacks native JEP 496/497 PQC APIs; upgrade to JDK 24+ or verify Bouncy Castle PQC provider.' };
  }
  if (runtime === 'python') {
    return { status: 'verify', note: 'Python PQC/TLS hybrid support depends on linked OpenSSL (3.5+ needed) and pyca/cryptography release.' };
  }
  if (runtime === 'rust') {
    return { status: 'verify', note: 'Rust PQC depends on crates (rustls + aws-lc-rs with prefer-post-quantum, or ml-kem / ml-dsa crates).' };
  }
  return { status: 'verify', note: 'Verify base image OpenSSL (3.5+) and runtime PQC defaults.' };
}

function detectRuntimePins(relPath, content) {
  const base = path.basename(relPath);
  const pins = [];

  if (base === 'go.mod') {
    const m = content.match(/^\s*go\s+(\d+\.\d+(?:\.\d+)?)/m);
    if (m) {
      const readiness = assessRuntimeReadiness('go', m[1]);
      pins.push({ runtime: 'go', version: m[1], file: relPath, ...readiness });
    }
  } else if (base === '.nvmrc' || base === '.node-version') {
    const ver = content.trim().split(/\r?\n/)[0];
    if (ver) {
      const readiness = assessRuntimeReadiness('node', ver);
      pins.push({ runtime: 'node', version: ver, file: relPath, ...readiness });
    }
  } else if (base === 'package.json') {
    try {
      const pkg = JSON.parse(content);
      if (pkg.engines && pkg.engines.node) {
        const readiness = assessRuntimeReadiness('node', pkg.engines.node);
        pins.push({ runtime: 'node', version: String(pkg.engines.node), file: relPath, ...readiness });
      }
    } catch {
      // ignore malformed JSON
    }
  } else if (base === '.python-version') {
    const ver = content.trim().split(/\r?\n/)[0];
    if (ver) {
      const readiness = assessRuntimeReadiness('python', ver);
      pins.push({ runtime: 'python', version: ver, file: relPath, ...readiness });
    }
  } else if (base === 'pyproject.toml') {
    const m = content.match(/requires-python\s*=\s*["']([^"']+)["']/i);
    if (m) {
      const readiness = assessRuntimeReadiness('python', m[1]);
      pins.push({ runtime: 'python', version: m[1], file: relPath, ...readiness });
    }
  } else if (base === 'Cargo.toml') {
    const m = content.match(/^\s*rust-version\s*=\s*"([^"]+)"/m);
    if (m) {
      const readiness = assessRuntimeReadiness('rust', m[1]);
      pins.push({ runtime: 'rust', version: m[1], file: relPath, ...readiness });
    }
  } else if (base.endsWith('.csproj')) {
    const m = content.match(/<TargetFramework>net(\d+\.\d+)<\/TargetFramework>/i);
    if (m) {
      const readiness = assessRuntimeReadiness('dotnet', m[1]);
      pins.push({ runtime: 'dotnet', version: `net${m[1]}`, file: relPath, ...readiness });
    }
  } else if (base === 'global.json') {
    try {
      const gj = JSON.parse(content);
      if (gj.sdk && gj.sdk.version) {
        const readiness = assessRuntimeReadiness('dotnet', gj.sdk.version);
        pins.push({ runtime: 'dotnet', version: String(gj.sdk.version), file: relPath, ...readiness });
      }
    } catch {
      // ignore
    }
  } else if (base === 'Dockerfile' || base.startsWith('Dockerfile.') || base.endsWith('.Dockerfile')) {
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*FROM\s+(?:--platform=\S+\s+)?([^\s]+)/i);
      if (m) {
        const image = m[1];
        let rt = 'container_image';
        let ver = image;
        const nodeM = image.match(/(?:^|\/)node:(\d+(?:\.\d+)*)/i);
        const goM = image.match(/(?:^|\/)golang:(\d+(?:\.\d+)*)/i);
        const pyM = image.match(/(?:^|\/)python:(\d+(?:\.\d+)*)/i);
        const javaM = image.match(/(?:eclipse-temurin|openjdk|amazoncorretto):(\d+(?:\.\d+)*)/i);
        const dotnetM = image.match(/dotnet\/(?:aspnet|runtime|sdk):(\d+(?:\.\d+)*)/i);
        if (nodeM) { rt = 'node'; ver = nodeM[1]; }
        else if (goM) { rt = 'go'; ver = goM[1]; }
        else if (pyM) { rt = 'python'; ver = pyM[1]; }
        else if (javaM) { rt = 'java'; ver = javaM[1]; }
        else if (dotnetM) { rt = 'dotnet'; ver = dotnetM[1]; }
        const readiness = assessRuntimeReadiness(rt, ver);
        pins.push({ runtime: rt, version: image, file: relPath, ...readiness });
      }
    }
  }

  return pins;
}

function compilePatternCatalog(catalogPath) {
  const raw = readJsonFile(catalogPath);
  const categories = raw.categories.map((cat) => ({
    ...cat,
    compiled: cat.patterns.map((source) => new RegExp(source, 'i')),
  }));
  return {
    version: raw.version,
    categories,
    dependencyIndicators: raw.dependency_indicators || {},
  };
}

function walkFiles(rootDir, options, relBase = '', acc = []) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
    const absPath = path.join(rootDir, entry.name);

    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      if (DEFAULT_IGNORE_DIRS.has(entry.name)) continue;
      if (!options.includeTests && isTestPath(`${relPath}/`)) continue;
      walkFiles(absPath, options, relPath, acc);
      continue;
    }

    if (!entry.isFile()) continue;
    if (!options.includeTests && isTestPath(relPath)) continue;

    const ext = path.extname(entry.name).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) continue;

    let stat;
    try {
      stat = fs.statSync(absPath);
    } catch {
      continue;
    }
    if (stat.size === 0 || stat.size > options.maxBytes) continue;

    acc.push({ absPath, relPath, size: stat.size });
  }
  return acc;
}

const SENSITIVE_QUERY_PARAM_RE =
  /(^|[?&])((?:access_?token|auth(?:_?token)?|token|password|passwd|secret|api_?key|key|sig(?:nature)?|credential|private_?token|x-amz-(?:security-token|signature|credential)))=([^&#]*)/gi;

function sanitizeDependencySpec(raw) {
  const text = String(raw || '').trim();
  if (!text) return text;
  let sanitized = text.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/gi, '$1[REDACTED]@');
  sanitized = sanitized.replace(SENSITIVE_QUERY_PARAM_RE, '$1$2=[REDACTED]');
  return sanitized;
}

function detectDependencyManifest(relPath, content, indicators) {
  const base = path.basename(relPath);
  const matches = [];

  if (base === 'package.json') {
    try {
      const pkg = JSON.parse(content);
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
        ...(pkg.peerDependencies || {}),
        ...(pkg.optionalDependencies || {}),
      };
      for (const dep of indicators.npm || []) {
        if (Object.prototype.hasOwnProperty.call(allDeps, dep)) {
          matches.push({ ecosystem: 'npm', package: dep, version: sanitizeDependencySpec(allDeps[dep]), file: relPath });
        }
      }
    } catch {
      // Ignore malformed JSON manifests during first-pass scan
    }
  } else if (base === 'go.mod') {
    for (const dep of indicators.go || []) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^\\s*(?:require\\s+)?(${escaped}(?:/v\\d+)?)\\s+(\\S+)`, 'm');
      const m = content.match(re);
      if (m) matches.push({ ecosystem: 'go', package: m[1], version: sanitizeDependencySpec(m[2]), file: relPath });
    }
  } else if (base === 'requirements.txt' || base === 'pyproject.toml') {
    for (const dep of indicators.python || []) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|["'\\s])${escaped}(?:\\s*@\\s*([^\\s"',;#\\]]+)|\\s*([=<>!~][^\\s"',;#\\]]*))?`, 'im');
      const m = content.match(re);
      if (m) matches.push({ ecosystem: 'python', package: dep, version: sanitizeDependencySpec(m[1] || m[2] || 'unspecified'), file: relPath });
    }
  } else if (base === 'Cargo.toml') {
    for (const dep of indicators.rust || []) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^\\s*${escaped}\\s*=\\s*(?:"([^"]+)"|\\{[^}]*version\\s*=\\s*"([^"]+)")`, 'm');
      const m = content.match(re);
      if (m) matches.push({ ecosystem: 'rust', package: dep, version: sanitizeDependencySpec(m[1] || m[2] || 'unspecified'), file: relPath });
    }
  } else if (base === 'pom.xml' || base === 'build.gradle' || base === 'build.gradle.kts') {
    for (const dep of indicators.java || []) {
      if (content.includes(dep)) {
        matches.push({ ecosystem: 'java', package: dep, version: 'see manifest', file: relPath });
      }
    }
  } else if (base.endsWith('.csproj') || base === 'Directory.Packages.props') {
    for (const dep of indicators.dotnet || []) {
      const escaped = dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`Include="${escaped}"[^>]*Version="([^"]+)"`, 'i');
      const m = content.match(re);
      if (m) {
        matches.push({ ecosystem: 'dotnet', package: dep, version: sanitizeDependencySpec(m[1]), file: relPath });
      } else if (content.includes(dep)) {
        matches.push({ ecosystem: 'dotnet', package: dep, version: 'see manifest', file: relPath });
      }
    }
  }

  return matches;
}

const SECRET_BEARING_CRYPTO_CALL_RE =
  /\b(?:jwt\.(?:sign|verify|encode|decode)|SignJWT|jwtVerify|SignedString|createCipher(?:iv)?|createDecipher(?:iv)?|createHmac|createSign|createVerify|createPrivateKey|createSecretKey|publicEncrypt|privateDecrypt|privateEncrypt|publicDecrypt|pbkdf2(?:Sync)?|PBKDF2HMAC|scrypt(?:Sync)?|hkdf(?:Sync)?|hmac\.new|SecretKeySpec|Fernet|AES\.new|Math\.random)\b/i;

const SECRET_ASSIGNMENT_RE =
  /(?:secret|password|passwd|passphrase|private_?key|priv_?key|signing_?key|encryption_?key|hmac_?key|master_?key|api_?key|auth_?key|preshared_?key|token)\w*\s*[:=]\s*(?:b?['"`][^'"`\n]+['"`])/i;

const CLI_SECRET_FLAG_RE =
  /(--(?:passphrase|password|passwd|secret|token|api-?key|private-?key)(?:=|\s+))(?:['"`][^'"`\n]+['"`]|\S+)/gi;

const SAFE_CRYPTO_LITERAL_RE = new RegExp(
  '^(?:' +
    '(?:HS|RS|PS|ES)(?:256|384|512)|ES256K|EdDSA|none|ECDH-ES(?:\\+A(?:128|192|256)KW)?|' +
    'aes-(?:128|192|256)-(?:ecb|cbc|ctr|gcm|ccm|gcm-siv|ocb)|chacha20-poly1305|des|des-ede3|3des|rc4|bf-cbc|blowfish|' +
    'AES(?:\\/(?:ECB|CBC|GCM|CTR)(?:\\/[A-Za-z0-9]+)?)?|' +
    'md5|sha-?1|sha-?224|sha-?256|sha-?384|sha-?512|sha3-(?:256|384|512)|blake2[bs]\\d*|' +
    'utf-?8|ascii|latin1|hex|base64|base64url|binary|pem|der|jwk|spki|pkcs1|pkcs8|raw|' +
    'rsa|rsa-pss|ec|ed25519|ed448|x25519|x448|\\d+[smhd]' +
  ')$',
  'i',
);

function redactInlineCryptoLiterals(line) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    let prefix = '';
    const prevIsWord = i > 0 && /\w/.test(line[i - 1]);
    if (!prevIsWord) {
      const prefMatch = line.slice(i).match(/^([bBrRuUfF]{1,2})(['"`])/);
      if (prefMatch) {
        prefix = prefMatch[1];
      }
    }
    const quoteIdx = i + prefix.length;
    const quote = line[quoteIdx];
    if ((quote === "'" || quote === '"' || quote === '`') && (prefix || !prevIsWord)) {
      let j = quoteIdx + 1;
      let closed = false;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          closed = true;
          break;
        }
        j += 1;
      }
      if (!closed) {
        out += `${quote}[REDACTED]${quote}`;
        break;
      }
      const inner = line.slice(quoteIdx + 1, j);
      const after = line.slice(j + 1);
      const isPropertyKey = /^\s*:/.test(after);
      if (!inner || isPropertyKey || SAFE_CRYPTO_LITERAL_RE.test(inner.trim())) {
        out += line.slice(i, j + 1);
      } else {
        out += `${quote}[REDACTED]${quote}`;
      }
      i = j + 1;
      continue;
    }
    out += line[i];
    i += 1;
  }
  return out;
}

function redactPotentialSecretLine(line) {
  if (/-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----/i.test(line)) {
    return '[PEM PRIVATE KEY HEADER DETECTED — CONTENT OMITTED]';
  }
  if (/^\s*(?:PresharedKey|PrivateKey)\s*[:=]\s*\S+/i.test(line)) {
    return '[POTENTIAL SECRET LITERAL — REDACTED]';
  }
  if (SECRET_ASSIGNMENT_RE.test(line)) {
    return '[POTENTIAL SECRET LITERAL — REDACTED]';
  }
  let sanitized = line.replace(CLI_SECRET_FLAG_RE, '$1[REDACTED]');
  if (SECRET_BEARING_CRYPTO_CALL_RE.test(sanitized)) {
    sanitized = redactInlineCryptoLiterals(sanitized);
  }
  return sanitized.trim().slice(0, 160);
}

function scanDirectory(targetDir, options = {}) {
  const resolvedRoot = path.resolve(targetDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`Target directory does not exist: ${resolvedRoot}`);
  }

  const catalogPath = options.patternsPath || path.join(SKILL_ROOT, 'references', 'crypto-patterns.json');
  const catalog = compilePatternCatalog(catalogPath);
  const scanOptions = {
    includeTests: Boolean(options.includeTests),
    maxBytes: Number(options.maxBytes || MAX_FILE_BYTES),
  };

  const files = walkFiles(resolvedRoot, scanOptions);
  const hits = [];
  const dependencies = [];
  const runtimePins = [];
  const byModule = new Map();
  const byCategory = new Map();

  for (const file of files) {
    let raw;
    try {
      raw = fs.readFileSync(file.absPath);
    } catch {
      continue;
    }
    // Skip binary files containing null bytes
    if (raw.includes(0)) continue;

    const text = raw.toString('utf8');
    const depMatches = detectDependencyManifest(file.relPath, text, catalog.dependencyIndicators);
    dependencies.push(...depMatches);

    const rtMatches = detectRuntimePins(file.relPath, text);
    runtimePins.push(...rtMatches);

    const lines = text.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      if (!line || line.length > 2000) continue;

      for (const cat of catalog.categories) {
        let matched = null;
        for (const regex of cat.compiled) {
          const m = line.match(regex);
          if (m) {
            matched = m[0];
            break;
          }
        }
        if (matched) {
          const mod = moduleBucket(file.relPath);
          const sanitizedSnippet = redactPotentialSecretLine(line);
          const sanitizedMatch =
            sanitizedSnippet === '[PEM PRIVATE KEY HEADER DETECTED — CONTENT OMITTED]' ||
            sanitizedSnippet === '[POTENTIAL SECRET LITERAL — REDACTED]'
              ? sanitizedSnippet
              : redactPotentialSecretLine(matched);
          hits.push({
            file: file.relPath,
            line: idx + 1,
            module: mod,
            area: cat.area,
            category: cat.id,
            family: cat.family,
            function: cat.function,
            quantum_status: cat.quantum_status,
            match: sanitizedMatch,
            snippet: sanitizedSnippet,
          });
          byModule.set(mod, (byModule.get(mod) || 0) + 1);
          byCategory.set(cat.id, (byCategory.get(cat.id) || 0) + 1);
        }
      }
    }
  }

  const moduleSummary = Array.from(byModule.entries())
    .map(([module, count]) => ({ module, count }))
    .sort((a, b) => b.count - a.count || a.module.localeCompare(b.module));

  const categorySummary = Array.from(byCategory.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  return {
    target: resolvedRoot,
    scanned_at: new Date().toISOString(),
    pattern_catalog_version: catalog.version,
    include_tests: scanOptions.includeTests,
    files_scanned: files.length,
    total_hits: hits.length,
    module_summary: moduleSummary,
    category_summary: categorySummary,
    runtime_pins: runtimePins,
    dependencies,
    hits,
  };
}

function formatMarkdownReport(result) {
  const lines = [
    '# Post-Quantum Static Scan Summary',
    '',
    `- **Target:** \`${result.target}\``,
    `- **Catalog Version:** \`${result.pattern_catalog_version}\``,
    `- **Files scanned:** ${result.files_scanned}`,
    `- **Total hits:** ${result.total_hits}`,
    `- **Runtime pins detected:** ${(result.runtime_pins || []).length}`,
    `- **Crypto dependencies detected:** ${result.dependencies.length}`,
    '',
    '## Ownership Map Candidates (by Module)',
    '',
    '| Module | Hits |',
    '| --- | ---: |',
  ];
  for (const row of result.module_summary) {
    lines.push(`| \`${row.module}\` | ${row.count} |`);
  }
  if (result.module_summary.length === 0) {
    lines.push('| _(none)_ | 0 |');
  }

  lines.push('', '## Category Breakdown', '', '| Category | Hits |', '| --- | ---: |');
  for (const row of result.category_summary) {
    lines.push(`| \`${row.category}\` | ${row.count} |`);
  }
  if (result.category_summary.length === 0) {
    lines.push('| _(none)_ | 0 |');
  }

  if (result.runtime_pins && result.runtime_pins.length > 0) {
    lines.push('', '## Runtime Version Pins & PQC Readiness', '', '| Runtime | Version | File | Status | Notes |', '| --- | --- | --- | --- | --- |');
    for (const pin of result.runtime_pins) {
      lines.push(`| ${pin.runtime} | \`${pin.version}\` | \`${pin.file}\` | \`${pin.status}\` | ${pin.note} |`);
    }
  }

  if (result.dependencies.length > 0) {
    lines.push('', '## Cryptographic Dependencies', '', '| Ecosystem | Package | Version | Manifest |', '| --- | --- | --- | --- |');
    for (const dep of result.dependencies) {
      lines.push(`| ${dep.ecosystem} | \`${dep.package}\` | \`${dep.version}\` | \`${dep.file}\` |`);
    }
  }

  lines.push('', '## Sample Hits (First 50)', '', '| File | Line | Area | Category | Match |', '| --- | ---: | --- | --- | --- |');
  for (const hit of result.hits.slice(0, 50)) {
    lines.push(`| \`${hit.file}\` | ${hit.line} | ${hit.area} | \`${hit.category}\` | \`${hit.match.replace(/\|/g, '\\|')}\` |`);
  }
  if (result.hits.length === 0) {
    lines.push('| _(none)_ | - | - | - | - |');
  }

  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log(
      'Usage: node scan-crypto.cjs <target-dir> [--format json|markdown] [--out <file>] [--include-tests] [--patterns <file>]',
    );
    process.exit(flags.help ? 0 : 1);
  }

  const targetDir = positionals[0];
  const format = flags.format || 'json';
  const result = scanDirectory(targetDir, {
    includeTests: Boolean(flags['include-tests']),
    patternsPath: typeof flags.patterns === 'string' ? flags.patterns : undefined,
  });

  if (flags.out) {
    if (format === 'markdown') {
      fs.mkdirSync(path.dirname(flags.out), { recursive: true });
      fs.writeFileSync(flags.out, formatMarkdownReport(result), 'utf8');
    } else {
      writeJsonFile(flags.out, result);
    }
    return;
  }

  if (format === 'markdown') {
    process.stdout.write(formatMarkdownReport(result));
  } else {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  scanDirectory,
  formatMarkdownReport,
  assessRuntimeReadiness,
  redactPotentialSecretLine,
};
