import { useEffect, useRef, useState, useCallback } from 'react';
import type { GraphData, GraphNode } from '../../lib/control-graph';

interface EnhancementGraphProps {
  data: GraphData;
  currentControlId: string;
}

const NODE_COLORS = {
  base: '#a855f7', // Purple for base control
  enhancement: '#3b82f6', // Blue for enhancements
  current: '#22c55e', // Green for current control
};

export function EnhancementGraph({ data, currentControlId }: EnhancementGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<any>(null);
  const [ForceGraph, setForceGraph] = useState<any>(null);
  const [dimensions, setDimensions] = useState({ width: 400, height: 300 });
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);

  // Load force graph library dynamically (client-side only)
  useEffect(() => {
    import('react-force-graph-2d').then((mod) => {
      setForceGraph(() => mod.default);
    });
  }, []);

  // Handle resize
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setDimensions({
          width: Math.min(rect.width || 400, 600),
          height: 300,
        });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // Configure d3 forces after graph initializes
  useEffect(() => {
    if (!graphRef.current || !data) return;

    const timer = setTimeout(() => {
      const fg = graphRef.current;
      if (!fg) return;

      // Radial layout for hub-and-spoke visualization
      fg.d3Force('charge')?.strength(-200);
      fg.d3Force('link')?.distance(80);
      fg.d3Force('center')?.strength(0.1);

      fg.d3ReheatSimulation();
    }, 100);

    return () => clearTimeout(timer);
  }, [data, ForceGraph]);

  const getNodeColor = useCallback(
    (node: GraphNode) => {
      if (node.id === currentControlId) return NODE_COLORS.current;
      if (node.isBase) return NODE_COLORS.base;
      return NODE_COLORS.enhancement;
    },
    [currentControlId]
  );

  const getNodeSize = useCallback(
    (node: GraphNode) => {
      if (node.isBase) return 20;
      if (node.id === currentControlId) return 16;
      return 12;
    },
    [currentControlId]
  );

  const handleNodeClick = useCallback((node: GraphNode) => {
    // Navigate to control page
    window.location.href = node.url;
  }, []);

  if (!ForceGraph || !data || data.nodes.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className="bg-muted/20 border border-border rounded-lg overflow-hidden relative"
      >
        <ForceGraph
          ref={graphRef}
          graphData={data}
          width={dimensions.width}
          height={dimensions.height}
          nodeLabel=""
          nodeColor={getNodeColor}
          nodeVal={getNodeSize}
          nodeCanvasObject={(node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
            const nodeSize = getNodeSize(node);
            const color = getNodeColor(node);
            const isCurrent = node.id === currentControlId;
            const isHovered = hoveredNode?.id === node.id;

            // Draw node circle
            ctx.beginPath();
            ctx.arc(node.x, node.y, nodeSize, 0, 2 * Math.PI);
            ctx.fillStyle = color;
            ctx.fill();

            // Draw border for current or hovered node
            if (isCurrent || isHovered) {
              ctx.strokeStyle = '#fff';
              ctx.lineWidth = 2 / globalScale;
              ctx.stroke();
            }

            // Draw label
            const fontSize = Math.max(10, 12 / globalScale);
            ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            const label = node.name;
            const textMetrics = ctx.measureText(label);
            const textWidth = textMetrics.width;
            const textHeight = fontSize;
            const padding = 2 / globalScale;

            // Text background
            ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.beginPath();
            ctx.roundRect(
              node.x - textWidth / 2 - padding,
              node.y + nodeSize + 4 / globalScale - textHeight / 2 - padding / 2,
              textWidth + padding * 2,
              textHeight + padding,
              2 / globalScale
            );
            ctx.fill();

            // Text
            ctx.fillStyle = '#fff';
            ctx.fillText(label, node.x, node.y + nodeSize + 4 / globalScale);
          }}
          linkColor={() => '#666'}
          linkWidth={1.5}
          onNodeClick={handleNodeClick}
          onNodeHover={(node: GraphNode | null) => setHoveredNode(node)}
          cooldownTicks={100}
          d3AlphaDecay={0.02}
          d3VelocityDecay={0.3}
          enableZoomInteraction={false}
          enablePanInteraction={false}
          onEngineStop={() => graphRef.current?.zoomToFit(200, 40)}
        />

        {/* Node hover tooltip */}
        {hoveredNode && (
          <div className="absolute bottom-2 left-2 right-2 bg-popover border border-border rounded px-2 py-1.5 text-xs pointer-events-none">
            <div className="font-mono font-semibold">{hoveredNode.name}</div>
            <div className="text-muted-foreground truncate">{hoveredNode.title}</div>
            <div className="text-primary mt-0.5">Click to view →</div>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.base }} />
          <span>Base</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.enhancement }} />
          <span>Enhancement</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.current }} />
          <span>Current</span>
        </div>
      </div>
    </div>
  );
}
