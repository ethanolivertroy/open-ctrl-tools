/**
 * Keyboard shortcuts registry and utilities
 * Linear/Superhuman-style keyboard navigation
 */
import { FRAMEWORK_COMPARISON_URL } from './compliance-explorer/framework-comparison';

export interface ShortcutDefinition {
  id: string;
  keys: string;              // "g h" for chord, "Cmd+k" for combo
  description: string;
  category: 'navigation' | 'actions' | 'list' | 'help';
  scope?: 'global' | 'framework' | 'control';
}

export const SHORTCUTS: ShortcutDefinition[] = [
  // Navigation (G + key chords)
  { id: 'go-home', keys: 'g h', description: 'Go to Home', category: 'navigation', scope: 'global' },
  { id: 'go-frameworks', keys: 'g f', description: 'Go to All Frameworks', category: 'navigation', scope: 'global' },
  { id: 'go-compare', keys: 'g c', description: 'Compare frameworks in Explore', category: 'navigation', scope: 'global' },
  { id: 'go-crosswalk', keys: 'g x', description: 'Browse mappings in Explore', category: 'navigation', scope: 'global' },
  { id: 'go-assess', keys: 'g a', description: 'Go to Gap Analysis Demo', category: 'navigation', scope: 'global' },
  { id: 'go-preferences', keys: 'g s', description: 'Go to Preferences', category: 'navigation', scope: 'global' },
  { id: 'go-playbooks', keys: 'g p', description: 'Go to Playbooks', category: 'navigation', scope: 'global' },

  // Actions
  { id: 'toggle-favorite', keys: 'f', description: 'Toggle favorite', category: 'actions', scope: 'framework' },
  { id: 'open-search', keys: '/', description: 'Open command palette', category: 'actions', scope: 'global' },
  { id: 'open-search-cmd', keys: 'Cmd+k', description: 'Toggle command palette', category: 'actions', scope: 'global' },
  { id: 'toggle-ai', keys: 'Cmd+i', description: 'Toggle Ask AI pane', category: 'actions', scope: 'global' },
  { id: 'open-ai', keys: 'Cmd+j', description: 'Toggle Ask AI pane (alt)', category: 'actions', scope: 'global' },
  { id: 'open-voice', keys: 'Cmd+Shift+v', description: 'Open Voice', category: 'actions', scope: 'global' },

  // List Navigation
  { id: 'next-item', keys: 'j', description: 'Next item in list', category: 'list', scope: 'global' },
  { id: 'prev-item', keys: 'k', description: 'Previous item in list', category: 'list', scope: 'global' },
  { id: 'select-item', keys: 'Enter', description: 'Open focused item', category: 'list', scope: 'global' },

  // Help
  { id: 'show-help', keys: '?', description: 'Show keyboard shortcuts', category: 'help', scope: 'global' },
  { id: 'close-modal', keys: 'Escape', description: 'Close modal/sheet', category: 'help', scope: 'global' },
];

/**
 * Check if the target element is an input that should capture keyboard events
 */
export function isInputElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  return (
    ['INPUT', 'TEXTAREA', 'SELECT', 'RICH-INPUT'].includes(target.tagName) ||
    target.isContentEditable
  );
}

/**
 * Get shortcuts grouped by category
 */
export function getShortcutsByCategory(): Map<string, ShortcutDefinition[]> {
  const grouped = new Map<string, ShortcutDefinition[]>();

  for (const shortcut of SHORTCUTS) {
    const existing = grouped.get(shortcut.category) || [];
    grouped.set(shortcut.category, [...existing, shortcut]);
  }

  return grouped;
}

/**
 * Format keys for display (e.g., "g h" -> ["G", "H"])
 */
export function formatKeysForDisplay(keys: string): string[] {
  return keys.split(' ').map(k => {
    if (k.includes('+')) {
      return k.split('+').map(part => {
        if (part === 'Cmd') return '⌘';
        if (part === 'Ctrl') return 'Ctrl';
        if (part === 'Alt') return 'Alt';
        if (part === 'Shift') return '⇧';
        return part.toUpperCase();
      }).join('');
    }
    return k.toUpperCase();
  });
}

/**
 * Navigation routes for chord shortcuts
 */
export const NAVIGATION_ROUTES: Record<string, string> = {
  h: '/',
  f: '/all',
  a: '/assess',
  c: FRAMEWORK_COMPARISON_URL,
  x: '/explore/#mappings',
  s: '/preferences',
  p: '/playbooks',
};

/**
 * Category labels for display
 */
export const CATEGORY_LABELS: Record<string, string> = {
  navigation: 'Navigation',
  actions: 'Actions',
  list: 'List Navigation',
  help: 'Help',
};
