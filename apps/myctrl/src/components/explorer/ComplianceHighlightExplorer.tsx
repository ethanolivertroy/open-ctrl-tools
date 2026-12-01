import * as React from 'react';
import { MappingResult, type MappingRequest } from '@/components/crosswalk/MappingResult';
import { isMappingQuestion, VOICE_MAPPING_EVENT } from '@/lib/compliance-explorer/mapping-query';
import { MAPPING_BROWSER_URL } from '@/lib/compliance-explorer/mapping-links';
import {
  comparisonIdsFromHash,
  FRAMEWORK_COMPARISON_URL,
  frameworkComparisonHash,
  frameworkComparisonIds,
  isComparisonQuestion,
  MAX_COMPARISON_FRAMEWORKS,
  VOICE_FRAMEWORK_COMPARISON_EVENT,
  type SpokenFrameworkComparison,
} from '@/lib/compliance-explorer/framework-comparison';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  createPopoverController,
} from '@/components/ui/popover';
import {
  TokenInput,
  TokenInputEditor,
  TokenInputToken,
  TokenInputTokenRemove,
  createTokenInputController,
  type Token,
  type TokenInputValue,
  type TokenInputValueChangeDetails,
} from '@/components/ui/token-input';
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuList,
  createTriggerMenuController,
  type TriggerDefinition,
  type TriggerMenuContentState,
  type TriggerMenuDataGroup,
  type TriggerMenuDataItem,
} from '@/components/ui/trigger-menu';
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar';
import { loadSiteExplorerCatalog } from '@/lib/compliance-explorer/load-site-catalog';
import { buildSiteOnlyExplorerIndex } from '@/lib/compliance-explorer/site-only-index';
import {
  SLASH_COMMANDS,
  autoTokenizeValue,
  createEntityToken,
  createCommandToken,
  findAutoTokenMatches,
  findInlineAutocomplete,
  findTopicMatches,
  parseComposerValue,
  resolveEntityFromToken,
  type InlineAutocompleteResult,
} from '@/lib/compliance-explorer/matcher';
import {
  EXAMPLE_PROMPTS,
  SITE_EXAMPLE_PROMPTS,
  buildDeterministicBrief,
  getRelatedEntitySuggestions,
  resolveComparePair,
} from '@/lib/compliance-explorer/brief-builder';
import type {
  DeterministicBrief,
  ExplorerCommandId,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
  FrameworkEntity,
  SiteExplorerCatalog,
} from '@/lib/compliance-explorer/types';
import { getAccentStyle } from './accent-styles';
import { EntityPreviewStage } from './EntityPreviewStage';
import { DeterministicBriefCard } from './DeterministicBriefCard';
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  FileText,
  GitBranch,
  Layers,
  Mic,
  RotateCcw,
  Shield,
  Slash,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const MappingBrowser = React.lazy(() => import('@/components/crosswalk/MappingBrowser').then(m => ({ default: m.MappingBrowser })));
const FrameworkComparison = React.lazy(() => import('./FrameworkComparison').then(m => ({ default: m.FrameworkComparison })));

function explorerRoute() {
  const hash = window.location.hash;
  if (hash === '#explorer') return '#lookup';
  return hash || (new URLSearchParams(window.location.search).get('view') === 'mappings' ? '#mappings' : '');
}

