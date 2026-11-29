import { slugifyControlId as slugify } from '@/lib/slugify';
import { naturalSortIds } from '@/lib/control-markdown';
import { getBasePath } from '@/data/framework-configs';
import type { NistControl } from '@/data/types';
import { ControlSection, ProseSection } from './ControlSection';

// Control Enhancements (NIST only)
export function NistEnhancements({ control, frameworkId }: { control: NistControl; frameworkId: string }) {
  if (!control.enhancements || control.enhancements.length === 0) return null;
  const basePath = getBasePath(frameworkId);
  const sortedEnhancements = naturalSortIds(control.enhancements);

  return (
    <ControlSection
      id="control-enhancements"
      tocLabel="Enhancements"
      title={
        <>
          <span>Control Enhancements</span>
          <span className="text-sm font-mono font-normal text-muted-foreground tabular-nums">
            ({sortedEnhancements.length})
          </span>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {sortedEnhancements.map((enhancementId) => (
          <a
            key={enhancementId}
            href={`${basePath}/${frameworkId}/${slugify(enhancementId)}`}
            className="inline-flex items-center rounded-md border border-border/70 bg-card/50 px-2.5 py-1 font-mono text-xs text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
          >
            {enhancementId}
          </a>
        ))}
      </div>
    </ControlSection>
  );
}

// Supplemental Guidance (NIST only) — rendered after the Relevant Technologies section
export function NistSupplementalGuidance({ control }: { control: NistControl }) {
  if (!control.supplemental_guidance) return null;
  return (
    <ProseSection
      id="supplemental-guidance"
      tocLabel="Supplemental Guidance"
      title="Supplemental Guidance"
      text={control.supplemental_guidance}
    />
  );
}
