declare global {
  interface Window {
    __myctrlCommandSearchBootstrap?: boolean;
  }
}

let mounted = false;
let mountPromise: Promise<typeof import('./command-search-mount')> | null = null;

function getContextFrameworkId(): string | undefined {
  const root = document.getElementById('myctrl-command-search-root');
  return root?.dataset.frameworkId || undefined;
}

function loadAndMount(openOnMount: boolean) {
  if (!mountPromise) {
    mountPromise = import('./command-search-mount')
      .then((mod) => {
        mounted = true;
        mod.mountCommandSearch({
          contextFrameworkId: getContextFrameworkId(),
          open: openOnMount,
        });
        return mod;
      })
      .catch((error) => {
        mountPromise = null;
        console.error('CommandSearch failed to load:', error);
        throw error;
      });
  }
  return mountPromise;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function registerCommandSearchBootstrap() {
  if (window.__myctrlCommandSearchBootstrap) return;
  window.__myctrlCommandSearchBootstrap = true;

  const handleTrigger = () => {
    if (mounted) return;
    void loadAndMount(true);
  };

  document.addEventListener('open-search', handleTrigger);
  window.addEventListener('open-command-search', handleTrigger);

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (mounted) return;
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
