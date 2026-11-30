import { afterEach, describe, expect, it, vi } from 'vitest';
import { chapterProgress } from '../renderer';
import { getSkyMode, isSkyMode, resolveSkyMode, setSkyMode } from '../sky-mode';

describe('chapter progress', () => {
  it('centres each shot on its content even when the chapters have different heights', () => {
    expect([0, 200, 400, 800, 1200].map(y => chapterProgress(y, 400, 1200)))
      .toEqual([0, .25, .5, .75, 1]);
  });

  it('clamps overscroll and handles stops that coincide with the viewport edges', () => {
    expect(chapterProgress(-20, 350, 900)).toBe(0);
    expect(chapterProgress(1000, 350, 900)).toBe(1);
    expect(chapterProgress(0, 0, 0)).toBe(0);
    expect(chapterProgress(50, 0, 100)).toBe(.75);
    expect(chapterProgress(100, 100, 100)).toBe(1);
  });
});

describe('sky mode', () => {
  it('recognises only the three modes', () => {
    expect(isSkyMode('drift')).toBe(true);
    expect(isSkyMode('still')).toBe(true);
    expect(isSkyMode('off')).toBe(true);
    expect(isSkyMode('on')).toBe(false);
    expect(isSkyMode(null)).toBe(false);
  });

  it('lets an explicit choice win over the motion preference', () => {
    expect(resolveSkyMode('drift', true)).toBe('drift');
    expect(resolveSkyMode('off', false)).toBe('off');
    expect(resolveSkyMode('still', false)).toBe('still');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to drift, or still when reduced motion is requested', () => {
    expect(resolveSkyMode(null, false)).toBe('drift');
    expect(resolveSkyMode(undefined, true)).toBe('still');
    expect(resolveSkyMode('garbage', true)).toBe('still');
  });

  it('falls back to in-memory sky mode when localStorage throws', () => {
    const dispatched: Event[] = [];
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('SecurityError');
        },
      },
      matchMedia: () => ({ matches: false }),
      dispatchEvent: (event: Event) => {
        dispatched.push(event);
        return true;
      },
    });

    setSkyMode('off');
    expect(getSkyMode()).toBe('off');
    expect(dispatched).toHaveLength(1);

    setSkyMode('still');
    expect(getSkyMode()).toBe('still');
  });
});
