import type { ExplorerAccent } from '@/lib/compliance-explorer/types';

export interface AccentStyle {
  badge: string;
  pill: string;
  bar: string;
  dot: string;
}

const ACCENT_MAP: Record<ExplorerAccent, AccentStyle> = {
  blue: {
    badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
    pill: 'border-blue-500/35 bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20',
    bar: 'bg-blue-500/80 dark:bg-blue-400/85',
    dot: 'bg-blue-500',
  },
  emerald: {
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    pill: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20',
    bar: 'bg-emerald-500/80 dark:bg-emerald-400/85',
    dot: 'bg-emerald-500',
  },
  amber: {
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    pill: 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20',
    bar: 'bg-amber-500/80 dark:bg-amber-400/85',
    dot: 'bg-amber-500',
  },
  violet: {
    badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
    pill: 'border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20',
    bar: 'bg-violet-500/80 dark:bg-violet-400/85',
    dot: 'bg-violet-500',
  },
  rose: {
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    pill: 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20',
    bar: 'bg-rose-500/80 dark:bg-rose-400/85',
    dot: 'bg-rose-500',
  },
  cyan: {
    badge: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
    pill: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20',
    bar: 'bg-cyan-500/80 dark:bg-cyan-400/85',
    dot: 'bg-cyan-500',
  },
  teal: {
    badge: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30',
    pill: 'border-teal-500/35 bg-teal-500/12 text-teal-700 dark:text-teal-300 hover:bg-teal-500/20',
    bar: 'bg-teal-500/80 dark:bg-teal-400/85',
    dot: 'bg-teal-500',
  },
  orange: {
    badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
    pill: 'border-orange-500/35 bg-orange-500/12 text-orange-700 dark:text-orange-300 hover:bg-orange-500/20',
    bar: 'bg-orange-500/80 dark:bg-orange-400/85',
    dot: 'bg-orange-500',
  },
  indigo: {
    badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    pill: 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20',
    bar: 'bg-indigo-500/80 dark:bg-indigo-400/85',
    dot: 'bg-indigo-500',
  },
  slate: {
    badge: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    pill: 'border-slate-500/35 bg-slate-500/12 text-slate-700 dark:text-slate-300 hover:bg-slate-500/20',
    bar: 'bg-slate-500/80 dark:bg-slate-400/85',
    dot: 'bg-slate-500',
  },
};

export function getAccentStyle(accent: ExplorerAccent): AccentStyle {
  return ACCENT_MAP[accent] || ACCENT_MAP.blue;
}
