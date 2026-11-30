import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Explicit timer-safe transient feedback state machine (`null | T`).
 * Automatically cancels any previous timer on re-trigger, clear, or unmount.
 */
export function useTransientFeedback<T = boolean>(defaultDurationMs = 1800) {
  const [value, setValue] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setValue(null);
  }, []);

  const trigger = useCallback((nextValue: T, durationMs = defaultDurationMs) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setValue(nextValue);
    if (durationMs > 0) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setValue(null);
      }, durationMs);
    }
  }, [defaultDurationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return { value, trigger, clear };
}
