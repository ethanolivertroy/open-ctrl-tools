import type { TechnologyGuide } from '@/data/types';
import { getTechnologyPath } from '@/data/technology-guides';

interface TechnologyCardProps {
  technology: TechnologyGuide;
}

export function TechnologyCard({ technology }: TechnologyCardProps) {
  const sourceCount = technology.authoritativeSources.length;
  const commandCount = technology.commands.length;
  const frameworkCount = technology.controlMappings.length;

  return (
    <a
      href={getTechnologyPath(technology)}
      className="group h-full flex flex-col justify-between p-4 sm:p-5 rounded-lg border border-border/70 bg-card/40 hover:bg-card/80 hover:border-foreground/35 transition-colors"
    >
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-semibold text-base tracking-tight text-foreground group-hover:text-primary transition-colors truncate">
            {technology.name}
          </h3>
          {technology.vendor && (
            <span className="text-xs font-mono text-muted-foreground shrink-0">
              {technology.vendor}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2">
          {technology.description}
        </p>
      </div>

      {/* Quiet monospace metadata row */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-3.5 pt-3 border-t border-border/40 text-xs font-mono text-muted-foreground tabular-nums">
        <span>{sourceCount} {sourceCount === 1 ? 'source' : 'sources'}</span>
        <span aria-hidden="true">·</span>
        <span>{commandCount} {commandCount === 1 ? 'command' : 'commands'}</span>
        <span aria-hidden="true">·</span>
        <span>{frameworkCount} {frameworkCount === 1 ? 'framework' : 'frameworks'}</span>
      </div>
    </a>
  );
}
