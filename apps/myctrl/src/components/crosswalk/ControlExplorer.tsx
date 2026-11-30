import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { FRAMEWORK_CONFIGS } from '@/data/framework-configs';
import {
  getCrossFrameworkMappingsFromIndex,
  loadCrosswalkIndex,
  loadFrameworkManifest,
  type CrosswalkIndexPayload,
} from '@/lib/client-framework-data';
import { slugifyControlId as slugify } from '@/lib/slugify';

interface Mapping {
  frameworkId: string;
  frameworkName: string;
  controlIds: string[];
}

const SAMPLE_CONTROLS = [
  { id: 'AC-1', framework: 'nist-800-53-r5', label: 'NIST AC-1' },
  { id: 'GV.OC-01', framework: 'nist-csf-v2', label: 'CSF GV.OC-01' },
  { id: 'DE.AE-02', framework: 'nist-csf-v2', label: 'CSF DE.AE-02' },
  { id: 'AC.L1-3.1.1', framework: 'cmmc-v2', label: 'CMMC AC.L1-3.1.1' },
  { id: 'Art. 5(1)(a)', framework: 'eu-ai-act', label: 'EU AI Act Art. 5(1)(a)' },
];

type LookupState =
  | { status: 'idle' }
  | { status: 'loading'; controlId: string; frameworkId: string }
  | { status: 'ready'; controlId: string; frameworkId: string; mappings: Mapping[] }
  | { status: 'error'; message: string };

