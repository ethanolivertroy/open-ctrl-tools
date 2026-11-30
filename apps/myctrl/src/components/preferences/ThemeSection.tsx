import { useState, useEffect } from 'react';
import { type Theme, THEMES, THEME_COLORS, normalizeTheme, applyTheme } from '@/lib/theme';

export function ThemeSection() {
  const [current, setCurrent] = useState<Theme>('mocha');

  useEffect(() => {
    const syncTheme = () => {
      const dom = document.documentElement.getAttribute('data-theme');
      if (dom) {
        const normalized = normalizeTheme(dom);
        setCurrent((prev) => (prev === normalized ? prev : normalized));
        return;
      }
      try {
        const stored = localStorage.getItem('theme');
        if (stored) {
          const normalized = normalizeTheme(stored);
          setCurrent((prev) => (prev === normalized ? prev : normalized));
          return;
        }
      } catch {
        // Ignore storage errors
      }
      setCurrent('mocha');
    };

    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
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
        Choose a high-readability monochrome, clean light, or dark theme. Changes apply instantly.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        {THEMES.map((t) => (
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
  theme: { value: Theme; label: string; description: string };
  isActive: boolean;
  onSelect: (t: Theme) => void;
}) {
  const colors = THEME_COLORS[theme.value];

  return (
    <button
      type="button"
      onClick={() => onSelect(theme.value)}
      className={`relative p-3 rounded-lg border-2 transition-all text-left cursor-pointer ${
        isActive
          ? 'border-primary ring-2 ring-primary/20'
          : 'border-border hover:border-primary/40'
      }`}
    >
      {/* Color preview bars */}
      <div className="flex gap-1 mb-2.5 h-6 rounded overflow-hidden border border-border/50">
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.base }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.surface0 }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.text }} />
        <div className="flex-1 rounded-sm" style={{ backgroundColor: colors.mauve }} />
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground truncate">{theme.label}</div>
          <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
            {theme.description}
          </div>
        </div>
        {isActive && (
          <svg
            className="w-4 h-4 text-primary shrink-0 mt-0.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        )}
      </div>
    </button>
  );
}
