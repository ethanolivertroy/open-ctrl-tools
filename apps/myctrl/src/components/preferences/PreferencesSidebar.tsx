import { useState, useEffect, useRef } from 'react';

const SECTIONS = [
  { id: 'theme', label: 'Theme' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'projects', label: 'Projects' },
  { id: 'api-key', label: 'AI Providers' },
  { id: 'grc-agent', label: 'GRCLanker' },
  { id: 'navigation', label: 'Navigation' },
  { id: 'presets', label: 'Filter Presets' },
  { id: 'storage', label: 'Storage & Data' },
];

export function PreferencesSidebar() {
  const [activeId, setActiveId] = useState(() => {
    if (typeof window !== 'undefined') {
      const hashId = window.location.hash.replace(/^#/, '');
      if (SECTIONS.some((s) => s.id === hashId)) {
        return hashId;
      }
    }
    return 'theme';
  });
  const observerRef = useRef<IntersectionObserver | null>(null);
  const visibleIdsRef = useRef<Set<string>>(new Set());
  const scrollLockTimerRef = useRef<number | null>(null);
  const scrollLockedRef = useRef(false);

  useEffect(() => {
    visibleIdsRef.current.clear();

    const callback: IntersectionObserverCallback = (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          visibleIdsRef.current.add(entry.target.id);
        } else {
          visibleIdsRef.current.delete(entry.target.id);
        }
      }

      if (scrollLockedRef.current) return;

      const topmostVisible = SECTIONS.find((s) => visibleIdsRef.current.has(s.id));
      if (topmostVisible) {
        setActiveId(topmostVisible.id);
      }
    };

    observerRef.current = new IntersectionObserver(callback, {
      rootMargin: '-80px 0px -60% 0px',
      threshold: 0,
    });

    for (const section of SECTIONS) {
      const el = document.getElementById(section.id);
      if (el) observerRef.current.observe(el);
    }

    return () => {
      observerRef.current?.disconnect();
      if (scrollLockTimerRef.current !== null) {
        window.clearTimeout(scrollLockTimerRef.current);
        scrollLockTimerRef.current = null;
      }
    };
  }, []);

  const handleClick = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      setActiveId(id);
      scrollLockedRef.current = true;
      if (scrollLockTimerRef.current !== null) {
        window.clearTimeout(scrollLockTimerRef.current);
      }
      scrollLockTimerRef.current = window.setTimeout(() => {
        scrollLockedRef.current = false;
        scrollLockTimerRef.current = null;
      }, 650);
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      history.replaceState(null, '', `#${id}`);
    }
  };

  return (
    <nav className="hidden lg:block sticky top-24 w-48 shrink-0">
      <ul className="space-y-0.5">
        {SECTIONS.map(section => (
          <li key={section.id}>
            <button
              type="button"
              onClick={() => handleClick(section.id)}
              className={`w-full text-left px-3 py-1.5 text-sm rounded-md transition-colors ${
                activeId === section.id
                  ? 'text-primary bg-primary/10 font-medium'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              {section.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
