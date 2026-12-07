#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { defaultComplianceForFinding, parseArgs, readJsonFile } = require('./pqc-lib.cjs');

function summarizeFindings(findings, ledger) {
  const confirmed = findings.filter((r) => r.verdict === 'confirmed');
  const needsValidation = findings.filter((r) => r.verdict === 'needs_validation');
  const rejected = findings.filter((r) => r.verdict === 'rejected');

  const severityCounts = { high: 0, medium: 0, low: 0, informational: 0 };
  const statusCounts = { vulnerable: 0, hybrid: 0, post_quantum: 0, symmetric_review: 0, not_affected: 0, unknown: 0 };
  let hndlCount = 0;
  const classicalFlaws = [];

  for (const rec of confirmed) {
    const lvl = rec.severity && rec.severity.level;
    if (lvl && Object.prototype.hasOwnProperty.call(severityCounts, lvl)) severityCounts[lvl] += 1;
    const qs = rec.asset && rec.asset.quantum_status;
    if (qs && Object.prototype.hasOwnProperty.call(statusCounts, qs)) statusCounts[qs] += 1;
    if (rec.exposure && rec.exposure.harvest_now_decrypt_later === 'yes') hndlCount += 1;
    if (rec.asset && rec.asset.classical_flaw) classicalFlaws.push(rec);
  }

  const units = (ledger && Array.isArray(ledger.units)) ? ledger.units : [];
  const ledgerCounts = { audited: 0, partial: 0, blocked: 0, out_of_scope: 0 };
  for (const u of units) {
    if (Object.prototype.hasOwnProperty.call(ledgerCounts, u.status)) ledgerCounts[u.status] += 1;
  }

  return {
    total: findings.length,
    confirmed,
    needsValidation,
    rejected,
    severityCounts,
    statusCounts,
    hndlCount,
    classicalFlaws,
    units,
    ledgerCounts,
  };
}

