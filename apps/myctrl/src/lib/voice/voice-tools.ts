import { getCrossFrameworkMappingsFromIndex, loadFrameworkDataset, type FrameworkDatasetPayload } from '@/lib/client-framework-data';
import type { ControlSearchPayload } from '@/lib/api-static-data';
import { CONTROL_SEARCH_ENDPOINT } from '@/lib/search-constants';
import { slugifyControlId } from '@/lib/slugify';
import { getUiAgent, type AgentStep } from '@/lib/ui-agent';
import { frameworkName, loadMappingCatalog, lookupMappings, showVoiceMapping } from '@/lib/compliance-explorer/mapping-query';
import { askExplorerToCompare, FRAMEWORK_COMPARISON_URL, isComparisonQuestion } from '@/lib/compliance-explorer/framework-comparison';
import type { VoiceToolDescriptor } from './protocol';

export const VOICE_TOOL_DESCRIPTORS: VoiceToolDescriptor[] = [
  {
    name: 'compare_frameworks',
    description: 'In Explore, show a side-by-side comparison of up to three named frameworks and return their control counts.',
    parameters: {
      type: 'object',
      properties: { question: { type: 'string', description: 'The comparison request with framework names, such as Compare GDPR and HIPAA.' } },
      required: ['question'],
    },
  },
  {
    name: 'search_controls',
    description: 'Search controls and frameworks across myctrl.tools by control ID, title, or security topic.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Control ID or security keyword, e.g. AC-2 or phishing-resistant MFA' },
        frameworkId: { type: 'string', description: 'Optional framework ID filter such as nist-800-53-r5 or fedramp-20x-ksi' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_control_context',
    description: 'Fetch detailed control description, implementation guidance, parameters, and baselines for a framework control.',
    parameters: {
      type: 'object',
      properties: {
        frameworkId: { type: 'string', description: 'Framework ID such as nist-800-53-r5' },
        controlIdOrSlug: { type: 'string', description: 'Control ID (AC-2) or slug (ac-2)' },
      },
      required: ['frameworkId', 'controlIdOrSlug'],
    },
  },
  {
    name: 'get_crosswalks',
    description: 'Look up recorded mappings for one control. Supply both target fields to check an exact pair. Include the source and distinguish direct from indirect mappings.',
    parameters: {
      type: 'object',
      properties: {
        frameworkId: { type: 'string' },
        controlId: { type: 'string' },
        targetFrameworkId: { type: 'string', description: 'Framework to filter by, or the framework of the second control' },
        targetControlId: { type: 'string', description: 'Second control ID for a pair lookup' },
      },
      required: ['frameworkId', 'controlId'],
    },
  },
  {
    name: 'inspect_ui',
    description: 'Inspect interactive ui-sdk components currently visible in the myctrl.tools interface.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'ui_act',
    description: 'Perform an action on an interactive ui-sdk component by ref or label.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Component ref or label from inspect_ui' },
        action: { type: 'string', description: 'Action name reported by inspect_ui' },
        args: { type: 'array', items: {}, description: 'Arguments for the action' },
      },
      required: ['ref', 'action'],
    },
  },
];

let searchPayloadPromise: Promise<ControlSearchPayload> | null = null;

async function fetchControlSearchIndex(): Promise<ControlSearchPayload> {
  if (!searchPayloadPromise) {
    searchPayloadPromise = fetch(CONTROL_SEARCH_ENDPOINT, {
      headers: { accept: 'application/json' },
    })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`Failed to fetch control search index (${resp.status})`);
        }
        return (await resp.json()) as ControlSearchPayload;
      })
      .catch((err) => {
        searchPayloadPromise = null;
        throw err;
      });
  }
  return searchPayloadPromise;
}

function findControl(dataset: FrameworkDatasetPayload, identifier: string) {
  const target = identifier.trim().toLowerCase();
  return dataset.controls.find(control =>
    control.control_id.toLowerCase() === target ||
    slugifyControlId(control.control_id) === target ||
    control.url?.toLowerCase().endsWith(`/${target}`),
  );
}

