import { createRoot, type Root } from 'react-dom/client';
import { CommandSearch } from './CommandSearch';

interface MountOptions {
  contextFrameworkId?: string;
  open?: boolean;
}

let root: Root | null = null;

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
  if (!root) {
    root = createRoot(container);
  }
  root.render(
    <CommandSearch contextFrameworkId={contextFrameworkId} defaultOpen={open} />,
  );
}