function renderReportMd(findings, ledger, metadata = {}) {
  const stats = summarizeFindings(findings, ledger);
  const target = metadata.target || (stats.confirmed[0] && stats.confirmed[0].scope.name) || 'Audited System';
  const runDate = metadata.started_at || new Date().toISOString().slice(0, 10);
  const threatProfile = metadata.threat_profile || 'accelerated';
  const liveEnabled = metadata.live_observation ? metadata.live_observation.enabled : 'unknown';

  const lines = [
    `# Post-Quantum Cryptography Audit Report — ${target}`,
    '',
    `- **Date:** ${runDate}`,
    `- **Threat Profile:** \`${threatProfile}\``,
    `- **Live Observation Enabled:** \`${liveEnabled}\``,
    `- **Coverage Units:** ${stats.units.length} total (${stats.ledgerCounts.audited} audited, ${stats.ledgerCounts.partial} partial, ${stats.ledgerCounts.blocked} blocked, ${stats.ledgerCounts.out_of_scope} out_of_scope)`,
    '',
    '## Executive Summary',
    '',
    '| Metric | Count |',
    '| --- | ---: |',
    `| Confirmed Findings | ${stats.confirmed.length} |`,
    `| High Severity | ${stats.severityCounts.high} |`,
    `| Medium Severity | ${stats.severityCounts.medium} |`,
    `| Low Severity | ${stats.severityCounts.low} |`,
    `| Informational (Migrated / Safe) | ${stats.severityCounts.informational} |`,
    `| Harvest-Now-Decrypt-Later (HNDL) Exposures | ${stats.hndlCount} |`,
    `| Applied Classical Encryption Flaws | ${stats.classicalFlaws.length} |`,
    `| Needs Validation | ${stats.needsValidation.length} |`,
    '',
    '## Ranked Confirmed Findings',
    '',
    '| Severity | Fingerprint | Algorithm | Function | HNDL | Blast Radius | Evidence | Migration Target |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const rec of stats.confirmed) {
    const targetList = (rec.migration && rec.migration.target) ? rec.migration.target.join(', ') : '_(none)_';
    const flawTag = rec.asset.classical_flaw ? ` [flaw: \`${rec.asset.classical_flaw}\`]` : '';
    lines.push(
      `| \`${rec.severity.level}\` | \`${rec.fingerprint}\` | ${rec.asset.algorithm}${flawTag} | \`${rec.asset.function}\` | \`${rec.exposure.harvest_now_decrypt_later}\` | \`${rec.blast_radius.reach}\` | \`${rec.evidence_level}\` | ${targetList} |`,
    );
  }
  if (stats.confirmed.length === 0) {
    lines.push('| _(none)_ | - | - | - | - | - | - | - |');
  }

  lines.push('', '## Finding Details', '');
  for (const rec of stats.confirmed) {
    const comp = rec.compliance || defaultComplianceForFinding(rec);
    lines.push(`### \`${rec.fingerprint}\` — ${rec.title}`);
    lines.push('');
    lines.push(`- **Severity:** \`${rec.severity.level}\` — ${rec.severity.rationale}`);
    lines.push(`- **Asset:** ${rec.asset.algorithm} (\`${rec.asset.family}\`, \`${rec.asset.function}\`, quantum status: \`${rec.asset.quantum_status}\`${rec.asset.key_bits ? `, ${rec.asset.key_bits}-bit` : ''}${rec.asset.classical_flaw ? `, classical flaw: \`${rec.asset.classical_flaw}\`` : ''})`);
    lines.push(`- **Exposure:** HNDL \`${rec.exposure.harvest_now_decrypt_later}\`, data lifetime \`${rec.exposure.data_lifetime}\` — ${rec.exposure.rationale}`);
    lines.push(`- **Blast Radius:** \`${rec.blast_radius.reach}\` — ${rec.blast_radius.rationale}`);
    lines.push(`- **Compliance:** NIST 800-53 \`${(comp.nist_800_53 || []).join(', ')}\` | CSF 2.0 \`${(comp.nist_csf || []).join(', ')}\` | Standards: ${(comp.fips_standards || []).join(', ') || 'n/a'} | CMVP FIPS 140-3 check needed: \`${Boolean(comp.cmvp_check_needed)}\``);
    lines.push('- **Evidence:**');
    for (const ev of rec.evidence || []) {
      const loc = ev.line ? `${ev.ref}:${ev.line}` : ev.ref;
      lines.push(`  - [\`${ev.kind}\`] \`${loc}\` — ${ev.description}`);
    }
    if (rec.migration) {
      lines.push(`- **Migration Target:** ${rec.migration.target.join(', ')} (approach: \`${rec.migration.approach}\`, effort: \`${rec.migration.effort}\`)`);
      if (rec.migration.stopgap) {
        lines.push(`- **Interim Stopgap:** ${rec.migration.stopgap.change} (${rec.migration.stopgap.reason})`);
      }
    }
    lines.push('');
  }

  lines.push('## Coverage Ledger Summary', '', '| Unit ID | Area | Status | Reason |', '| --- | --- | --- | --- |');
  for (const u of stats.units) {
    lines.push(`| \`${u.unit_id}\` | \`${u.area}\` | \`${u.status}\` | ${u.reason || '—'} |`);
  }
  if (stats.units.length === 0) {
    lines.push('| _(none)_ | - | - | - |');
  }

  return `${lines.join('\n')}\n`;
}

const CLOSED_REMEDIATION_STATUSES = new Set(['remediated', 'accepted_risk']);

function isClosedRemediation(rec) {
  return Boolean(rec && CLOSED_REMEDIATION_STATUSES.has(rec.remediation_status));
}

