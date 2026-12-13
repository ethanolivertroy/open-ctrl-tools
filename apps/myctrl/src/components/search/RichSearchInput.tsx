import * as React from 'react';
import { FRAMEWORK_LABELS } from '@/lib/search-constants';
import type { FrameworkOption } from '@/lib/search/build-artifacts';
import {
  RICH_SEARCH_COMBINATORS_ATTR,
  RICH_SEARCH_DELIMITERS_ATTR,
  RICH_SEARCH_OPERATORS_ATTR,
} from '@/lib/search/rich-query';
import { cn } from '@/lib/utils';

export interface RichDatalistOption {
  value: string;
  label?: string;
}

export interface RichSearchInputHandle {
  focus: () => void;
  blur: () => void;
  isPopoverOpen: () => boolean;
  hideSuggestions: () => void;
  getElement: () => RichInputElement | null;
}

export interface RichSearchInputProps {
  value: string;
  onValueChange: (value: string) => void;
  onSearch?: (value: string) => void;
  /**
   * Optional keyboard hook used by CommandSearch when the `<rich-input>`
   * suggestion popover is closed (e.g., to forward ArrowDown/ArrowUp/Enter
   * to the command results list).
   */
  onClosedKeyDown?: (event: KeyboardEvent) => void;
  placeholder?: string;
  ariaLabel?: string;
  name?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  variant?: 'page' | 'command';
  className?: string;
  frameworkOptions?: readonly FrameworkOption[];
  familyOptions?: readonly RichDatalistOption[];
  includeTypeFilter?: boolean;
  includeTagFilter?: boolean;
  tagOptions?: readonly string[];
}

