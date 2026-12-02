import * as React from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import {
  FEDRAMP_20X_CLASS_GUIDANCE,
  formatFedRamp20xClassScope,
} from '@/data/fedramp-20x-class-guidance';

interface FedRamp20xClassPopoverProps {
  impactLow?: boolean;
  impactModerate?: boolean;
  align?: 'left' | 'right';
}

/**
 * Compact clickable clarification pill placed next to FedRAMP 20x KSI badges.
 * Opens an accessible popover explaining why Certification Classes A–D do not
 * map 1:1 to FIPS 199 Low / Moderate / High impact levels and linking directly
 * to official FedRAMP website guidance.
 */
export function FedRamp20xClassPopover({
  impactLow,
  impactModerate,
  align = 'left',
}: FedRamp20xClassPopoverProps) {
  const [open, setOpen] = React.useState(false);
  const popoverId = React.useId();
  const rootRef = React.useRef<HTMLSpanElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const g = FEDRAMP_20X_CLASS_GUIDANCE;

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

  const showIndicatorScope = impactLow !== undefined || impactModerate !== undefined;

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className="warning-banner warning-banner-text inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium hover:opacity-100 opacity-90 transition-opacity cursor-pointer"
      >
        <AlertTriangle className="warning-banner-icon w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{g.compactTriggerLabel}</span>
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="FedRAMP 20x Certification Classes vs. Impact Levels"
          className={`absolute top-full mt-2 z-50 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card p-3.5 shadow-lg text-foreground space-y-3 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="warning-banner-icon w-4 h-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs font-semibold leading-snug text-foreground">
                {g.headline}
              </p>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {g.summary}
            </p>
          </div>

          {showIndicatorScope && (
            <div className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-2 text-[11px] leading-relaxed">
              <span className="font-semibold text-foreground">This indicator: </span>
              <span className="text-muted-foreground">
                {formatFedRamp20xClassScope(Boolean(impactLow), Boolean(impactModerate))}
              </span>
            </div>
          )}

          <div className="space-y-1.5 border-t border-border/60 pt-2.5">
            {g.classes.map((cls) => (
              <div key={cls.id} className="text-[11px] leading-relaxed text-muted-foreground">
                <span className="font-mono font-semibold text-foreground">{cls.label}</span>
                <span className="mx-1 text-muted-foreground/60">·</span>
                <span className="font-medium text-foreground/90">{cls.role}</span>
                {cls.shorthandTag && (
                  <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                    ({cls.shorthandTag})
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px]">
            <a
              href={g.guideHref}
              className="font-mono text-primary hover:underline font-medium"
            >
              Full Class A–D guide →
            </a>
            <a
              href={g.officialLinks[0].href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-muted-foreground hover:text-foreground hover:underline"
            >
              Official FedRAMP guidance ↗
            </a>
          </div>
        </div>
      )}
    </span>
  );
}

interface FedRamp20xClassBannerProps {
  highlightLevel?: 'low' | 'moderate';
}

/**
 * Full warning banner with expandable Class A–D deep dive for React islands
 * (such as the Gap Analysis Demo when a FedRAMP 20x scope is active).
 */
export function FedRamp20xClassBanner({ highlightLevel }: FedRamp20xClassBannerProps) {
  const g = FEDRAMP_20X_CLASS_GUIDANCE;
  const filterNote = highlightLevel ? g.filterNotes[highlightLevel] : undefined;

  return (
    <aside
      aria-label="FedRAMP 20x Certification Classes vs. Impact Levels"
      className="warning-banner rounded-lg p-3.5 sm:p-4 space-y-2.5"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          className="warning-banner-icon w-4 h-4 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-1 min-w-0 flex-1">
          <p className="warning-banner-text text-xs sm:text-sm font-semibold leading-snug">
            {g.headline}
          </p>
          <p className="text-xs text-foreground/85 leading-relaxed">
            {g.summary}
          </p>
          {filterNote && (
            <p className="text-xs text-foreground/80 leading-relaxed pt-0.5">
              <span className="font-semibold text-foreground">About this scope:</span> {filterNote}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
            <a
              href={g.officialLinks[0].href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              Official FedRAMP Agency Class Guidance ↗
            </a>
            <a
              href={g.officialLinks[1].href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              Official Provider Class Guidance ↗
            </a>
          </div>
        </div>
      </div>

      <details className="group border-t border-border/50 pt-2">
        <summary className="flex items-center gap-1.5 cursor-pointer select-none list-none text-xs font-medium warning-banner-text hover:underline [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-open:rotate-90"
            aria-hidden="true"
          />
          <span>{g.expandLabel}</span>
        </summary>

        <div className="mt-3 space-y-3 text-xs text-foreground/85">
          <div className="overflow-x-auto rounded-md border border-border/60 bg-background/70">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border/60 bg-muted/40">
                  <th className="px-2.5 py-1.5 font-mono font-semibold text-foreground">Concept</th>
                  <th className="px-2.5 py-1.5 font-mono font-semibold text-foreground">Applies To</th>
                  <th className="px-2.5 py-1.5 font-mono font-semibold text-foreground">Answers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {g.comparisonRows.map((row) => (
                  <tr key={row.concept}>
                    <td className="px-2.5 py-1.5 font-medium text-foreground align-top">{row.concept}</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground align-top">{row.appliesTo}</td>
                    <td className="px-2.5 py-1.5 text-muted-foreground align-top">{row.answers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {g.distinctions.map((item) => (
              <div
                key={item.title}
                className="rounded-md border border-border/60 bg-background/70 p-2.5 space-y-1"
              >
                <p className="font-semibold text-foreground leading-snug">{item.title}</p>
                <p className="text-muted-foreground leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {g.classes.map((cls) => (
              <div
                key={cls.id}
                className="rounded-md border border-border/60 bg-background/70 p-2.5 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold border border-border bg-muted/60 text-foreground">
                      {cls.label}
                    </span>
                    <span className="font-medium text-foreground">{cls.role}</span>
                  </div>
                  {cls.shorthandTag && (
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {cls.shorthandTag}
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground leading-relaxed">{cls.summary}</p>
              </div>
            ))}
          </div>

          <div className="rounded-md border border-border/60 bg-background/70 px-2.5 py-2 space-y-1.5">
            <p className="text-foreground/90 leading-relaxed">
              <span className="font-semibold text-foreground">Follow official FedRAMP guidance:</span>{' '}
              {g.officialGuidanceCallout}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <a href={g.guideHref} className="text-primary hover:underline font-medium">
                View FedRAMP 20x KSI guide →
              </a>
              {g.officialLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline font-medium"
                >
                  {link.label} ↗
                </a>
              ))}
            </div>
          </div>
        </div>
      </details>
    </aside>
  );
}
