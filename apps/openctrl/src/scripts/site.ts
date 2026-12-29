// Everything interactive on the site, in one small module: copy buttons, theme, motion, the Human/Agent view
// switch, tabs, the catalog filter, and the WebMCP tools browser agents call.
//
// Deliberately imports nothing from ../lib/catalog — that module carries every README. The page
// embeds (home) or fetches (elsewhere) a compact index instead.

import { MCP_CLIENTS } from '../lib/clients';
import { matchesFilters, searchCatalog, tokenize, type SearchDoc, type SearchFilters } from '../lib/search';
import { CATEGORY_IDS, MCP_URL, OPENCTRL_SKILL, SITE_URL, START_PROMPT, skillInstallCommand } from '../lib/site';
import { WEBMCP_TOOLS } from '../lib/tool-specs';

const root = document.documentElement;
const $ = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document) => scope.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document) => [...scope.querySelectorAll<T>(selector)];

// --- Toast -----------------------------------------------------------------------------------------

let toastTimer: number | undefined;
function toast(message: string, duration = 2200) {
  const element = $('[data-toast]');
  if (!element) return;
  element.textContent = message;
  element.setAttribute('data-show', '');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.removeAttribute('data-show'), duration);
}

// --- Copy ------------------------------------------------------------------------------------------

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context and focus; fall back to a hidden textarea.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    area.remove();
    return ok;
  }
}

/** The label each button returns to, and the timer that returns it: a second click must not save "Copied" as the label. */
const copyLabels = new WeakMap<Element, { original: string; timer?: number }>();

document.addEventListener('click', async (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-copy], [data-copy-target]');
  if (!button) return;
  const targetSelector = button.getAttribute('data-copy-target');
  const source = targetSelector ? $(targetSelector) : (button.closest('.code')?.querySelector('pre') ?? button.closest('.prompt')?.querySelector('.prompt-text'));
  const text = button.getAttribute('data-copy') || source?.textContent || '';
  if (!text) return;
  const ok = await copyText(text);
  const label = button.querySelector('[data-copy-label]') ?? button.querySelector('span:last-child');
  const state = copyLabels.get(button) ?? { original: label?.textContent ?? '' };
  copyLabels.set(button, state);
  window.clearTimeout(state.timer);
  button.toggleAttribute('data-copied', ok);
  if (label) label.textContent = ok ? 'Copied' : 'Not copied';
  if (ok) {
    toast(button.getAttribute('data-copied-label') ?? 'Copied to clipboard');
    if (hero?.contains(button)) handOver();
  } else if (source) {
    window.getSelection()?.selectAllChildren(source);
    toast('This browser blocked copying. The text is selected, so you can copy it yourself.', 6000);
  } else {
    toast('This browser blocked copying. Open the package to select its prompt there.', 6000);
  }
  state.timer = window.setTimeout(() => {
    button.removeAttribute('data-copied');
    if (label) label.textContent = state.original;
  }, 1600);
});

// --- Theme -----------------------------------------------------------------------------------------

type ThemeChoice = 'light' | 'dark' | 'system';

const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeColors = $$<HTMLMetaElement>('meta[name="theme-color"]').map((meta) => ({ meta, own: meta.content, dark: meta.media.includes('dark') }));

/** What the page says about the theme: the button names what it does, and the browser's own bars match a chosen theme. */
function showTheme() {
  const dark = root.dataset.theme === 'dark';
  $('[data-theme-toggle]')?.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
  const chosen = root.dataset.themeChoice !== 'system' && themeColors.find((entry) => entry.dark === dark)?.own;
  for (const entry of themeColors) entry.meta.content = chosen || entry.own;
}

function applyTheme(choice: ThemeChoice) {
  const resolved = choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice;
  root.dataset.theme = resolved;
  root.dataset.themeChoice = choice;
  try {
    if (choice === 'system') localStorage.removeItem('openctrl-theme');
    else localStorage.setItem('openctrl-theme', choice);
  } catch {}
  showTheme();
  return resolved;
}