function subscribeToRoute(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

function navigateExplorer(hash = '') {
  const url = new URL(window.location.href);
  url.hash = hash;
  url.searchParams.delete('view');
  if (url.href === window.location.href) return;
  window.history.pushState(null, '', url);
  window.dispatchEvent(new Event('hashchange'));
}

function compareFrameworks(ids: string[]) {
  navigateExplorer(frameworkComparisonHash(ids));
}

type FullIndexBuilder = (siteCatalog?: SiteExplorerCatalog) => FedRamp20xExplorerIndex;

let cachedFullIndexBuilder: FullIndexBuilder | null = null;
let pendingFullIndexBuilder: Promise<FullIndexBuilder> | null = null;

function loadFullIndexBuilder(): Promise<FullIndexBuilder> {
  if (cachedFullIndexBuilder) return Promise.resolve(cachedFullIndexBuilder);
  if (!pendingFullIndexBuilder) {
    pendingFullIndexBuilder = import('@/lib/compliance-explorer/fedramp-20x-index')
      .then((mod) => {
        cachedFullIndexBuilder = mod.buildComplianceExplorerIndex;
        return mod.buildComplianceExplorerIndex;
      })
      .catch((err) => {
        pendingFullIndexBuilder = null;
        throw err;
      });
  }
  return pendingFullIndexBuilder;
}

function readEmbeddedSiteCatalog(scriptId?: string): SiteExplorerCatalog | undefined {
  if (!scriptId || typeof document === 'undefined') return undefined;
  const el = document.getElementById(scriptId);
  if (!el?.textContent) return undefined;
  try {
    return JSON.parse(el.textContent) as SiteExplorerCatalog;
  } catch {
    return undefined;
  }
}

interface ComplianceHighlightExplorerProps {
  variant?: 'full' | 'embedded';
  scope?: 'all' | 'fedramp-20x';
  initialPromptIndex?: number;
  initialSiteCatalog?: SiteExplorerCatalog;
  coreCatalogScriptId?: string;
  additionalControlsUrl?: string;
}

interface TopicRectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TokenPopoverPayload {
  tokenId: string;
  entity: ExplorerEntity;
}

interface PendingAutoToken {
  entityId: string;
  start: number;
  end: number;
  trailingChar: string;
}

interface SubmittedBriefState {
  brief: DeterministicBrief;
  primaryEntity?: ExplorerEntity;
}

function CommandIcon({ command }: { command: ExplorerCommandId }) {
  switch (command) {
    case 'compare':
      return <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'requirements':
      return <FileText className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'evidence':
      return <Terminal className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'crosswalk':
      return <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'glossary':
      return <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function EntityIcon({ kind }: { kind: ExplorerEntity['kind'] }) {
  switch (kind) {
    case 'framework':
      return <Layers className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />;
    case 'playbook':
      return <Terminal className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />;
    default:
      return <Shield className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />;
  }
}

const FLAGSHIP_FRAMEWORK_ORDER = [
  'nist-800-53-r5',
  'nist-csf-v2',
  'nist-ai-rmf',
  'eu-ai-act',
  'hipaa-security',
  'gdpr',
  'owasp-llm-top10',
  'cmmc-v2',
  'soc2-tsc',
  'iso-27001-2022',
];

function rankTriggerMatch(
  q: string,
  code: string,
  title: string,
  keywords: string[],
): number {
  const codeLower = code.toLowerCase();
  const titleLower = title.toLowerCase();
  if (codeLower === q) return 100;
  if (codeLower.startsWith(q)) return 80;
  if (titleLower === q) return 75;
  if (titleLower.startsWith(q)) return 60;
  if (codeLower.includes(q)) return 45;
  if (titleLower.includes(q)) return 30;
  for (const kw of keywords) {
    if (kw.toLowerCase().includes(q)) return 15;
  }
  return 0;
}

function buildFilteredTriggerGroup(
  label: string,
  entries: Array<{ id: string; code: string; title: string; keywords: string[] }>,
  query: string,
  limit: number,
): TriggerMenuDataGroup<string> | null {
  const trimmed = query.trim().toLowerCase();
  let selected: Array<{ id: string; code: string; title: string; keywords: string[] }>;

  if (!trimmed) {
    selected = entries.slice(0, limit);
  } else {
    const scored = entries
      .map((entry) => ({
        entry,
        score: rankTriggerMatch(trimmed, entry.code, entry.title, entry.keywords),
      }))
      .filter((item) => item.score > 0);
    scored.sort((a, b) => b.score - a.score);
    selected = scored.slice(0, limit).map((item) => item.entry);
  }

  if (selected.length === 0) return null;
  return {
    type: 'group',
    label,
    items: selected.map((entry) => ({
      value: entry.id,
      label: entry.code,
      keywords: entry.keywords,
    })),
  };
}

function findOffsetAt(
  chunks: Array<{ node: Text; text: string }>,
  targetOffset: number,
): { node: Text; offset: number } | null {
  let cursor = 0;
  for (const chunk of chunks) {
    const end = cursor + chunk.text.length;
    if (targetOffset <= end) {
      return {
        node: chunk.node,
        offset: Math.max(0, targetOffset - cursor),
      };
    }
    cursor = end;
  }
  const last = chunks[chunks.length - 1];
  return last ? { node: last.node, offset: last.text.length } : null;
}

function findFirstAutoMatchInValue(
  value: TokenInputValue,
  index: FedRamp20xExplorerIndex,
  suppressed: ReadonlySet<string>,
): PendingAutoToken | null {
  let offset = 0;
  for (const segment of value) {
    if (typeof segment !== 'string') {
      offset += 1;
      continue;
    }
    const matches = findAutoTokenMatches(segment, index, {
      suppressed,
      includeTrailingEnd: false,
    });
    if (matches.length > 0) {
      const first = matches[0];
      const trailingChar = segment[first.end] || '';
      if (trailingChar) {
        return {
          entityId: first.entityId,
          start: offset + first.start,
          end: offset + first.end + 1,
          trailingChar,
        };
      }
    }
    offset += segment.length;
  }
  return null;
}

export function ComplianceHighlightExplorer({
  variant = 'full',
  scope = 'fedramp-20x',
  initialPromptIndex,
  initialSiteCatalog,
  coreCatalogScriptId,
  additionalControlsUrl,
}: ComplianceHighlightExplorerProps) {
  const [coreSiteCatalog] = React.useState<SiteExplorerCatalog | undefined>(() =>
    scope === 'all' ? (initialSiteCatalog ?? readEmbeddedSiteCatalog(coreCatalogScriptId)) : undefined,
  );
  const [siteCatalog, setSiteCatalog] = React.useState<SiteExplorerCatalog | undefined>(
    coreSiteCatalog,
  );
  const [fullIndexState, setFullIndexState] = React.useState<{ builder: FullIndexBuilder } | null>(
    () => (cachedFullIndexBuilder ? { builder: cachedFullIndexBuilder } : null),
  );
  const fullCatalogRequestedRef = React.useRef(false);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const ensureFedRampIndexLoaded = React.useCallback((): Promise<FullIndexBuilder | null> => {
    if (cachedFullIndexBuilder) {
      const builder = cachedFullIndexBuilder;
      setFullIndexState((prev) => prev ?? { builder });
      return Promise.resolve(builder);
    }
    return loadFullIndexBuilder()
      .then((builder) => {
        if (mountedRef.current) {
          setFullIndexState({ builder });
        }
        return builder;
      })
      .catch(() => null);
  }, []);

  const ensureFullCatalogLoaded = React.useCallback(() => {
    void ensureFedRampIndexLoaded();
    if (scope !== 'all' || fullCatalogRequestedRef.current) return;
    fullCatalogRequestedRef.current = true;
    void loadSiteExplorerCatalog(coreSiteCatalog, additionalControlsUrl)
      .then((catalog) => {
        if (mountedRef.current && catalog) {
          setSiteCatalog(catalog);
        }
      })
      .catch(() => {
        // Core catalog passed via initialSiteCatalog / inline script remains available if offline.
        fullCatalogRequestedRef.current = false;
      });
  }, [coreSiteCatalog, additionalControlsUrl, scope, ensureFedRampIndexLoaded]);

  React.useEffect(() => {
    if (scope !== 'all') {
      setSiteCatalog(undefined);
      fullCatalogRequestedRef.current = false;
      void ensureFedRampIndexLoaded();
      return;
    }
    if (coreSiteCatalog) {
      setSiteCatalog((prev) => prev ?? coreSiteCatalog);
      // Only fetch the extra 370KB controls payload & FedRAMP 20x data immediately if deep-linked to `#lookup`.
      if (typeof window !== 'undefined' && explorerRoute().startsWith('#lookup')) {
        ensureFullCatalogLoaded();
      }
      return;
    }
    ensureFullCatalogLoaded();
  }, [coreSiteCatalog, scope, ensureFullCatalogLoaded, ensureFedRampIndexLoaded]);

  const index = React.useMemo(() => {
    const activeCatalog = scope === 'all' ? siteCatalog : undefined;
    if (fullIndexState) {
      return fullIndexState.builder(activeCatalog);
    }
    return buildSiteOnlyExplorerIndex(activeCatalog);
  }, [scope, siteCatalog, fullIndexState]);

  const examplePrompts = React.useMemo(
    () => (scope === 'all' ? SITE_EXAMPLE_PROMPTS : EXAMPLE_PROMPTS),
    [scope],
  );

  const [draft, setDraft] = React.useState<TokenInputValue>(() => {
    const prompts = scope === 'all' ? SITE_EXAMPLE_PROMPTS : EXAMPLE_PROMPTS;
    if (
      typeof initialPromptIndex === 'number' &&
      prompts[initialPromptIndex]
    ) {
      return prompts[initialPromptIndex].createValue(index);
    }
    return [];
  });
  const [submittedBrief, setSubmittedBrief] = React.useState<SubmittedBriefState | null>(null);
  const [mappingRequest, setMappingRequest] = React.useState<MappingRequest | null>(null);
  const route = React.useSyncExternalStore(subscribeToRoute, explorerRoute, () => '');
  const browsing = scope === 'all' && route.startsWith('#mappings');
  const comparison = React.useMemo(() => {
    const ids = scope === 'all' ? comparisonIdsFromHash(route) : null;
    if (ids === null) return null;
    return ids.map(id => index.byId.get(`fw:${id}`))
      .filter((fw): fw is FrameworkEntity => fw?.kind === 'framework' && fw.controlCount > 0)
      .slice(0, MAX_COMPARISON_FRAMEWORKS);
  }, [index, route, scope]);

  React.useEffect(() => {
    if (scope !== 'all') return;
    const shell = document.getElementById('myctrl-explorer-shell');
    if (!shell) return;
    if (browsing) shell.setAttribute('data-explorer-mode', 'mappings');
    else if (comparison) shell.setAttribute('data-explorer-mode', 'compare');
    else shell.removeAttribute('data-explorer-mode');
  }, [browsing, comparison, scope]);
  const draftParsed = React.useMemo(() => parseComposerValue(draft, index), [draft, index]);
  const value = React.useMemo(() => {
    if (!comparison) return draft;
    const draftIds = frameworkComparisonIds(draftParsed);
    if (draftIds?.length === comparison.length && draftIds.every((id, i) => id === comparison[i].frameworkId)) {
      return draft;
    }
    const tokens: TokenInputValue = [createCommandToken('compare'), ' '];
    comparison.forEach((fw, i) => {
      if (i > 0) tokens.push(' vs ');
      tokens.push(createEntityToken(fw));
    });
    return tokens;
  }, [comparison, draft, draftParsed]);
  const [comparePairIds, setComparePairIds] = React.useState<[string, string] | null>(null);
  const [underlineBoxes, setUnderlineBoxes] = React.useState<TopicRectBox[]>([]);
  const [inlineState, setInlineState] = React.useState<
    (InlineAutocompleteResult & { highlightIndex: number }) | null
  >(null);

  const composerContainerRef = React.useRef<HTMLDivElement | null>(null);
  const composerRef = React.useRef<HTMLDivElement | null>(null);
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const suppressedRef = React.useRef<Set<string>>(new Set());
  const pendingAutoTokenRef = React.useRef<PendingAutoToken | null>(null);
  const inlineStateRef = React.useRef<(InlineAutocompleteResult & { highlightIndex: number }) | null>(null);
  const dismissedInlineKeyRef = React.useRef<string | null>(null);
  const underlineRetryRafRef = React.useRef<number | null>(null);

  inlineStateRef.current = inlineState;
  const inlineAutocomplete = inlineState;
  const inlineHighlightIndex = inlineState?.highlightIndex ?? 0;

  const tokenController = React.useMemo(() => createTokenInputController(), []);
  const triggerMenuController = React.useMemo(() => createTriggerMenuController(), []);
  const popoverController = React.useMemo(
    () => createPopoverController<TokenPopoverPayload>(),
    [],
  );

  React.useEffect(() => {
    if (scope !== 'all' || !route.startsWith('#lookup')) return;
    const params = new URLSearchParams(route.split('?')[1]);
    const framework = params.get('framework'), id = params.get('control');
    if (framework && id) {
      const question = `Crosswalk ${framework} ${id}`;
      setDraft([question]);
      setMappingRequest({ question, hints: [{ frameworkId: framework, controlId: id }] });
    } else {
      setDraft([createCommandToken('crosswalk'), ' ']);
      setMappingRequest(null);
      tokenController.focus({ at: 'end' });
    }
    setSubmittedBrief(null);
  }, [scope, route, tokenController]);

  React.useEffect(() => {
    if (scope !== 'all') return;
    function onVoice(event: Event) {
      const request = (event as CustomEvent<MappingRequest>).detail;
      navigateExplorer();
      setDraft([request.question]);
      setMappingRequest(request);
      setSubmittedBrief(null);
    }
    function onVoiceCompare(event: Event) {
      const { question, respond } = (event as CustomEvent<SpokenFrameworkComparison>).detail;
      const { value: tokens } = autoTokenizeValue([question], index, { includeTrailingEnd: true });
      const spoken = parseComposerValue(tokens, index);
      const ids = frameworkComparisonIds(spoken);
      if (!ids) return;
      if (ids.length > MAX_COMPARISON_FRAMEWORKS) {
        respond('Choose up to three frameworks to compare.');
        return;
      }
      setDraft(tokens);
      setMappingRequest(null);
      setSubmittedBrief(null);
      compareFrameworks(ids);
      respond(spoken.entities.filter(fw => fw.kind === 'framework').map(fw =>
        `${fw.title} has ${fw.controlCount} ${fw.itemLabel}.`).join(' ') || 'Choose a framework in Explore to start comparing.');
    }
    document.addEventListener(VOICE_MAPPING_EVENT, onVoice);
    document.addEventListener(VOICE_FRAMEWORK_COMPARISON_EVENT, onVoiceCompare);
    return () => {
      document.removeEventListener(VOICE_MAPPING_EVENT, onVoice);
      document.removeEventListener(VOICE_FRAMEWORK_COMPARISON_EVENT, onVoiceCompare);
    };
  }, [scope, index]);

  const parsed = React.useMemo(
    () => value === draft ? draftParsed : parseComposerValue(value, index),
    [draft, draftParsed, index, value],
  );
  const comparisonBrief = React.useMemo(() => comparison?.length === 2
    ? buildDeterministicBrief({ ...parsed, command: 'compare' }, index)
    : null, [comparison, parsed, index]);

  const excludeEntityIds = React.useMemo(
    () => new Set(parsed.entityIds),
    [parsed.entityIds],
  );

  const slashItems = React.useMemo<TriggerMenuDataItem<string>[]>(
    () =>
      SLASH_COMMANDS.map((cmd) => ({
        value: cmd.id,
        label: cmd.label,
        keywords: [cmd.hint, cmd.description],
      })),
    [],
  );

  const loadEntityGroups = React.useCallback(
    (query: string): TriggerMenuDataGroup<string>[] => {
      const procEntries = index.processes.map((proc) => ({
        id: proc.id,
        code: proc.code,
        title: proc.title,
        keywords: [proc.title, proc.subtitle, `FRR-${proc.code}`],
      }));
      const familyEntries = index.families.map((fam) => ({
        id: fam.id,
        code: fam.code,
        title: fam.title,
        keywords: [fam.title, fam.subtitle],
      }));
      const ksiEntries = index.ksis.map((ksi) => ({
        id: ksi.id,
        code: ksi.code,
        title: ksi.title,
        keywords: [
          ksi.title,
          ksi.familyName,
          ...(ksi.fka ? [ksi.fka] : []),
          ...ksi.relatedControls,
        ],
      }));

      if (scope !== 'all') {
        const groups = [
          buildFilteredTriggerGroup('FRMR Processes', procEntries, query, 20),
          buildFilteredTriggerGroup('KSI Families', familyEntries, query, 20),
          buildFilteredTriggerGroup('FedRAMP 20x KSIs', ksiEntries, query, 50),
        ];
        return groups.filter((g): g is TriggerMenuDataGroup<string> => g !== null);
      }

      const orderedFrameworks = [...index.frameworks].sort((a, b) => {
        const aIdx = FLAGSHIP_FRAMEWORK_ORDER.indexOf(a.frameworkId);
        const bIdx = FLAGSHIP_FRAMEWORK_ORDER.indexOf(b.frameworkId);
        const aRank = aIdx === -1 ? 999 : aIdx;
        const bRank = bIdx === -1 ? 999 : bIdx;
        return aRank - bRank || b.controlCount - a.controlCount;
      });

      const fwEntries = orderedFrameworks.map((fw) => ({
        id: fw.id,
        code: fw.code,
        title: fw.title,
        keywords: [fw.title, fw.frameworkId, fw.subtitle, ...fw.tags],
      }));
      const playbookEntries = index.playbooks.map((pb) => ({
        id: pb.id,
        code: pb.code,
        title: pb.title,
        keywords: [pb.title, pb.vendor ?? '', pb.category, pb.subtitle],
      }));

      // On empty query, show a balanced mix of controls + OWASP Top 10 items.
      const orderedControls = !query.trim()
        ? [
            ...index.controls.filter((c) => !c.isRiskList).slice(0, 4),
            ...index.controls.filter((c) => c.isRiskList).slice(0, 4),
          ]
        : index.controls;

      const controlEntries = orderedControls.map((ctrl) => ({
        id: ctrl.id,
        code: ctrl.code,
        title: ctrl.title,
        keywords: [ctrl.title, ctrl.frameworkName, ctrl.familyName, ctrl.subtitle],
      }));

      const groups = [
        buildFilteredTriggerGroup('Frameworks & Risk Lists', fwEntries, query, 8),
        buildFilteredTriggerGroup('Playbooks', playbookEntries, query, 8),
        buildFilteredTriggerGroup('Controls & OWASP Risks', controlEntries, query, 8),
        buildFilteredTriggerGroup('FedRAMP 20x KSIs', ksiEntries, query, 8),
        buildFilteredTriggerGroup('FRMR Processes', procEntries, query, 6),
        buildFilteredTriggerGroup('KSI Families', familyEntries, query, 6),
      ];
      return groups.filter((g): g is TriggerMenuDataGroup<string> => g !== null);
    },
    [index, scope],
  );

  const triggers = React.useMemo<TriggerDefinition<string>[]>(
    () => [
      {
        char: '/',
        boundary: 'word',
        type: 'command',
        items: slashItems,
        filter: 'contains',
        insert: (item) => ({
          type: 'command',
          value: String(item.value),
          label: item.label,
        }),
      },
      {
        char: '@',
        boundary: 'word',
        spaces: 2,
        type: 'entity',
        items: loadEntityGroups,
        insert: (item) => {
          const entity = index.byId.get(String(item.value));
          return {
            type: 'entity',
            value: String(item.value),
            label: entity ? entity.code : item.label,
            data: entity
              ? { kind: entity.kind, accent: entity.accent, title: entity.title }
              : undefined,
          };
        },
      },
    ],
    [index, loadEntityGroups, slashItems],
  );

  // Commit deferred auto-tokenization right after controlled value renders
  React.useEffect(() => {
    const pending = pendingAutoTokenRef.current;
    if (!pending) return;
    pendingAutoTokenRef.current = null;

    const entity = index.byId.get(pending.entityId);
    if (!entity) return;

    tokenController.insert(
      [createEntityToken(entity), pending.trailingChar],
      { at: { start: pending.start, end: pending.end }, reason: 'imperative' },
    );
  }, [index, tokenController, value]);

  // Measure pixel positions of matched topics/glossary terms inside TokenInputEditor
  const measureUnderlines = React.useCallback(() => {
    if (typeof document === 'undefined') return;
    const composerEl = composerRef.current;
    if (!composerEl) {
      setUnderlineBoxes([]);
      return;
    }

    const editorEl = composerEl.querySelector('[data-slot="token-input-editor"]') as HTMLElement | null;
    if (!editorEl) {
      setUnderlineBoxes([]);
      return;
    }

    // Defer measuring until @ui-sdk/react's <Tokens> portal has mounted non-zero chip widths
    // into every token host so text runs are not measured before chips claim layout width.
    const tokenHosts = editorEl.querySelectorAll('[data-slot="token-input-host"], [data-token-id]');
    for (let i = 0; i < tokenHosts.length; i++) {
      if (tokenHosts[i].getBoundingClientRect().width === 0) {
        if (underlineRetryRafRef.current === null) {
          underlineRetryRafRef.current = window.requestAnimationFrame(() => {
            underlineRetryRafRef.current = null;
            measureUnderlines();
          });
        }
        return;
      }
    }

    type TextRun = Array<{ node: Text; text: string }>;
    const runs: TextRun[] = [];
    let currentRun: TextRun = [];

    const flushRun = () => {
      if (currentRun.length > 0) {
        runs.push(currentRun);
        currentRun = [];
      }
    };

    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        if (text.length > 0) {
          currentRun.push({ node: node as Text, text });
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (el.getAttribute('data-slot') === 'token-input-host' || el.hasAttribute('data-token-id')) {
        flushRun();
        return;
      }
      if (el.tagName === 'BR') {
        flushRun();
        return;
      }
      const isBlock = el !== editorEl && (el.tagName === 'DIV' || el.tagName === 'P');
      if (isBlock) flushRun();
      for (let i = 0; i < el.childNodes.length; i++) {
        visit(el.childNodes[i]);
      }
      if (isBlock) flushRun();
    };

    visit(editorEl);
    flushRun();

    const originRect = (overlayRef.current ?? composerEl).getBoundingClientRect();
    const boxes: TopicRectBox[] = [];

    for (const run of runs) {
      const runText = run.map((chunk) => chunk.text).join('');
      const topicMatches = findTopicMatches(runText, index);
      if (topicMatches.length === 0) continue;

      for (const match of topicMatches) {
        const startPos = findOffsetAt(run, match.start);
        const endPos = findOffsetAt(run, match.end);
        if (!startPos || !endPos) continue;

        try {
          const range = document.createRange();
          range.setStart(startPos.node, startPos.offset);
          range.setEnd(endPos.node, endPos.offset);
          const rects = range.getClientRects();
          for (let i = 0; i < rects.length; i++) {
            const rect = rects[i];
            if (rect.width < 6 || rect.height <= 0) continue;
            boxes.push({
              left: rect.left - originRect.left,
              top: rect.top - originRect.top,
              width: rect.width,
              height: rect.height,
            });
          }
        } catch {
          // Ignore transient DOM range errors during concurrent edits.
        }
      }
    }

    setUnderlineBoxes((prev) => {
      if (
        prev.length === boxes.length &&
        prev.every((box, i) => {
          const next = boxes[i];
          return (
            Math.abs(box.left - next.left) < 0.5 &&
            Math.abs(box.top - next.top) < 0.5 &&
            Math.abs(box.width - next.width) < 0.5 &&
            Math.abs(box.height - next.height) < 0.5
          );
        })
      ) {
        return prev;
      }
      return boxes;
    });
  }, [index]);

  React.useLayoutEffect(() => {
    measureUnderlines();
    if (typeof window === 'undefined') return;
    const raf = window.requestAnimationFrame(() => measureUnderlines());
    return () => window.cancelAnimationFrame(raf);
  }, [measureUnderlines, value]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const composerEl = composerRef.current;
    if (!composerEl) return;

    let cancelled = false;
    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (cancelled || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!cancelled) measureUnderlines();
      });
    };

    const editorEl = composerEl.querySelector('[data-slot="token-input-editor"]');
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleMeasure)
        : null;
    resizeObserver?.observe(composerEl);
    if (editorEl) {
      resizeObserver?.observe(editorEl);
      editorEl.addEventListener('scroll', scheduleMeasure, { passive: true });
    }

    const mutationObserver =
      editorEl && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(scheduleMeasure)
        : null;
    if (editorEl && mutationObserver) {
      mutationObserver.observe(editorEl, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    window.addEventListener('resize', scheduleMeasure);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(scheduleMeasure);
    }

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (editorEl) {
        editorEl.removeEventListener('scroll', scheduleMeasure);
      }
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [measureUnderlines]);

  const closeInlineAutocomplete = React.useCallback((dismissKey?: string | null) => {
    if (dismissKey !== undefined) {
      dismissedInlineKeyRef.current = dismissKey;
    }
    inlineStateRef.current = null;
    setInlineState(null);
  }, []);

  const recomputeInlineAutocomplete = React.useCallback(() => {
    const editor = tokenController.editor;
    if (triggerMenuController.isOpen() || editor.composing()) {
      closeInlineAutocomplete();
      return;
    }
    const sel = editor.selection();
    if (!sel || sel.start !== sel.end) {
      closeInlineAutocomplete();
      return;
    }
    const before = editor.textBefore(60);
    if (!before) {
      closeInlineAutocomplete();
      return;
    }

    const match = findInlineAutocomplete(before.text, before.offset, index, {
      limit: 8,
      excludeIds: excludeEntityIds,
    });
    if (!match) {
      closeInlineAutocomplete(null);
      return;
    }

    const matchKey = `${match.start}:${match.query}`;
    if (dismissedInlineKeyRef.current === matchKey) {
      closeInlineAutocomplete();
      return;
    }

    dismissedInlineKeyRef.current = null;
    setInlineState((prev) => {
      const shouldReset =
        !prev ||
        prev.query !== match.query ||
        prev.items[0]?.id !== match.items[0]?.id;
      const clampedIndex = shouldReset
        ? 0
        : Math.min(prev.highlightIndex, Math.max(0, match.items.length - 1));
      const next = { ...match, highlightIndex: clampedIndex };
      inlineStateRef.current = next;
      return next;
    });
  }, [closeInlineAutocomplete, excludeEntityIds, index, tokenController, triggerMenuController]);

  const selectInlineEntity = React.useCallback(
    (entity: ExplorerEntity) => {
      const active = inlineStateRef.current;
      if (!active) return;

      suppressedRef.current.delete(entity.code.toLowerCase());
      suppressedRef.current.delete(entity.id.toLowerCase());
      pendingAutoTokenRef.current = null;
      closeInlineAutocomplete(null);

      tokenController.insert([createEntityToken(entity), ' '], {
        at: { start: active.start, end: active.end },
        reason: 'item-press',
      });
      tokenController.editor.element?.focus();
    },
    [closeInlineAutocomplete, tokenController],
  );

  React.useEffect(() => {
    const unsubscribe = tokenController.editor.subscribe((change) => {
      if (change.type === 'input') {
        dismissedInlineKeyRef.current = null;
      }
      recomputeInlineAutocomplete();
    });
    return unsubscribe;
  }, [recomputeInlineAutocomplete, tokenController]);

  React.useEffect(() => {
    recomputeInlineAutocomplete();
  }, [recomputeInlineAutocomplete]);

  React.useEffect(() => {
    return () => {
      if (underlineRetryRafRef.current !== null) {
        window.cancelAnimationFrame(underlineRetryRafRef.current);
        underlineRetryRafRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const composerEl = composerRef.current;
    if (!composerEl) return;

    const handleCaptureKeyDown = (event: KeyboardEvent) => {
      const active = inlineStateRef.current;
      if (!active || active.items.length === 0 || triggerMenuController.isOpen() || tokenController.editor.composing()) {
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setInlineState((prev) => {
          if (!prev || prev.items.length === 0) return prev;
          const next = { ...prev, highlightIndex: (prev.highlightIndex + 1) % prev.items.length };
          inlineStateRef.current = next;
          return next;
        });
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setInlineState((prev) => {
          if (!prev || prev.items.length === 0) return prev;
          const next = {
            ...prev,
            highlightIndex: (prev.highlightIndex - 1 + prev.items.length) % prev.items.length,
          };
          inlineStateRef.current = next;
          return next;
        });
        return;
      }

      if (
        event.key === 'Tab' ||
        (event.key === 'Enter' &&
          !event.shiftKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey)
      ) {
        const chosen = active.items[active.highlightIndex] ?? active.items[0];
        if (chosen) {
          // An exact framework name completes a comparison question. Let Enter
          // submit it on the first press. Tab still inserts the suggestion.
          if (event.key === 'Enter' && scope === 'all' && active.highlightIndex === 0
            && chosen.kind === 'framework' && isComparisonQuestion(parsed.plainText)
            && findAutoTokenMatches(active.query, index, { includeTrailingEnd: true }).some(match =>
              match.entityId === chosen.id && match.start === 0 && match.end === active.query.length)) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          selectInlineEntity(chosen);
        }
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeInlineAutocomplete(`${active.start}:${active.query}`);
      }
    };

    const handleDocumentPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (composerContainerRef.current && !composerContainerRef.current.contains(target)) {
        const active = inlineStateRef.current;
        closeInlineAutocomplete(active ? `${active.start}:${active.query}` : undefined);
      }
    };

    composerEl.addEventListener('keydown', handleCaptureKeyDown, true);
    document.addEventListener('pointerdown', handleDocumentPointerDown);
    return () => {
      composerEl.removeEventListener('keydown', handleCaptureKeyDown, true);
      document.removeEventListener('pointerdown', handleDocumentPointerDown);
    };
  }, [closeInlineAutocomplete, index, parsed.plainText, scope, selectInlineEntity, tokenController, triggerMenuController]);

  const applyProgrammaticValue = React.useCallback((nextValue: TokenInputValue) => {
    if (comparison) navigateExplorer();
    setMappingRequest(null);
    pendingAutoTokenRef.current = null;
    setSubmittedBrief(null);
    const nextParsed = parseComposerValue(nextValue, index);
    if (!nextParsed.hasContent) {
      suppressedRef.current.clear();
      setComparePairIds(null);
    }
    setDraft(nextValue);
  }, [comparison, index]);

  const handleValueChange = React.useCallback(
    (nextValue: TokenInputValue, details: TokenInputValueChangeDetails) => {
      if (comparison) navigateExplorer();
      pendingAutoTokenRef.current = null;
      setSubmittedBrief(null);

      setMappingRequest(null);
      const nextParsed = parseComposerValue(nextValue, index);
      if (!nextParsed.hasContent) {
        suppressedRef.current.clear();
        setComparePairIds(null);
      }

      if (details.removed.length > 0) {
        for (const removed of details.removed) {
          suppressedRef.current.add(removed.label.toLowerCase());
          suppressedRef.current.add(removed.value.toLowerCase());
        }
        popoverController.close();
      }

      if (details.reason === 'paste') {
        const tokenized = autoTokenizeValue(nextValue, index, {
          suppressed: suppressedRef.current,
          includeTrailingEnd: true,
        });
        setDraft(tokenized.value);
        return;
      }

      if (details.reason === 'input-change') {
        const pending = findFirstAutoMatchInValue(nextValue, index, suppressedRef.current);
        pendingAutoTokenRef.current = pending ?? null;
      }

      setDraft(nextValue);
    },
    [comparison, index, popoverController],
  );

  const handleSubmit = React.useCallback(
    (submitValue?: TokenInputValue) => {
      closeInlineAutocomplete(null);
      const rawValue = submitValue ?? value;
      const tokenized = autoTokenizeValue(rawValue, index, {
        suppressed: suppressedRef.current,
        includeTrailingEnd: true,
      });
      const targetValue = tokenized.value;
      if (tokenized.changed) {
        pendingAutoTokenRef.current = null;
        setDraft(targetValue);
      }
      const targetParsed = parseComposerValue(targetValue, index);
      if (!targetParsed.hasContent) return;
      popoverController.close();
      if (scope === 'all') {
        const specificFedRampBrief = targetParsed.entities.some(e => e.kind === 'family' || e.kind === 'frmr-process')
          && !targetParsed.entities.some(e => e.kind === 'control' || e.kind === 'ksi');
        if (!specificFedRampBrief && (targetParsed.command === 'crosswalk' || (!targetParsed.command && isMappingQuestion(targetParsed.plainText)))) {
          navigateExplorer();
          setSubmittedBrief(null);
          setMappingRequest({
            question: targetParsed.plainText,
            hints: targetParsed.entities.filter(e => e.kind === 'control').map(e => ({ frameworkId: e.frameworkId, controlId: e.controlId })),
          });
          return;
        }
        setMappingRequest(null);
        const ids = frameworkComparisonIds(targetParsed);
        if (ids !== null) {
          setSubmittedBrief(null);
          if (ids.length <= MAX_COMPARISON_FRAMEWORKS) compareFrameworks(ids);
          return;
        }
        navigateExplorer();
      }
      const submitPair =
        targetParsed.command === 'compare'
          ? resolveComparePair(targetParsed.entities, comparePairIds)
          : null;
      const submitPairIds = submitPair
        ? ([submitPair[0].id, submitPair[1].id] as [string, string])
        : null;
      setSubmittedBrief({
        brief: buildDeterministicBrief(targetParsed, index, {
          comparePairIds: submitPairIds,
        }),
        primaryEntity: submitPair ? submitPair[0] : targetParsed.entities[0],
      });
    },
    [closeInlineAutocomplete, comparePairIds, index, popoverController, value, scope],
  );

  const applyPrompt = React.useCallback(
    (nextValue: TokenInputValue, autoSubmit = false) => {
      suppressedRef.current.clear();
      pendingAutoTokenRef.current = null;
      dismissedInlineKeyRef.current = null;
      closeInlineAutocomplete(null);
      setComparePairIds(null);
      popoverController.close();
      setDraft(nextValue);
      if (autoSubmit || (scope === 'all' && frameworkComparisonIds(parseComposerValue(nextValue, index)) !== null)) {
        handleSubmit(nextValue);
      } else {
        setMappingRequest(null);
        setSubmittedBrief(null);
      }
      tokenController.focus({ at: 'end' });
    },
    [closeInlineAutocomplete, handleSubmit, index, popoverController, scope, tokenController],
  );

  const insertEntity = React.useCallback(
    (entity: ExplorerEntity) => {
      suppressedRef.current.delete(entity.code.toLowerCase());
      suppressedRef.current.delete(entity.id.toLowerCase());
      if (parsed.entityIds.includes(entity.id)) {
        tokenController.focus({ at: 'end' });
        return;
      }
      tokenController.insert(createEntityToken(entity), { at: 'end', reason: 'imperative' });
      tokenController.focus({ at: 'end' });
    },
    [parsed.entityIds, tokenController],
  );

  const handleClear = React.useCallback(() => {
    if (scope === 'all') navigateExplorer();
    setMappingRequest(null);
    suppressedRef.current.clear();
    pendingAutoTokenRef.current = null;
    dismissedInlineKeyRef.current = null;
    closeInlineAutocomplete(null);
    setComparePairIds(null);
    popoverController.close();
    setSubmittedBrief(null);
    setDraft([]);
    tokenController.focus({ at: 'start' });
  }, [closeInlineAutocomplete, popoverController, scope, tokenController]);

  const renderToken = React.useCallback(
    (token: Token) => {
      if (token.type === 'command') {
        return (
          <TokenInputToken className="border-primary/40 bg-primary/15 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
            <span>/{token.label}</span>
            <TokenInputTokenRemove aria-label={`Remove /${token.label}`}>
              <X className="h-3 w-3" />
            </TokenInputTokenRemove>
          </TokenInputToken>
        );
      }

      const entity = resolveEntityFromToken(token, index);
      const accent = getAccentStyle(entity?.accent ?? 'blue');

      return (
        <TokenInputToken
          className={cn('cursor-pointer px-2 py-0.5 font-mono text-xs font-semibold', accent.pill)}
          onClick={(event: React.MouseEvent<HTMLSpanElement>) => {
            if (!entity || !token.id) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-slot="token-input-token-remove"]')) return;
            event.preventDefault();
            popoverController.open({
              payload: { tokenId: token.id, entity },
              anchor: event.currentTarget,
            });
          }}
          title={entity ? `${entity.title} (click to inspect)` : token.label}
        >
          <EntityIcon kind={entity?.kind ?? 'ksi'} />
          <span>{token.label}</span>
          <TokenInputTokenRemove aria-label={`Remove ${token.label}`}>
            <X className="h-3 w-3" />
          </TokenInputTokenRemove>
        </TokenInputToken>
      );
    },
    [index, popoverController],
  );

  const renderTriggerMenuList = React.useCallback(
    (state: TriggerMenuContentState) => {
      if (state.trigger === '/') {
        return state.items.map((entry) => {
          if (typeof entry === 'string' || ('type' in entry && entry.type !== undefined)) {
            return null;
          }
          const cmd = SLASH_COMMANDS.find((c) => c.id === entry.value);
          return (
            <TriggerMenuItem
              key={String(entry.value)}
              value={String(entry.value)}
              label={entry.label}
              keywords={entry.keywords}
            >
              <TriggerMenuItemIcon>
                {cmd ? <CommandIcon command={cmd.id} /> : <Slash className="h-3.5 w-3.5" />}
              </TriggerMenuItemIcon>
              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-foreground">
                  /{entry.label}
                </span>
                {cmd && (
                  <span className="truncate text-xs text-muted-foreground">{cmd.hint}</span>
                )}
              </div>
            </TriggerMenuItem>
          );
        });
      }

      return state.items.map((entry, idx) => {
        if (typeof entry === 'object' && 'type' in entry && entry.type === 'group') {
          return (
            <TriggerMenuGroup key={entry.label ?? `group-${idx}`}>
              {entry.label && <TriggerMenuGroupLabel>{entry.label}</TriggerMenuGroupLabel>}
              {entry.items.map((child) => {
                if (typeof child === 'string') return null;
                const entity = index.byId.get(String(child.value));
                const accent = getAccentStyle(entity?.accent ?? 'blue');
                return (
                  <TriggerMenuItem
                    key={String(child.value)}
                    value={String(child.value)}
                    label={child.label}
                    keywords={child.keywords}
                  >
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                        accent.badge,
                      )}
                    >
                      {child.label}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {entity?.title ?? ''}
                    </span>
                  </TriggerMenuItem>
                );
              })}
            </TriggerMenuGroup>
          );
        }
        return null;
      });
    },
    [index],
  );

  const isEmpty = !parsed.hasContent;
  const showCompareHint = !comparison && parsed.command === 'compare' && parsed.entities.length < 2;
  const overComparisonLimit = scope === 'all' && (frameworkComparisonIds(parsed)?.length ?? 0) > MAX_COMPARISON_FRAMEWORKS;
  const showStage =
    parsed.entities.length > 0 ||
    parsed.glossaryTerms.length > 0 ||
    parsed.topics.length > 0;

  return (
    <div className={cn('space-y-5', variant === 'embedded' && 'rounded-xl border border-border/70 bg-card/40 p-4 sm:p-5')}>
      {variant === 'embedded' && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            FedRAMP 20x Explorer
          </h2>
          <a
            href="/explore"
            className="inline-flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
          >
            <span>Full view</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Composer Box */}
      <div className="space-y-2.5">
        <div
          ref={composerContainerRef}
          className="relative"
          onFocusCapture={ensureFullCatalogLoaded}
          onPointerDownCapture={ensureFullCatalogLoaded}
        >
          <div
            ref={composerRef}
            className={cn(
              'relative flex items-end gap-2 rounded-2xl border border-border bg-card shadow-sm transition-all',
              'focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/15',
            )}
          >
            {/* Floating topic underline/tint layer behind the editor text */}
            <div ref={overlayRef} className="explorer-topic-underlines" aria-hidden="true">
              {underlineBoxes.map((box, idx) => (
                <React.Fragment key={idx}>
                  <span
                    className="explorer-topic-underline-tint"
                    style={{
                      left: box.left - 1,
                      top: box.top,
                      width: box.width + 2,
                      height: box.height,
                    }}
                  />
                  <span
                    className="explorer-topic-underline-bar"
                    style={{
                      left: box.left,
                      top: box.top + box.height - 2,
                      width: box.width,
                    }}
                  />
                </React.Fragment>
              ))}
            </div>

            <div className="relative z-10 min-w-0 flex-1">
              <TokenInput
                value={value}
                onValueChange={handleValueChange}
                onSubmit={(submitVal) => handleSubmit(submitVal)}
                controller={tokenController}
                tokenDeletion="revert"
                copy="label"
                renderToken={renderToken}
              >
                <TokenInputEditor
                  aria-label={
                    scope === 'all'
                      ? 'Explore frameworks, controls, OWASP risks, playbooks, and FedRAMP 20x KSIs'
                      : 'Explore FedRAMP 20x KSIs, FRMR requirements, and defined terms'
                  }
                  placeholder={
                    scope === 'all'
                      ? 'Ask about controls, compare frameworks, or find a mapping…'
                      : 'Search KSI-IAM-APM, VDR, or /compare...'
                  }
                  className="min-h-[56px] max-h-56 overflow-y-auto px-4 py-4 text-[15px] leading-6"
                />
                <TriggerMenu
                  triggers={triggers}
                  controller={triggerMenuController}
                  autoHighlight
                  onOpenChange={(open) => {
                    if (open) closeInlineAutocomplete();
                  }}
                >
                  <TriggerMenuContent sideOffset={8}>
                    <TriggerMenuEmpty>
                      {scope === 'all'
                        ? 'No matching framework, control, playbook, or command'
                        : 'No matching FedRAMP 20x control or command'}
                    </TriggerMenuEmpty>
                    <TriggerMenuList>{renderTriggerMenuList}</TriggerMenuList>
                  </TriggerMenuContent>
                </TriggerMenu>
              </TokenInput>
            </div>

            <div className="relative z-10 flex items-center gap-1.5 pb-3 pr-2.5 shrink-0">
              {scope === 'all' && (
                <Button type="button" variant="ghost" size="icon" aria-label="Ask Explore by voice" title="Ask by voice"
                  data-ai-chat-trigger="" data-ai-tab="voice">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              {!isEmpty && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleClear}
                  aria-label="Clear query"
                  title="Clear"
                  className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                disabled={isEmpty}
                onClick={() => handleSubmit()}
                aria-label="Submit query"
                title="Submit (Enter)"
                className="h-8 w-8 rounded-full shrink-0"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {inlineAutocomplete && inlineAutocomplete.items.length > 0 && (
            <div
              role="listbox"
              aria-label="Matching controls, frameworks, and playbooks"
              className="absolute left-0 right-0 top-full z-50 mt-2 max-h-72 overflow-y-auto rounded-xl border border-border bg-card p-1.5 text-foreground shadow-xl scrollbar-thin"
            >
              <div className="flex items-center justify-between px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Suggestions</span>
                <span className="hidden sm:inline font-sans font-normal normal-case tracking-normal text-[11px]">
                  Enter or Tab to insert
                </span>
              </div>
              <div className="space-y-0.5">
                {inlineAutocomplete.items.map((entity, idx) => {
                  const accent = getAccentStyle(entity.accent);
                  const isHighlighted = idx === inlineHighlightIndex;
                  return (
                    <button
                      key={entity.id}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectInlineEntity(entity);
                      }}
                      onMouseEnter={() =>
                        setInlineState((prev) => {
                          if (!prev) return prev;
                          const next = { ...prev, highlightIndex: idx };
                          inlineStateRef.current = next;
                          return next;
                        })
                      }
                      className={cn(
                        'flex w-full cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm outline-none transition-colors',
                        isHighlighted ? 'bg-muted text-foreground' : 'hover:bg-muted/70',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                          accent.badge,
                        )}
                      >
                        {entity.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                        {entity.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {entity.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Helpful contextual status or hint */}
        {overComparisonLimit ? (
          <p className="pl-1 text-xs text-muted-foreground" role="status">Choose up to three frameworks to compare.</p>
        ) : showCompareHint ? (
          <p className="text-xs text-muted-foreground pl-1" role="status">
            {scope === 'all'
              ? parsed.entities.length === 0
                ? 'Select two frameworks, controls, playbooks, or KSIs to compare (e.g. EU AI Act vs NIST AI RMF).'
                : 'Add one more framework, control, playbook, or KSI to compare.'
              : parsed.entities.length === 0
                ? 'Select two KSIs or FRMR processes to compare (e.g. KSI-IAM-APM vs KSI-IAM-JIT).'
                : 'Add one more KSI or FRMR process to compare.'}
          </p>
        ) : null}

        {/* Empty-state example chips & keyboard tip */}
        {isEmpty && !browsing && !comparison && (
          <div className="explorer-empty-prompts space-y-2.5 pt-1">
            <Toolbar
              aria-label={
                scope === 'all' ? 'Example GRC queries' : 'Example FedRAMP 20x compliance queries'
              }
              className="flex-wrap"
            >
              {examplePrompts.map((example) => (
                <ToolbarButton
                  key={example.id}
                  type="button"
                  onClick={() => {
                    ensureFullCatalogLoaded();
                    const needsFedRamp = scope === 'fedramp-20x' || example.id === 'fedramp-20x-apm';
                    if (needsFedRamp && !cachedFullIndexBuilder) {
                      void ensureFedRampIndexLoaded().then((builder) => {
                        if (!mountedRef.current) return;
                        const nextIndex = builder
                          ? builder(scope === 'all' ? siteCatalog : undefined)
                          : index;
                        applyPrompt(example.createValue(nextIndex));
                      });
                      return;
                    }
                    applyPrompt(example.createValue(index));
                  }}
                >
                  <span>{example.label}</span>
                </ToolbarButton>
              ))}
            </Toolbar>
            <p className="text-xs text-muted-foreground pl-1">
              {scope === 'all' ? (
                <>
                  Start typing any control, framework, or playbook, or use{' '}
                  <span className="font-mono text-foreground/80">/</span> for commands and{' '}
                  <span className="font-mono text-foreground/80">@</span> to browse.
                </>
              ) : (
                <>
                  Type <span className="font-mono text-foreground/80">/</span> for commands or{' '}
                  <span className="font-mono text-foreground/80">@</span> for KSIs and FRMR processes.
                </>
              )}
            </p>
          </div>
        )}
      </div>

      {scope === 'all' && (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <a href={comparison ? '/explore/#ask' : FRAMEWORK_COMPARISON_URL} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            {comparison ? 'Close comparison' : 'Compare frameworks'}
          </a>
          <a href={browsing ? '/explore/#ask' : MAPPING_BROWSER_URL} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            {browsing ? 'Close mappings' : 'Browse mappings'}
          </a>
        </div>
      )}
      {comparison && (
        <React.Suspense fallback={<div className="min-h-[24rem]" role="status"><p className="text-sm text-muted-foreground">Loading comparison…</p></div>}>
          <FrameworkComparison frameworks={index.frameworks} selected={comparison} onChange={compareFrameworks} />
          {comparisonBrief && (
            <details className="space-y-2 text-sm">
              <summary className="w-fit cursor-pointer text-muted-foreground">Comparison brief</summary>
              <DeterministicBriefCard brief={comparisonBrief} primaryEntity={comparison[0]} />
            </details>
          )}
        </React.Suspense>
      )}
      {browsing && (
        <React.Suspense fallback={<div className="min-h-[24rem]" role="status"><p className="text-sm text-muted-foreground">Loading mappings…</p></div>}>
          <MappingBrowser route={route} />
        </React.Suspense>
      )}
      {!comparison && !browsing && mappingRequest && <MappingResult request={mappingRequest} />}

      {/* Token Inspector Popover */}
      <Popover controller={popoverController}>
        <PopoverContent<TokenPopoverPayload>
          side="bottom"
          align="start"
          sideOffset={8}
          className="w-80 space-y-3"
        >
          {(state) => {
            const payload = state.payload;
            if (!payload) return null;
            const { tokenId, entity } = payload;
            const accent = getAccentStyle(entity.accent);
            const related = getRelatedEntitySuggestions(entity, index, 3);

            return (
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                        accent.badge,
                      )}
                    >
                      {entity.code}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {entity.subtitle}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-foreground leading-snug">
                    {entity.title}
                  </h4>
                  <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                    {entity.description}
                  </p>
                </div>

                {related.length > 0 && (
                  <div className="space-y-1.5 border-t border-border/60 pt-2">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Swap with related
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {related.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => {
                            const nextVal = value.map((seg) =>
                              typeof seg !== 'string' && seg.id === tokenId
                                ? createEntityToken(alt)
                                : seg,
                            );
                            applyProgrammaticValue(nextVal);
                            popoverController.close();
                          }}
                          className="cursor-pointer rounded border border-border/70 bg-background px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                          title={alt.title}
                        >
                          {alt.code}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                  <a
                    href={entity.url}
                    className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <span>Open page</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      suppressedRef.current.add(entity.code.toLowerCase());
                      suppressedRef.current.add(entity.id.toLowerCase());
                      const nextVal = value.map((seg) =>
                        typeof seg !== 'string' && seg.id === tokenId ? entity.code : seg,
                      );
                      applyProgrammaticValue(nextVal);
                      popoverController.close();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Plain text</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      tokenController.removeToken(tokenId, { reason: 'remove-press' });
                      popoverController.close();
                    }}
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground hover:border-destructive/50 hover:text-destructive transition-colors"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            );
          }}
        </PopoverContent>
      </Popover>

      {/* Submitted Deterministic Brief (with BYOK/Grok/Ollama/Clipboard handoff) */}
      {!comparison && !browsing && !mappingRequest && submittedBrief && (
        <DeterministicBriefCard
          brief={submittedBrief.brief}
          primaryEntity={submittedBrief.primaryEntity}
          onDismiss={() => setSubmittedBrief(null)}
        />
      )}

      {/* Live Reactive Bento Preview Stage */}
      {!comparison && !overComparisonLimit && !browsing && !mappingRequest && showStage && (
        <EntityPreviewStage
          parsed={parsed}
          index={index}
          comparePairIds={comparePairIds}
          onComparePairChange={setComparePairIds}
          onApplyPrompt={(nextVal) => applyPrompt(nextVal)}
          onInsertEntity={insertEntity}
        />
      )}
    </div>
  );
}
