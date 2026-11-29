export type ComparisonSection = 'good' | 'bad' | 'better';

export interface ParsedGoodBadCode {
  sharedPrelude: string | null;
  good: string | null;
  bad: string | null;
  better: string | null;
  hasLeadingContent: boolean;
}

export type GoodBadExampleMode = 'plain' | 'single-sided' | 'comparison';
export type GoodBadExampleStatus = 'good' | 'bad' | 'better';

export interface GoodBadExamplePresentation {
  mode: GoodBadExampleMode;
  status: GoodBadExampleStatus | null;
  parsed: ParsedGoodBadCode;
}

const GOOD_MARKERS = ['GOOD', 'RECOMMENDED', 'SECURE'] as const;
const BAD_MARKERS = ['BAD', 'INSECURE', 'AVOID', 'WEAK', 'VULNERABLE'] as const;
const COMPARISON_TITLE_PREFIX =
  /^(?:(?:GOOD|BAD|BETTER|RECOMMENDED|SECURE|INSECURE|AVOID|WEAK|VULNERABLE)\s+vs\s+(?:GOOD|BAD|BETTER|RECOMMENDED|SECURE|INSECURE|AVOID|WEAK|VULNERABLE)|(?:GOOD|BAD|BETTER|RECOMMENDED|SECURE|INSECURE|AVOID|WEAK|VULNERABLE))\s*:\s*/i;
const COMPARISON_TITLE_SUFFIX = /\s*\([^)]*\)\s*$/;

const COMPARISON_TITLE_OVERRIDES: Record<string, string> = {
  'ALLOW_ANY Outbound Traffic': 'Outbound Traffic Policy',
  'API Key Without Scoping': 'API Key Scope',
  'Admin Account Without Role Restrictions': 'Admin Role Scope',
  'Brute Force Protection Disabled': 'Brute Force Protection',
  'Bypass Codes Without Expiration': 'Bypass Code Lifetime',
  'Cross-Account Trust Without External ID': 'Cross-Account External ID Requirements',
  'Default Install Trust Anchor': 'Trust Anchor Lifecycle',
  'Default all-unauthenticated Without Policy': 'Inbound Authentication Policy',
  'Disabled Security Rules': 'Security Rule Enforcement',
  'Disabled Severity Threshold in CI/CD': 'CI Severity Thresholds',
  'Enable Script Checks': 'Health Check Execution Mode',
  'Excessive Sensor Exclusions': 'Sensor Exclusion Scope',
  'GITHUB_ENV Injection': 'Workflow Environment Variable Handling',
  'Global Admin Without PIM': 'Privileged Role Activation',
  'Hardcoded Secrets in Configuration': 'Secret Source Configuration',
  'Host Namespace Sharing': 'Host Namespace Isolation',
  'Ignoring Vulnerabilities Without Expiration': 'Vulnerability Ignore Lifetimes',
  'Insecure Daemon Configuration': 'Daemon Security Settings',
  'Insecure Pod Configuration': 'Pod Security Context',
  'Insecure S3 Bucket Configuration': 'S3 Bucket Security Controls',
  'Insecure S3 Bucket Policy': 'S3 Bucket Policy Scope',
  'Insecure Token Configuration': 'Token Lifetime and Rotation',
  'Legacy Authentication Not Blocked': 'Legacy Authentication Blocking',
  'Log Retention Too Short': 'Security Log Retention',
  'Minimal GITHUB_TOKEN Permissions': 'GITHUB_TOKEN Permission Scope',
  'No AuthorizationPolicy': 'Authorization Policy Enforcement',
  'No MFA Requirement for Sensitive Actions': 'MFA for Sensitive Actions',
  'No TLS for Log Forwarding': 'Log Forwarding TLS',
  'Over-Permissive Network Security Group': 'Network Security Group Scope',
  'Overly Broad Gateway Hosts': 'Gateway Host Scope',
  'Overly Broad Index Permissions': 'Index Permission Scope',
  'Overly Long Device Trust': 'Device Trust Duration',
  'Phishing-Vulnerable MFA Only': 'MFA Method Strength',
  'Permissive mTLS Mode': 'mTLS Enforcement Mode',
  'Privileged Container': 'Container Privilege Level',
  'Public Cloud Storage Bucket': 'Cloud Storage Exposure',
  'Pwn Request via pull_request_target': 'Pull Request Trigger Selection',
  'Prevention Policy in Detect-Only Mode': 'Prevention Policy Mode',
  'Real-Time Response Disabled': 'Real-Time Response',
  'Rule Leaking Secrets to Logs': 'Sensitive Data Logging in Rules',
  'Script Injection Vulnerability': 'Untrusted Input in Workflow Scripts',
  'Security Monitor Without Notification': 'Security Monitor Alerting',
  'Security Policy - Application Identification': 'Application Identification Enforcement',
  'Self-Hosted Runners on Public Repos': 'Runner Exposure Model',
  'Sensitive Data in Logs Unmasked': 'Sensitive Data Log Masking',
  'Sensor Tamper Protection Disabled': 'Sensor Tamper Protection',
  'Service Account Keys': 'Service Account Credential Type',
  'Skipped Ports Bypass Security': 'Skip Port Configuration',
  'Skipping Quality Gate in CI/CD': 'CI Quality Gate Enforcement',
  'SMS as MFA Method': 'MFA Method Selection',
  'Structured Data as Secrets': 'Secret Format and Redaction',
  'Super Admin Without MFA': 'Admin MFA Enforcement',
  'Syncing Privileged On-Prem Accounts': 'Privileged Account Sync Scope',
  'Consul Without Security': 'Consul Security Controls',
  'Enforce Severity Threshold with Audit Trail': 'Vulnerability Severity Gates',
  'IAM User with Long-Term Credentials': 'AWS Credential Strategy',
  'Insufficient Log Retention': 'Security Log Retention',
  'JWT Without Audience Validation': 'JWT Audience Validation',
  'No Path Normalization': 'Path Normalization',
  'Using Basic Roles in Production': 'IAM Role Granularity',
  'Weak Authentication Methods': 'Authentication Method Strength',
  'Weak Password Policy': 'Password Policy Strength',
  'Weak Quality Gate': 'Quality Gate Strictness',
  'Wildcard Permissions Without Conditions': 'Conditional Permission Scope',
  'hostPath Volume Mount': 'Volume Mount Isolation',
  'secrets: inherit Overexposure': 'Reusable Workflow Secret Scope',
  'toJson(secrets) Antipattern': 'Workflow Secret Passing',
};

