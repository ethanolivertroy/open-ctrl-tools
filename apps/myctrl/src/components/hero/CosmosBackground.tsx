import * as React from 'react';
import { Pause, Play } from 'lucide-react';
import { createCosmos, type CosmosHandle } from '@/lib/cosmos/renderer';
import { getSkyMode, setSkyMode } from '@/lib/cosmos/sky-mode';
import { useSkyMode } from './useSkyMode';

/**
 * Full-viewport deep-space backdrop for the homepage: a planet of dust beside
 * the hero that scatters, spirals and settles as the page scrolls.
 *
 * The canvas sits behind the page. Its playback control belongs to the hero.
 */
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

    const start = () => {
      const initialMode = getSkyMode();
      if (!active || initialMode === 'off') return;
      setPhase('mounting');
      let handle: CosmosHandle | null = null;
      try {
        handle = createCosmos(canvas, {
          anchor: document.querySelector('[data-cosmos-anchor]'),
          copy: document.querySelector('[data-cosmos-copy]'),
          mode: initialMode,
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
      handleRef.current?.destroy();
      handleRef.current = null;
      start();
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
      <div className="cosmos-fallback pointer-events-none fixed inset-0 -z-10" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed left-0 top-0 -z-10 block h-screen w-full motion-safe:transition-opacity motion-safe:duration-250 motion-safe:ease-out"
        // The large viewport height keeps the canvas a constant size while
        // mobile browser chrome slides in and out.
        style={{ height: '100lvh', opacity: phase === 'visible' ? 1 : 0 }}
        data-cosmos={mode}
        aria-hidden="true"
      />
      {enabled && phase === 'visible' && (
        <button
          type="button"
          className="hero-action absolute right-0 top-0 grid place-items-center rounded-full border border-border/50 bg-card/80 text-muted-foreground hover:bg-card md:bottom-0 md:top-auto"
          aria-label={playbackLabel}
          title={playbackLabel}
          onClick={() => setSkyMode(mode === 'drift' ? 'still' : 'drift')}
        >
          {mode === 'drift'
            ? <Pause className="size-4" aria-hidden="true" />
            : <Play className="size-4" aria-hidden="true" />}
        </button>
      )}
    </>
  );
}
