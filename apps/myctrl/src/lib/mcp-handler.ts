import { getFrameworkConfig, isValidFramework } from '@/data/framework-configs';
import type {
  ControlSearchPayload,
  CrosswalkIndexPayload,
  FrameworkDatasetPayload,
  FrameworkManifestPayload,
} from '@/lib/api-static-data';
import { getCrossFrameworkMappingsFromIndex } from '@/lib/client-framework-data';
import { controlToMarkdown } from '@/lib/control-markdown';
import { MYCTRL_MCP_TITLE } from '@/lib/site-links';
import { slugifyControlId } from '@/lib/slugify';

export interface McpDataLoader {
  getManifest: () => Promise<FrameworkManifestPayload>;
  getDataset: (frameworkId: string) => Promise<FrameworkDatasetPayload>;
  getCrosswalk: () => Promise<CrosswalkIndexPayload>;
  getSearch: () => Promise<ControlSearchPayload>;
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = {
  name: 'myctrl-tools',
  title: MYCTRL_MCP_TITLE,
  version: '1.0.0',
} as const;

export const MCP_TOOLS = [
  {
    name: 'list_frameworks',
    description:
      'List cybersecurity compliance frameworks and risk lists tracked by myctrl.tools, including IDs, versions, license/loaded status, and control counts.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional case-insensitive filter matched against framework id, name, or tags.',
        },
        loadedOnly: {
          type: 'boolean',
          description: 'When true, return only frameworks whose built-in control catalogs are loaded.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_control',
    description:
      'Fetch the full Markdown specification for a single security control or risk item (statement, parameters, enhancements, assessment questions, cloud verification snippets, and cross-framework mappings).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        framework_id: {
          type: 'string',
          description: 'Framework identifier (e.g. "nist-800-53-r5", "fedramp-rev5", "owasp-llm-top10").',
        },
        control_id: {
          type: 'string',
          description: 'Control ID or slug (e.g. "AC-2", "ac-2", "AC-2(1)", "LLM01").',
        },
      },
      required: ['framework_id', 'control_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_crosswalk',
    description:
      'Return cross-framework control mappings for a given framework and control ID (direct pairs and NIST bridge mappings).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        framework_id: {
          type: 'string',
          description: 'Source framework identifier (e.g. "nist-800-53-r5", "nist-csf-v2", "fedramp-rev5").',
        },
        control_id: {
          type: 'string',
          description: 'Control identifier or slug (e.g. "AC-2", "GV.OC-01").',
        },
      },
      required: ['framework_id', 'control_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_controls',
    description:
      'Search loaded compliance controls and risk entries by keyword, control ID, title, or description.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query (control ID or keywords such as "audit log" or "AC-2").',
        },
        framework_id: {
          type: 'string',
          description: 'Optional framework ID filter (e.g. "nist-800-53-r5").',
        },
        limit: {
          type: 'integer',
          description: 'Maximum number of results to return (default 10, max 25).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
] as const;

function textResult(text: string, isError = false) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function runListFrameworks(
  args: Record<string, unknown>,
  loader: McpDataLoader,
) {
  const query = asString(args.query).toLowerCase();
  const loadedOnly = args.loadedOnly === true;
  const manifest = await loader.getManifest();

  const filtered = manifest.frameworks.filter((fw) => {
    if (loadedOnly && !fw.loaded) return false;
    if (!query) return true;
    return (
      fw.id.toLowerCase().includes(query) ||
      fw.name.toLowerCase().includes(query) ||
      fw.tags.some((t) => t.toLowerCase().includes(query))
    );
  });

  const lines = [
    `Found ${filtered.length} framework(s):`,
    '',
    ...filtered.map((fw) => {
      const status = fw.loaded ? `${fw.controlCount} ${fw.itemLabel}` : 'external-only reference';
      return `- **${fw.id}** — ${fw.name} v${fw.version} (${status}) · https://myctrl.tools${fw.basePath}/${fw.id}.md`;
    }),
  ];

  return textResult(lines.join('\n'));
}

