'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { readJsonFile } = require('../skills/post-quantum-crypto/scripts/pqc-lib.cjs');
const { renderAllReports } = require('../skills/post-quantum-crypto/scripts/render-report.cjs');
const { validateFindings } = require('../skills/post-quantum-crypto/scripts/validate-findings.cjs');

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
  assert.match(rendered['MEMO.md'], /We audited \*\*1\*\* of \*\*3\*\* scope unit\(s\) \(\*\*0\*\* partial, \*\*1\*\* blocked, \*\*1\*\* out-of-scope\)/);
  assert.match(rendered['MEMO.md'], /FIPS 140-2 Sunset \(Sept 21, 2026\)/);
  assert.match(rendered['MEMO.md'], /NIST IR 8547/);
  assert.match(rendered['SLACK-SUMMARY.md'], /PQC Audit Complete/);
  assert.match(rendered['SLACK-SUMMARY.md'], /1\/3 units audited \(0 partial, 1 blocked, 1 out-of-scope\)/);
});

test('renderAllReports excludes remediated and accepted_risk findings from pending remediation work items', () => {
  const findings = readJsonFile(path.join(SAMPLE_OUTPUT, 'findings.json'));
  const ledger = readJsonFile(path.join(SAMPLE_OUTPUT, 'coverage-ledger.json'));
  const metadata = readJsonFile(path.join(SAMPLE_OUTPUT, 'run-metadata.json'));

  const updated = structuredClone(findings);
  updated[0].remediation_status = 'remediated';
  updated[0].remediation_evidence =
    'Merged https://github.com/example/repo/pull/42 (commit abcdef1234567); verified X25519MLKEM768 handshake on 2026-12-06.';

  const validation = validateFindings(updated, { ledger });
  assert.equal(validation.valid, true, validation.errors.join('\n'));

  const rendered = renderAllReports(updated, ledger, metadata);
  const plan = rendered['REMEDIATION-PLAN.md'];
  const part1 = plan.split('## Part 2:')[0];
  assert.ok(!part1.includes(updated[0].fingerprint), 'Remediated finding should not be listed as a pending PR work item');
  assert.match(plan, /## Completed & Accepted Items/);
  assert.match(plan, new RegExp(`${updated[0].fingerprint}.*remediated`));
  assert.match(plan, /https:\/\/github\.com\/example\/repo\/pull\/42/);
  assert.ok(!rendered['MEMO.md'].includes(updated[0].fingerprint), 'Remediated finding should not appear under Immediate Priorities');
});
