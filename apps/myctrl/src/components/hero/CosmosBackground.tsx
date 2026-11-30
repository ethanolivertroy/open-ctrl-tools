import * as React from 'react';
import { Pause, Play } from 'lucide-react';
import { createCosmos, type CosmosHandle } from '@/lib/cosmos/renderer';
import { getSkyMode, setSkyMode } from '@/lib/cosmos/sky-mode';
import { useSkyMode } from './useSkyMode';

type CosmosPhase = 'mounting' | 'visible' | 'fallback';

export function CosmosBackground() {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const handleRef = React.useRef<CosmosHandle | null>(null);
  const mode = useSkyMode();
  const enabled = mode === 'drift' || mode === 'still';
  const [phase, setPhase] = React.useState<CosmosPhase>('mounting');

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!enabled) {
      setPhase('mounting');
      return;
    }
    if (!canvas) return;

    let active = true;

    const start = (initialProgress = 0) => {
      const initialMode = getSkyMode();
      if (!active || initialMode === 'off') return;
      const compare = document.getElementById('compare-frameworks');
      const assess = document.getElementById('assess-readiness');
      if (!compare || !assess) return;
      setPhase('mounting');
      let handle: CosmosHandle | null = null;
      try {
        handle = createCosmos(canvas, {
          compare,
          assess,
          mode: initialMode,
          initialProgress,
          onFirstFrame: () => {
            if (active) setPhase('visible');
          },
        });
      } catch (error) {
        // A decorative backdrop must never take the page down with it.
        console.warn('cosmos: falling back to a static backdrop', error);
      }
      handleRef.current = handle;
      if (!handle && active) setPhase('fallback');
    };

    // A lost context (GPU reset, tab eviction) comes back empty: rebuild.
    const onRestored = () => {
      if (!active) return;
      const progress = handleRef.current?.progress;
      handleRef.current?.destroy();
      handleRef.current = null;
      start(progress);
    };

    start();
    const onLost = () => setPhase('fallback');
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      active = false;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      handleRef.current?.destroy();
      handleRef.current = null;
    };
  }, [enabled]);

  React.useEffect(() => {
    if (mode === 'drift' || mode === 'still') handleRef.current?.setMode(mode);
  }, [mode]);

  if (mode === 'off') return null;
  const playbackLabel = mode === 'drift' ? 'Pause background animation' : 'Play background animation';

  return (
    <>
      <div className="cosmos-fallback pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="weave-art">
          {phase !== 'visible' && <img src="/img/home-weave.webp" width="600" height="600" alt="" />}
          <canvas ref={canvasRef} data-cosmos={mode} style={{ opacity: phase === 'visible' ? 1 : 0 }} />
        </div>
      </div>
      {enabled && phase === 'visible' && (
        <div className="cosmos-playback pointer-events-none sticky z-10 h-0">
          <button
            type="button"
            className="hero-action pointer-events-auto absolute right-0 top-0 grid place-items-center rounded-full border border-border/60 bg-card text-muted-foreground hover:bg-card"
            aria-label={playbackLabel}
            title={playbackLabel}
            onClick={() => setSkyMode(mode === 'drift' ? 'still' : 'drift')}
          >
            {mode === 'drift'
              ? <Pause className="size-4" aria-hidden="true" />
              : <Play className="size-4" aria-hidden="true" />}
          </button>
        </div>
      )}
    </>
  );
}