export function ControlExplorer() {
  const [controlId, setControlId] = useState('');
  const [frameworkId, setFrameworkId] = useState('nist-800-53-r5');
  const [lookup, setLookup] = useState<LookupState>({ status: 'idle' });
  const [indexData, setIndexData] = useState<CrosswalkIndexPayload | null>(null);
  const [loadedIds, setLoadedIds] = useState<Set<string>>(new Set());
  const lookupReqRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lookupReqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadCrosswalkIndex(), loadFrameworkManifest()])
      .then(([idx, manifest]) => {
        if (cancelled) return;
        setIndexData(idx);
        setLoadedIds(new Set(manifest.loadedIds));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const frameworkOptions = useMemo(() => {
    if (!indexData) {
      return Object.entries(FRAMEWORK_CONFIGS)
        .map(([id, cfg]) => ({ id, name: cfg.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    const crosswalkIds = new Set<string>();
    for (const [a, b] of indexData.pairs) {
      crosswalkIds.add(a);
      crosswalkIds.add(b);
    }
    for (const [fwId] of indexData.bridge) {
      crosswalkIds.add(fwId);
    }
    return Array.from(crosswalkIds)
      .filter((id) => id in FRAMEWORK_CONFIGS)
      .map((id) => ({ id, name: FRAMEWORK_CONFIGS[id].name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [indexData]);

  const runLookup = useCallback(
    async (cid: string, fwId: string) => {
      const trimmedId = cid.trim();
      const reqId = ++lookupReqRef.current;
      setLookup({ status: 'loading', controlId: trimmedId, frameworkId: fwId });
      try {
        const [idx, manifest] = await Promise.all([
          indexData ? Promise.resolve(indexData) : loadCrosswalkIndex(),
          loadedIds.size > 0 ? Promise.resolve(null) : loadFrameworkManifest(),
        ]);
        if (!mountedRef.current || lookupReqRef.current !== reqId) return;
        if (!indexData) setIndexData(idx);
        if (manifest) setLoadedIds(new Set(manifest.loadedIds));
        const results = getCrossFrameworkMappingsFromIndex({
          index: idx,
          controlId: trimmedId,
          frameworkId: fwId,
        });
        setLookup({ status: 'ready', controlId: trimmedId, frameworkId: fwId, mappings: results });
      } catch {
        if (!mountedRef.current || lookupReqRef.current !== reqId) return;
        setLookup({ status: 'error', message: 'Error loading crosswalk index' });
      }
    },
    [indexData, loadedIds.size],
  );

  const handleSearch = useCallback(() => {
    if (!controlId.trim()) {
      setLookup({ status: 'error', message: 'Please enter a control ID' });
      return;
    }
    void runLookup(controlId, frameworkId);
  }, [controlId, frameworkId, runLookup]);

  const handleSampleClick = useCallback(
    (sample: (typeof SAMPLE_CONTROLS)[0]) => {
      setControlId(sample.id);
      setFrameworkId(sample.framework);
      void runLookup(sample.id, sample.framework);
    },
    [runLookup],
  );

  const searchedFrameworkId = lookup.status === 'ready' ? lookup.frameworkId : frameworkId;
  const searchedControlId = lookup.status === 'ready' ? lookup.controlId : controlId;
  const sourceFrameworkName = FRAMEWORK_CONFIGS[searchedFrameworkId]?.name || searchedFrameworkId;

  return (
    <div className="space-y-6">
      <div className="bg-muted/30 rounded-lg p-4 space-y-4">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="flex-1">
            <label htmlFor="explorer-framework" className="block text-sm font-medium mb-1">
              Framework
            </label>
            <select
              id="explorer-framework"
              value={frameworkId}
              onChange={(e) => setFrameworkId(e.target.value)}
              className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              {frameworkOptions.map((fw) => (
                <option key={fw.id} value={fw.id}>
                  {fw.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label htmlFor="explorer-control" className="block text-sm font-medium mb-1">
              Control ID
            </label>
            <div className="flex gap-2">
              <input
                id="explorer-control"
                type="text"
                value={controlId}
                onChange={(e) => setControlId(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                placeholder="e.g., AC-1, GV.OC-01, AC.L1-3.1.1"
                className="flex-1 px-3 py-2 bg-background border border-border rounded-md text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <button
                type="button"
                onClick={handleSearch}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                Explore
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Try:</span>
          {SAMPLE_CONTROLS.map((sample) => (
            <button
              key={`${sample.framework}-${sample.id}`}
              type="button"
              onClick={() => handleSampleClick(sample)}
              className="px-2 py-1 text-xs font-mono bg-background border border-border rounded hover:border-primary transition-colors"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      {lookup.status === 'error' && (
        <div className="text-center text-destructive text-sm">{lookup.message}</div>
      )}

      {lookup.status === 'loading' && (
        <div className="text-center text-muted-foreground py-8 text-sm font-mono">
          Looking up mappings for {lookup.controlId}...
        </div>
      )}

      {lookup.status === 'ready' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card/40 px-4 py-3 flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="font-mono font-semibold text-base">{searchedControlId}</span>
              <span className="text-xs text-muted-foreground">{sourceFrameworkName}</span>
            </div>
            <span className="text-xs font-mono text-muted-foreground tabular-nums">
              {lookup.mappings.length} mapped {lookup.mappings.length === 1 ? 'framework' : 'frameworks'}
            </span>
          </div>

          {lookup.mappings.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {lookup.mappings.map((mapping) => {
                const targetLoaded = loadedIds.has(mapping.frameworkId);
                return (
                  <div
                    key={mapping.frameworkId}
                    className="p-4 rounded-lg border border-border/70 bg-card/40"
                  >
                    <div className="font-medium text-sm mb-2">{mapping.frameworkName}</div>
                    <div className="flex flex-wrap gap-1">
                      {mapping.controlIds.slice(0, 10).map((cid) => (
                        <a
                          key={cid}
                          href={
                            targetLoaded
                              ? `/frameworks/${mapping.frameworkId}/${slugify(cid)}`
                              : `/frameworks/${mapping.frameworkId}`
                          }
                          className="px-2 py-0.5 text-xs font-mono bg-muted rounded hover:bg-muted/80 transition-colors"
                          title={
                            targetLoaded
                              ? undefined
                              : `${mapping.frameworkName} — view official source or load local overlay`
                          }
                        >
                          {cid}
                        </a>
                      ))}
                      {mapping.controlIds.length > 10 && (
                        <span className="px-2 py-0.5 text-xs text-muted-foreground">
                          +{mapping.controlIds.length - 10} more
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center text-muted-foreground py-8">
              No cross-framework mappings found for this control.
            </div>
          )}

          {lookup.mappings.length > 0 && (
            <div className="text-center">
              <a
                href={`/frameworks/${searchedFrameworkId}/${slugify(searchedControlId)}`}
                className="text-sm text-primary hover:underline"
              >
                View full control details →
              </a>
            </div>
          )}
        </div>
      )}

      {lookup.status === 'idle' && (
        <div className="text-center text-muted-foreground py-8">
          <p>Select a framework and enter a control ID to explore its cross-framework mappings.</p>
          <p className="text-sm mt-2">
            Or click one of the sample controls above to get started.
          </p>
        </div>
      )}
    </div>
  );
}
