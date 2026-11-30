import { useEffect, useRef } from 'react';

interface UseEdgeSwipeOptions {
  onSwipe: () => void;
  edgeWidth?: number;
  threshold?: number;
  breakpoint?: number;
}

export function useEdgeSwipe({
  onSwipe,
  edgeWidth = 20,
  threshold = 50,
  breakpoint = 1024,
}: UseEdgeSwipeOptions) {
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  useEffect(() => {
    type GestureState =
      | { phase: 'idle' }
      | { phase: 'tracking'; touchId: number; startX: number; startY: number };

    let gesture: GestureState = { phase: 'idle' };

    const handleTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= breakpoint) return;
      if (e.touches.length !== 1 || gesture.phase !== 'idle') {
        gesture = { phase: 'idle' };
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      if (touch.clientX <= edgeWidth) {
        gesture = {
          phase: 'tracking',
          touchId: touch.identifier,
          startX: touch.clientX,
          startY: touch.clientY,
        };
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (gesture.phase !== 'tracking') return;
      const activeId = gesture.touchId;
      let matchedTouch: Touch | undefined;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeId) {
          matchedTouch = e.changedTouches[i];
          break;
        }
      }
      if (!matchedTouch) return;
      const dx = matchedTouch.clientX - gesture.startX;
      const dy = Math.abs(matchedTouch.clientY - gesture.startY);
      gesture = { phase: 'idle' };
      if (dx > threshold && dx > dy) {
        onSwipeRef.current();
      }
    };

    const handleTouchCancel = (e: TouchEvent) => {
      if (gesture.phase !== 'tracking') return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === gesture.touchId) {
          gesture = { phase: 'idle' };
          return;
        }
      }
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchend', handleTouchEnd, { passive: true });
    document.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      gesture = { phase: 'idle' };
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [edgeWidth, threshold, breakpoint]);
}
