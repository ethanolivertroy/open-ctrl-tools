'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scanDirectory, formatMarkdownReport, redactPotentialSecretLine } = require(
  '../skills/post-quantum-crypto/scripts/scan-crypto.cjs',
);

const SAMPLE_TARGET = path.resolve(__dirname, '..', 'examples', 'sample-target');

test('scanDirectory detects classical crypto across sample-target code, configs, IaC, and dependencies', () => {
  const res = scanDirectory(SAMPLE_TARGET);
  assert.ok(res.files_scanned >= 7);
  assert.ok(res.total_hits >= 15);

  const hitFiles = new Set(res.hits.map((h) => h.file));
  assert.ok(hitFiles.has('src/auth/tokens.js'));
  assert.ok(hitFiles.has('src/exports/envelope.js'));
  assert.ok(hitFiles.has('deploy/nginx.conf'));
  assert.ok(hitFiles.has('deploy/sshd_config'));
  assert.ok(hitFiles.has('infra/kms.tf'));

  const depNames = new Set(res.dependencies.map((d) => `${d.ecosystem}:${d.package}`));
  assert.ok(depNames.has('npm:jsonwebtoken'));
  assert.ok(depNames.has('npm:@aws-sdk/client-kms'));

  const md = formatMarkdownReport(res);
  assert.match(md, /Ownership Map Candidates/);
  assert.match(md, /`deploy`/);
  assert.match(md, /`jsonwebtoken`/);
});

