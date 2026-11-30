import { isFedRampKSIControl, type Control } from './types';
import { getTermDefinition } from './fedramp-20x-glossary';
import { getKSIRequirements } from './fedramp-20x-requirements';
import { getKSIProgrammaticQueries } from './ksi-programmatic-queries';
import { getCategoryMeta, getImplementationInsight, getTrustCenterComponents } from './ksi-trust-center-components';

/** Resolve the current indicator's reference data while rendering its page. */
export function getKsiDetailData(control: Control) {
  if (!isFedRampKSIControl(control)) return undefined;
  const id = control.control_id;
  return {
    terms: (control.terms ?? []).map(term => ({ term, definition: getTermDefinition(term) })),
    requirements: getKSIRequirements(id),
    components: getTrustCenterComponents(id)?.map(component => ({
      ...component,
      categoryName: getCategoryMeta(component.category)?.name || component.category,
    })),
    insight: getImplementationInsight(id),
    queries: getKSIProgrammaticQueries(id),
  };
}

export type KsiDetailData = NonNullable<ReturnType<typeof getKsiDetailData>>;
