import * as React from 'react';

interface FormattedProseProps {
  text: string;
  className?: string;
}

const PLACEHOLDER_REGEX = /\[(Assignment|Selection):\s*([^\]]+)\]/g;

/** Render text with restrained inline parameter chips. */
function renderWithPlaceholders(text: string): React.ReactNode {
  const segments: React.ReactNode[] = [];
  let lastIndex = 0;
  let match;

  PLACEHOLDER_REGEX.lastIndex = 0;

  while ((match = PLACEHOLDER_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push(
        <span key={`text-${lastIndex}`}>{text.slice(lastIndex, match.index)}</span>,
      );
    }

    segments.push(
      <span
        key={`placeholder-${match.index}`}
        className="inline px-1.5 py-0.5 mx-0.5 rounded bg-muted/80 text-foreground border border-border/70 font-mono text-[0.82em] font-normal"
        title={`${match[1]}: Organization-defined parameter`}
      >
        {match[2].trim()}
      </span>,
    );

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push(<span key={`text-${lastIndex}`}>{text.slice(lastIndex)}</span>);
  }

  return segments.length > 0 ? segments : text;
}

/** Split dense reference text into readable 3-sentence paragraphs. */
function splitIntoParagraphs(text: string): string[] {
  if (text.includes('\n\n')) {
    return text.split(/\n\n+/).filter((p) => p.trim());
  }

  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const paragraphs: string[] = [];
  let currentParagraph: string[] = [];

  for (const sentence of sentences) {
    currentParagraph.push(sentence);

    if (currentParagraph.length >= 3) {
      paragraphs.push(currentParagraph.join(' '));
      currentParagraph = [];
    }
  }

  if (currentParagraph.length > 0) {
    paragraphs.push(currentParagraph.join(' '));
  }

  return paragraphs;
}

/** Formatted prose component for long-form Supplemental Guidance and Discussion blocks. */
export function FormattedProse({ text, className }: FormattedProseProps) {
  const paragraphs = splitIntoParagraphs(text);

  return (
    <div className={`space-y-4 ${className || ''}`}>
      {paragraphs.map((paragraph, index) => (
        <p
          key={index}
          className="text-[15px] text-foreground/85 leading-7"
        >
          {renderWithPlaceholders(paragraph)}
        </p>
      ))}
    </div>
  );
}