export async function executeVoiceTool(
  name: string,
  args: Record<string, unknown>,
  fallbackContext?: { frameworkId?: string; controlSlug?: string },
): Promise<unknown> {
  if (name === 'compare_frameworks') {
    const question = String(args.question || '').trim();
    const summary = question && askExplorerToCompare(isComparisonQuestion(question) ? question : `Compare ${question}`);
    return summary ? { summary } : { message: 'Open Explore and choose the frameworks to compare.', url: FRAMEWORK_COMPARISON_URL };
  }
  if (name === 'search_controls') {
    const query = String(args.query || '').trim().toLowerCase();
    const frameworkId = typeof args.frameworkId === 'string' ? args.frameworkId : undefined;
    if (!query) return { results: [] };

    const index = await fetchControlSearchIndex();
    const results = index.entries
      .filter((tuple) => {
        const [id, title, family, description, fwId] = tuple;
        if (frameworkId && fwId !== frameworkId) return false;
        return (
          id.toLowerCase().includes(query) ||
          title.toLowerCase().includes(query) ||
          description.toLowerCase().includes(query) ||
          family.toLowerCase().includes(query)
        );
      })
      .slice(0, 8)
      .map(([id, title, family, description, fwId, _href, baselines]) => ({
        frameworkId: fwId,
        id,
        title,
        family,
        baselines,
        summary: description.slice(0, 220),
      }));

    return { count: results.length, results };
  }

  if (name === 'get_control_context') {
    const frameworkId = String(args.frameworkId || fallbackContext?.frameworkId || '');
    const target = String(args.controlIdOrSlug || fallbackContext?.controlSlug || '').toLowerCase();
    if (!frameworkId || !target) {
      return { error: 'Missing frameworkId or control identifier' };
    }

    const payload = await loadFrameworkDataset(frameworkId);
    const control = findControl(payload, target);

    if (!control) {
      return { error: `Control ${target} not found in ${frameworkId}` };
    }

    const record = control as unknown as Record<string, unknown>;
    const guidance = record.guidance || record.supplemental_guidance || record.discussion;
    return {
      framework: payload.config.name,
      control_id: control.control_id,
      title: control.title,
      family: control.family,
      description: String(record.description || record.statement || '').slice(0, 900),
      guidance: typeof guidance === 'string' ? guidance.slice(0, 700) : guidance,
      assessment_questions: record.assessment_questions ?? record.assessment_objectives,
    };
  }

  if (name === 'get_crosswalks') {
    const frameworkId = String(args.frameworkId || fallbackContext?.frameworkId || '');
    const controlId = String(args.controlId || fallbackContext?.controlSlug || '');
    const targetFrameworkId = String(args.targetFrameworkId || '');
    const targetControlId = String(args.targetControlId || '');
    if (!frameworkId || !controlId || (targetControlId && !targetFrameworkId)) {
      return { error: 'Include each control ID and its framework.' };
    }
    const to = targetControlId ? { frameworkId: targetFrameworkId, controlId: targetControlId } : undefined;
    const catalog = await loadMappingCatalog();
    let answer = lookupMappings(catalog, { frameworkId, controlId }, to, targetFrameworkId || undefined);
    if (answer.kind === 'notice' && !to) {
      const dataset = await loadFrameworkDataset(frameworkId);
      const control = findControl(dataset, controlId);
      if (control) answer = lookupMappings(catalog, { frameworkId, controlId: control.control_id }, to, targetFrameworkId || undefined);
    }
    if (answer.kind === 'control' && !answer.groups.length && !targetFrameworkId) {
      const dataset = await loadFrameworkDataset(frameworkId);
      const originalId = answer.control.controlId;
      const stigNistMappings = dataset.stigNistMappings?.[originalId];
      if (stigNistMappings?.length) {
        const mappings = getCrossFrameworkMappingsFromIndex({ index: catalog.index, frameworkId, controlId: originalId, stigNistMappings });
        return { control: answer.control, mappings: mappings.slice(0, 12) };
      }
    }
    const question = [`Crosswalk ${frameworkName(frameworkId)} ${controlId}`,
      targetFrameworkId && `to ${frameworkName(targetFrameworkId)} ${targetControlId}`].filter(Boolean).join(' ').trim();
    showVoiceMapping(question, answer);
    if (answer.kind === 'control') {
      return {
        control: answer.control,
        mappings: answer.groups.map(group => ({
          frameworkId: group.frameworkId, frameworkName: frameworkName(group.frameworkId),
          controlIds: group.controls.map(control => control.controlId), derived: group.derived, source: group.source,
        })),
      };
    }
    return answer;
  }

  if (name === 'inspect_ui') {
    const agent = getUiAgent();
    return { components: agent.snapshot() };
  }

  if (name === 'ui_act') {
    const ref = String(args.ref || '');
    const action = String(args.action || '');
    if (!ref || !action) {
      return { error: 'Both ref and action are required' };
    }
    const agent = getUiAgent();
    const steps: AgentStep[] = [
      {
        ref,
        action,
        args: Array.isArray(args.args) ? args.args : undefined,
      },
    ];
    return agent.act({ steps });
  }

  return { error: `Unknown tool: ${name}` };
}
