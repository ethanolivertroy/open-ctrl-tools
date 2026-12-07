'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { readJsonFile } = require('../skills/post-quantum-crypto/scripts/pqc-lib.cjs');
const { renderAllReports } = require('../skills/post-quantum-crypto/scripts/render-report.cjs');

const SAMPLE_OUTPUT = path.resolve(__dirname, '..', 'examples', 'sample-output');

test('renderAllReports deterministically produces all 5 Markdown deliverables from sample-output', () => {
  const findings = readJsonFile(path.join(SAMPLE_OUTPUT, 'findings.json'));
  const ledger = readJsonFile(path.join(SAMPLE_OUTPUT, 'coverage-ledger.json'));
  const metadata = readJsonFile(path.join(SAMPLE_OUTPUT, 'run-metadata.json'));

  const rendered = renderAllReports(findings, ledger, metadata);

  assert.deepEqual(
    Object.keys(rendered).sort(),
    ['MEMO.md', 'NEEDS-VALIDATION.md', 'REMEDIATION-PLAN.md', 'REPORT.md', 'SLACK-SUMMARY.md'],
  );

  assert.match(rendered['REPORT.md'], /Post-Quantum Cryptography Audit Report/);
  assert.match(rendered['REPORT.md'], /Confirmed Findings \| 4/);
  assert.match(rendered['REMEDIATION-PLAN.md'], /Part 1: Agent-Owned Pull Request Work Items/);
  assert.match(rendered['REMEDIATION-PLAN.md'], /Part 2: Human-Owned Operational/);
  assert.match(rendered['MEMO.md'], /FIPS 140-2 Sunset \(Sept 21, 2026\)/);
  assert.match(rendered['MEMO.md'], /NIST IR 8547/);
  assert.match(rendered['SLACK-SUMMARY.md'], /PQC Audit Complete/);
});
