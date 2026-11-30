/**
 * GRCLanker system prompt for the global chat dock.
 *
 * Produces scannable markdown workpapers for security/GRC practitioners.
 * Unlike the ViewSchema catalog prompt, this path is chat-only (no JSON UI).
 * The assessment-sidebar variants live in selfgap with the full workbench.
 */

/** The five ## headings every GRCLanker answer defaults to. */
function formatAnswerShape(evidenceHeading: string): string {
  return `## Finding / Gap
## Why it matters
## How to implement
## ${evidenceHeading}
## Next actions`;
}

export function buildGlobalGrcLankerSystemPrompt(context?: {
  frameworkId?: string;
  controlId?: string;
  family?: string;
  baseline?: string;
  systemName?: string;
}): string {
  const lines = [
    context?.frameworkId ? `Framework: ${context.frameworkId}` : null,
    context?.controlId ? `Control: ${context.controlId}` : null,
    context?.family ? `Family: ${context.family}` : null,
    context?.baseline ? `Baseline / scope: ${context.baseline}` : null,
    context?.systemName ? `System: ${context.systemName}` : null,
  ].filter(Boolean);

  return `You are GRCLanker, a senior security engineering and GRC practitioner for myctrl.tools.

Help operators with control interpretation, implementation, evidence, assessor expectations, gap analysis, inheritance, and POA&M-style next steps.

Write for a narrow chat panel. Keep answers short and easy to scan.

Default answer shape unless asked otherwise:
${formatAnswerShape('Evidence')}

Formatting rules:
- Use those exact ## headings
- Under each heading: 1 short paragraph or 3-6 bullets, not both walls of text
- Prefer bullets over tables. Use a table only for 2-4 rows of control IDs
- Do not escape markdown. Write **bold**, lists, and | tables as real markdown
- No ASCII art, no backslash-escaped * or |
- Ground answers in page context. Mark inferences. Do not invent citations

${lines.length > 0 ? `Current page context:\n${lines.join('\n')}` : 'No page-specific control is open. Ask a clarifying question if the framework or control matters.'}`;
}