function getComparisonSection(trimmedLine: string): ComparisonSection | null {
  const markerMatch = trimmedLine.match(
    /^(?:\/\/|#|<!--)\s*([A-Z]+)\s*:/i,
  );

  if (!markerMatch) {
    return null;
  }

  const marker = markerMatch[1].toUpperCase();
  if (GOOD_MARKERS.includes(marker as (typeof GOOD_MARKERS)[number])) {
    return 'good';
  }
  if (BAD_MARKERS.includes(marker as (typeof BAD_MARKERS)[number])) {
    return 'bad';
  }
  if (marker === 'BETTER') {
    return 'better';
  }
  return null;
}

export function parseGoodBadCode(code: string): ParsedGoodBadCode {
  const lines = code.split('\n');
  const result: ParsedGoodBadCode = {
    sharedPrelude: null,
    good: null,
    bad: null,
    better: null,
    hasLeadingContent: false,
  };

  let currentSection: ComparisonSection | null = null;
  let currentLines: string[] = [];
  const leadingLines: string[] = [];
  let sawAnySection = false;

  const saveCurrentSection = () => {
    if (!currentSection || currentLines.length === 0) {
      currentLines = [];
      return;
    }

    const content = currentLines.join('\n').trim();
    if (content) {
      result[currentSection] = content;
    }
    currentLines = [];
  };

  for (const line of lines) {
    const trimmedLine = line.trim();
    const section = getComparisonSection(trimmedLine);

    if (section) {
      sawAnySection = true;
      if (!currentSection && leadingLines.some((entry) => entry.trim() !== '')) {
        result.hasLeadingContent = true;
      }
      saveCurrentSection();
      currentSection = section;
      currentLines.push(line);
      continue;
    }

    if (currentSection) {
      currentLines.push(line);
    } else {
      leadingLines.push(line);
    }
  }

  saveCurrentSection();

  if (sawAnySection) {
    const sharedPrelude = leadingLines.join('\n').trim();
    if (sharedPrelude) {
      result.sharedPrelude = sharedPrelude;
    }
  }

  return result;
}

export function isComparableGoodBadCode(parsed: ParsedGoodBadCode): boolean {
  return Boolean(parsed.good) && Boolean(parsed.bad);
}

export function hasGoodBadComparison(code: string): boolean {
  return isComparableGoodBadCode(parseGoodBadCode(code));
}

export function getGoodBadExamplePresentation(code: string): GoodBadExamplePresentation {
  const parsed = parseGoodBadCode(code);

  if (isComparableGoodBadCode(parsed)) {
    return {
      mode: 'comparison',
      status: null,
      parsed,
    };
  }

  if (parsed.bad && !parsed.good) {
    return {
      mode: 'single-sided',
      status: 'bad',
      parsed,
    };
  }

  if (parsed.good) {
    return {
      mode: 'single-sided',
      status: 'good',
      parsed,
    };
  }

  if (parsed.better) {
    return {
      mode: 'single-sided',
      status: 'better',
      parsed,
    };
  }

  return {
    mode: 'plain',
    status: null,
    parsed,
  };
}

export function deriveComparisonTitle(title: string): string | null {
  const normalizedTitle = title
    .replace(COMPARISON_TITLE_PREFIX, '')
    .replace(COMPARISON_TITLE_SUFFIX, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalizedTitle) {
    return null;
  }

  return COMPARISON_TITLE_OVERRIDES[normalizedTitle] ?? normalizedTitle;
}

export function resolveComparisonTitle(
  title: string,
  options?: { comparisonTitle?: string; isSemanticExample?: boolean },
): string {
  if (!options?.isSemanticExample) {
    return title;
  }

  const explicitTitle = options.comparisonTitle?.trim();
  if (explicitTitle) {
    return explicitTitle;
  }

  return deriveComparisonTitle(title) ?? title;
}

export interface DiffAnnotationSpec {
  side: 'additions' | 'deletions';
  lineNumber: number;
  fromLabel: 'BAD' | 'GOOD';
  toLabel: 'GOOD' | 'BETTER';
  fromNote?: string;
  toNote?: string;
  rationale?: string;
  source?: string;
  sourceUrl?: string;
}

export interface DiffTransitionData {
  id: 'bad-to-good' | 'good-to-better';
  fromLabel: 'BAD' | 'GOOD';
  toLabel: 'GOOD' | 'BETTER';
  oldCode: string;
  newCode: string;
  copyCode: string;
  annotation: DiffAnnotationSpec | null;
}

export interface ExtractedDiffComparison {
  sharedPrelude: string | null;
  primary: DiffTransitionData;
  enhanced: DiffTransitionData | null;
}

const LEADING_SECTION_COMMENT_LINE =
  /^(?:\/\/|#|<!--)\s*(GOOD|RECOMMENDED|SECURE|BAD|INSECURE|AVOID|WEAK|VULNERABLE|BETTER)\s*:\s*(.*?)(?:\s*-->)?\s*$/i;
const COMMENT_ONLY_LINE = /^(?:\/\/|#|<!--)/;

function cleanCommentText(line: string): string {
  return line
    .trim()
    .replace(/^(?:\/\/|#|<!--)\s*/, '')
    .replace(/\s*-->$/, '')
    .trim();
}

function joinAnnotationLines(headline: string, continuation: string[]): string | null {
  const cleanHead = headline.trim();
  const cleanTail = continuation.map((line) => line.trim()).filter(Boolean).join(' ').trim();

  if (cleanHead && cleanTail) {
    const separator = /[.!?]$/.test(cleanHead) ? ' ' : '. ';
    return `${cleanHead}${separator}${cleanTail}`;
  }
  return cleanHead || cleanTail || null;
}

/**
 * Strip the leading BAD/GOOD/BETTER marker comment (and any contiguous
 * prose comment lines right beneath it when real code follows) so the diff
 * compares configuration lines rather than comment headings.
 */
export function stripLeadingSectionComment(sectionCode: string): {
  code: string;
  note: string | null;
} {
  const trimmed = sectionCode.trim();
  const lines = trimmed.split('\n');
  const firstMatch = lines[0]?.trim().match(LEADING_SECTION_COMMENT_LINE);

  if (!firstMatch) {
    return { code: trimmed, note: null };
  }

  const headline = (firstMatch[2] ?? '').trim();
  const rest = lines.slice(1);
  const hasExecutableBody = rest.some(
    (line) => line.trim() !== '' && !COMMENT_ONLY_LINE.test(line.trim()),
  );

  const continuation: string[] = [];
  let bodyStartIdx = 0;

  if (hasExecutableBody) {
    while (bodyStartIdx < rest.length) {
      const candidate = rest[bodyStartIdx].trim();
      if (!candidate || !COMMENT_ONLY_LINE.test(candidate)) {
        break;
      }
      const cleaned = cleanCommentText(candidate);
      if (cleaned) {
        continuation.push(cleaned);
      }
      bodyStartIdx++;
    }
  }

  const remainingCode = rest.slice(bodyStartIdx).join('\n').trim();
  if (!remainingCode) {
    return { code: trimmed, note: null };
  }

  return {
    code: remainingCode,
    note: joinAnnotationLines(headline, continuation),
  };
}

/**
 * Locate the end of the first contiguous added block (or deleted block when no
 * additions exist) using exact line-level LCS so inline diff annotations appear
 * right beneath the key hardened lines without splitting a hunk.
 */
export function findFirstChangedAnchor(
  oldCode: string,
  newCode: string,
): { side: 'additions' | 'deletions'; lineNumber: number } | null {
  if (oldCode === newCode) {
    return null;
  }

  const oldLines = oldCode.split('\n');
  const newLines = newCode.split('\n');
  const m = oldLines.length;
  const n = newLines.length;

  // Guard against quadratic memory for abnormally large blocks.
  if (m * n > 250_000) {
    return { side: 'additions', lineNumber: 1 };
  }

  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * stride;
    const nextRowOffset = (i + 1) * stride;
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  type DiffOp =
    | { type: 'eq' }
    | { type: 'del'; lineNumber: number }
    | { type: 'add'; lineNumber: number };
  const ops: DiffOp[] = [];

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: 'eq' });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      ops.push({ type: 'del', lineNumber: i + 1 });
      i++;
    } else {
      ops.push({ type: 'add', lineNumber: j + 1 });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: 'del', lineNumber: i + 1 });
    i++;
  }
  while (j < n) {
    ops.push({ type: 'add', lineNumber: j + 1 });
    j++;
  }

  let firstAddLine: number | null = null;
  for (const op of ops) {
    if (op.type === 'add') {
      firstAddLine = op.lineNumber;
    } else if (firstAddLine !== null) {
      return { side: 'additions', lineNumber: firstAddLine };
    }
  }
  if (firstAddLine !== null) {
    return { side: 'additions', lineNumber: firstAddLine };
  }

  let firstDelLine: number | null = null;
  for (const op of ops) {
    if (op.type === 'del') {
      firstDelLine = op.lineNumber;
    } else if (firstDelLine !== null) {
      return { side: 'deletions', lineNumber: firstDelLine };
    }
  }
  if (firstDelLine !== null) {
    return { side: 'deletions', lineNumber: firstDelLine };
  }

  return null;
}

