import * as React from 'react';
import {
  parseDescription,
  hasStructuredContent,
  type DescriptionNode,
  type ContentSegment,
  type AssignmentPlaceholder,
  type FedRAMPSubstitution,
} from '@/lib/description-parser';

interface FormattedDescriptionProps {
  description: string;
}

/** Render content segments with restrained inline parameter chips. */
function renderContent(segments: ContentSegment[]): React.ReactNode {
  return segments.map((segment, i) => {
    if (typeof segment === 'string') {
      return <span key={i}>{segment}</span>;
    }

    if (segment.type === 'fedramp-substitution') {
      const sub = segment as FedRAMPSubstitution;
      return (
        <span
          key={i}
          className="inline px-1.5 py-0.5 mx-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-mono text-[0.82em] font-medium"
          title="FedRAMP parameter value"
        >
          {sub.text}
        </span>
      );
    }

    const placeholder = segment as AssignmentPlaceholder;
    return (
      <span
        key={i}
        className="inline px-1.5 py-0.5 mx-0.5 rounded bg-muted/80 text-foreground border border-border/70 font-mono text-[0.82em] font-normal"
        title={`${placeholder.type === 'assignment' ? 'Assignment' : 'Selection'}: Organization-defined parameter`}
      >
        {placeholder.text}
      </span>
    );
  });
}

/** Render a single description node with hanging-indent technical typography. */
function renderNode(node: DescriptionNode, index: number): React.ReactNode {
  if (node.type === 'text') {
    return (
      <p key={index} className="text-[15px] leading-7 text-foreground/90">
        {renderContent(node.content)}
      </p>
    );
  }

  if (node.type === 'letter-item') {
    return (
      <div key={index} className="flex items-baseline gap-3">
        <span className="font-mono text-xs font-semibold text-primary/90 shrink-0 w-6 text-right select-none">
          {node.marker}.
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] leading-7 text-foreground/90">
            {renderContent(node.content)}
          </p>
          {node.children && node.children.length > 0 && (
            <div className="mt-2.5 pl-4 border-l border-border/60 space-y-2">
              {node.children.map((child, childIndex) => (
                <div key={childIndex} className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs text-muted-foreground shrink-0 w-5 text-right select-none">
                    {child.marker}.
                  </span>
                  <p className="text-sm leading-6 text-foreground/85">
                    {renderContent(child.content)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (node.type === 'number-item') {
    return (
      <div key={index} className="flex items-baseline gap-2.5 ml-4">
        <span className="font-mono text-xs text-muted-foreground shrink-0 w-5 text-right select-none">
          {node.marker}.
        </span>
        <p className="text-sm leading-6 text-foreground/85">
          {renderContent(node.content)}
        </p>
      </div>
    );
  }

  return null;
}

/** Render segments for unstructured plain-text descriptions. */
function renderPlainTextSegments(description: string): React.ReactNode {
  const segments = description.split(/(\[(?:Assignment|Selection)(?:\s*\([^)]*\))?:\s*[^\]]+\]|\{\{FEDRAMP:[^}]+\}\})/g);
  return segments.map((segment, i) => {
    const fedrampMatch = segment.match(/^\{\{FEDRAMP:([^}]+)\}\}$/);
    if (fedrampMatch) {
      return (
        <span
          key={i}
          className="inline px-1.5 py-0.5 mx-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-mono text-[0.82em] font-medium"
          title="FedRAMP parameter value"
        >
          {fedrampMatch[1].trim()}
        </span>
      );
    }

    const placeholderMatch = segment.match(/\[(Assignment|Selection)(?:\s*\([^)]*\))?:\s*([^\]]+)\]/);
    if (placeholderMatch) {
      return (
        <span
          key={i}
          className="inline px-1.5 py-0.5 mx-0.5 rounded bg-muted/80 text-foreground border border-border/70 font-mono text-[0.82em] font-normal"
          title={`${placeholderMatch[1]}: Organization-defined parameter`}
        >
          {placeholderMatch[2].trim()}
        </span>
      );
    }
    return <span key={i}>{segment}</span>;
  });
}

/** Formatted description component with clean technical hierarchy. */
export function FormattedDescription({ description }: FormattedDescriptionProps) {
  if (!hasStructuredContent(description)) {
    return (
      <div className="text-[15px] leading-7 text-foreground/90 whitespace-pre-wrap">
        {renderPlainTextSegments(description)}
      </div>
    );
  }

  const nodes = parseDescription(description);

  return (
    <div className="space-y-3">
      {nodes.map((node, index) => renderNode(node, index))}
    </div>
  );
}