async function runGetControl(
  args: Record<string, unknown>,
  loader: McpDataLoader,
) {
  const frameworkId = asString(args.framework_id);
  const controlInput = asString(args.control_id);

  if (!frameworkId || !controlInput) {
    return textResult('Both "framework_id" and "control_id" are required.', true);
  }
  if (!isValidFramework(frameworkId)) {
    return textResult(`Unknown framework "${frameworkId}". Use list_frameworks to discover valid IDs.`, true);
  }

  const config = getFrameworkConfig(frameworkId);
  const manifest = await loader.getManifest();
  const entry = manifest.frameworks.find((fw) => fw.id === frameworkId);

  if (!entry?.loaded) {
    const lines = [
      `# ${config.name} — ${controlInput}`,
      '',
      `Notice: "${frameworkId}" is an external-only standard whose verbatim control text is not redistributed by myctrl.tools due to publisher copyright (${config.license}).`,
      ...(config.officialUrl ? [`- Official source: ${config.officialUrl}`] : []),
      `- Published metadata & crosswalk links: https://myctrl.tools/frameworks/${frameworkId}`,
    ];
    return textResult(lines.join('\n'));
  }

  const [dataset, crosswalkIndex] = await Promise.all([
    loader.getDataset(frameworkId),
    loader.getCrosswalk(),
  ]);

  const targetSlug = slugifyControlId(controlInput);
  const targetLower = controlInput.toLowerCase();
  const control = dataset.controls.find(
    (c) =>
      slugifyControlId(c.control_id) === targetSlug ||
      c.control_id.toLowerCase() === targetLower,
  );

  if (!control) {
    return textResult(`Control "${controlInput}" not found in "${frameworkId}".`, true);
  }

  const crosswalkMappings = getCrossFrameworkMappingsFromIndex({
    index: crosswalkIndex,
    controlId: control.control_id,
    frameworkId,
    stigNistMappings: dataset.stigNistMappings?.[control.control_id],
  });

  const md = controlToMarkdown({
    control,
    frameworkName: `${config.name} ${config.version}`.trim(),
    frameworkId,
    familyName: dataset.families[control.family] || control.family,
    basePath: dataset.basePath,
    crosswalkMappings,
    cloudImplementation: dataset.cloudImplementations?.[control.control_id],
    relevantTechnologies: dataset.relevantTechnologies?.[control.control_id],
  });

  return textResult(md);
}

async function runGetCrosswalk(
  args: Record<string, unknown>,
  loader: McpDataLoader,
) {
  const frameworkId = asString(args.framework_id);
  const controlInput = asString(args.control_id);

  if (!frameworkId || !controlInput) {
    return textResult('Both "framework_id" and "control_id" are required.', true);
  }
  if (!isValidFramework(frameworkId)) {
    return textResult(`Unknown framework "${frameworkId}".`, true);
  }

  const [crosswalkIndex, manifest] = await Promise.all([
    loader.getCrosswalk(),
    loader.getManifest(),
  ]);
  const entry = manifest.frameworks.find((fw) => fw.id === frameworkId);

  let canonicalId = controlInput.toUpperCase();
  let stigNistMappings: string[] | undefined;

  if (entry?.loaded) {
    const dataset = await loader.getDataset(frameworkId);
    const targetSlug = slugifyControlId(controlInput);
    const match = dataset.controls.find(
      (c) =>
        slugifyControlId(c.control_id) === targetSlug ||
        c.control_id.toLowerCase() === controlInput.toLowerCase(),
    );
    if (match) {
      canonicalId = match.control_id;
      stigNistMappings = dataset.stigNistMappings?.[match.control_id];
    }
  }

  const mappings = getCrossFrameworkMappingsFromIndex({
    index: crosswalkIndex,
    controlId: canonicalId,
    frameworkId,
    stigNistMappings,
  });

  if (mappings.length === 0) {
    return textResult(`No published crosswalk mappings found for ${frameworkId} ${canonicalId}.`);
  }

  const lines = [
    `Crosswalk mappings for **${frameworkId} · ${canonicalId}**:`,
    '',
    ...mappings.map((m) => `- **${m.frameworkName}** (\`${m.frameworkId}\`): ${m.controlIds.join(', ')}`),
  ];

  return textResult(lines.join('\n'));
}