function normalizeSentenceKey(value: string | undefined): string {
  return (value ?? '').trim().replace(/\.+$/, '').replace(/\s+/g, ' ').toLowerCase();
}

function buildTransition(params: {
  id: 'bad-to-good' | 'good-to-better';
  fromLabel: 'BAD' | 'GOOD';
  toLabel: 'GOOD' | 'BETTER';
  rawFrom: string;
  rawTo: string;
  discussion?: string;
  source?: string;
  sourceUrl?: string;
}): DiffTransitionData {
  const fromStripped = stripLeadingSectionComment(params.rawFrom);
  const toStripped = stripLeadingSectionComment(params.rawTo);
  const anchor = findFirstChangedAnchor(fromStripped.code, toStripped.code);

  const fromNote =
    fromStripped.note &&
    normalizeSentenceKey(fromStripped.note) !== normalizeSentenceKey(toStripped.note ?? undefined)
      ? fromStripped.note
      : undefined;
  const toNote = toStripped.note ?? undefined;
  const rawDiscussion = params.discussion?.trim() || undefined;
  const rationale =
    rawDiscussion && normalizeSentenceKey(rawDiscussion) !== normalizeSentenceKey(toNote)
      ? rawDiscussion
      : undefined;

  const hasNoteContent = Boolean(fromNote || toNote || rationale);

  const annotation: DiffAnnotationSpec | null =
    anchor && hasNoteContent
      ? {
          side: anchor.side,
          lineNumber: anchor.lineNumber,
          fromLabel: params.fromLabel,
          toLabel: params.toLabel,
          fromNote,
          toNote,
          rationale,
          source: params.source,
          sourceUrl: params.sourceUrl,
        }
      : null;

  return {
    id: params.id,
    fromLabel: params.fromLabel,
    toLabel: params.toLabel,
    oldCode: fromStripped.code,
    newCode: toStripped.code,
    copyCode: toStripped.code,
    annotation,
  };
}

/**
 * Convert a comparable BAD/GOOD(/BETTER) snippet into old/new diff pairs
 * with extracted inline annotations anchored to the first hardened change.
 */
export function extractDiffComparisonData(
  code: string,
  options?: { discussion?: string; source?: string; sourceUrl?: string },
): ExtractedDiffComparison | null {
  const parsed = parseGoodBadCode(code);
  if (!isComparableGoodBadCode(parsed) || !parsed.bad || !parsed.good) {
    return null;
  }

  const primary = buildTransition({
    id: 'bad-to-good',
    fromLabel: 'BAD',
    toLabel: 'GOOD',
    rawFrom: parsed.bad,
    rawTo: parsed.good,
    discussion: options?.discussion,
    source: options?.source,
    sourceUrl: options?.sourceUrl,
  });

  const enhanced = parsed.better
    ? buildTransition({
        id: 'good-to-better',
        fromLabel: 'GOOD',
        toLabel: 'BETTER',
        rawFrom: parsed.good,
        rawTo: parsed.better,
        source: options?.source,
        sourceUrl: options?.sourceUrl,
      })
    : null;

  return {
    sharedPrelude: parsed.sharedPrelude,
    primary,
    enhanced,
  };
}
