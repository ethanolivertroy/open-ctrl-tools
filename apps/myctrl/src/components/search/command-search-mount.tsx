import { createRoot, type Root } from 'react-dom/client';
import { CommandSearch } from './CommandSearch';

interface MountOptions {
  contextFrameworkId?: string;
  open?: boolean;
}

let mounted: { root: Root; container: HTMLElement } | null = null;

function getOrCreateContainer(): HTMLElement {
  let container = document.getElementById('myctrl-command-search-root');
  if (!container) {
    container = document.createElement('div');
    container.id = 'myctrl-command-search-root';
    document.body.appendChild(container);
  }
  return container;
}

export function mountCommandSearch({ contextFrameworkId, open = false }: MountOptions = {}) {
  const container = getOrCreateContainer();
  const alreadyMounted = Boolean(
    mounted && mounted.container === container && mounted.container.isConnected,
  );

  if (!alreadyMounted) {
    if (mounted) {
      try {
        mounted.root.unmount();
      } catch {
        // Ignore stale unmount errors
      }
    }
    mounted = { root: createRoot(container), container };
  }

  mounted!.root.render(
    <CommandSearch contextFrameworkId={contextFrameworkId} defaultOpen={open} />,
  );

  if (alreadyMounted && open) {
    document.dispatchEvent(new CustomEvent('open-search'));
  }
}
