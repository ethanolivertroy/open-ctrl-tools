/**
 * Shared theme utilities — 4 high-readability themes:
 * - bw-light: Plain high-contrast Black & White
 * - bw-dark: Pure high-contrast Dark Monochrome
 * - clean-light: Crisp white canvas with technical blue
 * - mocha: Classic dark Catppuccin Mocha palette
 * Legacy theme keys (including retired Latte) normalize cleanly.
 */

export type Theme = 'bw-light' | 'bw-dark' | 'clean-light' | 'mocha';

export const VALID_THEMES: ReadonlySet<Theme> = new Set([
  'bw-light',
  'bw-dark',
  'clean-light',
  'mocha',
]);

export const LIGHT_THEMES: ReadonlySet<Theme> = new Set(['bw-light', 'clean-light']);

export const LEGACY_LIGHT_THEMES: ReadonlySet<string> = new Set([
  'latte',
  'zinc-light',
  'gruvbox-light',
  'solarized-light',
  'earth-light',
  'flexoki-light',
]);

export function normalizeTheme(value: string | null | undefined): Theme {
  if (value && VALID_THEMES.has(value as Theme)) return value as Theme;
  if (value && LEGACY_LIGHT_THEMES.has(value)) return 'bw-light';
  return 'mocha';
}

export function applyTheme(theme: Theme | string) {
  const normalized = normalizeTheme(theme);
  document.documentElement.setAttribute('data-theme', normalized);
  document.documentElement.classList.toggle('dark', !LIGHT_THEMES.has(normalized));
}

export interface ThemeInfo {
  value: Theme;
  label: string;
  description: string;
}

export const THEMES: ThemeInfo[] = [
  {
    value: 'bw-light',
    label: 'Black & White',
    description: 'Plain high-contrast black on white',
  },
  {
    value: 'bw-dark',
    label: 'Dark Monochrome',
    description: 'High-contrast white on near-black',
  },
  {
    value: 'clean-light',
    label: 'Clean Light',
    description: 'White canvas with technical blue accents',
  },
  {
    value: 'mocha',
    label: 'Catppuccin Mocha',
    description: 'Classic soft dark palette',
  },
];

export function getThemeColor(token: string, fallback = '#888888'): string {
  if (typeof document === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return val || fallback;
}

export const SEMANTIC_COLORS = {
  blue: '--ctp-blue',
  mauve: '--ctp-mauve',
  teal: '--ctp-teal',
  peach: '--ctp-peach',
  pink: '--ctp-pink',
  green: '--ctp-green',
  yellow: '--ctp-yellow',
  red: '--ctp-red',
  sapphire: '--ctp-sapphire',
  lavender: '--ctp-lavender',
  sky: '--ctp-sky',
  maroon: '--ctp-maroon',
  flamingo: '--ctp-flamingo',
  rosewater: '--ctp-rosewater',
  overlay0: '--ctp-overlay0',
  overlay1: '--ctp-overlay1',
  overlay2: '--ctp-overlay2',
  surface0: '--ctp-surface0',
  surface1: '--ctp-surface1',
  surface2: '--ctp-surface2',
  base: '--ctp-base',
  mantle: '--ctp-mantle',
  crust: '--ctp-crust',
  text: '--ctp-text',
  subtext0: '--ctp-subtext0',
  subtext1: '--ctp-subtext1',
} as const;

export type SemanticColor = keyof typeof SEMANTIC_COLORS;

export const THEME_COLORS: Record<
  Theme,
  { base: string; text: string; surface0: string; mauve: string }
> = {
  'bw-light': { base: '#ffffff', text: '#09090b', surface0: '#ececef', mauve: '#111113' },
  'bw-dark': { base: '#09090b', text: '#fafafa', surface0: '#1c1c21', mauve: '#fafafa' },
  'clean-light': { base: '#ffffff', text: '#0f172a', surface0: '#eaeef2', mauve: '#1d4ed8' },
  mocha: { base: '#1e1e2e', text: '#cdd6f4', surface0: '#313244', mauve: '#cba6f7' },
};