function renderRemediationPlanMd(findings, metadata = {}) {
  const confirmedWithMigration = findings.filter(
    (r) => r.verdict === 'confirmed' && r.severity && r.severity.level !== 'informational' && r.migration,
  );
  const actionable = confirmedWithMigration.filter((r) => !isClosedRemediation(r));
  const completed = findings.filter((r) => r.verdict === 'confirmed' && isClosedRemediation(r));
  const agentItems = actionable.filter((r) => r.control === 'first_party' || r.control === 'configuration' || r.control === 'dependency');
  const humanItems = actionable.filter((r) => r.control === 'vendor' || r.control === 'unknown');
  const target = metadata.target || 'Audited System';

  const lines = [
    `# Post-Quantum Remediation Plan — ${target}`,
    '',
    '> **Boundary Notice:** Agent-owned items are delivered strictly via scoped pull requests after verifying baseline tests. Merging PRs, rotating/deleting production keys, applying live infra changes, and contacting vendors remain **human-owned**.',
    '',
    '## Part 1: Agent-Owned Pull Request Work Items',
    '',
  ];

  agentItems.forEach((rec, idx) => {
    const id = `PR-${String(idx + 1).padStart(2, '0')}`;
    lines.push(`### ${id}: ${rec.title} (\`${rec.severity.level}\`)`);
    lines.push('');
    lines.push(`- **Fingerprint:** \`${rec.fingerprint}\``);
    lines.push(`- **Control Type:** \`${rec.control}\` | **Effort:** \`${rec.migration.effort}\` | **Approach:** \`${rec.migration.approach}\``);
    lines.push(`- **Target:** ${rec.migration.target.join(', ')}`);
    lines.push('- **Steps:**');
    for (const step of rec.migration.steps) {
      lines.push(`  1. ${step}`);
    }
    if (rec.migration.blockers && rec.migration.blockers.length > 0) {
      lines.push(`- **Blockers:** ${rec.migration.blockers.join('; ')}`);
    }
    lines.push('');
  });
  if (agentItems.length === 0) {
    lines.push('_No code/configuration PR items identified._', '');
  }

  lines.push('## Part 2: Human-Owned Operational, Key-Rotation, & Vendor Tasks', '');
  lines.push('- Review and merge approved PRs from Part 1 after CI passes and staging MTU/interop tests succeed.');
  lines.push('- Execute production key/certificate rotations, KMS key creations, and DNS/IdP console updates under change control.');
  humanItems.forEach((rec, idx) => {
    const id = `OPS-${String(idx + 1).padStart(2, '0')}`;
    lines.push(`- **${id}** (\`${rec.severity.level}\`, \`${rec.fingerprint}\`): ${rec.title} — Target: ${rec.migration.target.join(', ')}`);
  });
  lines.push('');

  if (completed.length > 0) {
    lines.push('## Completed & Accepted Items', '');
    for (const rec of completed) {
      const ev = rec.remediation_evidence || {};
      const details = [];
      if (ev.pr_url) details.push(`PR: ${ev.pr_url}`);
      if (ev.commit_sha) details.push(`commit: \`${ev.commit_sha}\``);
      if (ev.verified_at) details.push(`verified: ${ev.verified_at}`);
      if (ev.notes) details.push(ev.notes);
      const suffix = details.length > 0 ? ` — ${details.join('; ')}` : '';
      lines.push(`- \`${rec.fingerprint}\` (\`${rec.remediation_status}\`): ${rec.title}${suffix}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function renderNeedsValidationMd(findings) {
  const items = findings.filter((r) => r.verdict === 'needs_validation');
  const lines = [
    '# Items Requiring Validation',
    '',
    `Total open validation items: **${items.length}**`,
    '',
  ];

  for (const rec of items) {
    lines.push(`## \`${rec.fingerprint}\` — ${rec.title} (Provisional: \`${rec.provisional_band}\`)`);
    lines.push('');
    lines.push(`- **Scope:** \`${rec.scope.kind}\` / \`${rec.scope.name}\` (unit: \`${rec.scope.unit}\`)`);
    lines.push('- **Verification Steps:**');
    for (const step of rec.validation_plan || []) {
      lines.push(`  - [ ] ${step}`);
    }
    lines.push('');
  }
  if (items.length === 0) {
    lines.push('_No pending validation items._', '');
  }

  return `${lines.join('\n')}\n`;
}

function renderMemoMd(findings, ledger, metadata = {}) {
  const stats = summarizeFindings(findings, ledger);
  const target = metadata.target || 'Audited System';
  const topHigh = stats.confirmed
    .filter((r) => r.severity.level === 'high' && !isClosedRemediation(r))
    .slice(0, 5);

  const coverageSummary = stats.units.length > 0
    ? `We audited **${stats.ledgerCounts.audited}** of **${stats.units.length}** scope unit(s) (**${stats.ledgerCounts.partial}** partial, **${stats.ledgerCounts.blocked}** blocked, **${stats.ledgerCounts.out_of_scope}** out-of-scope)`
    : 'We reviewed the provided scope';

  const lines = [
    `# Executive & GRC Briefing — Post-Quantum Readiness (${target})`,
    '',
    '## Bottom Line',
    '',
    `${coverageSummary} and confirmed **${stats.confirmed.length}** cryptographic findings: **${stats.severityCounts.high} High**, **${stats.severityCounts.medium} Medium**, **${stats.severityCounts.low} Low**, and **${stats.severityCounts.informational} Informational**. Of these, **${stats.hndlCount}** represent active **Harvest-Now-Decrypt-Later (HNDL)** confidentiality exposures and **${stats.classicalFlaws.length}** involve applied classical encryption flaws.`,
    '',
    '## Regulatory Context (2026–2035)',
    '',
    '- **FIPS 140-2 Sunset (Sept 21, 2026):** FIPS 140-3 is now the sole active NIST CMVP standard for new federal/FedRAMP procurements.',
    '- **NSA CNSA 2.0 (Jan 1, 2027):** Acquisition gate for newly acquired National Security Systems (`ML-KEM-1024`, `ML-DSA-87`, `AES-256`, `SHA-384+`).',
    '- **NIST IR 8547 (Finalized Oct 27, 2026):** Mandatory TLS 1.3 by Jan 2030; federal HVA deadlines Dec 2030 (KEM) / Dec 2031 (signatures); classical RSA/ECC deprecated after 2030 and disallowed after 2035.',
    '',
    '## Immediate Priorities',
    '',
  ];

  for (const rec of topHigh) {
    lines.push(`1. **${rec.title}** (\`${rec.fingerprint}\`) — Target: ${(rec.migration && rec.migration.target.join(', ')) || 'See report'}`);
  }
  if (topHigh.length === 0) {
    lines.push('1. No `high` severity exposures confirmed; focus on medium-band rotation agility and continuous CBOM tracking.');
  }
  lines.push('');

  return `${lines.join('\n')}\n`;
}

function renderSlackSummaryMd(findings, ledger, metadata = {}) {
  const stats = summarizeFindings(findings, ledger);
  const target = metadata.target || 'Audited System';
  const lines = [
    `*PQC Audit Complete — ${target}*`,
    `• Findings: *${stats.severityCounts.high} High* | *${stats.severityCounts.medium} Medium* | *${stats.severityCounts.low} Low* | *${stats.severityCounts.informational} Info* (${stats.needsValidation.length} needs validation)`,
    `• HNDL confidentiality exposures: *${stats.hndlCount}* | Applied classical flaws: *${stats.classicalFlaws.length}*`,
    `• Coverage: ${stats.ledgerCounts.audited}/${stats.units.length} units audited (${stats.ledgerCounts.partial} partial, ${stats.ledgerCounts.blocked} blocked, ${stats.ledgerCounts.out_of_scope} out-of-scope)`,
    '• Next step: review `REMEDIATION-PLAN.md` and select PR work items to execute.',
  ];
  return `${lines.join('\n')}\n`;
}

function renderAllReports(findings, ledger, metadata = {}) {
  return {
    'REPORT.md': renderReportMd(findings, ledger, metadata),
    'REMEDIATION-PLAN.md': renderRemediationPlanMd(findings, metadata),
    'NEEDS-VALIDATION.md': renderNeedsValidationMd(findings),
    'MEMO.md': renderMemoMd(findings, ledger, metadata),
    'SLACK-SUMMARY.md': renderSlackSummaryMd(findings, ledger, metadata),
  };
}

function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  if (flags.help || positionals.length === 0) {
    console.log(
      'Usage: node render-report.cjs <findings.json> --ledger <coverage-ledger.json> [--metadata <run-metadata.json>] --out-dir <dir>',
    );
    process.exit(flags.help ? 0 : 1);
  }

  const findings = readJsonFile(positionals[0]);
  const ledger = typeof flags.ledger === 'string' ? readJsonFile(flags.ledger) : { units: [] };
  const metadata = typeof flags.metadata === 'string' ? readJsonFile(flags.metadata) : {};
  const rendered = renderAllReports(findings, ledger, metadata);

  if (flags['out-dir']) {
    fs.mkdirSync(flags['out-dir'], { recursive: true });
    for (const [name, content] of Object.entries(rendered)) {
      fs.writeFileSync(path.join(flags['out-dir'], name), content, 'utf8');
    }
    console.log(`Rendered ${Object.keys(rendered).length} Markdown deliverables to ${flags['out-dir']}`);
    return;
  }

  process.stdout.write(rendered['REPORT.md']);
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = {
  summarizeFindings,
  renderAllReports,
  renderReportMd,
  renderRemediationPlanMd,
  renderNeedsValidationMd,
  renderMemoMd,
  renderSlackSummaryMd,
};