showTheme();
$('[data-theme-toggle]')?.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  // Back to what the system already uses: follow the system again instead of pinning the same theme.
  applyTheme(next === (systemDark.matches ? 'dark' : 'light') ? 'system' : next);
});
systemDark.addEventListener('change', () => {
  if (root.dataset.themeChoice === 'system') applyTheme('system');
});

// --- Motion ----------------------------------------------------------------------------------------
// The hero moves a little: clouds drift, the keycap talks, the robot blinks. CSS does all of it, and leaves it out
// for anyone who asked for reduced motion. The button in the hero stops it, and the browser remembers that.

const hero = $('[data-hero]');
const motionToggle = $('[data-motion-toggle]');

function setMotion(on: boolean) {
  if (on) delete root.dataset.motion;
  else root.dataset.motion = 'off';
  motionToggle?.setAttribute('aria-label', on ? 'Pause animation' : 'Play animation');
}

try {
  setMotion(localStorage.getItem('openctrl-motion') !== 'off');
} catch {}

motionToggle?.addEventListener('click', () => {
  const on = root.dataset.motion === 'off';
  setMotion(on);
  try {
    if (on) localStorage.removeItem('openctrl-motion');
    else localStorage.setItem('openctrl-motion', 'off');
  } catch {}
});

/** Copying the hero's prompt hands the robot its tools: they jump out of the box, and it is pleased. */
let handoverTimer: number | undefined;
function handOver() {
  hero?.setAttribute('data-handover', '');
  window.clearTimeout(handoverTimer);
  handoverTimer = window.setTimeout(() => hero?.removeAttribute('data-handover'), 4200);
}

// --- Human / Agent view ------------------------------------------------------------------------------

let agentSourceLoaded = false;

async function setView(view: 'human' | 'agent') {
  root.dataset.view = view;
  for (const button of $$('[data-view-button]')) button.setAttribute('aria-pressed', String(button.dataset.viewButton === view));
  $('[data-skip]')?.setAttribute('href', view === 'agent' ? '#agent-view' : '#human-view');
  if (view !== 'agent' || agentSourceLoaded) return;
  const source = $('#agent-source');
  const path = root.dataset.markdown;
  if (!source || !path) return;
  try {
    const response = await fetch(path, { headers: { Accept: 'text/markdown' } });
    if (!response.ok) throw new Error(String(response.status));
    const markdown = await response.text();
    source.textContent = markdown;
    const tokens = $('#agent-tokens');
    if (tokens) tokens.textContent = `≈ ${Math.ceil(markdown.length / 4).toLocaleString()} tokens`;
    agentSourceLoaded = true;
  } catch {
    source.textContent = `Could not load ${path}. Open it directly: ${location.origin}${path}`;
  }
}

for (const button of $$('[data-view-button]')) {
  button.addEventListener('click', () => {
    void setView(button.dataset.viewButton === 'agent' ? 'agent' : 'human');
    window.scrollTo({ top: 0 });
  });
}

// A link to a section of this page has to show the view the section is in, or the click does nothing.
document.addEventListener('click', (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href*="#"]');
  if (!link || root.dataset.view !== 'agent' || link.origin !== location.origin || link.pathname !== location.pathname) return;
  if (document.getElementById(decodeURIComponent(link.hash.slice(1)))?.closest('#human-view')) void setView('human');
});

// --- Tabs ------------------------------------------------------------------------------------------

