import {
  isCISControl,
  isCMMCControl,
  isDoDSRGControl,
  isEUAIActControl,
  isFedRAMPControl,
  isFedRampKSIControl,
  isGovRAMPControl,
  isITSG33Control,
  isNistControl,
  isSTIGControl,
  type Control,
  type FrameworkConfig,
} from '@/data/types';

function matchesBaseline(control: Control, rawValue: string): boolean {
  const level = rawValue.toUpperCase().replace(/-/g, '_');

  if (isNistControl(control)) {
    switch (level) {
      case 'LOW':
        return Boolean(control.baseline_low);
      case 'MODERATE':
        return Boolean(control.baseline_moderate);
      case 'HIGH':
        return Boolean(control.baseline_high);
      case 'PRIVACY':
        return Boolean(control.baseline_privacy);
      default:
        return false;
    }
  }

  if (isFedRAMPControl(control)) {
    switch (level) {
      case 'LI_SAAS':
        return Boolean(control.baselines.li_saas?.included);
      case 'LOW':
        return Boolean(control.baselines.low?.included);
      case 'MODERATE':
        return Boolean(control.baselines.moderate?.included);
      case 'HIGH':
        return Boolean(control.baselines.high?.included);
      default:
        return false;
    }
  }

  if (isGovRAMPControl(control)) {
    switch (level) {
      case 'LOW':
        return Boolean(control.baselines.low?.included);
      case 'MODERATE':
        return Boolean(control.baselines.moderate?.included);
      default:
        return false;
    }
  }

  return false;
}

function matchesProfile(control: Control, rawValue: string): boolean {
  if (!isITSG33Control(control)) return false;
  const profile = rawValue.toUpperCase();
  if (profile === 'PBMM') return Boolean(control.profiles.pbmm?.included);
  if (profile === 'SECRET') return Boolean(control.profiles.secret?.included);
  return false;
}

function matchesIG(control: Control, rawValue: string): boolean {
  if (!isCISControl(control)) return false;
  const upper = rawValue.toUpperCase();
  const normalized = upper.startsWith('IG') ? upper : `IG${upper}`;
  switch (normalized) {
    case 'IG1':
      return Boolean(control.ig1);
    case 'IG2':
      return Boolean(control.ig2);
    case 'IG3':
      return Boolean(control.ig3);
    default:
      return false;
  }
}

function matchesSeverity(control: Control, rawValue: string): boolean {
  if (!isSTIGControl(control)) return false;
  const severityMap: Record<string, string> = {
    'cat-i': 'high',
    'cat-ii': 'medium',
    'cat-iii': 'low',
    high: 'high',
    medium: 'medium',
    low: 'low',
  };
  const target = severityMap[rawValue.toLowerCase()];
  return Boolean(target && control.severity === target);
}

function matchesImpact(control: Control, rawValue: string): boolean {
  const normalized = rawValue.toUpperCase().replace(/-/g, '_');

  if (isFedRampKSIControl(control)) {
    if (normalized === 'LOW') return Boolean(control.impact_low);
    if (normalized === 'MODERATE') return Boolean(control.impact_moderate);
    return false;
  }

  if (isDoDSRGControl(control)) {
    switch (normalized) {
      case 'IL4_MOD':
        return Boolean(control.impact_levels.il4_mod?.included);
      case 'IL4_HIGH':
        return Boolean(control.impact_levels.il4_high?.included);
      case 'IL5':
        return Boolean(control.impact_levels.il5?.included);
      case 'IL6':
        return Boolean(control.impact_levels.il6?.included);
      default:
        return false;
    }
  }

  return false;
}

function matchesSingleFilter(control: Control, key: string, value: string): boolean {
  switch (key) {
    case 'family':
      return control.family === value;
    case 'baseline':
      return matchesBaseline(control, value);
    case 'profile':
      return matchesProfile(control, value);
    case 'level': {
      const parsed = parseInt(value, 10);
      return isCMMCControl(control) && control.cmmc_level === parsed;
    }
    case 'ig':
      return matchesIG(control, value);
    case 'riskTier':
      return isEUAIActControl(control) && control.risk_tier === value;
    case 'severity':
      return matchesSeverity(control, value);
    case 'impact':
    case 'impactLevel':
      return matchesImpact(control, value);
    default:
      return true;
  }
}

/** Filters a framework's controls client-side using active URL/export filter pairs. */
export function filterControlsForExport(
  controls: Control[],
  config: FrameworkConfig,
  filters?: Record<string, string>,
): Control[] {
  void config;
  if (!filters) return controls;

  const activeFilters = Object.entries(filters).filter(([, value]) => Boolean(value));
  if (activeFilters.length === 0) return controls;

  return controls.filter((control) =>
    activeFilters.every(([key, value]) => matchesSingleFilter(control, key, value)),
  );
}
