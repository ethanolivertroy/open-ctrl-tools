// Everything interactive on the site, in one small module: copy buttons, theme, the hero loop, the Human/Agent view
// switch, tabs, the catalog filter, and the WebMCP tools browser agents call.
//
// Deliberately imports nothing from ../lib/catalog — that module carries every README. The page
// embeds (home) or fetches (elsewhere) a compact index instead.

import { MCP_CLIENTS } from '../lib/clients';
import { matchesFilters, searchCatalog, type SearchDoc, type SearchFilters } from '../lib/search';
import { CATEGORY_IDS, MCP_URL, OPENCTRL_SKILL, SITE_URL, START_PROMPT, skillInstallCommand } from '../lib/site';
import { WEBMCP_TOOLS } from '../lib/tool-specs';

const root = document.documentElement;
const $ = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document) => scope.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document) => [...scope.querySelectorAll<T>(selector)];

// --- Toast -----------------------------------------------------------------------------------------

let toastTimer: number | undefined;
function toast(message: string) {
  const element = $('[data-toast]');
  if (!element) return;
  element.textContent = message;
  element.setAttribute('data-show', '');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.removeAttribute('data-show'), 2200);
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

document.addEventListener('click', async (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-copy], [data-copy-target]');
  if (!button) return;
  const targetSelector = button.getAttribute('data-copy-target');
  const text =
    button.getAttribute('data-copy') ||
    (targetSelector ? $(targetSelector)?.textContent : button.closest('.code')?.querySelector('pre')?.textContent) ||
    '';
  if (!text) return;
  const ok = await copyText(text);
  const label = button.querySelector('[data-copy-label]') ?? button.querySelector('span:last-child');
  const original = label?.textContent ?? '';
  button.setAttribute('data-copied', '');
  if (label) label.textContent = ok ? 'Copied' : 'Press ⌘C';
  toast(ok ? (button.getAttribute('data-copied-label') ?? 'Copied to clipboard') : 'Copy failed — select the text and copy it manually');
  window.setTimeout(() => {
    button.removeAttribute('data-copied');
    if (label) label.textContent = original;
  }, 1600);
});

// --- Theme -----------------------------------------------------------------------------------------

type ThemeChoice = 'light' | 'dark' | 'system';

function applyTheme(choice: ThemeChoice) {
  const resolved = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  root.dataset.theme = resolved;
  root.dataset.themeChoice = choice;
  try {
    if (choice === 'system') localStorage.removeItem('openctrl-theme');
    else localStorage.setItem('openctrl-theme', choice);
  } catch {}
  return resolved;
}

$('[data-theme-toggle]')?.addEventListener('click', () => applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (root.dataset.themeChoice === 'system') applyTheme('system');
});

// --- Hero animation --------------------------------------------------------------------------------
// The hero drawing is a still. Where motion is welcome, a short silent loop of the same drawing
// takes its place, in the clip that matches the theme. With reduced motion or data saving on,
// nothing loads; without autoplay or support for either format, the still simply stays.

const heroVideo = $<HTMLVideoElement>('[data-hero-video]');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const savingData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
let heroInView = true;

function playHero() {
  if (!heroVideo || savingData) return;
  const frame = heroVideo.parentElement;
  if (calm.matches || !heroInView) {
    heroVideo.pause();
    if (calm.matches) frame?.removeAttribute('data-playing');
    return;
  }
  const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
  if (heroVideo.dataset.theme !== theme) {
    heroVideo.dataset.theme = theme;
    frame?.removeAttribute('data-playing');
    heroVideo.replaceChildren(
      ...(['webm', 'mp4'] as const).map((format) => {
        const source = document.createElement('source');
        source.src = heroVideo.dataset[`${theme}${format === 'webm' ? 'Webm' : 'Mp4'}`] ?? '';
        source.type = `video/${format}`;
        return source;
      }),
    );
    heroVideo.load();
  }
  void heroVideo.play().catch(() => {});
}

