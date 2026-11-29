import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { BaselineBadges } from './BaselineBadge';
import { ImpactBadges } from './ImpactBadges';
import type { Control } from '@/data/types';

interface ControlCardProps {
  control: Control;
}

export function ControlCard({ control }: ControlCardProps) {
  return (
    <a href={control.url} className="block group">
      <Card className="control-card h-full rounded-lg border border-border/60 bg-card/40 hover:border-primary/40 hover:bg-card/70 transition-colors">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="font-mono text-primary shrink-0">
                  {control.control_id}
                </span>
              </CardTitle>
              <CardDescription className="mt-1 line-clamp-1">
                {control.title}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
            {control.description}
          </p>
          <BaselineBadges control={control} />
          <ImpactBadges control={control} />
        </CardContent>
      </Card>
    </a>
  );
}

interface ControlCardCompactProps {
  control: Control;
}

export function ControlCardCompact({ control }: ControlCardCompactProps) {
  return (
    <a
      href={control.url}
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 px-3.5 py-3 sm:py-2.5 hover:bg-muted/40 transition-colors group"
    >
      <div className="flex items-baseline gap-2.5 sm:gap-3 min-w-0">
        <span className="font-mono text-[13px] font-medium text-primary shrink-0 sm:min-w-[5.25rem] tabular-nums">
          {control.control_id}
        </span>
        <span className="text-sm text-foreground/85 group-hover:text-foreground sm:truncate line-clamp-2 sm:line-clamp-none transition-colors">
          {control.title}
        </span>
      </div>
      <div className="flex items-center flex-wrap gap-1.5 shrink-0 pl-0 sm:pl-2">
        <BaselineBadges control={control} />
        <ImpactBadges control={control} />
      </div>
    </a>
  );
}
