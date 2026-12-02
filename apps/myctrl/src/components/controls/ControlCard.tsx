import * as React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { BaselineBadges } from './BaselineBadge';
import { ImpactBadges } from './ImpactBadges';
import {
  getFedRamp20xBadgeLabel,
  getFedRamp20xBadgeTooltip,
} from '@/data/fedramp-20x-class-guidance';
import {
  isDoDSRGControl,
  isFedRAMPControl,
  isFedRampKSIControl,
  isNistControl,
  type Control,
} from '@/data/types';

interface ControlCardProps {
  control: Control;
}

export function ControlCard({ control }: ControlCardProps) {
  return (
    <a href={control.url} className="block group">
      <Card className="h-full rounded-lg border border-border/70 bg-card/40 hover:border-foreground/35 hover:bg-card/80 transition-colors">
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

function CompactRowBadges({ control }: { control: Control }) {
  const badges: Array<{ label: string; cls: string; title?: string }> = [];

  if (isNistControl(control)) {
    if (control.baseline_low) badges.push({ label: 'LOW', cls: 'ctrl-badge badge-low' });
    if (control.baseline_moderate) badges.push({ label: 'MODERATE', cls: 'ctrl-badge badge-moderate' });
    if (control.baseline_high) badges.push({ label: 'HIGH', cls: 'ctrl-badge badge-high' });
    if (control.baseline_privacy) badges.push({ label: 'PRIVACY', cls: 'ctrl-badge badge-privacy' });
  } else if (isFedRAMPControl(control)) {
    if (control.baselines.li_saas?.included) badges.push({ label: 'LI-SaaS', cls: 'ctrl-badge ctrl-badge-outline' });
    if (control.baselines.low?.included) badges.push({ label: 'LOW', cls: 'ctrl-badge badge-low' });
    if (control.baselines.moderate?.included) badges.push({ label: 'MODERATE', cls: 'ctrl-badge badge-moderate' });
    if (control.baselines.high?.included) badges.push({ label: 'HIGH', cls: 'ctrl-badge badge-high' });
  } else if (isFedRampKSIControl(control)) {
    if (control.impact_low) {
      badges.push({
        label: getFedRamp20xBadgeLabel('LOW', 'short'),
        cls: 'ctrl-badge badge-low',
        title: getFedRamp20xBadgeTooltip('LOW'),
      });
    }
    if (control.impact_moderate) {
      badges.push({
        label: getFedRamp20xBadgeLabel('MODERATE', 'short'),
        cls: 'ctrl-badge badge-moderate',
        title: getFedRamp20xBadgeTooltip('MODERATE'),
      });
    }
  } else if (isDoDSRGControl(control)) {
    if (control.impact_levels.il4_mod?.included) badges.push({ label: 'IL4 Mod', cls: 'ctrl-badge ctrl-badge-il4-mod' });
    if (control.impact_levels.il4_high?.included) badges.push({ label: 'IL4 High', cls: 'ctrl-badge ctrl-badge-il4-high' });
    if (control.impact_levels.il5?.included) badges.push({ label: 'IL5', cls: 'ctrl-badge ctrl-badge-il5' });
    if (control.impact_levels.il6?.included) badges.push({ label: 'IL6', cls: 'ctrl-badge ctrl-badge-il6' });
  }

  if (badges.length === 0) return null;

  return (
    <div className="control-row-badges">
      {badges.map((b) => (
        <span key={b.label} className={b.cls} title={b.title}>
          {b.label}
        </span>
      ))}
    </div>
  );
}

export function ControlCardCompact({ control }: ControlCardCompactProps) {
  return (
    <a
      href={control.url}
      className="control-row group"
    >
      <div className="control-row-label">
        <span className="control-row-id">
          {control.control_id}
        </span>
        <span className="control-row-title">
          {control.title}
        </span>
      </div>
      <CompactRowBadges control={control} />
    </a>
  );
}