for (const tablist of $$('[role="tablist"]')) {
  const tabs = $$('[role="tab"]', tablist);
  const select = (tab: HTMLElement, focus = false) => {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(other.getAttribute('aria-controls') ?? '');
      if (panel) panel.hidden = !selected;
    }
    if (focus) tab.focus();
  };
  tablist.addEventListener('click', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('[role="tab"]');
    if (tab) select(tab);
  });
  tablist.addEventListener('keydown', (event) => {
    const current = tabs.indexOf(document.activeElement as HTMLElement);
    if (current < 0) return;
    const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    select(tabs[(current + step + tabs.length) % tabs.length], true);
  });
  // A link to a panel, such as /#mcp, opens it.
  const openLinked = () => {
    const tab = tabs.find((candidate) => `#${candidate.getAttribute('aria-controls')}` === location.hash);
    if (!tab) return;
    select(tab);
    tablist.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  openLinked();
  window.addEventListener('hashchange', openLinked);
}

// --- Catalog index ---------------------------------------------------------------------------------

type IndexEntry = SearchDoc;

let indexPromise: Promise<IndexEntry[]> | null = null;

function loadIndex(): Promise<IndexEntry[]> {
  indexPromise ??= (async () => {
    const inline = document.getElementById('catalog-index');
    if (inline?.textContent) return JSON.parse(inline.textContent) as IndexEntry[];
    const response = await fetch('/api/v1/catalog.json');
    if (!response.ok) throw new Error(`catalog.json answered ${response.status}`);
    return ((await response.json()) as { packages: IndexEntry[] }).packages;
  })();
  return indexPromise;
}

// --- Catalog filter (home page) --------------------------------------------------------------------

interface CatalogState extends SearchFilters {
  query: string;
}

const filtersForm = $<HTMLFormElement>('[data-catalog-filters]');
const grid = $('[data-catalog-grid]');
const state: CatalogState = { query: '' };

function readStateFromUrl() {
  const params = new URLSearchParams(location.search);
  state.query = params.get('q') ?? '';
  state.category = CATEGORY_IDS.find((id) => id === params.get('category'));
  state.target = params.get('target') || undefined;
  state.framework = params.get('framework') || undefined;
}

function writeStateToUrl() {
  const params = new URLSearchParams();
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.category) params.set('category', state.category);
  if (state.target) params.set('target', state.target);
  if (state.framework) params.set('framework', state.framework);
  const search = params.toString();
  history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
}

function rank(index: IndexEntry[], query: string, filters: SearchFilters): IndexEntry[] {
  if (!query.trim()) return index.filter((entry) => matchesFilters(entry, filters));
  return searchCatalog(index, query, { ...filters, limit: 50 }).map((hit) => hit.item);
}

/** How many of the ranked results match every word; they come first, and the rest match only some. */
function countFullMatches(index: IndexEntry[], query: string, filters: SearchFilters): number {
  const words = tokenize(query).length;
  return searchCatalog(index, query, { ...filters, limit: 50 }).filter((hit) => hit.matched.length === words).length;
}

async function renderCatalog(): Promise<IndexEntry[]> {
  const index = await loadIndex();
  const results = rank(index, state.query, state);
  if (!filtersForm || !grid) return results;

  // Without a query the list keeps its page order, grouped under category headings. A query ranks
  // across categories, so the headings go and each line names its own category instead.
  const ranked = Boolean(state.query.trim());
  const order = new Map(results.map((entry, position) => [entry.slug, position]));
  const shown = new Set<string>();
  for (const card of $$('[data-card]', grid)) {
    const position = order.get(card.dataset.slug ?? '');
    card.hidden = position === undefined;
    card.style.order = ranked && position !== undefined ? String(position * 2 + 1) : '';
    if (position !== undefined) shown.add(card.dataset.category ?? '');
  }
  grid.toggleAttribute('data-ranked', ranked);
  for (const head of $$('[data-group-head]', grid)) head.hidden = ranked || !shown.has(head.dataset.groupHead ?? '');

  // Say where the full matches end: "okta fedramp" also lists tools that are only about FedRAMP.
  const full = ranked ? countFullMatches(index, state.query, state) : results.length;
  const note = $('[data-partial-note]', grid);
  if (note) {
    note.hidden = full === results.length;
    note.style.order = String(full * 2);
    note.textContent = full > 0 ? 'These match only some of the words' : 'Nothing matches every word. These match some of them';
  }

  const queryInput = $<HTMLInputElement>('[data-catalog-query]', filtersForm);
  if (queryInput && queryInput.value !== state.query) queryInput.value = state.query;
  const target = $<HTMLSelectElement>('[data-catalog-target]', filtersForm);
  if (target) target.value = state.target ?? '';
  const framework = $<HTMLSelectElement>('[data-catalog-framework]', filtersForm);
  if (framework) framework.value = state.framework ?? '';
  for (const button of $$('[data-catalog-category]', filtersForm)) {
    button.setAttribute('aria-pressed', String((button.dataset.catalogCategory ?? '') === (state.category ?? '')));
  }

  const count = $('[data-catalog-count]', filtersForm);
  if (count) {
    count.textContent =
      results.length === index.length ? `${index.length} packages`
      : full > 0 && full < results.length ? `${full} of ${index.length} packages, ${results.length - full} partial`
      : `${results.length} of ${index.length} packages`;
  }
  const empty = $('[data-catalog-empty]');
  if (empty) empty.hidden = results.length > 0;
  writeStateToUrl();
  return results;
}

