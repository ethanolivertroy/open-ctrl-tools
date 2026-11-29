import { useState, useEffect } from 'react';
import { type Theme, THEMES, THEME_COLORS, normalizeTheme, applyTheme } from '@/lib/theme';

export function ThemeSection() {
  const [current, setCurrent] = useState<Theme>('mocha');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('theme');
      if (stored) {
        setCurrent(normalizeTheme(stored));
        return;
      }
    } catch {
      // Ignore storage errors
    }
    const dom = document.documentElement.getAttribute('data-theme');
    setCurrent(normalizeTheme(dom));
  }, []);

  const handleSelect = (theme: Theme) => {
    setCurrent(theme);
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Ignore storage errors
    }
    applyTheme(theme);
  };

  return (
    <section id="theme" className="space-y-4">
      <h2 className="text-xl font-semibold flex items-center gap-2">
        <span className="text-primary">{'>'}</span> Theme
      </h2>
      <p className="text-sm text-muted-foreground">
        Choose dark or light mode. Changes apply instantly.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
        {THEMES.map(t => (
          <ThemeSwatch
            key={t.value}
            theme={t}
            isActive={current === t.value}
            onSelect={handleSelect}
          />
        ))}
      </div>
    </section>
  );
}

function ThemeSwatch({
  theme,
  isActive,
  onSelect,
}: {
  theme: { value: Theme; label: string };
  isActive: boolean;
  onSelect: (t: Theme) => void;
}) {
  const colors = THEME_COLORS[theme.value];

  return (
    <button
      type="button"
      onClick={() => onSelect(theme.value)}
      className={`relative p-3 rounded-lg border-2 transition-all text-left ${
        isActive
          ? 'border-primary ring-2 ring-primary/20'
          : 'border-border hover:border-primary/40'
      }`}
    >
      {/* Color preview bars */}
      <div className="flex gap-1 mb-2 h-6 rounded overflow-hidden">
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.base }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.surface0 }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.text }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.mauve }} />
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-medium truncate">{theme.label}</span>
        {isActive && (
          <svg className="w-4 h-4 text-primary shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        )}
      </div>
    </button>
  );
}
