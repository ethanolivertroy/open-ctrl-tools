import * as React from 'react';
import { cn } from '@/lib/utils';

export interface TocItem {
  id: string;
  label: string;
}

interface OnThisPageTocProps {
  /** Static heading items supplied by the parent page (e.g. playbooks). */
  items?: TocItem[];
  /** CSS selector for auto-discovering `section[id][data-toc-label]` inside a container. */
  containerSelector?: string;
  /** Re-scan DOM headings when the viewed document changes. */
  resetKey?: string;
  /** Optional quick utility links/buttons rendered beneath the TOC links. */
  footerActions?: React.ReactNode;
  className?: string;
}

/** Sticky right-hand table of contents with scroll-spy indicator. */
export function OnThisPageToc({
  items: staticItems,
  containerSelector,
  resetKey,
  footerActions,
  className,
}: OnThisPageTocProps) {
  const [discoveredItems, setDiscoveredItems] = React.useState<TocItem[]>(
    () => staticItems ?? [],
  );

  React.useEffect(() => {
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
  }, [containerSelector, resetKey, staticItems]);

  const items = staticItems ?? discoveredItems;
  const [activeId, setActiveId] = React.useState<string>(() => items[0]?.id ?? '');

  React.useEffect(() => {
    if (items.length === 0) {
      setActiveId('');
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
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-88px 0px -65% 0px',
        threshold: 0,
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  if (items.length < 2 && !footerActions) {
    return null;
  }

  return (
    <nav aria-label="On this page" className={cn('text-xs space-y-5', className)}>
      {items.length >= 2 && (
        <div>
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            On this page
          </div>
          <ul className="border-l border-border/60 space-y-0.5">
            {items.map((item) => {
              const isActive = item.id === activeId;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={() => setActiveId(item.id)}
                    className={cn(
                      'block -ml-px border-l-2 py-1 pl-3 leading-snug transition-colors',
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