/**
 * After a person changes a filter: the bar sticks, so they may be far down a list that just became short.
 * Bring its first line back to just under the bar.
 */
async function filterChanged() {
  await renderCatalog();
  if (!filtersForm || !grid || getComputedStyle(filtersForm).position !== 'sticky') return;
  const top = grid.getBoundingClientRect().top + window.scrollY;
  const bar = filtersForm.offsetHeight + (Number.parseFloat(getComputedStyle(filtersForm).top) || 0);
  if (window.scrollY > top - bar) window.scrollTo({ top: top - bar, behavior: 'instant' });
}

if (filtersForm && grid) {
  readStateFromUrl();
  // A shared search opens at its results. Reloading or going back keeps the place the browser remembers.
  const arrived = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'navigate';
  const filtered = Boolean(state.query.trim() || state.category || state.target || state.framework);
  // A select value that is not an option (hand-edited URL) would silently show "any"; drop it.
  for (const key of ['target', 'framework'] as const) {
    const select = $<HTMLSelectElement>(`[data-catalog-${key}]`, filtersForm);
    if (state[key] && select && ![...select.options].some((option) => option.value === state[key])) {
      select.append(new Option(state[key], state[key]));
    }
  }
  void renderCatalog().then(() => {
    if (arrived && filtered && !location.hash) document.getElementById('catalog')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  });

  filtersForm.addEventListener('submit', (event) => event.preventDefault());
  $<HTMLInputElement>('[data-catalog-query]', filtersForm)?.addEventListener('input', (event) => {
    state.query = (event.target as HTMLInputElement).value;
    void filterChanged();
  });
  $<HTMLSelectElement>('[data-catalog-target]', filtersForm)?.addEventListener('change', (event) => {
    state.target = (event.target as HTMLSelectElement).value || undefined;
    void filterChanged();
  });
  $<HTMLSelectElement>('[data-catalog-framework]', filtersForm)?.addEventListener('change', (event) => {
    state.framework = (event.target as HTMLSelectElement).value || undefined;
    void filterChanged();
  });
  for (const button of $$('[data-catalog-category]', filtersForm)) {
    button.addEventListener('click', () => {
      state.category = button.dataset.catalogCategory || undefined;
      void filterChanged();
    });
  }
  $('[data-catalog-reset]')?.addEventListener('click', () => {
    state.query = '';
    state.category = state.target = state.framework = undefined;
    void filterChanged();
    $<HTMLInputElement>('[data-catalog-query]', filtersForm)?.focus();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) return;
    event.preventDefault();
    if (root.dataset.view === 'agent') void setView('human');
    $<HTMLInputElement>('[data-catalog-query]', filtersForm)?.focus();
  });
}

// --- WebMCP ----------------------------------------------------------------------------------------
// Tools a browser agent can call instead of reading the screen. They run in the page, act on what
// the person sees, and change nothing outside this tab.

