declare global {
  interface Window {
    __myctrlCommandSearchBootstrap?: boolean;
  }
}

type BootstrapState =
  | { phase: 'idle' }
  | { phase: 'loading'; openOnMount: boolean; promise: Promise<typeof import('./command-search-mount') | null> }
  | { phase: 'mounted' };

let state: BootstrapState = { phase: 'idle' };

function getContextFrameworkId(): string | undefined {
  const root = document.getElementById('myctrl-command-search-root');
  return root?.dataset.frameworkId || undefined;
}

function loadAndMount(openOnMount: boolean) {
  if (state.phase === 'mounted') return Promise.resolve(null);
  if (state.phase === 'loading') {
    if (openOnMount) {
      state = { ...state, openOnMount: true };
    }
    return state.promise;
  }

  const promise = import('./command-search-mount')
    .then((mod) => {
      const shouldOpen = state.phase === 'loading' ? state.openOnMount : openOnMount;
      mod.mountCommandSearch({
        contextFrameworkId: getContextFrameworkId(),
        open: shouldOpen,
      });
      state = { phase: 'mounted' };
      return mod;
    })
    .catch((error) => {
      state = { phase: 'idle' };
      console.error('CommandSearch failed to load:', error);
      return null;
    });

  state = { phase: 'loading', openOnMount, promise };
  return promise;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.tagName === 'RICH-INPUT'
  );
}

export function registerCommandSearchBootstrap() {
  if (window.__myctrlCommandSearchBootstrap) return;
  window.__myctrlCommandSearchBootstrap = true;

  const handleTrigger = () => {
    if (state.phase === 'mounted') return;
    void loadAndMount(true);
  };

  // Server-rendered buttons can open the palette as soon as this bootstrap is ready.
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-command-search-trigger]')) {
      document.dispatchEvent(new CustomEvent('open-search'));
    }
  });
  document.addEventListener('open-search', handleTrigger);
  window.addEventListener('open-command-search', handleTrigger);

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (state.phase === 'mounted') return;
    if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleTrigger();
      return;
    }
    if (e.key === '/' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditableTarget(e.target)) {
      e.preventDefault();
      handleTrigger();
    }
  });
}
