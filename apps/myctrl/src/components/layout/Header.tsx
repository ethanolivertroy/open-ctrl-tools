import * as React from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { requestOpenAIChat, requestToggleAIChat } from '@/lib/ai-chat-events';
import { FRAMEWORK_CONFIGS } from '@/data/framework-configs';
import { PARENT_PROJECT, REPO_URL } from '@/lib/site-links';
import {
  applyTheme,
  LIGHT_THEMES,
  normalizeTheme,
  THEME_COLORS,
  THEMES,
  type Theme,
} from '@/lib/theme';
import { Check, Moon, Search, Settings, Sparkles, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

interface HeaderProps {
  frameworkId?: string;
  lastUpdated?: string;
  currentPath?: string;
}

const POPULAR_FRAMEWORKS = [
  { id: 'nist-800-53-r5', label: 'NIST 800-53' },
  { id: 'fedramp-rev5', label: 'FedRAMP Rev 5' },
  { id: 'fedramp-20x-ksi', label: 'FedRAMP 20x' },
  { id: 'nist-csf-v2', label: 'NIST CSF 2.0' },
  { id: 'cmmc-v2', label: 'CMMC v2' },
  { id: 'owasp-web-top10', label: 'OWASP Top 10' },
  { id: 'owasp-llm-top10', label: 'OWASP LLM' },
  { id: 'eu-ai-act', label: 'EU AI Act' },
];

function frameworkLabel(id: string): string {
  return FRAMEWORK_CONFIGS[id]?.name ?? id;
}

interface Tier2Tab {
  href: string;
  label: string;
  isActive: (pathname: string) => boolean;
}

const TIER2_TABS: Tier2Tab[] = [
  {
    href: '/all',
    label: 'Frameworks',
    isActive: (p) =>
      p === '/' ||
      p === '/all' ||
      p.startsWith('/all/') ||
      p.startsWith('/frameworks') ||
      p.startsWith('/us-federal') ||
      p.startsWith('/ai') ||
      p.startsWith('/privacy') ||
      p.startsWith('/international') ||
      p.startsWith('/public-domain') ||
      p.startsWith('/open-license') ||
      p.startsWith('/proprietary'),
  },
  {
    href: '/playbooks',
    label: 'Playbooks',
    isActive: (p) => p.startsWith('/playbooks'),
  },
  {
    href: '/crosswalk',
    label: 'Crosswalk',
    isActive: (p) => p.startsWith('/crosswalk'),
  },
  {
    href: '/assess',
    label: 'Assess',
    isActive: (p) => p.startsWith('/assess'),
  },
  {
    href: '/compare',
    label: 'Compare',
    isActive: (p) => p.startsWith('/compare'),
  },
  {
    href: '/owasp',
    label: 'OWASP & Risks',
    isActive: (p) => p.startsWith('/owasp') || p.startsWith('/risk-lists'),
  },
  {
    href: '/agent-api',
    label: 'Agent API',
    isActive: (p) => p.startsWith('/agent-api'),
  },
];

type NavLink = {
  href: string;
  label: string;
  featured?: boolean;
};

const MOBILE_BROWSE_LINKS: NavLink[] = [
  { href: '/all', label: 'All Frameworks' },
  { href: '/playbooks', label: 'Playbooks' },
  { href: '/agent-api', label: 'Static Agent API' },
];

const MOBILE_CATEGORY_LINKS: NavLink[] = [
  { href: '/us-federal', label: 'Federal' },
  { href: '/ai', label: 'AI' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/international', label: 'International' },
  { href: '/owasp', label: 'OWASP' },
];

const MOBILE_TOOL_LINKS: NavLink[] = [
  { href: '/assess', label: 'Assessment Workbench', featured: true },
  { href: '/compare', label: 'Compare Frameworks' },
  { href: '/compare/controls', label: 'Compare Controls' },
  { href: '/crosswalk/visualize', label: 'Crosswalk Workbench' },
  { href: '/crosswalk', label: 'Crosswalk Index' },
  { href: '/search', label: 'Full Search' },
];

function openCommandPalette() {
  document.dispatchEvent(new CustomEvent('open-search'));
}

export default function Header({ frameworkId, currentPath = '/' }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [favorites, setFavorites] = React.useState<string[]>([]);
  const [currentTheme, setCurrentTheme] = React.useState<Theme>('mocha');
  const [pathname, setPathname] = React.useState(currentPath);

  React.useEffect(() => {
    setPathname(window.location.pathname || currentPath);
  }, [currentPath]);

  React.useEffect(() => {
    const syncTheme = () => {
      const domTheme = document.documentElement.getAttribute('data-theme');
      setCurrentTheme(normalizeTheme(domTheme));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const selectTheme = (next: Theme) => {
    setCurrentTheme(next);
    try {
      localStorage.setItem('theme', next);
    } catch {
      // Ignore storage errors
    }
    applyTheme(next);
  };

  const isLight = LIGHT_THEMES.has(currentTheme);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    let cancelled = false;
    void import('@/lib/storage/favorites-store')
      .then((m) => m.getFavorites())
      .then((list) => {
        if (!cancelled) setFavorites(list);
      });
    return () => {
      cancelled = true;
    };
  }, [mobileMenuOpen]);

  return (
    <header className="sticky top-0 z-30 w-full border-b border-border/60 bg-background md:bg-background/95 md:backdrop-blur md:supports-[backdrop-filter]:bg-background/85">
      {/* Tier 1: Brand, Command Search, Ask AI & Utility Controls */}
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
          {/* Mobile navigation sheet */}
          <Sheet side="left" open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger
              className={buttonVariants({
                variant: 'ghost',
                size: 'icon',
                className: 'md:hidden h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground',
              })}
            >
              <MenuIcon className="h-4 w-4" />
              <span className="sr-only">Toggle menu</span>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-[85vw] max-w-80 p-0 bg-background border-r-border/60 flex flex-col"
            >
              <SheetHeader className="px-5 py-4 border-b border-border/60 shrink-0">
                <SheetTitle className="flex items-center gap-2">
                  <span className="font-semibold tracking-tight">
                    myctrl<span className="text-primary">.tools</span>
                  </span>
                  <a
                    href={PARENT_PROJECT.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="whitespace-nowrap text-xs text-muted-foreground font-normal hover:text-foreground transition-colors"
                  >
                    by {PARENT_PROJECT.name}
                  </a>
                </SheetTitle>
              </SheetHeader>
              <div className="overflow-y-auto flex-1 min-h-0 overscroll-contain scrollbar-thin">
                <div className="px-4 pt-4 pb-2">
                  <Button
                    variant="outline"
                    className="w-full flex items-center gap-2 text-muted-foreground justify-start"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openCommandPalette();
                    }}
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span className="flex-1 text-left">Search controls...</span>
                  </Button>
                </div>

                <div className="px-4 py-3">
                  <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Browse
                  </div>
                  <div className="space-y-0.5">
                    {MOBILE_BROWSE_LINKS.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="block rounded-md px-3 py-2 text-sm text-foreground/90 hover:bg-muted/60 transition-colors"
                      >
                        {link.label}
                      </a>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-3 pt-3">
                    {MOBILE_CATEGORY_LINKS.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="px-2.5 py-1 text-xs rounded-md border border-border/60 text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
                      >
                        {link.label}
                      </a>
                    ))}
                  </div>
                </div>

                {favorites.length > 0 && (
                  <div className="px-4 py-3 border-t border-border/50">
                    <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Favorites
                    </div>
                    <div className="flex flex-wrap gap-1.5 px-3">
                      {favorites.slice(0, 6).map((id) => (
                        <a
                          key={id}
                          href={`/frameworks/${id}`}
                          onClick={() => setMobileMenuOpen(false)}
                          className="px-2.5 py-1 text-xs rounded-md border border-border/60 text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {frameworkLabel(id)}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div className="px-4 py-3 border-t border-border/50">
                  <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Popular Frameworks
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-3">
                    {POPULAR_FRAMEWORKS.map((fw) => (
                      <a
                        key={fw.id}
                        href={`/frameworks/${fw.id}`}
                        onClick={() => setMobileMenuOpen(false)}
                        className="px-2.5 py-1 text-xs rounded-md border border-border/60 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {fw.label}
                      </a>
                    ))}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-border/50">
                  <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Tools & Agent API
                  </div>
                  <div className="space-y-0.5">
                    {MOBILE_TOOL_LINKS.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={cn(
                          'block rounded-md px-3 py-2 text-sm transition-colors',
                          link.featured
                            ? 'bg-primary/10 font-medium text-foreground hover:bg-primary/20'
                            : 'text-foreground/90 hover:bg-muted/60',
                        )}
                      >
                        {link.label}
                      </a>
                    ))}
                    <a
                      href="/SKILL.md"
                      onClick={() => setMobileMenuOpen(false)}
                      className="block rounded-md px-3 py-2 text-sm font-mono text-foreground/90 hover:bg-muted/60 transition-colors"
                    >
                      /SKILL.md
                    </a>
                    <a
                      href="/llms.txt"
                      onClick={() => setMobileMenuOpen(false)}
                      className="block rounded-md px-3 py-2 text-sm font-mono text-foreground/90 hover:bg-muted/60 transition-colors"
                    >
                      /llms.txt
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        requestOpenAIChat({ tab: 'chat', frameworkId });
                      }}
                      className="w-full text-left rounded-md px-3 py-2 text-sm text-foreground/90 hover:bg-muted/60 transition-colors cursor-pointer"
                    >
                      Ask AI Copilot
                    </button>
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-border/50">
                  <div className="space-y-0.5">
                    <a
                      href="/about"
                      onClick={() => setMobileMenuOpen(false)}
                      className="block rounded-md px-3 py-2 text-sm text-foreground/90 hover:bg-muted/60 transition-colors"
                    >
                      About myctrl.tools
                    </a>
                    <a
                      href="/preferences"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground/90 hover:bg-muted/60 transition-colors"
                    >
                      <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <span>Preferences</span>
                    </a>
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>

          <a href="/" className="font-semibold text-base sm:text-lg tracking-tight whitespace-nowrap">
            myctrl<span className="text-primary">.tools</span>
          </a>
        </div>

        {/* Center Command Palette Trigger (Stripe style) */}
        <div className="hidden sm:flex flex-1 justify-center max-w-md px-2">
          <button
            type="button"
            onClick={openCommandPalette}
            className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border/70 bg-card/50 px-3 text-xs text-muted-foreground hover:border-border hover:bg-card/80 hover:text-foreground transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Search...</span>
            </span>
            <kbd className="pointer-events-none inline-flex h-5 select-none items-center rounded border border-border/70 bg-muted/70 px-1.5 font-mono text-[10px] font-medium text-muted-foreground shrink-0">
              /
            </kbd>
          </button>
        </div>

        {/* Right Utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="sm:hidden h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground hover:text-foreground"
            onClick={openCommandPalette}
            aria-label="Search controls"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </Button>

          <button
            type="button"
            data-ai-toggle-trigger=""
            onClick={() => requestToggleAIChat(frameworkId ? { frameworkId } : undefined)}
            title="Toggle AI pane (⌘I)"
            aria-label="Toggle AI assistant"
            className="inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-lg border border-border/70 bg-card/50 px-2.5 text-xs font-medium text-foreground hover:border-primary/50 hover:bg-card/80 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Ask AI</span>
            <kbd className="hidden lg:inline-flex items-center rounded border border-border/60 bg-muted/60 px-1 font-mono text-[10px] text-muted-foreground">
              ⌘I
            </kbd>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              className={buttonVariants({
                variant: 'ghost',
                size: 'icon',
                className: 'h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground hover:text-foreground cursor-pointer',
              })}
              title="Switch theme"
              aria-label="Switch theme"
            >
              {isLight ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                Theme
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {THEMES.map((t) => {
                const swatch = THEME_COLORS[t.value];
                const active = currentTheme === t.value;
                return (
                  <DropdownMenuItem
                    key={t.value}
                    onSelect={() => selectTheme(t.value)}
                    className="flex items-center gap-2.5 py-2 cursor-pointer"
                  >
                    <span
                      className="flex h-4 w-6 shrink-0 overflow-hidden rounded border border-border/70"
                      aria-hidden="true"
                    >
                      <span className="w-1/2 h-full" style={{ backgroundColor: swatch.base }} />
                      <span className="w-1/2 h-full" style={{ backgroundColor: swatch.mauve }} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-medium text-foreground truncate">
                        {t.label}
                      </span>
                      <span className="block text-[10px] text-muted-foreground truncate">
                        {t.description}
                      </span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <a
            href="/preferences"
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            title="Preferences"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Preferences</span>
          </a>

          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            title="GitHub repository"
          >
            <GitHubIcon className="h-4 w-4" />
            <span className="sr-only">GitHub</span>
          </a>
        </div>
      </div>

      {/* Tier 2: Horizontally Scrollable Primary Section Tabs */}
      <div className="border-t border-border/40 bg-background/80">
        <div className="mx-auto flex h-10 max-w-[1440px] items-center justify-between gap-4 px-3 sm:px-6">
          <div className="relative min-w-0 flex-1">
            <nav
              aria-label="Primary sections"
              className="flex items-center gap-1 sm:gap-2 overflow-x-auto whitespace-nowrap scrollbar-none -mx-1 px-1 pr-8 md:pr-1"
            >
              {TIER2_TABS.map((tab) => {
                const active = tab.isActive(pathname);
                return (
                  <a
                    key={tab.href}
                    href={tab.href}
                    className={cn(
                      'relative inline-flex h-10 shrink-0 items-center px-2.5 text-xs transition-colors',
                      active
                        ? 'text-foreground font-medium'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <span
                        className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    )}
                  </a>
                );
              })}
            </nav>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent md:hidden"
            />
          </div>

          <div className="hidden md:flex items-center gap-3 shrink-0 text-[11px] font-mono text-muted-foreground">
            <a href="/llms.txt" className="hover:text-foreground transition-colors">
              llms.txt
            </a>
            <span className="text-border" aria-hidden="true">·</span>
            <a href="/SKILL.md" className="hover:text-foreground transition-colors">
              SKILL.md
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}

function MenuIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="6" y2="6" />
      <line x1="4" x2="20" y1="18" y2="18" />
    </svg>
  );
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
}