type ToolArgs = Record<string, unknown>;

interface ModelContext {
  registerTool(
    tool: {
      name: string;
      description: string;
      inputSchema: object;
      annotations?: Record<string, boolean>;
      execute: (args: ToolArgs) => Promise<string> | string;
    },
    options?: { signal?: AbortSignal },
  ): Promise<void> | void;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** On a preview host, tool results should point at the preview, as the Worker's documents do. */
const localize = (value: string) => (location.origin === SITE_URL ? value : value.replaceAll(SITE_URL, location.origin));

function describe(entry: IndexEntry): string {
  const lines = [`- ${entry.slug} (${entry.category}): ${entry.tagline}. ${SITE_URL}/${entry.category}/${entry.slug}.md`];
  if (entry.useWhen) lines.push(`  ${entry.useWhen}`);
  return lines.join('\n');
}

function resolvePage(page: string, index: IndexEntry[]): string | null {
  const key = page.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (key === '' || key === 'home') return '/';
  if (key === 'catalog') return '/#catalog';
  if (key === 'agents' || key === 'for agents') return '/agents/';
  if (CATEGORY_IDS.includes(key as (typeof CATEGORY_IDS)[number])) return `/${key}/`;
  const entry = index.find((candidate) => candidate.slug === key.split('/').pop());
  return entry ? `/${entry.category}/${entry.slug}/` : null;
}

function agentSetup(clientId: string): string {
  const clients = clientId ? MCP_CLIENTS.filter((client) => client.id === clientId) : MCP_CLIENTS;
  return [
    'Paste this into any agent that can read a URL:',
    START_PROMPT,
    '',
    `Remote MCP server (Streamable HTTP, no authentication): ${MCP_URL}`,
    ...(clients.length ? clients : MCP_CLIENTS).map(
      ({ name, hint, code, link, also }) =>
        `\n${name}: ${hint}\n${code}${link ? `\n${link.label}: ${link.url}` : ''}${also ? `\n${also.hint}\n${also.code}` : ''}`,
    ),
    '',
    'Install the openctrl agent skill:',
    skillInstallCommand(OPENCTRL_SKILL),
    '',
    `All endpoints: ${SITE_URL}/agents.md`,
  ].join('\n');
}

const handlers: Record<string, (args: ToolArgs) => Promise<string>> = {
  async search_catalog(args) {
    const query = text(args.query);
    const filters: SearchFilters = {
      category: text(args.category) || undefined,
      framework: text(args.framework) || undefined,
      target: text(args.target) || undefined,
      interface: text(args.interface) || undefined,
    };
    const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 50);
    const index = await loadIndex();
    const results = rank(index, query, filters).slice(0, limit);

    // On the catalog page, show the person the same results the agent is getting.
    if (filtersForm && grid) {
      Object.assign(state, { query, category: filters.category, framework: filters.framework, target: filters.target });
      await renderCatalog();
      document.getElementById('catalog')?.scrollIntoView({ block: 'start' });
    }

    if (results.length === 0) {
      return `No package in the Open Control Tools catalog matches "${query}". The catalog may have nothing for this yet; say so rather than substituting an unrelated package.`;
    }
    return `${results.length} match${results.length === 1 ? '' : 'es'} for "${query}", best first. Call get_package with a slug before proposing commands.\n\n${results.map(describe).join('\n')}`;
  },

  async get_package(args) {
    const index = await loadIndex();
    const slug = text(args.slug).toLowerCase().split('/').pop() ?? '';
    const entry = index.find((candidate) => candidate.slug === slug);
    if (!entry) {
      const suggestions = rank(index, slug, {}).slice(0, 5).map((candidate) => candidate.slug);
      return `No package named "${slug}".${suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : ''} Call search_catalog to find the right slug.`;
    }
    const response = await fetch(`/${entry.category}/${entry.slug}.md`);
    if (!response.ok) return `Could not load ${SITE_URL}/${entry.category}/${entry.slug}.md (HTTP ${response.status}).`;
    const markdown = (await response.text()).replace(/^---\n[\s\S]*?\n---\n\n?/, '');
    if (args.include_readme === false) return markdown.split('\n---\n\nThe package README follows')[0].trim();
    return markdown;
  },

