'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SKILL_DIR = path.resolve(__dirname, '..', 'skills', 'post-quantum-crypto');

test('SKILL.md has valid Agent Skills frontmatter and resolving internal links', () => {
  const skillPath = path.join(SKILL_DIR, 'SKILL.md');
  const content = fs.readFileSync(skillPath, 'utf8');

  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fmMatch, 'SKILL.md must begin with YAML frontmatter');

  const fm = fmMatch[1];
  assert.match(fm, /^name:\s*post-quantum-crypto$/m);
  assert.match(fm, /^description:/m);
  assert.match(fm, /^license:\s*MIT$/m);

  // Verify every relative markdown link in SKILL.md points to an existing file
  const linkRe = /\]\((?!https?:\/\/|#)([^)]+)\)/g;
  let match;
  let checked = 0;
  while ((match = linkRe.exec(content)) !== null) {
    const relTarget = match[1].split('#')[0];
    const resolved = path.resolve(SKILL_DIR, relTarget);
    assert.ok(fs.existsSync(resolved), `SKILL.md link target missing: ${relTarget}`);
    checked += 1;
  }
  assert.ok(checked >= 5, 'Expected SKILL.md to link its companion references and schemas');
});

test('bundled JSON schemas and pattern catalog are valid JSON with compilable regexes', () => {
  const findingsSchema = JSON.parse(
    fs.readFileSync(path.join(SKILL_DIR, 'schemas', 'findings-schema.json'), 'utf8'),
  );
  assert.equal(findingsSchema.type, 'array');

  const ledgerSchema = JSON.parse(
    fs.readFileSync(path.join(SKILL_DIR, 'schemas', 'coverage-ledger-schema.json'), 'utf8'),
  );
  assert.equal(ledgerSchema.type, 'object');

  const patterns = JSON.parse(
    fs.readFileSync(path.join(SKILL_DIR, 'references', 'crypto-patterns.json'), 'utf8'),
  );
  assert.ok(Array.isArray(patterns.categories) && patterns.categories.length >= 8);
  for (const cat of patterns.categories) {
    assert.ok(Array.isArray(cat.patterns) && cat.patterns.length > 0, `Empty patterns in ${cat.id}`);
    for (const src of cat.patterns) {
      assert.doesNotThrow(() => new RegExp(src, 'i'), `Invalid regex in ${cat.id}: ${src}`);
    }
  }
});
