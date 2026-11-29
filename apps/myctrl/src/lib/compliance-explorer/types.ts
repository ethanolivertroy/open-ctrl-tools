import type { TokenInputValue } from '@ui-sdk/core/token-input';
import type { FRMRRequirement } from '@/data/fedramp-20x-requirements';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';
import type { KSITool, TrustCenterComponent } from '@/data/types';

export type ExplorerEntityKind = 'ksi' | 'frmr-process' | 'family';

export type ExplorerCommandId =
  | 'compare'
  | 'requirements'
  | 'evidence'
  | 'crosswalk'
  | 'glossary';

export type ExplorerAccent =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'rose'
  | 'cyan'
  | 'teal'
  | 'orange'
  | 'indigo'
  | 'slate';

export interface ExplorerCommandDef {
  id: ExplorerCommandId;
  label: string;
  hint: string;
  description: string;
}

export interface KSIQuestionGroup {
  category: string;
  questions: string[];
}

export interface KSIEntity {
  kind: 'ksi';
  id: string;
  code: string;
  fka?: string;
  title: string;
  subtitle: string;
  description: string;
  familyCode: string;
  familyName: string;
  accent: ExplorerAccent;
  impactLow: boolean;
  impactModerate: boolean;
  relatedControls: string[];
  termNames: string[];
  glossaryTerms: GlossaryTerm[];
  updated: Array<{ date: string; comment: string }>;
  assessmentQuestions: KSIQuestionGroup[];
  tools: KSITool[];
  trustCenterComponents: TrustCenterComponent[];
  implementationInsight?: string;
  linkedProcessCodes: string[];
  url: string;
  familyUrl: string;
}

export interface FRMRProcessEntity {
  kind: 'frmr-process';
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  accent: ExplorerAccent;
  requirements: FRMRRequirement[];
  counts: {
    MUST: number;
    'MUST NOT': number;
    SHOULD: number;
    'SHOULD NOT': number;
    MAY: number;
  };
  termNames: string[];
  glossaryTerms: GlossaryTerm[];
  linkedKsiIds: string[];
  url: string;
}

export interface FamilyEntity {
  kind: 'family';
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  accent: ExplorerAccent;
  ksiIds: string[];
  relatedControls: string[];
  termNames: string[];
  glossaryTerms: GlossaryTerm[];
  totalTools: number;
  totalTrustCenterComponents: number;
  url: string;
}

export type ExplorerEntity = KSIEntity | FRMRProcessEntity | FamilyEntity;

export interface AutoTokenRule {
  phrase: string;
  entityId: string;
  caseSensitive: boolean;
}

export type HighlightSection = 'overview' | 'metrics' | 'evidence' | 'glossary';

export type TopicCategory = 'glossary' | 'evidence' | 'crosswalk' | 'requirement' | 'architecture';

export interface TopicRule {
  key: string;
  label: string;
  phrase: string;
  category: TopicCategory;
  highlightSections: HighlightSection[];
  glossaryTerm?: GlossaryTerm;
  caseSensitive?: boolean;
}

export interface TopicMatch {
  key: string;
  label: string;
  matchedText: string;
  start: number;
  end: number;
  category: TopicCategory;
  highlightSections: HighlightSection[];
  glossaryTerm?: GlossaryTerm;
}

export interface AutoTokenMatch {
  entityId: string;
  phrase: string;
  start: number;
  end: number;
}

export interface ParsedComposerState {
  command: ExplorerCommandId | null;
  entities: ExplorerEntity[];
  entityIds: string[];
  topics: TopicMatch[];
  highlightedSections: Set<HighlightSection>;
  glossaryTerms: GlossaryTerm[];
  plainText: string;
  hasContent: boolean;
}

export interface ComparisonMetricRow {
  label: string;
  leftValue: string;
  rightValue: string;
  highlight?: boolean;
}

export interface EntityComparison {
  left: ExplorerEntity;
  right: ExplorerEntity;
  sharedControls: string[];
  leftOnlyControls: string[];
  rightOnlyControls: string[];
  sharedTerms: GlossaryTerm[];
  sharedToolNames: string[];
  metricRows: ComparisonMetricRow[];
}

export interface FollowUpChip {
  id: string;
  label: string;
  value: TokenInputValue;
}

export interface BriefCommandSnippet {
  sourceLabel: string;
  toolName: string;
  description: string;
  command: string;
}

export interface DeterministicBrief {
  title: string;
  command: ExplorerCommandId | null;
  summaryPoints: string[];
  requirementsHighlights: Array<{
    id: string;
    keyword: string;
    statement: string;
    source: string;
  }>;
  commandSnippets: BriefCommandSnippet[];
  relatedControls: Array<{ id: string; url: string }>;
  glossaryTerms: GlossaryTerm[];
  groundedPrompt: string;
}

export interface FedRamp20xExplorerIndex {
  entities: ExplorerEntity[];
  byId: Map<string, ExplorerEntity>;
  byCode: Map<string, ExplorerEntity>;
  ksis: KSIEntity[];
  processes: FRMRProcessEntity[];
  families: FamilyEntity[];
  glossaryTerms: GlossaryTerm[];
  autoTokenRules: AutoTokenRule[];
  topicRules: TopicRule[];
  allControlsLink: string;
}