async function runSearchControls(
  args: Record<string, unknown>,
  loader: McpDataLoader,
) {
  const query = asString(args.query).toLowerCase();
  const frameworkFilter = asString(args.framework_id);
  const rawLimit = typeof args.limit === 'number' ? args.limit : 10;
  const limit = Math.min(Math.max(Math.trunc(rawLimit) || 10, 1), 25);

  if (!query) {
    return textResult('Search parameter "query" must be non-empty.', true);
  }

  const searchPayload = await loader.getSearch();
  const terms = query.split(/\s+/).filter(Boolean);

  const scored: Array<{ score: number; entry: ControlSearchPayload['entries'][number] }> = [];
  for (const entry of searchPayload.entries) {
    const [id, title, , description, fwId] = entry;
    if (frameworkFilter && fwId !== frameworkFilter) continue;

    const idLower = id.toLowerCase();
    const titleLower = title.toLowerCase();
    const descLower = description.toLowerCase();
    const haystack = `${idLower} ${titleLower} ${descLower}`;

    if (!terms.every((t) => haystack.includes(t))) continue;

    let score = 1;
    if (idLower === query) score = 100;
    else if (idLower.startsWith(query)) score = 60;
    else if (titleLower.includes(query)) score = 30;

    scored.push({ score, entry });
  }

  scored.sort((a, b) => b.score - a.score || a.entry[0].localeCompare(b.entry[0]));
  const top = scored.slice(0, limit);

  if (top.length === 0) {
    return textResult(`No loaded controls matched "${query}".`);
  }

  const lines = [
    `Top ${top.length} match(es) for "${query}" (of ${scored.length} total):`,
    '',
    ...top.map(({ entry: [id, title, , desc, fwId, href] }) => {
      const mdUrl = `https://myctrl.tools${href}.md`;
      return `- **${id}** (${fwId}): ${title} — ${desc.slice(0, 140)} ([.md](${mdUrl}))`;
    }),
  ];

  return textResult(lines.join('\n'));
}

export async function handleMcpRequest(
  req: JsonRpcRequest,
  loader: McpDataLoader,
): Promise<JsonRpcResponse | null> {
  const hasId = req.id !== undefined && req.id !== null;
  const id = req.id ?? null;

  if (!req || typeof req !== 'object' || typeof req.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid JSON-RPC Request' },
    };
  }

  const params = req.params ?? {};

  switch (req.method) {
    case 'initialize': {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {},
          },
          serverInfo: MCP_SERVER_INFO,
          instructions:
            'Read-only compliance control reference server for myctrl.tools. Use list_frameworks, get_control, get_crosswalk, and search_controls instead of guessing control text.',
        },
      };
    }

    case 'notifications/initialized': {
      if (!hasId) return null;
      return { jsonrpc: '2.0', id, result: {} };
    }

    case 'ping': {
      return { jsonrpc: '2.0', id, result: {} };
    }

    case 'tools/list': {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    case 'tools/call': {
      const name = asString(params.name);
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};

      try {
        let result;
        switch (name) {
          case 'list_frameworks':
            result = await runListFrameworks(args, loader);
            break;
          case 'get_control':
            result = await runGetControl(args, loader);
            break;
          case 'get_crosswalk':
            result = await runGetCrosswalk(args, loader);
            break;
          case 'search_controls':
            result = await runSearchControls(args, loader);
            break;
          default:
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Unknown tool: ${name}` },
            };
        }
        return { jsonrpc: '2.0', id, result };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Tool execution error';
        return {
          jsonrpc: '2.0',
          id,
          result: textResult(message, true),
        };
      }
    }

    default: {
      if (!hasId && req.method.startsWith('notifications/')) {
        return null;
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
    }
  }
}
