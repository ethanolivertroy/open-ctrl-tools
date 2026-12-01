import { requestOpenAIChat, requestToggleAIChat } from '@/lib/ai-chat-events';
import { isInputElement, NAVIGATION_ROUTES } from '@/lib/keyboard-shortcuts';

const CHORD_TIMEOUT_MS = 500;
const MODIFIER_KEYS = new Set(['shift', 'control', 'alt', 'meta', 'capslock', 'dead']);

declare global {
  interface Window {
    __myctrlKeyboardShortcutsBootstrap?: boolean;
  }
}

type ShortcutPhase =
  | { phase: 'idle' }
  | { phase: 'chord'; prefix: 'g' }
  | { phase: 'help' };

export function registerKeyboardShortcutsBootstrap() {
  if (window.__myctrlKeyboardShortcutsBootstrap) return;
  window.__myctrlKeyboardShortcutsBootstrap = true;

  const rootEl = document.getElementById('myctrl-keyboard-shortcuts-root');
  const scope = (rootEl?.dataset.scope || 'global') as 'global' | 'framework' | 'control';
  const frameworkId = rootEl?.dataset.frameworkId || undefined;

  let state: ShortcutPhase = { phase: 'idle' };
  let chordTimer: number | null = null;
  let chordEl: HTMLDivElement | null = null;
  let modalModulePromise: Promise<typeof import('./keyboard-shortcuts-mount')> | null = null;

  function clearChordTimer() {
    if (chordTimer !== null) {
      window.clearTimeout(chordTimer);
      chordTimer = null;
    }
  }

  function setChordIndicator(prefix: string | null) {
    if (!prefix) {
      if (chordEl) {
        chordEl.remove();
        chordEl = null;
      }
      return;
    }
    if (!chordEl) {
      chordEl = document.createElement('div');
      chordEl.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 z-50';
      chordEl.setAttribute('role', 'status');
      chordEl.setAttribute('aria-live', 'polite');
      chordEl.innerHTML =
        '<div class="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-lg shadow-lg">' +
        `<kbd class="px-2 py-1 text-sm font-mono font-semibold bg-primary/10 text-primary rounded border border-primary/30">${prefix.toUpperCase()}</kbd>` +
        '<span class="text-sm text-muted-foreground">+</span>' +
        '<span class="text-sm text-muted-foreground motion-safe:animate-pulse">...</span>' +
        '</div>';
      document.body.appendChild(chordEl);
    }
  }

  function syncHelpModal(open: boolean) {
    if (!open && !modalModulePromise) return;
    if (!modalModulePromise) {
      modalModulePromise = import('./keyboard-shortcuts-mount');
    }
    void modalModulePromise
      .then((mod) => {
        mod.renderKeyboardShortcutsModal(open, (nextOpen) => {
          transitionState(nextOpen ? { phase: 'help' } : { phase: 'idle' });
        });
      })
      .catch((error) => {
        modalModulePromise = null;
        console.error('KeyboardShortcutsModal failed to load:', error);
      });
  }

  function transitionState(next: ShortcutPhase) {
    if (next.phase !== 'chord') {
      clearChordTimer();
      setChordIndicator(null);
    }
    const wasHelp = state.phase === 'help';
    state = next;
    if (next.phase === 'help') {
      syncHelpModal(true);
    } else if (wasHelp) {
      syncHelpModal(false);
    }
  }

  function startChord(prefix: 'g') {
    clearChordTimer();
    state = { phase: 'chord', prefix };
    setChordIndicator(prefix);
    chordTimer = window.setTimeout(() => {
      chordTimer = null;
      if (state.phase === 'chord') {
        transitionState({ phase: 'idle' });
      }
    }, CHORD_TIMEOUT_MS);
  }

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (isInputElement(e.target)) return;

    const key = e.key.toLowerCase();

    if (key === 'v' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (state.phase === 'chord') transitionState({ phase: 'idle' });
      requestOpenAIChat({ tab: 'voice' });
      return;
    }

    if (key === 'i' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (state.phase === 'chord') transitionState({ phase: 'idle' });
      requestToggleAIChat();
      return;
    }

    if (key === 'j' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (state.phase === 'chord') transitionState({ phase: 'idle' });
      requestToggleAIChat();
      return;
    }

    if (key === '?' || (e.shiftKey && e.key === '/')) {
      e.preventDefault();
      transitionState(state.phase === 'help' ? { phase: 'idle' } : { phase: 'help' });
      return;
    }

    if (e.key === '/' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (state.phase === 'chord') transitionState({ phase: 'idle' });
      document.dispatchEvent(new CustomEvent('open-search'));
      return;
    }

    if (key === 'escape') {
      if (state.phase === 'help' || state.phase === 'chord') {
        e.preventDefault();
        transitionState({ phase: 'idle' });
      }
      return;
    }

    if (state.phase === 'help') return;

    if (state.phase === 'chord' && state.prefix === 'g') {
      if (MODIFIER_KEYS.has(key)) return;
      transitionState({ phase: 'idle' });
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const route = NAVIGATION_ROUTES[key];
        if (route) window.location.href = route;
      }
      return;
    }

    if (key === 'g' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      startChord('g');
      return;
    }

    if (key === 'f' && (scope === 'framework' || scope === 'control') && frameworkId) {
      e.preventDefault();
      document.dispatchEvent(new CustomEvent('toggle-favorite', { detail: { frameworkId } }));
      return;
    }

    if (key === 'j') {
      e.preventDefault();
      document.dispatchEvent(new CustomEvent('navigate-list', { detail: { direction: 'next' } }));
      return;
    }

    if (key === 'k') {
      e.preventDefault();
      document.dispatchEvent(new CustomEvent('navigate-list', { detail: { direction: 'prev' } }));
    }
  });
}