const DEFAULT_FRAMEWORK_OPTIONS: FrameworkOption[] = Object.entries(FRAMEWORK_LABELS)
  .map(([id, label]) => ({ id, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

const CATEGORY_OPTIONS: readonly RichDatalistOption[] = [
  { value: 'federal', label: 'Federal (NIST, FedRAMP, DoD, CMMC)' },
  { value: 'ai', label: 'AI (AI RMF, EU AI Act, OWASP LLM)' },
  { value: 'enterprise', label: 'Enterprise (PCI, ISO, SOC 2, CIS)' },
  { value: 'owasp', label: 'OWASP Top 10 Series' },
  { value: 'privacy', label: 'Privacy (HIPAA, GDPR, CCPA, State)' },
  { value: 'international', label: 'International (UK, AU, CA, EU, APAC)' },
  { value: 'fedramp', label: 'FedRAMP (Rev 5 & 20x KSI)' },
  { value: 'dod', label: 'DoD (CMMC, DoD SRG, K8s STIG)' },
  { value: 'eu', label: 'European Union (GDPR, NIS2, EU AI Act)' },
];

const TYPE_OPTIONS: readonly RichDatalistOption[] = [
  { value: 'control', label: 'Security & compliance controls' },
  { value: 'framework', label: 'Frameworks & standards' },
  { value: 'playbook', label: 'Implementation playbooks & guides' },
  { value: 'crosswalk', label: 'Framework crosswalks' },
  { value: 'page', label: 'Reference pages' },
];

const BASELINE_OPTIONS: readonly RichDatalistOption[] = [
  { value: 'LOW', label: 'Low impact baseline' },
  { value: 'MODERATE', label: 'Moderate impact baseline' },
  { value: 'HIGH', label: 'High impact baseline' },
  { value: 'PRIVACY', label: 'Privacy baseline' },
  { value: 'IG1', label: 'CIS Implementation Group 1' },
  { value: 'IG2', label: 'CIS Implementation Group 2' },
  { value: 'IG3', label: 'CIS Implementation Group 3' },
];

const DEFAULT_FAMILY_OPTIONS: readonly RichDatalistOption[] = [
  { value: 'AC', label: 'Access Control' },
  { value: 'AT', label: 'Awareness and Training' },
  { value: 'AU', label: 'Audit and Accountability' },
  { value: 'CA', label: 'Assessment, Authorization, and Monitoring' },
  { value: 'CM', label: 'Configuration Management' },
  { value: 'CP', label: 'Contingency Planning' },
  { value: 'IA', label: 'Identification and Authentication' },
  { value: 'IR', label: 'Incident Response' },
  { value: 'MA', label: 'Maintenance' },
  { value: 'MP', label: 'Media Protection' },
  { value: 'PE', label: 'Physical and Environmental Protection' },
  { value: 'PL', label: 'Planning' },
  { value: 'PM', label: 'Program Management' },
  { value: 'PS', label: 'Personnel Security' },
  { value: 'PT', label: 'PII Processing and Transparency' },
  { value: 'RA', label: 'Risk Assessment' },
  { value: 'SA', label: 'System and Services Acquisition' },
  { value: 'SC', label: 'System and Communications Protection' },
  { value: 'SI', label: 'System and Information Integrity' },
  { value: 'SR', label: 'Supply Chain Risk Management' },
];

let richInputLoadPromise: Promise<unknown> | null = null;

function ensureRichInputDefined(): Promise<void> {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') {
    return Promise.resolve();
  }
  if (customElements.get('rich-input')) {
    return Promise.resolve();
  }
  if (!richInputLoadPromise) {
    richInputLoadPromise = import('rich-input').catch((err) => {
      richInputLoadPromise = null;
      throw err;
    });
  }
  return richInputLoadPromise.then(() =>
    customElements.whenDefined('rich-input').then(() => undefined),
  );
}

interface RichDatalistProps {
  id: string;
  label: string;
  options: readonly RichDatalistOption[];
}

function RichDatalist({ id, label, options }: RichDatalistProps) {
  const extraAttrs = { label } as Record<string, string>;
  return (
    <datalist id={id} {...extraAttrs}>
      {options.map((opt) => (
        <option
          key={opt.value}
          value={opt.value}
          label={opt.label && opt.label !== opt.value ? opt.label : undefined}
        />
      ))}
    </datalist>
  );
}

export const RichSearchInput = React.forwardRef<RichSearchInputHandle, RichSearchInputProps>(
  function RichSearchInput(
    {
      value,
      onValueChange,
      onSearch,
      onClosedKeyDown,
      placeholder = 'Search...',
      ariaLabel = 'Search controls and frameworks',
      name = 'q',
      autoFocus = false,
      disabled = false,
      variant = 'page',
      className,
      frameworkOptions,
      familyOptions,
      includeTypeFilter = false,
      includeTagFilter = false,
      tagOptions,
    },
    ref,
  ) {
    const hostRef = React.useRef<RichInputElement | null>(null);
    const [defined, setDefined] = React.useState(
      () => typeof customElements !== 'undefined' && Boolean(customElements.get('rich-input')),
    );

    const onValueChangeRef = React.useRef(onValueChange);
    onValueChangeRef.current = onValueChange;
    const onSearchRef = React.useRef(onSearch);
    onSearchRef.current = onSearch;
    const onClosedKeyDownRef = React.useRef(onClosedKeyDown);
    onClosedKeyDownRef.current = onClosedKeyDown;
    const valueRef = React.useRef(value);
    valueRef.current = value;

    React.useEffect(() => {
      let cancelled = false;
      void ensureRichInputDefined().then(() => {
        if (!cancelled) {
          setDefined(true);
        }
      });
      return () => {
        cancelled = true;
      };
    }, []);

    // Sync controlled value, aria-label, and autoFocus once the custom element is upgraded
    React.useEffect(() => {
      const el = hostRef.current;
      if (!el || !defined) return;
      if (el.value !== value) {
        el.value = value;
      }
      if (el.inputElement && ariaLabel) {
        el.inputElement.setAttribute('aria-label', ariaLabel);
      }
    }, [value, defined, ariaLabel]);

    React.useEffect(() => {
      const el = hostRef.current;
      if (!el || !defined || !autoFocus) return;
      const frame = requestAnimationFrame(() => {
        el.focus();
        // In CommandSearch, keep the empty modal unobstructed on initial open;
        // suggestions still appear as soon as the user types a keyword/operator or presses Alt+ArrowDown.
        if (variant === 'command' && !valueRef.current) {
          el.hideSuggestions?.();
        }
        // Place caret at the end if prefilled (e.g. deep-linked ?q=...)
        const len = valueRef.current.length;
        if (len > 0 && typeof el.setSelectionRange === 'function') {
          try {
            el.setSelectionRange(len, len);
          } catch {
            // Ignore selection errors on unsupported inputs
          }
        }
      });
      return () => cancelAnimationFrame(frame);
    }, [defined, autoFocus, variant]);

    // Wire native custom element events and keyboard arbitration
    React.useEffect(() => {
      const el = hostRef.current;
      if (!el || !defined) return;

      let popoverWasOpenOnKeyDown = false;
      let suggestionSelectedOnEnter = false;

      const isPopoverOpen = () => el.inputElement?.getAttribute('aria-expanded') === 'true';

      const handleInput = () => {
        const nextVal = el.value ?? '';
        if (nextVal !== valueRef.current) {
          onValueChangeRef.current(nextVal);
        }
      };

      const handleSelect = () => {
        const nextVal = el.value ?? '';
        if (nextVal !== valueRef.current) {
          onValueChangeRef.current(nextVal);
        }
      };

      const handleSearch = () => {
        onSearchRef.current?.(el.value ?? '');
      };

      const handleKeyDownCapture = (e: KeyboardEvent) => {
        const open = isPopoverOpen();
        popoverWasOpenOnKeyDown = open;
        suggestionSelectedOnEnter =
          open &&
          (e.key === 'Enter' || e.key === 'Tab') &&
          Boolean(el.inputElement?.getAttribute('aria-activedescendant'));

        // When popover is closed in CommandSearch, allow list navigation via ArrowDown/ArrowUp
        // without triggering <rich-input>'s empty ArrowDown suggestion popup.
        // Users can still press Alt+ArrowDown or type a keyword/operator to open suggestions.
        if (
          !open &&
          onClosedKeyDownRef.current &&
          (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') &&
          !e.altKey
        ) {
          onClosedKeyDownRef.current(e);
          if (e.defaultPrevented) {
            e.stopPropagation();
          }
        }
      };

      const handleKeyDownBubble = (e: KeyboardEvent) => {
        // Prevent parent Dialog / CommandSearch listeners from also handling
        // Escape, Arrow keys, Tab, or Enter while the autocomplete popover was active.
        if (popoverWasOpenOnKeyDown) {
          if (
            e.key === 'Escape' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowUp' ||
            suggestionSelectedOnEnter
          ) {
            e.stopPropagation();
          }
        }
        popoverWasOpenOnKeyDown = false;
        suggestionSelectedOnEnter = false;
      };

      el.addEventListener('input', handleInput);
      el.addEventListener('rich-input-select', handleSelect);
      el.addEventListener('search', handleSearch);
      el.addEventListener('keydown', handleKeyDownCapture, { capture: true });
      el.addEventListener('keydown', handleKeyDownBubble);

      return () => {
        el.removeEventListener('input', handleInput);
        el.removeEventListener('rich-input-select', handleSelect);
        el.removeEventListener('search', handleSearch);
        el.removeEventListener('keydown', handleKeyDownCapture, { capture: true });
        el.removeEventListener('keydown', handleKeyDownBubble);
      };
    }, [defined]);

    React.useImperativeHandle(
      ref,
      () => ({
        focus: () => hostRef.current?.focus(),
        blur: () => hostRef.current?.blur(),
        isPopoverOpen: () =>
          hostRef.current?.inputElement?.getAttribute('aria-expanded') === 'true',
        hideSuggestions: () => hostRef.current?.hideSuggestions?.(),
        getElement: () => hostRef.current,
      }),
      [],
    );

    const resolvedFrameworks = React.useMemo<RichDatalistOption[]>(() => {
      const list =
        frameworkOptions && frameworkOptions.length > 0
          ? frameworkOptions
          : DEFAULT_FRAMEWORK_OPTIONS;
      return list.map((f) => ({ value: f.id, label: f.label }));
    }, [frameworkOptions]);

    const resolvedFamilies = React.useMemo<readonly RichDatalistOption[]>(() => {
      if (!familyOptions || familyOptions.length === 0) {
        return DEFAULT_FAMILY_OPTIONS;
      }
      const map = new Map<string, RichDatalistOption>();
      for (const opt of DEFAULT_FAMILY_OPTIONS) {
        map.set(opt.value.toLowerCase(), opt);
      }
      for (const opt of familyOptions) {
        const key = opt.value.toLowerCase();
        if (!map.has(key)) {
          map.set(key, opt);
        }
      }
      return Array.from(map.values());
    }, [familyOptions]);

    const resolvedTags = React.useMemo<RichDatalistOption[]>(() => {
      if (!tagOptions || tagOptions.length === 0) return [];
      return tagOptions.map((t) => ({ value: t }));
    }, [tagOptions]);

    return (
      <rich-input
        ref={hostRef}
        name={name}
        value={value}
        placeholder={placeholder}
        disabled={disabled || undefined}
        operators={RICH_SEARCH_OPERATORS_ATTR}
        combinators={RICH_SEARCH_COMBINATORS_ATTR}
        delimiters={RICH_SEARCH_DELIMITERS_ATTR}
        className={cn(
          'myctrl-rich-input',
          variant === 'command' && 'myctrl-rich-input--command',
          className,
        )}
      >
        <RichDatalist id="framework" label="Framework" options={resolvedFrameworks} />
        <RichDatalist id="category" label="Category" options={CATEGORY_OPTIONS} />
        {includeTypeFilter && <RichDatalist id="type" label="Content Type" options={TYPE_OPTIONS} />}
        <RichDatalist id="baseline" label="Baseline" options={BASELINE_OPTIONS} />
        <RichDatalist id="family" label="Control Family" options={resolvedFamilies} />
        {includeTagFilter && resolvedTags.length > 0 && (
          <RichDatalist id="tag" label="Tag" options={resolvedTags} />
        )}
      </rich-input>
    );
  },
);