test('scanDirectory skips test directories by default, includes them with includeTests, and redacts PEM private key headers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-scan-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });

    const pemHeader = `${'-----'}BEGIN RSA PRIVATE KEY${'-----'}`;
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'tls.go'),
      [
        'package main',
        'var cfg = tls.Config{CurvePreferences: []tls.CurveID{tls.X25519MLKEM768}}',
        `// ${pemHeader}`,
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'go.mod'),
      'module example.com/demo\n\nrequire golang.org/x/crypto v0.31.0\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'fixture.js'),
      "const alg = 'RS256';\n",
    );

    const defaultRes = scanDirectory(tmpDir);
    assert.ok(defaultRes.hits.some((h) => h.category === 'pqc-and-hybrid-present'));
    assert.ok(defaultRes.dependencies.some((d) => d.ecosystem === 'go' && d.package === 'golang.org/x/crypto'));
    assert.ok(!defaultRes.hits.some((h) => h.file.startsWith('tests/')));

    const pemHit = defaultRes.hits.find((h) => h.category === 'pki-x509-saml-pgp-signing');
    assert.ok(pemHit, 'Should detect PEM header category');
    assert.equal(pemHit.snippet, '[PEM PRIVATE KEY HEADER DETECTED — CONTENT OMITTED]');

    const withTestsRes = scanDirectory(tmpDir, { includeTests: true });
    assert.ok(withTestsRes.hits.some((h) => h.file === 'tests/fixture.js'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


test('scanDirectory detects applied classical flaws, pre-standard PQC drafts, runtime version pins, and .NET dependencies', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-scan-v2-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'crypto.js'),
      [
        "const cipher = crypto.createCipheriv('aes-256-ecb', key, null);",
        "const iv = Buffer.alloc(12, 0);",
        "const hash = crypto.createHash('md5').update(x).digest('hex');",
        "const token = Math.random().toString(36);",
        "const group = 'X25519Kyber768Draft00';",
        "const kdf = crypto.pbkdf2Sync(pw, salt, 1000, 32, 'sha1');",
      ].join('\n'),
    );
    fs.writeFileSync(path.join(tmpDir, 'go.mod'), 'module demo\n\ngo 1.24.2\n');
    fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:22-alpine\n');
    fs.writeFileSync(
      path.join(tmpDir, 'App.csproj'),
      '<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="BouncyCastle.Cryptography" Version="2.5.1" /></ItemGroup></Project>\n',
    );

    const res = scanDirectory(tmpDir);
    const cats = new Set(res.hits.map((h) => h.category));
    assert.ok(cats.has('broken-or-weak-symmetric'));
    assert.ok(cats.has('kdf-and-password-hashing'));
    assert.ok(cats.has('pre-standard-pqc-drafts'));

    const goPin = res.runtime_pins.find((p) => p.runtime === 'go');
    assert.equal(goPin.status, 'ready');

    const nodePin = res.runtime_pins.find((p) => p.runtime === 'node');
    assert.equal(nodePin.status, 'upgrade_recommended');

    const dotnetPin = res.runtime_pins.find((p) => p.runtime === 'dotnet');
    assert.equal(dotnetPin.status, 'ready');

    assert.ok(res.dependencies.some((d) => d.ecosystem === 'dotnet' && d.package === 'BouncyCastle.Cryptography'));

    const md = formatMarkdownReport(res);
    assert.match(md, /Runtime Version Pins & PQC Readiness/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scanDirectory redacts inline cryptographic secrets passed directly to crypto APIs while preserving algorithm literals', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-scan-redact-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    const inlineJwtSecret = 'example-not-a-real-jwt-signing-value';
    const inlineCipherKey = 'example-not-a-real-cipher-material';
    const inlinePassword = 'example-not-a-real-password-value';
    const inlineRngSecret = 'example-not-a-real-rng-token-prefix';
    const inlineKeyRngSecret = 'example-not-a-real-key-rng-prefix';
    const inlineGpgPass = 'example-not-a-real-gpg-passphrase';
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'auth.js'),
      [
        `const token = jwt.sign(payload, '${inlineJwtSecret}', { algorithm: 'HS256', expiresIn: '15m' });`,
        `const cipher = crypto.createCipheriv('aes-256-ecb', '${inlineCipherKey}', null);`,
        `const derived = crypto.pbkdf2Sync('${inlinePassword}', 'static-salt-value', 1000, 32, 'sha1');`,
        `const tokenVal = '${inlineRngSecret}' + Math.random();`,
        `const keyVal = '${inlineKeyRngSecret}' + Math.random();`,
        `// gpg --passphrase '${inlineGpgPass}' --sign release.tar.gz`,
      ].join('\n'),
    );

    const res = scanDirectory(tmpDir);
    const md = formatMarkdownReport(res);
    assert.ok(res.hits.length >= 6);
    for (const leaked of [
      inlineJwtSecret,
      inlineCipherKey,
      inlinePassword,
      'static-salt-value',
      inlineRngSecret,
      inlineKeyRngSecret,
      inlineGpgPass,
    ]) {
      assert.ok(!md.includes(leaked), `Secret leaked in markdown report: ${leaked}`);
      for (const hit of res.hits) {
        assert.ok(!hit.snippet.includes(leaked), `Secret leaked in snippet: ${hit.snippet}`);
        assert.ok(!hit.match.includes(leaked), `Secret leaked in match: ${hit.match}`);
      }
    }

    const jwtHit = res.hits.find((h) => h.category === 'jwt-jose-asymmetric');
    assert.ok(jwtHit);
    assert.match(jwtHit.snippet, /jwt\.sign\(payload, '\[REDACTED\]', \{ algorithm: 'HS256', expiresIn: '15m' \}\)/);

    const cipherHit = res.hits.find((h) => h.category === 'broken-or-weak-symmetric');
    assert.ok(cipherHit);
    assert.match(cipherHit.snippet, /createCipheriv\('aes-256-ecb', '\[REDACTED\]', null\)/);

    const kdfHit = res.hits.find((h) => h.category === 'kdf-and-password-hashing');
    assert.ok(kdfHit);
    assert.match(kdfHit.snippet, /pbkdf2Sync\('\[REDACTED\]', '\[REDACTED\]', 1000, 32, 'sha1'\)/);

    assert.equal(
      redactPotentialSecretLine('jwt.decode(tok, b"py-bytes-secret", algorithms=["HS256"])'),
      'jwt.decode(tok, "[REDACTED]", algorithms=["HS256"])',
    );
    assert.equal(
      redactPotentialSecretLine('PresharedKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='),
      '[POTENTIAL SECRET LITERAL — REDACTED]',
    );
    assert.equal(
      redactPotentialSecretLine("// don't leak jwt.sign(payload, 'inline-secret-value')"),
      "// don't leak jwt.sign(payload, '[REDACTED]')",
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scanDirectory does not exclude production Python files containing test_ mid-name and matches versioned Go modules', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-scan-py-go-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'latest_tokens.py'),
      "def sign(payload, key):\n    return jwt.encode(payload, key, algorithm='RS256')\n",
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'test_tokens.py'),
      "alg = 'RS256'\n",
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'auth.go'),
      'package auth\nfunc Sign(claims jwt.Claims, key any) (string, error) { return jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(key) }\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'go.mod'),
      [
        'module example.com/svc',
        '',
        'go 1.24.0',
        '',
        'require (',
        '\tgithub.com/golang-jwt/jwt/v5 v5.2.1',
        '\tgithub.com/go-jose/go-jose/v4 v4.0.4',
        ')',
        '',
      ].join('\n'),
    );

    const res = scanDirectory(tmpDir);
    assert.ok(res.hits.some((h) => h.file === 'src/latest_tokens.py'), 'Production src/latest_tokens.py must be scanned');
    assert.ok(res.hits.some((h) => h.file === 'src/auth.go' && h.category === 'jwt-jose-asymmetric'), 'Go SigningMethodRS256 must be detected');
    assert.ok(!res.hits.some((h) => h.file === 'src/test_tokens.py'), 'Python test_tokens.py should still be skipped by default');
    assert.ok(res.dependencies.some((d) => d.ecosystem === 'go' && d.package === 'github.com/golang-jwt/jwt/v5' && d.version === 'v5.2.1'));
    assert.ok(res.dependencies.some((d) => d.ecosystem === 'go' && d.package === 'github.com/go-jose/go-jose/v4' && d.version === 'v4.0.4'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scanDirectory redacts URL credentials and sensitive query params in dependency manifests', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pqc-scan-dep-url-'));
  try {
    const depToken = 'example-not-a-real-registry-token';
    const querySecret = 'example-not-a-real-query-secret';
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        dependencies: {
          jsonwebtoken: `https://audit-user:${depToken}@registry.example.invalid/jsonwebtoken.tgz?token=${querySecret}&v=9`,
          jose: `git+https://${depToken}@git.example.invalid/org/jose.git#main`,
        },
      }),
    );

    const res = scanDirectory(tmpDir);
    const md = formatMarkdownReport(res);
    assert.ok(!JSON.stringify(res).includes(depToken), 'Registry userinfo token must be redacted in JSON output');
    assert.ok(!JSON.stringify(res).includes(querySecret), 'Query token must be redacted in JSON output');
    assert.ok(!md.includes(depToken), 'Registry userinfo token must be redacted in Markdown output');
    assert.ok(!md.includes(querySecret), 'Query token must be redacted in Markdown output');

    const jwtDep = res.dependencies.find((d) => d.package === 'jsonwebtoken');
    assert.equal(jwtDep.version, 'https://[REDACTED]@registry.example.invalid/jsonwebtoken.tgz?token=[REDACTED]&v=9');
    const joseDep = res.dependencies.find((d) => d.package === 'jose');
    assert.equal(joseDep.version, 'git+https://[REDACTED]@git.example.invalid/org/jose.git#main');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
