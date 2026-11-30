export type TrustProgramStatus = 'available' | 'in-progress' | 'planned' | 'not-applicable';
export type TrustDocumentAvailability = 'public' | 'request' | 'coming-soon';

export interface TrustCenterProgram {
  name: string;
  status: TrustProgramStatus;
  summary: string;
  href?: string;
}

export interface TrustCenterDocument {
  name: string;
  availability: TrustDocumentAvailability;
  description: string;
  url?: string;
}

export interface TrustCenterProfile {
  organization: {
    name: string;
    summary: string;
    securityContact?: string;
    website?: string;
  };
  updatedAt: string;
  programs: TrustCenterProgram[];
  documents: TrustCenterDocument[];
  disclosure?: string;
}

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'assessment',
  'assessments',
  'controlStatuses',
  'assessmentCryptoModules',
  'agentConversations',
  'providerConfigs',
  'apiKey',
  'evidence',
]);

const PROGRAM_STATUSES = new Set<TrustProgramStatus>([
  'available',
  'in-progress',
  'planned',
  'not-applicable',
]);

const DOCUMENT_AVAILABILITY = new Set<TrustDocumentAvailability>([
  'public',
  'request',
  'coming-soon',
]);

function containsForbiddenPublicKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsForbiddenPublicKey);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, nested]) => (
    FORBIDDEN_PUBLIC_KEYS.has(key) || containsForbiddenPublicKey(nested)
  ));
}

function isSafePublicUrl(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function assertText(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Trust center ${field} is required`);
  }
}

export function defineTrustCenterProfile(profile: TrustCenterProfile): TrustCenterProfile {
  if (containsForbiddenPublicKey(profile)) {
    throw new Error('Private assessment data is not allowed in public trust-center configuration');
  }

  assertText(profile.organization?.name, 'organization name');
  assertText(profile.organization?.summary, 'organization summary');
  assertText(profile.updatedAt, 'updated date');

  if (!Array.isArray(profile.programs) || !Array.isArray(profile.documents)) {
    throw new Error('Trust center programs and documents must be arrays');
  }

  for (const program of profile.programs) {
    assertText(program.name, 'program name');
    assertText(program.summary, 'program summary');
    if (!PROGRAM_STATUSES.has(program.status)) {
      throw new Error(`Unsupported trust center program status: ${program.status}`);
    }
    if (program.href && !isSafePublicUrl(program.href)) {
      throw new Error('Trust center program URLs must be relative paths or HTTPS URLs');
    }
  }

  for (const document of profile.documents) {
    assertText(document.name, 'document name');
    assertText(document.description, 'document description');
    if (!DOCUMENT_AVAILABILITY.has(document.availability)) {
      throw new Error(`Unsupported trust center document availability: ${document.availability}`);
    }
    if (document.url && !isSafePublicUrl(document.url)) {
      throw new Error('Trust center document URLs must be relative paths or HTTPS URLs');
    }
  }

  if (profile.organization.website && !isSafePublicUrl(profile.organization.website)) {
    throw new Error('Trust center organization website must be an HTTPS URL');
  }

  return profile;
}

export function isTrustCenterConfigured(profile: TrustCenterProfile): boolean {
  return profile.organization.name.trim().toLowerCase() !== 'configure your organization';
}
