import * as React from 'react';

interface Props {
  content: string;
  type: 'check' | 'remediation';
}

interface Segment {
  type: 'text' | 'command';
  content: string;
}

/**
 * Parse STIG check/fix content and extract commands into separate segments
 */
function parseSTIGContent(text: string): Segment[] {
  const segments: Segment[] = [];

  // Patterns that introduce commands
  const commandIntros = [
    /[Rr]un the command:\s*/g,
    /[Ee]xecute the commands?:\s*/g,
    /using the following command:\s*/g,
  ];

  // Patterns that end commands
  const commandEnds = [
    /\s+If\s+/,
    /\s+Note\s+/,
    /\s+The\s+/,
    /\s+Remove\s+/,
    /\s+Edit\s+/,
    /\s+Set\s+"/,
    /\s+Restart\s+/,
    /\s+For\s+the\s+/,
    /\s+Verify\s+/,
  ];

  // Build a combined pattern to find all command introductions
  let workingText = text;
  let lastIndex = 0;

  // Find all positions where commands start
  const commandStarts: { index: number; matchLength: number; pattern: RegExp }[] = [];

  for (const pattern of commandIntros) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      commandStarts.push({
        index: match.index,
        matchLength: match[0].length,
        pattern,
      });
    }
  }

  // Sort by position
  commandStarts.sort((a, b) => a.index - b.index);

  if (commandStarts.length === 0) {
    // No commands found, return as single text segment
    return [{ type: 'text', content: text }];
  }

  // Process each command
  for (let i = 0; i < commandStarts.length; i++) {
    const start = commandStarts[i];
    const commandStartPos = start.index + start.matchLength;

    // Add text before this command intro
    if (start.index > lastIndex) {
      const textBefore = text.slice(lastIndex, start.index).trim();
      if (textBefore) {
        segments.push({ type: 'text', content: textBefore });
      }
    }

    // Find where command ends
    const nextCommandStart = commandStarts[i + 1]?.index || text.length;
    const textAfterCommand = text.slice(commandStartPos, nextCommandStart);

    // Find first ending pattern
    let commandEndPos = textAfterCommand.length;
    for (const endPattern of commandEnds) {
      const match = textAfterCommand.match(endPattern);
      if (match && match.index !== undefined && match.index < commandEndPos) {
        commandEndPos = match.index;
      }
    }

    // Extract command
    let commandText = textAfterCommand.slice(0, commandEndPos).trim();

    // Split multi-commands (for "execute the commands:" pattern)
    // Look for kubectl/grep/ps patterns that start a new command
    const multiCommandPattern = /\s+(kubectl|grep|ps|cat|ls|chmod|chown|systemctl)\s+/g;
    const commandParts: string[] = [];

    // Check if this looks like multiple commands
    if (start.pattern.source.includes('commands')) {
      // This is "execute the commands:" - split on command boundaries
      let cmdLastIndex = 0;
      multiCommandPattern.lastIndex = 0;
      let cmdMatch;

      while ((cmdMatch = multiCommandPattern.exec(commandText)) !== null) {
        if (cmdMatch.index > cmdLastIndex) {
          const part = commandText.slice(cmdLastIndex, cmdMatch.index).trim();
          if (part) commandParts.push(part);
        }
        cmdLastIndex = cmdMatch.index + 1; // +1 to skip the leading space
      }
      // Add remaining
      if (cmdLastIndex < commandText.length) {
        commandParts.push(commandText.slice(cmdLastIndex).trim());
      }

      // If we got multiple parts, use them; otherwise fall back to single
      if (commandParts.length > 1) {
        commandText = commandParts.join('\n');
      }
    }

    if (commandText) {
      segments.push({ type: 'command', content: commandText });
    }

    lastIndex = commandStartPos + commandEndPos;
  }

  // Add any remaining text
  if (lastIndex < text.length) {
    const remaining = text.slice(lastIndex).trim();
    if (remaining) {
      segments.push({ type: 'text', content: remaining });
    }
  }

  return segments;
}

/**
 * Command block with copy button
 */
function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  // Split multi-line commands for display
  const lines = command.split('\n').filter(line => line.trim());

  return (
    <div className="relative group my-2">
      <pre className="bg-muted/70 border border-border rounded-lg p-4 overflow-x-auto">
        <code className="text-sm font-mono text-foreground">
          {lines.map((line, i) => (
            <React.Fragment key={i}>
              <span className="text-muted-foreground select-none mr-2">$</span>
              {line}
              {i < lines.length - 1 && '\n'}
            </React.Fragment>
          ))}
        </code>
      </pre>
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2 right-2 p-2 rounded-md bg-background/80 border border-border opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
        title="Copy command"
        aria-label="Copy command"
      >
        {copied ? (
          <svg className="w-4 h-4 text-green-600 dark:text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg className="w-4 h-4 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
        )}
      </button>
    </div>
  );
}

/**
 * Format and display STIG check content or fix text with extracted commands
 */
export function FormattedSTIGContent({ content, type }: Props) {
  const segments = React.useMemo(() => parseSTIGContent(content), [content]);

  return (
    <div className="space-y-4">
      {segments.map((segment, i) => {
        if (segment.type === 'command') {
          return <CommandBlock key={i} command={segment.content} />;
        }
        return (
          <p key={i} className="text-sm text-muted-foreground leading-relaxed">
            {segment.content}
          </p>
        );
      })}
    </div>
  );
}
