import * as React from 'react';
import { Button } from '@/components/ui/button';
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getFavorites } from '@/lib/storage/favorites-store';
import { getRecentlyViewed } from '@/lib/storage/recently-viewed-store';
import { useEdgeSwipe } from '@/hooks/useEdgeSwipe';

interface HeaderProps {
  frameworkId?: string;
  lastUpdated?: string;
}

// Popular frameworks for quick access
const POPULAR_FRAMEWORKS = [
  { id: 'nist-800-53-r5', label: 'NIST 800-53', color: 'bg-blue-500/10 text-blue-400 border-blue-500/30' },
  { id: 'pci-dss-v4', label: 'PCI-DSS v4', color: 'bg-orange-500/10 text-orange-400 border-orange-500/30' },
  { id: 'soc2-tsc', label: 'SOC 2', color: 'bg-teal-500/10 text-teal-400 border-teal-500/30' },
  { id: 'fedramp-rev5', label: 'FedRAMP', color: 'bg-red-500/10 text-red-400 border-red-500/30' },
  { id: 'cis-controls-v8', label: 'CIS v8', color: 'bg-green-500/10 text-green-400 border-green-500/30' },
  { id: 'iso-27001-2022', label: 'ISO 27001', color: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
  { id: 'nist-csf-v2', label: 'NIST CSF', color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' },
  { id: 'cmmc-v2', label: 'CMMC v2', color: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30' },
];

// Framework labels for display
const FRAMEWORK_LABELS: Record<string, string> = {
  'nist-800-53-r5': 'NIST 800-53',
  'pci-dss-v4': 'PCI-DSS',
  'fedramp-rev5': 'FedRAMP Rev5',
  'fedramp-20x-ksi': 'FedRAMP 20x',
  'soc2-tsc': 'SOC 2',
  'cis-controls-v8': 'CIS v8',
  'iso-27001-2022': 'ISO 27001',
  'nist-csf-v2': 'NIST CSF',
  'cmmc-v2': 'CMMC v2',
  'nist-ai-rmf': 'AI RMF',
  'eu-ai-act': 'EU AI Act',
  'hipaa-security': 'HIPAA',
  'gdpr': 'GDPR',
};

type NavLink = {
  href: string;
  label: string;
  featured?: boolean;
};

const COMPARE_LINKS: NavLink[] = [
  { href: '/compare', label: 'Compare Frameworks' },
  { href: '/compare/controls', label: 'Compare Controls' },
];

const CORE_TOOL_LINKS: NavLink[] = [
  { href: '/assess', label: 'Gap Analysis', featured: true },
  { href: '/trust-center', label: 'Trust Center' },
  { href: '/graph', label: 'Knowledge Graph' },
  { href: '/crosswalk', label: 'Crosswalk Explorer' },
  { href: '/cmvp', label: 'CMVP Explorer' },
  { href: '/whiteboard', label: 'Whiteboard' },
];

const REFERENCE_TOOL_LINKS: NavLink[] = [
  { href: '/guidance', label: 'Technology Guidance' },
  { href: '/stigs', label: 'DISA STIGs' },
  { href: '/search', label: 'Full Search' },
];

const DEVELOPER_LINKS: NavLink[] = [
  { href: '/developers', label: 'Developer Hub' },
  { href: '/developers/api', label: 'API Reference' },
  { href: '/guidance/nist-cmvp-api', label: 'Upstream CMVP API' },
  { href: '/llms.txt', label: 'llms.txt' },
];

export default function Header({ frameworkId }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [mobileCompareOpen, setMobileCompareOpen] = React.useState(false);
  useEdgeSwipe({ onSwipe: () => { if (!mobileMenuOpen) setMobileMenuOpen(true); } });
  const [favorites, setFavorites] = React.useState<string[]>([]);
  const [recentlyViewed, setRecentlyViewed] = React.useState<Awaited<ReturnType<typeof getRecentlyViewed>>>([]);

  // Load local browser data on mount.
  React.useEffect(() => {
    Promise.all([getFavorites(), getRecentlyViewed()]).then(([favs, recent]) => {
      setFavorites(favs);
      setRecentlyViewed(recent);
    });
  }, [mobileMenuOpen]); // Refresh when menu opens

  const [headerQuery, setHeaderQuery] = React.useState('');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = headerQuery.trim();
    window.location.href = trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search';
  };

  const handleSearchClick = () => {
    window.location.href = '/search';
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="container flex h-16 items-center px-4 sm:px-6">
        {/* Mobile menu button */}
        <Sheet
          open={mobileMenuOpen}
          onOpenChange={(open) => {
            setMobileMenuOpen(open);
            if (!open) setMobileCompareOpen(false);
          }}
        >
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="lg:hidden mr-1 sm:mr-2">
              <MenuIcon className="h-5 w-5" />
              <span className="sr-only">Toggle menu</span>
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[85vw] max-w-80 p-0 bg-background/80 backdrop-blur-xl border-r-border/30 flex flex-col" style={{ WebkitBackdropFilter: 'blur(24px)' }}>
            <SheetHeader className="px-6 py-4 border-b border-dashed border-border/40 shrink-0">
              <SheetTitle className="flex items-center gap-2">
                <span className="font-semibold tracking-tight">
                  selfgap<span className="text-primary">.app</span>
                </span>
                <a href="https://www.hackidle.com/" target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground font-normal tracking-normal hover:text-foreground transition-colors">by hackIDLE</a>
              </SheetTitle>
            </SheetHeader>
            <div className="overflow-y-auto flex-1 min-h-0 overscroll-contain scrollbar-thin" style={{ WebkitOverflowScrolling: 'touch' }}>
              {/* Quick Navigation */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Browse
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href="/all"
                    className="px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    All Frameworks
                  </a>
                  <a
                    href="/guidance"
                    className="px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    Technology Guidance
                  </a>
                  <a
                    href="/build"
                    className="px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    AI View Builder
                  </a>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <a href="/us-federal" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-blue-500/10 text-blue-400 border border-blue-500/30 hover:bg-blue-500/20">Federal</a>
                  <a href="/ai" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-purple-500/10 text-purple-400 border border-purple-500/30 hover:bg-purple-500/20">AI</a>
                  <a href="/enterprise" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-teal-500/10 text-teal-400 border border-teal-500/30 hover:bg-teal-500/20">Enterprise</a>
                  <a href="/privacy" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-pink-500/10 text-pink-400 border border-pink-500/30 hover:bg-pink-500/20">Privacy</a>
                  <a href="/international" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-green-500/10 text-green-400 border border-green-500/30 hover:bg-green-500/20">International</a>
                  <a href="/owasp" onClick={() => setMobileMenuOpen(false)} className="px-2.5 py-2 text-xs rounded bg-orange-500/10 text-orange-400 border border-orange-500/30 hover:bg-orange-500/20">OWASP</a>
                </div>
              </div>
              {/* Big Search Button */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <Button
                  variant="outline"
                  className="w-full flex items-center gap-2 text-muted-foreground justify-start"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    document.dispatchEvent(new CustomEvent('open-search'));
                  }}
                >
                  <SearchIcon className="h-4 w-4" />
                  <span className="flex-1 text-left">Search controls...</span>
                </Button>
              </div>

              {/* Favorites — shown early for quick access */}
              {favorites.length > 0 && (
                <div className="px-4 py-3 border-b border-dashed border-border/40">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                    My Favorites
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {favorites.slice(0, 6).map((id) => (
                      <a
                        key={id}
                        href={`/frameworks/${id}`}
                        onClick={() => setMobileMenuOpen(false)}
                        className="px-2 py-1 text-xs rounded bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 hover:bg-yellow-500/20"
                      >
                        {FRAMEWORK_LABELS[id] || id}
                      </a>
                    ))}
                    {favorites.length > 6 && (
                      <a
                        href="/preferences#favorites"
                        onClick={() => setMobileMenuOpen(false)}
                        className="px-2 py-1 text-xs rounded bg-muted text-muted-foreground hover:bg-muted/80"
                      >
                        +{favorites.length - 6} more
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Recently Viewed — shown near top for returning users */}
              {recentlyViewed.length > 0 && (
                <div className="px-4 py-3 border-b border-dashed border-border/40">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                    Recently Viewed
                  </div>
                  <div className="space-y-1">
                    {recentlyViewed.slice(0, 5).map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="block px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors truncate"
                      >
                        <span className="text-muted-foreground text-xs mr-1">
                          {item.type === 'control' ? '📋' : '📚'}
                        </span>
                        {item.title}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Popular Frameworks */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Popular Frameworks
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_FRAMEWORKS.map((fw) => (
                    <a
                      key={fw.id}
                      href={`/frameworks/${fw.id}`}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`px-2 py-1 text-xs rounded border ${fw.color} hover:opacity-80`}
                    >
                      {fw.label}
                    </a>
                  ))}
                </div>
              </div>

              {/* Tools */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Tools
                </div>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setMobileCompareOpen((open) => !open)}
                      className="flex w-full items-center rounded-md bg-muted/50 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                      aria-expanded={mobileCompareOpen}
                    >
                      <span className="font-medium">Compare</span>
                      <ChevronRightIcon
                        className={`ml-auto h-4 w-4 text-muted-foreground transition-transform ${
                          mobileCompareOpen ? 'rotate-90' : ''
                        }`}
                      />
                    </button>
                    {mobileCompareOpen && (
                      <div className="space-y-1 pl-3">
                        {COMPARE_LINKS.map((link) => (
                          <a
                            key={link.href}
                            href={link.href}
                            onClick={() => {
                              setMobileCompareOpen(false);
                              setMobileMenuOpen(false);
                            }}
                            className="block rounded-md border border-border/50 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted/60"
                          >
                            {link.label}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Core Tools
                    </div>
                    {CORE_TOOL_LINKS.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`block rounded-md px-3 py-2 text-sm text-foreground transition-colors ${
                          link.featured
                            ? 'bg-primary/10 font-medium hover:bg-primary/20'
                            : 'bg-muted/50 hover:bg-muted'
                        }`}
                      >
                        {link.label}
                      </a>
                    ))}
                  </div>

                  <div className="space-y-1">
                    <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Reference
                    </div>
                    {REFERENCE_TOOL_LINKS.map((link) => (
                      <a
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="block rounded-md bg-muted/50 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                      >
                        {link.label}
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              {/* Developers */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Developers
                </div>
                <div className="space-y-1">
                  {DEVELOPER_LINKS.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="block rounded-md bg-muted/50 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              </div>

              {/* About */}
              <div className="px-4 py-3 border-b border-dashed border-border/40">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  About
                </div>
                <div className="space-y-1">
                  <a
                    href="/about"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                  >
                    About selfgap
                  </a>
                  <a
                    href="/about/user-data"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                  >
                    User Data &amp; Privacy
                  </a>
                </div>
              </div>

              {/* Preferences */}
              <div className="px-4 py-3">
                <a
                  href="/preferences"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-sm rounded-md bg-muted/50 hover:bg-muted text-foreground transition-colors"
                >
                  <SettingsIcon className="h-4 w-4 text-muted-foreground" />
                  Preferences
                </a>
              </div>
            </div>
          </SheetContent>
        </Sheet>

        {/* Logo */}
        <div className="flex items-center mr-4 sm:mr-6">
          <a href="/" className="font-semibold text-lg tracking-tight">
            selfgap<span className="text-primary">.app</span>
          </a>
          <a href="https://www.hackidle.com/" target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-muted-foreground font-normal tracking-normal hover:text-foreground transition-colors">by hackIDLE</a>
        </div>

        {/* Desktop Navigation Dropdowns - hidden on mobile */}
        <nav className="hidden lg:flex items-center gap-1 ml-4">
          {/* Frameworks Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-1">
                Frameworks
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Browse by Category</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <a href="/us-federal" className="cursor-pointer">US Federal</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="/ai" className="cursor-pointer">AI</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="/privacy" className="cursor-pointer">Privacy</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="/international" className="cursor-pointer">International</a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <a href="/all" className="cursor-pointer">All Frameworks</a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Tools Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-1 text-muted-foreground hover:text-foreground">
                Tools
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[14rem]">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Compare</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {COMPARE_LINKS.map((link) => (
                    <DropdownMenuItem key={link.href} asChild>
                      <a href={link.href} className="cursor-pointer">{link.label}</a>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Core Tools</DropdownMenuLabel>
              {CORE_TOOL_LINKS.map((link) => (
                <DropdownMenuItem key={link.href} asChild>
                  <a href={link.href} className="cursor-pointer">{link.label}</a>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Reference</DropdownMenuLabel>
              {REFERENCE_TOOL_LINKS.map((link) => (
                <DropdownMenuItem key={link.href} asChild>
                  <a href={link.href} className="cursor-pointer">{link.label}</a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Developers Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-1 text-muted-foreground hover:text-foreground">
                Developers
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[14rem]">
              <DropdownMenuLabel>Developer Resources</DropdownMenuLabel>
              {DEVELOPER_LINKS.map((link) => (
                <DropdownMenuItem key={link.href} asChild>
                  <a href={link.href} className="cursor-pointer">{link.label}</a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* AI Tools Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-1 text-muted-foreground hover:text-foreground">
                AI Tools
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem asChild>
                <a href="/build" className="cursor-pointer">AI View Builder</a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* About Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-1 text-muted-foreground hover:text-foreground">
                About
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem asChild>
                <a href="/about" className="cursor-pointer">About selfgap</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="/about/user-data" className="cursor-pointer">User Data &amp; Privacy</a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Search input */}
        <form
          onSubmit={handleSearchSubmit}
          className="hidden sm:flex items-center gap-2 text-muted-foreground w-64 h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm"
        >
          <SearchIcon className="h-4 w-4 flex-shrink-0" />
          <input
            type="text"
            value={headerQuery}
            onChange={(e) => setHeaderQuery(e.target.value)}
            placeholder="Search controls..."
            className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground text-foreground"
            aria-label="Search controls"
          />
          <kbd className="pointer-events-none hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[11px] font-medium opacity-100 sm:flex">
            <span className="text-xs">⌘</span>K
          </kbd>
        </form>

        {/* Mobile search button */}
        <Button
          variant="ghost"
          size="icon"
          className="sm:hidden"
          onClick={handleSearchClick}
        >
          <SearchIcon className="h-5 w-5" />
          <span className="sr-only">Search</span>
        </Button>

        {/* Preferences link */}
        <a
          href="/preferences"
          className="ml-2 sm:ml-4 text-muted-foreground hover:text-primary transition-colors"
          title="Preferences"
        >
          <SettingsIcon className="h-5 w-5" />
          <span className="sr-only">Preferences</span>
        </a>
      </div>
    </header>
  );
}

function SearchIcon({ className }: { className?: string }) {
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
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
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

function StarIcon({ className }: { className?: string }) {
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
      <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
    </svg>
  );
}

function WrenchIcon({ className }: { className?: string }) {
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
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function SettingsIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
