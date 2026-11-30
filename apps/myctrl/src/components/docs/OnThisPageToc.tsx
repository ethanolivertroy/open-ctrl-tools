import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TocItem {
  id: string;
  label: string;
  level?: number;
}

interface OnThisPageTocProps {
  /** Static heading items supplied by the parent page (e.g. playbooks or Markdoc). */
  items?: TocItem[];
  /** Initial SSR items for containerSelector mode to prevent post-hydration layout shift. */
  initialItems?: TocItem[];
  /** CSS selector for auto-discovering `section[id][data-toc-label]` inside a container. */
  containerSelector?: string;
  /** Re-scan DOM headings when the viewed document changes. */
  resetKey?: string;
  /** Section header text. */
  title?: string;
  /** Desktop sticky rail or compact mobile accordion. */
  variant?: 'desktop' | 'mobile';
  /** Optional quick utility links/buttons rendered beneath the TOC links (desktop). */
  footerActions?: React.ReactNode;
  className?: string;
}

/** Sticky right-hand table of contents or mobile accordion with scroll-spy indicator. */
export function OnThisPageToc({
  items: staticItems,
  initialItems,
  containerSelector,
  resetKey,
  title = 'On this page',
  variant = 'desktop',
  footerActions,
  className,
}: OnThisPageTocProps) {
  const [discoveredItems, setDiscoveredItems] = React.useState<TocItem[]>(
    () => staticItems ?? initialItems ?? [],
  );
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [isVariantActive, setIsVariantActive] = React.useState(true);

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const sync = () => setIsVariantActive(variant === 'desktop' ? mq.matches : !mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [variant]);

  React.useEffect(() => {
    if (!isVariantActive) return;
    if (staticItems) {
      setDiscoveredItems(staticItems);
      return;
    }
    if (!containerSelector || typeof document === 'undefined') return;

    const root = document.querySelector(containerSelector);
    if (!root) return;

    const collect = () => {
      const sections = Array.from(root.querySelectorAll('section[id][data-toc-label]'));
      const seen = new Set<string>();
      const next: TocItem[] = [];
      for (const el of sections) {
        const id = el.getAttribute('id');
        const label = el.getAttribute('data-toc-label');
        if (!id || !label || seen.has(id)) continue;
        seen.add(id);
        next.push({ id, label });
      }
      setDiscoveredItems((prev) => {
        if (
          prev.length === next.length &&
          prev.every((item, i) => item.id === next[i].id && item.label === next[i].label)
        ) {
          return prev;
        }
        return next;
      });
    };

    collect();
    const observer = new MutationObserver(collect);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [containerSelector, isVariantActive, resetKey, staticItems]);

  const items = staticItems ?? discoveredItems;
  const [activeId, setActiveId] = React.useState<string>(() => items[0]?.id ?? '');
  const visibleIdsRef = React.useRef<Set<string>>(new Set());
  const clickLockUntilRef = React.useRef<number>(0);

  const selectHeading = React.useCallback((id: string) => {
    clickLockUntilRef.current = Date.now() + 700;
    setActiveId(id);
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [resetKey]);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  React.useEffect(() => {
    visibleIdsRef.current.clear();
    if (!isVariantActive || items.length === 0) {
      if (items.length === 0) setActiveId('');
      return;
    }

    setActiveId((prev) => (prev && items.some((item) => item.id === prev) ? prev : items[0].id));

    if (typeof IntersectionObserver === 'undefined') return;

    const elements = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id;
          if (!id) continue;
          if (entry.isIntersecting) {
            visibleIdsRef.current.add(id);
          } else {
            visibleIdsRef.current.delete(id);
          }
        }

        if (Date.now() < clickLockUntilRef.current) return;

        // Pick the topmost currently intersecting heading in document order.
        const firstVisible = items.find((item) => visibleIdsRef.current.has(item.id));
        if (firstVisible) {
          setActiveId(firstVisible.id);
        }
      },
      {
        rootMargin: '-112px 0px -65% 0px',
        threshold: 0,
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [isVariantActive, items]);

  if (variant === 'mobile') {
    if (items.length < 2) return null;
    const activeItem = items.find((item) => item.id === activeId) ?? items[0];

    return (
      <div className={cn('rounded-lg border border-border/60 bg-card/40', className)}>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground shrink-0">
              {title}
            </span>
            {activeItem && (
              <>
                <span className="text-border" aria-hidden="true">·</span>
                <span className="truncate font-medium text-foreground">{activeItem.label}</span>
              </>
            )}
          </span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
              mobileOpen && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>

        {mobileOpen && (
          <nav aria-label={title} className="border-t border-border/50 px-3 py-2">
            <ul className="space-y-0.5 text-xs">
              {items.map((item) => {
                const isActive = item.id === activeId;
                return (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      onClick={() => {
                        selectHeading(item.id);
                        setMobileOpen(false);
                      }}
                      className={cn(
                        'block rounded-md py-1.5 px-2 leading-snug transition-colors',
                        item.level === 3 && 'pl-5 text-[11px]',
                        isActive
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted/40',
                      )}
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </div>
    );
  }

  if (items.length < 2 && !footerActions) {
    return null;
  }

  return (
    <nav aria-label={title} className={cn('text-xs space-y-5', className)}>
      {items.length >= 2 && (
        <div>
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {title}
          </div>
          <ul className="border-l border-border/60 space-y-0.5">
            {items.map((item) => {
              const isActive = item.id === activeId;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={() => selectHeading(item.id)}
                    className={cn(
                      'block -ml-px border-l-2 py-1 leading-snug transition-colors',
                      item.level === 3 ? 'pl-5 text-[11px]' : 'pl-3',
                      isActive
                        ? 'border-primary text-foreground font-medium'
                        : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border',
                    )}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {footerActions && (
        <div className={cn(items.length >= 2 && 'border-t border-border/50 pt-4')}>
          {footerActions}
        </div>
      )}
    </nav>
  );
}