  async open_page(args) {
    const destination = resolvePage(text(args.page), await loadIndex());
    if (!destination) return `No page for "${text(args.page)}". Use a package slug, a category (${CATEGORY_IDS.join(', ')}), "home", "catalog", or "agents".`;
    // Answer first, then navigate: the tool result has to leave this document before it unloads.
    window.setTimeout(() => location.assign(destination), 60);
    return `Opening ${SITE_URL}${destination}`;
  },

  async get_agent_setup(args) {
    return agentSetup(text(args.client));
  },

  async get_current_view() {
    const view: Record<string, unknown> = {
      url: location.href,
      page: root.dataset.page,
      title: document.title,
      markdown: `${SITE_URL}${root.dataset.markdown ?? ''}`,
      view: root.dataset.view === 'agent' ? 'agent' : 'human',
      theme: root.dataset.theme,
    };
    if (root.dataset.page === 'package') view.package = root.dataset.slug;
    if (root.dataset.page === 'category') view.category = root.dataset.slug;
    if (filtersForm && grid) {
      view.catalog = {
        query: state.query,
        category: state.category ?? null,
        target: state.target ?? null,
        framework: state.framework ?? null,
        visiblePackages: $$('[data-card]:not([hidden])', grid)
          .sort((a, b) => Number(a.style.order || 0) - Number(b.style.order || 0))
          .map((card) => card.dataset.slug),
      };
    }
    return JSON.stringify(view, null, 2);
  },

  async set_theme(args) {
    const choice = text(args.theme);
    if (choice !== 'light' && choice !== 'dark' && choice !== 'system') return 'theme must be "light", "dark", or "system".';
    return `Theme set to ${choice}${choice === 'system' ? ` (currently ${applyTheme(choice)})` : (applyTheme(choice), '')}.`;
  },
};

/** Tools that only read: everything except the two that change what the tab shows. */
const READ_ONLY_TOOLS = new Set(['search_catalog', 'get_package', 'get_agent_setup', 'get_current_view']);

async function registerWebMcpTools() {
  const status = $('[data-webmcp-status]');
  // The API moved from navigator to document; older Chrome builds still expose the former.
  const modelContext: ModelContext | undefined =
    (document as unknown as { modelContext?: ModelContext }).modelContext ??
    (navigator as unknown as { modelContext?: ModelContext }).modelContext;

  // Most browsers do not have it yet. That is not the visitor's problem, so the page says nothing.
  if (!modelContext || typeof modelContext.registerTool !== 'function') return;

  const controller = new AbortController();
  window.addEventListener('pagehide', () => controller.abort(), { once: true });

  let registered = 0;
  for (const tool of WEBMCP_TOOLS) {
    const handler = handlers[tool.name];
    if (!handler) continue;
    try {
      await modelContext.registerTool(
        {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: { readOnlyHint: READ_ONLY_TOOLS.has(tool.name) },
          execute: async (args) => {
            try {
              return localize(await handler(args ?? {}));
            } catch (error) {
              return `The ${tool.name} tool failed: ${error instanceof Error ? error.message : String(error)}`;
            }
          },
        },
        { signal: controller.signal },
      );
      registered += 1;
    } catch (error) {
      console.warn(`[openctrl] could not register WebMCP tool ${tool.name}`, error);
    }
  }

  if (status) {
    status.hidden = false;
    status.dataset.state = registered > 0 ? 'on' : 'off';
    status.textContent = registered > 0 ? `${registered} tools registered with document.modelContext` : 'document.modelContext refused the tools; see the console.';
  }
}

void registerWebMcpTools();
