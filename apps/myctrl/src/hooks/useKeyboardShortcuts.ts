import { useState, useEffect, useRef, useCallback } from 'react';
import { requestOpenAIChat, requestToggleAIChat } from '@/lib/ai-chat-events';
import { isInputElement, NAVIGATION_ROUTES } from '@/lib/keyboard-shortcuts';

const CHORD_TIMEOUT_MS = 500;
const MODIFIER_KEYS = new Set(['shift', 'control', 'alt', 'meta', 'capslock', 'dead']);

type ShortcutModalState =
  | { phase: 'idle' }
  | { phase: 'chord'; prefix: 'g' }
  | { phase: 'help' };

interface UseKeyboardShortcutsOptions {
  /** Current page scope for context-aware shortcuts */
  scope?: 'global' | 'framework' | 'control';
  /** Framework ID for F key (favorite toggle) */
  frameworkId?: string;
}

interface UseKeyboardShortcutsReturn {
  /** Currently pending chord prefix (e.g., "g") */
  pendingChord: string | null;
  /** Whether the help modal is open */
  helpOpen: boolean;
  /** Set help modal state */
  setHelpOpen: (open: boolean) => void;
  /** Currently focused item index for J/K navigation */
  focusedIndex: number;
  /** Set focused index */
  setFocusedIndex: (index: number) => void;
}

export function useKeyboardShortcuts(
  options: UseKeyboardShortcutsOptions = {}
): UseKeyboardShortcutsReturn {
  const { scope = 'global', frameworkId } = options;

  const [state, setState] = useState<ShortcutModalState>({ phase: 'idle' });
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const stateRef = useRef<ShortcutModalState>(state);
  const chordTimeoutRef = useRef<number | null>(null);

  const clearChordTimer = useCallback(() => {
    if (chordTimeoutRef.current !== null) {
      window.clearTimeout(chordTimeoutRef.current);
      chordTimeoutRef.current = null;
    }
  }, []);

  const transitionState = useCallback(
    (next: ShortcutModalState) => {
      if (next.phase !== 'chord') {
        clearChordTimer();
      }
      stateRef.current = next;
      setState(next);
    },
    [clearChordTimer]
  );

  const setHelpOpen = useCallback(
    (open: boolean) => {
      transitionState(open ? { phase: 'help' } : { phase: 'idle' });
    },
    [transitionState]
  );

  const startChord = useCallback(
    (prefix: 'g') => {
      clearChordTimer();
      const next: ShortcutModalState = { phase: 'chord', prefix };
      stateRef.current = next;
      setState(next);
      chordTimeoutRef.current = window.setTimeout(() => {
        chordTimeoutRef.current = null;
        if (stateRef.current.phase === 'chord') {
          stateRef.current = { phase: 'idle' };
          setState({ phase: 'idle' });
        }
      }, CHORD_TIMEOUT_MS);
    },
    [clearChordTimer]
  );

  const handleChord = useCallback((key: string) => {
    const route = NAVIGATION_ROUTES[key];
    if (route) {
      window.location.href = route;
    }
  }, []);

  const handleSingleKey = useCallback(
    (key: string, e: KeyboardEvent) => {
      // F - Toggle favorite (on framework pages)
      if (key === 'f' && (scope === 'framework' || scope === 'control') && frameworkId) {
        e.preventDefault();
        // Dispatch custom event for FavoriteButton to handle
        document.dispatchEvent(
          new CustomEvent('toggle-favorite', { detail: { frameworkId } })
        );
        return;
      }

      // J - Next item
      if (key === 'j') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent('navigate-list', { detail: { direction: 'next' } }));
        return;
      }

      // K - Previous item
      if (key === 'k') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent('navigate-list', { detail: { direction: 'prev' } }));
        return;
      }
    },
    [scope, frameworkId]
  );

  useEffect(() => {
    return () => {
      clearChordTimer();
    };
  }, [clearChordTimer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if we're in an input element
      if (isInputElement(e.target)) return;

      const key = e.key.toLowerCase();
      const current = stateRef.current;

      // Handle Cmd+Shift+V / Ctrl+Shift+V for Voice Copilot
      if (key === 'v' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (current.phase === 'chord') transitionState({ phase: 'idle' });
        requestOpenAIChat({ tab: 'voice', voiceMode: 'copilot' });
        return;
      }

      // Handle Cmd+I / Ctrl+I to toggle docked AI pane
      if (key === 'i' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (current.phase === 'chord') transitionState({ phase: 'idle' });
        requestToggleAIChat();
        return;
      }

      // Handle Cmd+J / Ctrl+J for AI dialog
      if (key === 'j' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (current.phase === 'chord') transitionState({ phase: 'idle' });
        requestToggleAIChat();
        return;
      }

      // Handle ? for help (Shift + /)
      if (key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        transitionState({ phase: 'help' });
        return;
      }

      // Handle / to open search palette
      if (e.key === '/' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (current.phase === 'chord') transitionState({ phase: 'idle' });
        document.dispatchEvent(new CustomEvent('open-search'));
        return;
      }

      // Handle Escape to close help or cancel pending chord
      if (key === 'escape') {
        if (current.phase === 'help' || current.phase === 'chord') {
          e.preventDefault();
          transitionState({ phase: 'idle' });
        }
        return;
      }

      // Do not start/process chord or list navigation while help dialog is open
      if (current.phase === 'help') {
        return;
      }

      // Handle chord completion
      if (current.phase === 'chord' && current.prefix === 'g') {
        // Ignore bare modifier presses while waiting for the second key
        if (MODIFIER_KEYS.has(key)) return;
        transitionState({ phase: 'idle' });
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          handleChord(key);
        }
        return;
      }

      // Handle chord prefix (g)
      if (key === 'g' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        startChord('g');
        return;
      }

      // Handle single-key shortcuts
      handleSingleKey(key, e);
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleChord, handleSingleKey, startChord, transitionState]);

  return {
    pendingChord: state.phase === 'chord' ? state.prefix : null,
    helpOpen: state.phase === 'help',
    setHelpOpen,
    focusedIndex,
    setFocusedIndex,
  };
}