if (heroVideo) {
  heroVideo.addEventListener('playing', () => heroVideo.parentElement?.setAttribute('data-playing', ''));
  new MutationObserver(playHero).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  calm.addEventListener('change', playHero);
  new IntersectionObserver(([entry]) => {
    heroInView = entry?.isIntersecting ?? true;
    playHero();
  }).observe(heroVideo);
}

// --- Human / Agent view ------------------------------------------------------------------------------

let agentSourceLoaded = false;

async function setView(view: 'human' | 'agent') {
  root.dataset.view = view;
  for (const button of $$('[data-view-button]')) button.setAttribute('aria-pressed', String(button.dataset.viewButton === view));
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
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    select(tabs[(current + step + tabs.length) % tabs.length], true);
  });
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
  state.category = params.get('category') || undefined;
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
    card.style.order = ranked && position !== undefined ? String(position) : '';
    if (position !== undefined) shown.add(card.dataset.category ?? '');
  }
  grid.toggleAttribute('data-ranked', ranked);
  for (const head of $$('[data-group-head]', grid)) head.hidden = ranked || !shown.has(head.dataset.groupHead ?? '');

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
  if (count) count.textContent = results.length === index.length ? `${index.length} packages` : `${results.length} of ${index.length} packages`;
  const empty = $('[data-catalog-empty]');
  if (empty) empty.hidden = results.length > 0;
  writeStateToUrl();
  return results;
}

if (filtersForm && grid) {
  readStateFromUrl();
  // A select value that is not an option (hand-edited URL) would silently show "any"; drop it.
  for (const key of ['target', 'framework'] as const) {
    const select = $<HTMLSelectElement>(`[data-catalog-${key}]`, filtersForm);
    if (state[key] && select && ![...select.options].some((option) => option.value === state[key])) {
      select.append(new Option(state[key], state[key]));
    }
  }
  void renderCatalog();

  filtersForm.addEventListener('submit', (event) => event.preventDefault());
  $<HTMLInputElement>('[data-catalog-query]', filtersForm)?.addEventListener('input', (event) => {
    state.query = (event.target as HTMLInputElement).value;
    void renderCatalog();
  });
  $<HTMLSelectElement>('[data-catalog-target]', filtersForm)?.addEventListener('change', (event) => {
    state.target = (event.target as HTMLSelectElement).value || undefined;
    void renderCatalog();
  });
  $<HTMLSelectElement>('[data-catalog-framework]', filtersForm)?.addEventListener('change', (event) => {
    state.framework = (event.target as HTMLSelectElement).value || undefined;
    void renderCatalog();
  });
  for (const button of $$('[data-catalog-category]', filtersForm)) {
    button.addEventListener('click', () => {
      state.category = button.dataset.catalogCategory || undefined;
      void renderCatalog();
    });
  }
  $('[data-catalog-reset]')?.addEventListener('click', () => {
    state.query = '';
    state.category = state.target = state.framework = undefined;
    void renderCatalog();
    $<HTMLInputElement>('[data-catalog-query]', filtersForm)?.focus();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) return;
    event.preventDefault();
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
  const lines = [`- ${entry.slug} (${entry.category}) — ${entry.tagline}. ${SITE_URL}/${entry.category}/${entry.slug}.md`];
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
    ...(clients.length ? clients : MCP_CLIENTS).map((client) => `\n${client.name} — ${client.hint}\n${client.code}`),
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

  if (!modelContext || typeof modelContext.registerTool !== 'function') {
    if (status) status.textContent = 'No document.modelContext in this browser yet. The tools register automatically where it exists.';
    return;
  }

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
    status.dataset.state = registered > 0 ? 'on' : 'off';
    status.textContent = registered > 0 ? `${registered} tools registered with document.modelContext` : 'document.modelContext refused the tools; see the console.';
  }
}

void registerWebMcpTools();
