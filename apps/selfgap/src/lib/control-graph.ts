import type { Control, NistControl } from '../data/types';
import { isNistControl } from '../data/types';
import { slugify } from '../data/controls';

/**
 * Graph node representation
 */
export interface GraphNode {
  id: string;
  name: string;
  title: string;
  isBase: boolean;
  url: string;
}

/**
 * Graph link/edge representation
 */
export interface GraphLink {
  source: string;
  target: string;
}

/**
 * Complete graph data structure for visualization
 */
export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

/**
 * Parse a control ID to extract the parent ID (if it's an enhancement)
 * AC-2(1) -> AC-2
 * AC-2(10) -> AC-2
 * AC-2 -> null (already a base control)
 */
export function parseParentControlId(controlId: string): string | null {
  // Match pattern: FAMILY-NUMBER(ENHANCEMENT)
  const match = controlId.match(/^([A-Z]{2}-\d+)\(\d+\)$/);
  if (match) {
    return match[1]; // Return the base control ID
  }
  return null; // This is a base control or doesn't match the pattern
}

/**
 * Check if a control ID is a base control (not an enhancement)
 */
export function isBaseControl(controlId: string): boolean {
  return !controlId.includes('(');
}

/**
 * Check if a control ID is an enhancement
 */
export function isEnhancement(controlId: string): boolean {
  return controlId.includes('(');
}

/**
 * Build a graph data structure for a control and its enhancements
 * Used for visualizing the hierarchy of a base control
 */
export function buildControlGraph(
  baseControl: NistControl,
  enhancements: NistControl[],
  frameworkId: string
): GraphData {
  const basePath = `/frameworks/${frameworkId}`;
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];

  // Add base control as center node
  nodes.push({
    id: baseControl.control_id,
    name: baseControl.control_id,
    title: baseControl.title,
    isBase: true,
    url: `${basePath}/${slugify(baseControl.control_id)}`,
  });

  // Add enhancement nodes and links
  for (const enhancement of enhancements) {
    nodes.push({
      id: enhancement.control_id,
      name: enhancement.control_id,
      title: enhancement.title,
      isBase: false,
      url: `${basePath}/${slugify(enhancement.control_id)}`,
    });

    // Link enhancement to base control
    links.push({
      source: baseControl.control_id,
      target: enhancement.control_id,
    });
  }

  return { nodes, links };
}

/**
 * Build a graph showing a control's parent (for enhancement detail pages)
 */
export function buildParentGraph(
  enhancement: NistControl,
  parentControl: NistControl | null,
  siblingEnhancements: NistControl[],
  frameworkId: string
): GraphData {
  const basePath = `/frameworks/${frameworkId}`;
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];

  // Add parent as center if available
  if (parentControl) {
    nodes.push({
      id: parentControl.control_id,
      name: parentControl.control_id,
      title: parentControl.title,
      isBase: true,
      url: `${basePath}/${slugify(parentControl.control_id)}`,
    });

    // Add all sibling enhancements
    for (const sibling of siblingEnhancements) {
      const isCurrent = sibling.control_id === enhancement.control_id;
      nodes.push({
        id: sibling.control_id,
        name: sibling.control_id,
        title: sibling.title,
        isBase: false,
        url: `${basePath}/${slugify(sibling.control_id)}`,
      });

      links.push({
        source: parentControl.control_id,
        target: sibling.control_id,
      });
    }
  } else {
    // Just show the current control if no parent found
    nodes.push({
      id: enhancement.control_id,
      name: enhancement.control_id,
      title: enhancement.title,
      isBase: false,
      url: `${basePath}/${slugify(enhancement.control_id)}`,
    });
  }

  return { nodes, links };
}

/**
 * Get enhancement controls from a base control
 */
export function getEnhancementControls(
  baseControl: Control,
  allControls: Control[]
): NistControl[] {
  if (!isNistControl(baseControl) || !baseControl.enhancements?.length) {
    return [];
  }

  return baseControl.enhancements
    .map(enhancementId => allControls.find(c => c.control_id === enhancementId))
    .filter((c): c is NistControl => c !== undefined && isNistControl(c));
}
