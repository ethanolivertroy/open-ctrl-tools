import * as React from 'react';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';

interface TermPopoverProps {
  term: string | GlossaryTerm;
  children: React.ReactNode;
}

export function TermPopover({ term, children }: TermPopoverProps) {
  const isEntry = typeof term !== 'string';
  const [open, setOpen] = React.useState(false);
  const popoverId = React.useId();
  const rootRef = React.useRef<HTMLSpanElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Define term ${String(children)}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center px-2 py-0.5 text-xs font-mono rounded bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 transition-colors cursor-pointer"
      >
        {children}
      </button>
      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={isEntry ? term.term : String(children)}
          className="absolute left-0 top-full mt-1.5 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-card p-3 shadow-lg text-foreground"
        >
          {isEntry ? (
            <div className="space-y-1.5">
              <div className="font-mono text-xs font-semibold text-primary">{term.term}</div>
              <p className="text-xs leading-relaxed text-foreground">{term.definition}</p>
              {term.note && (
                <p className="text-[11px] leading-relaxed text-muted-foreground border-t border-border/60 pt-1">
                  {term.note}
                </p>
              )}
              {term.referenceUrl && (
                <a
                  href={term.referenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-[11px] font-mono text-primary hover:underline"
                >
                  {term.reference || 'Reference'} &rarr;
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-foreground">{term}</p>
          )}
        </div>
      )}
    </span>
  );
}
