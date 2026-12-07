'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { readJsonFile } = require('../skills/post-quantum-crypto/scripts/pqc-lib.cjs');
const { validateCoverageLedger } = require('../skills/post-quantum-crypto/scripts/validate-coverage-ledger.cjs');
const { validateFindings } = require('../skills/post-quantum-crypto/scripts/validate-findings.cjs');
const { buildCbom } = require('../skills/post-quantum-crypto/scripts/export-cbom.cjs');

const SAMPLE_OUTPUT = path.resolve(__dirname, '..', 'examples', 'sample-output');

test('examples/sample-output passes all validators and matches deterministic CycloneDX 1.6 CBOM export', () => {
  const ledger = readJsonFile(path.join(SAMPLE_OUTPUT, 'coverage-ledger.json'));
  const findings = readJsonFile(path.join(SAMPLE_OUTPUT, 'findings.json'));
  const checkedInCbom = readJsonFile(path.join(SAMPLE_OUTPUT, 'cbom.json'));

  const ledgerRes = validateCoverageLedger(ledger);
  assert.equal(ledgerRes.valid, true, ledgerRes.errors.join('\n'));

  const findingsRes = validateFindings(findings, { ledger });
  assert.equal(findingsRes.valid, true, findingsRes.errors.join('\n'));

  const regenerated = buildCbom(findings, {
    targetName: 'ledger-api-sample',
    timestamp: checkedInCbom.metadata.timestamp,
  });
  assert.deepEqual(checkedInCbom, regenerated);
});
