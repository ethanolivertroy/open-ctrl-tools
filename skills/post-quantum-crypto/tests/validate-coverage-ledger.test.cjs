'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateCoverageLedger } = require(
  '../skills/post-quantum-crypto/scripts/validate-coverage-ledger.cjs',
);

test('validateCoverageLedger accepts well-formed coverage ledger', () => {
  const ledger = {
    schema_version: '1.0',
    generated_at: '2026-12-04T00:00:00Z',
    units: [
      {
        unit_id: 'repo:app',
        kind: 'repository',
        area: 'product',
        name: 'app',
        status: 'audited',
        evidence_level: 'code',
        modules_examined: ['src/auth'],
        findings_count: 2,
      },
      {
        unit_id: 'vendor:mail',
        kind: 'vendor',
        area: 'vendors',
        name: 'Mail Co',
        status: 'blocked',
        evidence_level: 'none',
        reason: 'Public docs omit TLS KEX details; questionnaire drafted.',
      },
    ],
  };

  const res = validateCoverageLedger(ledger);
  assert.equal(res.valid, true, res.errors.join('\n'));
});

test('validateCoverageLedger rejects missing reason on blocked unit and duplicate unit_id', () => {
  const ledger = {
    schema_version: '1.0',
    generated_at: '2026-12-04',
    units: [
      { unit_id: 'repo:app', kind: 'repository', area: 'product', name: 'app', status: 'blocked' },
      { unit_id: 'repo:app', kind: 'repository', area: 'product', name: 'app', status: 'audited' },
    ],
  };

  const res = validateCoverageLedger(ledger);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('requires a non-empty reason')));
  assert.ok(res.errors.some((e) => e.includes('duplicate unit_id')));
});
