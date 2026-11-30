/**
 * JSON Render Component Registry
 *
 * Maps catalog component schemas to React implementations.
 * These components are used by the json-render Renderer.
 */

import * as React from 'react';
import type { Component } from './catalog';
import type { ComponentImplementationMap } from './component-manifest';
import {
  AIAssessmentOverview,
  AIAssessmentFamilyBreakdown,
  AIAssessmentGapsList,
  AIAssessmentRemediationQueue,
  AIAssessmentEvidenceQueue,
} from './assessment-components';
import {
  AITrustCenterCard,
  AITrustCenterGrid,
  AITrustCenterChecklist,
  AIKSIProgrammaticQueryGrid,
  AIKSIAssessmentTopicsGrid,
  AIKSIRequirementsGrid,
} from './ksi-components';
import {
  AIControlCard,
  AIControlList,
  AIComparisonTable,
  AICrosswalkDisplay,
  AIFilterControls,
} from './control-components';
import {
  AITextBlock,
  AISection,
  AIExpandableSection,
  AITabPanel,
} from './layout-components';
import {
  AIStatCard,
  AIFrameworkCard,
  AITimelineChart,
  AIFavoritesPanel,
  AIProgressGauge,
} from './display-components';

export {
  AIAssessmentOverview,
  AIAssessmentFamilyBreakdown,
  AIAssessmentGapsList,
  AIAssessmentRemediationQueue,
  AIAssessmentEvidenceQueue,
} from './assessment-components';
export {
  AITrustCenterCard,
  AITrustCenterGrid,
  AITrustCenterChecklist,
  AIKSIProgrammaticQueryGrid,
  AIKSIAssessmentTopicsGrid,
  AIKSIRequirementsGrid,
} from './ksi-components';
export {
  AIControlCard,
  AIControlList,
  AIComparisonTable,
  AICrosswalkDisplay,
  AIFilterControls,
} from './control-components';
export {
  AITextBlock,
  AISection,
  AIExpandableSection,
  AITabPanel,
} from './layout-components';
export {
  AIStatCard,
  AIFrameworkCard,
  AITimelineChart,
  AIFavoritesPanel,
  AIProgressGauge,
} from './display-components';

// ============================================================================
// Component Registry
// ============================================================================

export const componentRegistry = {
  ControlCard: AIControlCard,
  ControlList: AIControlList,
  ComparisonTable: AIComparisonTable,
  CrosswalkDisplay: AICrosswalkDisplay,
  AssessmentOverview: AIAssessmentOverview,
  AssessmentFamilyBreakdown: AIAssessmentFamilyBreakdown,
  AssessmentGapsList: AIAssessmentGapsList,
  AssessmentRemediationQueue: AIAssessmentRemediationQueue,
  AssessmentEvidenceQueue: AIAssessmentEvidenceQueue,
  StatCard: AIStatCard,
  FrameworkCard: AIFrameworkCard,
  TimelineChart: AITimelineChart,
  FavoritesPanel: AIFavoritesPanel,
  TextBlock: AITextBlock,
  Section: AISection,
  ExpandableSection: AIExpandableSection,
  TabPanel: AITabPanel,
  FilterControls: AIFilterControls,
  ProgressGauge: AIProgressGauge,
  TrustCenterCard: AITrustCenterCard,
  TrustCenterGrid: AITrustCenterGrid,
  TrustCenterChecklist: AITrustCenterChecklist,
  KSIProgrammaticQueryGrid: AIKSIProgrammaticQueryGrid,
  KSIAssessmentTopicsGrid: AIKSIAssessmentTopicsGrid,
  KSIRequirementsGrid: AIKSIRequirementsGrid,
} satisfies ComponentImplementationMap;

type ComponentRendererMap = {
  [K in Component['type']]: (component: Extract<Component, { type: K }>) => React.ReactNode;
};

const componentRenderers: ComponentRendererMap = {
  ControlCard: component => <AIControlCard config={component} />,
  ControlList: component => <AIControlList config={component} />,
  ComparisonTable: component => <AIComparisonTable config={component} />,
  CrosswalkDisplay: component => <AICrosswalkDisplay config={component} />,
  AssessmentOverview: component => <AIAssessmentOverview config={component} />,
  AssessmentFamilyBreakdown: component => <AIAssessmentFamilyBreakdown config={component} />,
  AssessmentGapsList: component => <AIAssessmentGapsList config={component} />,
  AssessmentRemediationQueue: component => <AIAssessmentRemediationQueue config={component} />,
  AssessmentEvidenceQueue: component => <AIAssessmentEvidenceQueue config={component} />,
  StatCard: component => <AIStatCard config={component} />,
  FrameworkCard: component => <AIFrameworkCard config={component} />,
  TimelineChart: component => <AITimelineChart config={component} />,
  FavoritesPanel: component => <AIFavoritesPanel config={component} />,
  TextBlock: component => <AITextBlock config={component} />,
  Section: component => <AISection config={component} renderComponent={renderComponent} />,
  ExpandableSection: component => <AIExpandableSection config={component} renderComponent={renderComponent} />,
  TabPanel: component => <AITabPanel config={component} renderComponent={renderComponent} />,
  FilterControls: component => <AIFilterControls config={component} />,
  ProgressGauge: component => <AIProgressGauge config={component} />,
  TrustCenterCard: component => <AITrustCenterCard config={component} />,
  TrustCenterGrid: component => <AITrustCenterGrid config={component} />,
  TrustCenterChecklist: component => <AITrustCenterChecklist config={component} />,
  KSIProgrammaticQueryGrid: component => <AIKSIProgrammaticQueryGrid config={component} />,
  KSIAssessmentTopicsGrid: component => <AIKSIAssessmentTopicsGrid config={component} />,
  KSIRequirementsGrid: component => <AIKSIRequirementsGrid config={component} />,
};

// ============================================================================
// Main Renderer Function
// ============================================================================

export function renderComponent(component: Component): React.ReactNode {
  const renderer = componentRenderers[component.type] as ((component: Component) => React.ReactNode) | undefined;
  if (!renderer) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-700 dark:text-red-400">
        Unknown component type: {(component as any).type}
      </div>
    );
  }

  return renderer(component);
}
