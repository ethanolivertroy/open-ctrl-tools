import * as React from 'react';
import { FormattedProse } from '../FormattedProse';
import { cn } from '@/lib/utils';

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Clean technical documentation section heading without terminal chevron prefix. */
export function SectionHeading({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        'text-lg font-semibold tracking-tight text-foreground flex items-baseline gap-2',
        className,
      )}
    >
      {children}
    </h2>
  );
}

interface ControlSectionProps {
  title: React.ReactNode;
  id?: string;
  tocLabel?: string;
  bordered?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function ControlSection({
  title,
  id,
  tocLabel,
  bordered = true,
  children,
  className,
}: ControlSectionProps) {
  const stringTitle = typeof title === 'string' ? title : undefined;
  const resolvedId = id ?? (stringTitle ? slugifyHeading(stringTitle) : undefined);
  const resolvedLabel = tocLabel ?? stringTitle;

  return (
    <section
      id={resolvedId}
      data-toc-label={resolvedLabel}
      className={cn(
        'scroll-mt-24 space-y-4',
        bordered && 'border-t border-border/50 pt-7',
        className,
      )}
    >
      <SectionHeading>{title}</SectionHeading>
      {children}
    </section>
  );
}

interface ProseSectionProps {
  title: string;
  id?: string;
  tocLabel?: string;
  text: string;
  /** Retained for caller backwards compatibility; prose now sits directly on the canvas. */
  cardClassName?: string;
}

/** Clean prose section laid directly on the reading canvas with a top hairline divider. */
export function ProseSection({ title, id, tocLabel, text }: ProseSectionProps) {
  return (
    <ControlSection id={id} tocLabel={tocLabel} title={title}>
      <FormattedProse text={text} />
    </ControlSection>
  );
}
