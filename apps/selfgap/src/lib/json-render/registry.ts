/**
 * json-render ComponentRegistry + Adapters
 *
 * Maps our existing AI components to json-render's ComponentRenderProps
 * interface via thin adapter wrappers. Existing component implementations
 * require ZERO changes — the adapter bridges the interface at the boundary.
 *
 * Two adapter types:
 * - adaptComponent: For leaf components (no children)
 * - adaptContainerComponent: For Section/ExpandableSection/TabPanel,
 *   which manage their own children via the existing renderComponent()
 */

import * as React from 'react';
import type { ComponentRegistry, ComponentRenderProps, ComponentRenderer } from '@json-render/react';
import type { Component } from './catalog';
import {
  componentRegistry,
  renderComponent,
} from './components';
import {
  componentTypes,
  isContainerComponentType,
  type ComponentType,
} from './component-manifest';

// ============================================================================
// Component Props Interface (matches existing components)
// ============================================================================

interface ComponentProps<T extends Component['type']> {
  config: Extract<Component, { type: T }>;
}

// ============================================================================
// Adapter Functions
// ============================================================================

/**
 * Adapt a leaf component to json-render's ComponentRenderProps interface.
 *
 * json-render passes: { element: { key, type, props }, children?, onAction?, loading? }
 * Our components expect: { config: { type, ...props } }
 *
 * The adapter reconstructs `config` from `element.type` + `element.props`.
 */
function adaptComponent<T extends Component['type']>(
  Comp: React.ComponentType<ComponentProps<T>>,
  type: T,
): ComponentRenderer {
  return function Adapted({ element }: ComponentRenderProps) {
    const config = { type, ...element.props } as Extract<Component, { type: T }>;
    return React.createElement(Comp, { config } as any);
  };
}

/**
 * Adapt a container component (Section, ExpandableSection, TabPanel).
 *
 * Container components manage their own children — their children stay
 * nested in `props` (not flattened to UITree key references). The adapter
 * passes the existing `renderComponent` function so containers can render
 * their children using the same dispatch mechanism.
 */
function adaptContainerComponent<T extends Component['type']>(
  Comp: React.ComponentType<ComponentProps<T> & { renderComponent: (c: Component) => React.ReactNode }>,
  type: T,
): ComponentRenderer {
  return function AdaptedContainer({ element }: ComponentRenderProps) {
    const config = { type, ...element.props } as Extract<Component, { type: T }>;
    return React.createElement(Comp, { config, renderComponent } as any);
  };
}

// ============================================================================
// __ViewRoot — Root wrapper pseudo-component
// ============================================================================

/**
 * Root wrapper element created by viewToUITree().
 * Renders children with vertical spacing, matching the existing
 * `<div className="space-y-4">` wrapper around view components.
 */
function ViewRoot({ children }: ComponentRenderProps) {
  return React.createElement('div', { className: 'space-y-4' }, children);
}

// ============================================================================
// Registry
// ============================================================================

/**
 * The json-render ComponentRegistry mapping every component type
 * to its adapted implementation.
 */
export const jsonRenderRegistry: ComponentRegistry = {
  // Root wrapper
  __ViewRoot: ViewRoot,
  ...Object.fromEntries(componentTypes.map((type) => {
    const component = componentRegistry[type];
    const renderer = isContainerComponentType(type)
      ? adaptContainerComponent(component as any, type as ComponentType)
      : adaptComponent(component as any, type as ComponentType);
    return [type, renderer];
  })),
};
