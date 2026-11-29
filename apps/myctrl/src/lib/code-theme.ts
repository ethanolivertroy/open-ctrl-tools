/**
 * Shared mapping between site themes and highlighter themes/engines for
 * @pierre/diffs and @pierre/highlights, plus language normalization.
 *
 * Used by client-side CodeBlock / GoodBadComparison (per-theme match, follows
 * data-theme) and build-time StaticCode.astro / Markdoc (dark/light pair
 * switched via the site's per-theme `color-scheme` and Pierre's light-dark() CSS).
 */

import {
  canUseWASM,
  type HighlighterTypes,
  type SupportedLanguages,
  type ThemeTypes,
} from '@pierre/diffs';
import { normalizeTheme, type Theme } from '@/lib/theme';

const HIGHLIGHTER_THEME_BY_SITE_THEME: Record<Theme, string> = {
  'bw-light': 'github-light-high-contrast',
  'bw-dark': 'github-dark-high-contrast',
  'clean-light': 'pierre-light',
  mocha: 'catppuccin-mocha',
};

export function shikiThemeForSiteTheme(siteTheme: string | null | undefined): string {
  return HIGHLIGHTER_THEME_BY_SITE_THEME[normalizeTheme(siteTheme)];
}

export function siteThemeMode(siteTheme: string | null | undefined): Exclude<ThemeTypes, 'system'> {
  const normalized = normalizeTheme(siteTheme);
  return normalized === 'bw-light' || normalized === 'clean-light' ? 'light' : 'dark';
}

/**
 * Use @pierre/highlights (WASM SIMD lexer engine) whenever supported, falling
 * back cleanly to Shiki JS when WebAssembly SIMD is unavailable.
 */
export function getPreferredHighlighter(): HighlighterTypes {
  return canUseWASM() ? 'highlights' : 'shiki-js';
}

/**
 * Dark/light pair used by build-time rendered (static) code blocks.
 * Which side applies follows the site theme's `color-scheme` via
 * Pierre's light-dark() CSS.
 */
export const STATIC_CODE_THEMES = {
  dark: 'pierre-dark',
  light: 'pierre-light',
} as const;

/**
 * Normalize the language names used across the site's datasets and
 * markdown fences to supported language ids. Unknown languages fall back
 * to plain text rather than failing to highlight.
 */
const SHIKI_LANG_BY_ALIAS: Record<string, SupportedLanguages> = {
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  shellscript: 'bash',
  console: 'bash',
  powershell: 'powershell',
  ps1: 'powershell',
  json: 'json',
  jsonc: 'jsonc',
  yaml: 'yaml',
  yml: 'yaml',
  hcl: 'hcl',
  terraform: 'terraform',
  tf: 'terraform',
  xml: 'xml',
  html: 'html',
  ini: 'ini',
  toml: 'toml',
  spl: 'spl',
  splunk: 'spl',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'tsx',
  jsx: 'jsx',
  python: 'python',
  py: 'python',
  go: 'go',
  rust: 'rust',
  java: 'java',
  csharp: 'csharp',
  sql: 'sql',
  dockerfile: 'dockerfile',
  docker: 'dockerfile',
  markdown: 'markdown',
  md: 'markdown',
  css: 'css',
  diff: 'diff',
  text: 'text',
  txt: 'text',
  plaintext: 'text',
};

export function shikiLanguage(language: string | null | undefined): SupportedLanguages {
  if (!language) return 'text';
  return SHIKI_LANG_BY_ALIAS[language.toLowerCase()] ?? 'text';
}
