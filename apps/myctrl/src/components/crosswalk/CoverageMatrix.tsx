import { useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_COLORS,
  loadCrosswalkStats,
  type CrosswalkStats,
} from '@/lib/client-framework-data';

import { mappingPairUrl } from '@/lib/compliance-explorer/mapping-links';

interface CellData {
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  count: number;
}

type StatsState =
  | { status: 'loading' }
  | { status: 'ready'; stats: CrosswalkStats }
  | { status: 'error'; message: string };

export function CoverageMatrix() {
  const [hoveredCell, setHoveredCell] = useState<CellData | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [statsState, setStatsState] = useState<StatsState>({ status: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatsState({ status: 'loading' });
    loadCrosswalkStats()
      .then((data) => {
        if (!cancelled) setStatsState({ status: 'ready', stats: data });
      })
      .catch((err) => {
        if (!cancelled) {
          setStatsState({
            status: 'error',
            message: err instanceof Error ? err.message : 'Unable to load crosswalk matrix',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const stats = statsState.status === 'ready' ? statsState.stats : null;

  const { nodes, matrix, maxCount } = useMemo(() => {
    if (!stats) return { nodes: [], matrix: {}, maxCount: 0 };

    // Sort nodes by category then name
    const sortedNodes = [...stats.nodes].sort((a, b) => {
      if (a.category !== b.category) {
        const order = ['meta', 'federal', 'enterprise', 'ai', 'privacy', 'international'];
        return order.indexOf(a.category) - order.indexOf(b.category);
      }
      return a.name.localeCompare(b.name);
    });

    // Find max count for color scaling
    let max = 0;
    for (const row of Object.values(stats.matrix)) {
      for (const count of Object.values(row)) {
        if (count > max) max = count;
      }
    }

    return { nodes: sortedNodes, matrix: stats.matrix, maxCount: max };
  }, [stats]);

  if (statsState.status === 'error') {
    return (
      <div className="py-8 text-center space-y-2">
        <div className="text-sm text-destructive">{statsState.message}</div>
        <button
          type="button"
          onClick={() => setReloadToken((n) => n + 1)}
          className="px-3 py-1.5 text-xs rounded border border-border hover:bg-muted text-foreground"
        >
          Retry
        </button>
      </div>
    );
  }

  if (statsState.status === 'loading') {
    return (
      <div className="min-h-[24rem] py-12 text-center text-sm text-muted-foreground font-mono">
        Loading coverage matrix…
      </div>
    );
  }

  const getIntensity = (count: number): number => {
    if (count === 0) return 0;
    // Use log scale for better visual distribution
    return Math.log(count + 1) / Math.log(maxCount + 1);
  };

  const getCellColor = (count: number): string => {
    if (count === 0) return 'transparent';
    const intensity = getIntensity(count);
    return `color-mix(in srgb, var(--color-primary) ${Math.round(14 + intensity * 86)}%, var(--color-muted))`;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!hoveredCell) return;
    setMousePos({ x: e.clientX, y: e.clientY });
  };

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="flex items-center justify-center gap-4">
        <span className="text-sm text-muted-foreground">Fewer mappings</span>
        <div className="flex">
          {[0, 0.2, 0.4, 0.6, 0.8, 1].map((intensity) => (
            <div
              key={intensity}
              className="w-6 h-4"
              style={{
                backgroundColor:
                  intensity === 0
                    ? 'var(--color-muted)'
                    : `color-mix(in srgb, var(--color-primary) ${Math.round(14 + intensity * 86)}%, var(--color-muted))`,
              }}
            />
          ))}
        </div>
        <span className="text-sm text-muted-foreground">More mappings</span>
      </div>
      <p className="text-xs text-muted-foreground text-center">Select a populated cell to see its control mappings.</p>

      {/* Matrix */}
      <div className="overflow-x-auto">
        <div
          className="inline-block min-w-full"
          onMouseMove={handleMouseMove}
        >
          <table className="border-collapse">
            <thead>
              <tr>
                <th className="p-1 w-24"></th>
                {nodes.map((node) => (
                  <th
                    key={node.id}
                    className="p-1 text-xs font-medium text-muted-foreground"
                    style={{ writingMode: 'vertical-rl', textOrientation: 'mixed', height: '100px' }}
                  >
                    <span
                      className="inline-block px-1 rounded"
                      style={{ borderLeft: `3px solid ${CATEGORY_COLORS[node.category]}` }}
                    >
                      {node.shortName}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {nodes.map((rowNode) => (
                <tr key={rowNode.id}>
                  <td className="p-1 text-xs font-medium text-muted-foreground text-right pr-2">
                    <span
                      className="inline-block px-1 rounded"
                      style={{ borderLeft: `3px solid ${CATEGORY_COLORS[rowNode.category]}` }}
                    >
                      {rowNode.shortName}
                    </span>
                  </td>
                  {nodes.map((colNode) => {
                    const count = matrix[rowNode.id]?.[colNode.id] || 0;
                    const isSame = rowNode.id === colNode.id;

                    return (
                      <td
                        key={colNode.id}
                        className="p-0"
                        onMouseEnter={(e) => {
                          setMousePos({ x: e.clientX, y: e.clientY });
                          setHoveredCell({
                            source: rowNode.id,
                            target: colNode.id,
                            sourceName: rowNode.name,
                            targetName: colNode.name,
                            count: isSame ? -1 : count,
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                      >
                        {!isSame && count > 0 ? (
                          <a
                            href={mappingPairUrl(rowNode.id, colNode.id)}
                            aria-label={`${rowNode.name} to ${colNode.name}, ${count} mappings`}
                            className="block h-8 w-8 hover:ring-2 focus-visible:ring-2 ring-inset ring-primary"
                            style={{ backgroundColor: getCellColor(count) }}
                          />
                        ) : (
                          <div className="h-8 w-8" style={{ backgroundColor: isSame ? getCellColor(maxCount) : undefined, opacity: 0.85 }} />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tooltip */}
      {hoveredCell && (
        <div
          className="fixed z-50 bg-popover border border-border rounded-lg p-3 shadow-lg pointer-events-none"
          style={{
            left: mousePos.x + 10,
            top: mousePos.y + 10,
          }}
        >
          <div className="font-medium text-sm">
            {hoveredCell.source === hoveredCell.target
              ? hoveredCell.sourceName
              : <>{hoveredCell.sourceName} ↔ {hoveredCell.targetName}</>}
          </div>
          <div className="text-muted-foreground text-sm">
            {hoveredCell.source === hoveredCell.target
              ? 'Same framework'
              : hoveredCell.count > 0
                ? <>{hoveredCell.count.toLocaleString()} mappings</>
                : 'No direct crosswalk'}
          </div>
        </div>
      )}

      {/* Summary */}
      <p className="text-center text-sm text-muted-foreground">
        Showing crosswalk density between {nodes.length} frameworks.
      </p>
    </div>
  );
}
