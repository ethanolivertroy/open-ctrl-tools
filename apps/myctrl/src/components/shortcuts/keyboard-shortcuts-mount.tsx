import { createRoot, type Root } from 'react-dom/client';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';

let root: Root | null = null;

export function renderKeyboardShortcutsModal(
  open: boolean,
  onOpenChange: (nextOpen: boolean) => void,
) {
  const container = document.getElementById('myctrl-keyboard-shortcuts-root');
  if (!container) return;
  if (!root) {
    root = createRoot(container);
  }
  root.render(<KeyboardShortcutsModal open={open} onOpenChange={onOpenChange} />);
}
