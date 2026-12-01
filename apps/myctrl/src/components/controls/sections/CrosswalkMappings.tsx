import { useEffect, useState } from 'react';
import { CompareButton } from '@/components/controls/CompareButton';
import { mappingLookupUrl } from '@/lib/compliance-explorer/mapping-links';
import { mappingSource } from '@/lib/compliance-explorer/mapping-sources';
import type { CrossFrameworkMapping } from '@/lib/client-framework-data';
import { slugifyControlId as slugify } from '@/lib/slugify';
import type { Control } from '@/data/types';
import { ControlSection } from './ControlSection';

interface CrosswalkMappingsProps {
  control: Control;
  frameworkId: string;
  initialMappings?: CrossFrameworkMapping[];
  loadedFrameworkIds?: string[];
}

// Cross-Framework Mappings — cross-cutting section shown for any control with crosswalk data
export function CrosswalkMappings({
  control,
  frameworkId,
  initialMappings,
  loadedFrameworkIds,
}: CrosswalkMappingsProps) {
  const [showDerived, setShowDerived] = useState(false);
  const [allMappings, setAllMappings] = useState<CrossFrameworkMapping[]>(
    () => initialMappings ?? [],
  );
  const [loadedSet, setLoadedSet] = useState<Set<string>>(
    () => new Set(loadedFrameworkIds ?? []),
  );

  useEffect(() => {
    setShowDerived(false);

    if (initialMappings && loadedFrameworkIds) {
      setAllMappings(initialMappings);
      setLoadedSet(new Set(loadedFrameworkIds));
      return;
    }

    if (!initialMappings) {
      setAllMappings([]);
    }

    let cancelled = false;
    void (async () => {
      try {
        const {
          getCrossFrameworkMappingsFromIndex,
          loadCrosswalkIndex,
          loadFrameworkManifest,
        } = await import('@/lib/client-framework-data');
        if (cancelled) return;
        if (initialMappings) {
          const manifest = await loadFrameworkManifest();
          if (cancelled) return;
          setAllMappings(initialMappings);
          setLoadedSet(new Set(manifest.loadedIds));
          return;
        }
        const [index, manifest] = await Promise.all([
          loadCrosswalkIndex(),
          loadFrameworkManifest(),
        ]);
        if (cancelled) return;
        setLoadedSet(new Set(manifest.loadedIds));
        setAllMappings(
          getCrossFrameworkMappingsFromIndex({
            index,
            controlId: control.control_id,
            frameworkId,
          }),
        );
      } catch {
        // Keep initial mappings on fetch failure.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [control.control_id, frameworkId, initialMappings, loadedFrameworkIds]);

  if (allMappings.length === 0) return null;

  const directMappings = allMappings.filter(m => !m.derived);
  const derivedMappings = allMappings.filter(m => m.derived);
  // If there are no direct mappings, lead with the derived ones instead of an empty section
  const mappings = directMappings.length > 0 ? directMappings : derivedMappings.slice(0, 5);
  const collapsedDerived: CrossFrameworkMapping[] = directMappings.length > 0
    ? derivedMappings
    : derivedMappings.slice(5);

  const renderMapping = ({ frameworkId: mappedFrameworkId, frameworkName, controlIds, derived }: CrossFrameworkMapping) => {
          const source = mappingSource(frameworkId, mappedFrameworkId, derived);
          return (
            <div key={mappedFrameworkId} className="p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-medium text-foreground">
                    {frameworkName}
                  </h3>
                  {derived && (
                    <span
                      className="text-[11px] font-mono text-muted-foreground/80 rounded border border-border/60 px-1.5 py-0.5"
                      title="Derived transitively from published crosswalk mappings"
                    >
                      derived
                    </span>
                  )}
                </div>
                {source.url && (
                  <span className="text-xs text-muted-foreground">
                    via{' '}
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary/80 hover:text-primary hover:underline"
                    >
                      {source.name}
                    </a>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                {(() => {
                  const targetLoaded = loadedSet.has(mappedFrameworkId);
                  return controlIds.map((controlId) => {
                    // Handle category/family-level mappings that don't have individual control pages
                    let href = targetLoaded
                      ? `/frameworks/${mappedFrameworkId}/${slugify(controlId)}`
                      : `/frameworks/${mappedFrameworkId}`;
                    // AI RMF category-level (e.g., "GOVERN 1" or "GOVERN-1.0" → family page)
                    const isCategoryLevel = mappedFrameworkId === 'nist-ai-rmf' && /^(GOVERN|MAP|MEASURE|MANAGE)[\s-]\d+(\.\d+)?$/.test(controlId);
                    if (targetLoaded && isCategoryLevel) {
                      const family = controlId.split(/[\s-]/)[0].toLowerCase();
                      href = `/frameworks/nist-ai-rmf/family/${family}`;
                    }
                    // NIST 800-53 family-level refs (e.g., "PT", "CP", "IR" → family page)
                    const isNistFamilyLevel = mappedFrameworkId === 'nist-800-53-r5' && /^[A-Z]{2}$/.test(controlId);
                    if (targetLoaded && isNistFamilyLevel) {
                      href = `/frameworks/nist-800-53-r5/family/${controlId.toLowerCase()}`;
                    }
                    // CSF function-level refs (e.g., "GV", "DE") or category-level (e.g., "RS.MA", "RC.RP") → family page
                    const isCsfFunctionLevel = mappedFrameworkId === 'nist-csf-v2' && /^[A-Z]{2}$/.test(controlId);
                    const isCsfCategoryLevel = mappedFrameworkId === 'nist-csf-v2' && /^[A-Z]{2}\.[A-Z]{2}$/.test(controlId);
                    if (targetLoaded && isCsfFunctionLevel) {
                      href = `/frameworks/nist-csf-v2/family/${controlId.toLowerCase()}`;
                    } else if (targetLoaded && isCsfCategoryLevel) {
                      const family = controlId.split('.')[0].toLowerCase();
                      href = `/frameworks/nist-csf-v2/family/${family}`;
                    }
                    const isFamilyOrCategoryLevel = isCategoryLevel || isNistFamilyLevel || isCsfFunctionLevel || isCsfCategoryLevel;
                    return (
                      <span key={controlId} className="inline-flex items-center gap-1">
                        <a
                          href={href}
                          className="inline-flex items-center rounded-md border border-border/70 bg-card/50 px-2.5 py-0.5 font-mono text-xs text-foreground/90 hover:border-primary/50 hover:text-primary transition-colors"
                          title={targetLoaded ? undefined : `${frameworkName} — view official source or load local overlay`}
                        >
                          {controlId}
                        </a>
                        {targetLoaded && !isFamilyOrCategoryLevel && (
                          <CompareButton
                            frameworkId={frameworkId}
                            controlSlug={slugify(control.control_id)}
                            compareWith={{ frameworkId: mappedFrameworkId, controlSlug: slugify(controlId) }}
                            size="sm"
                          />
                        )}
                      </span>
                    );
                  });
                })()}
              </div>
            </div>
          );
  };

  return (
    <ControlSection
      id="cross-framework-mappings"
      tocLabel="Crosswalks"
      title="Cross-Framework Mappings"
    >
      <div className="rounded-lg border border-border/60 divide-y divide-border/50 bg-card/30">
        {mappings.map(renderMapping)}
      </div>

      <a href={mappingLookupUrl(frameworkId, control.control_id)} className="text-sm text-primary hover:underline">Explore these mappings</a>

      {collapsedDerived.length > 0 && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowDerived(prev => !prev)}
            className="text-xs font-medium text-primary/90 hover:text-primary hover:underline cursor-pointer"
          >
            {showDerived
              ? 'Hide derived frameworks'
              : `Show derived controls in ${collapsedDerived.length} more framework${collapsedDerived.length === 1 ? '' : 's'}`}
          </button>
          {showDerived && (
            <div className="rounded-lg border border-border/60 divide-y divide-border/50 bg-card/30 reveal-rise">
              {collapsedDerived.map(renderMapping)}
            </div>
          )}
        </div>
      )}
    </ControlSection>
  );
}
