import { describe, expect, it } from 'vitest';
import {
  defineTrustCenterProfile,
  isTrustCenterConfigured,
  type TrustCenterProfile,
} from '../trust-center';

const profile: TrustCenterProfile = {
  organization: {
    name: 'Example Security',
    summary: 'Public security and compliance information.',
    securityContact: 'security@example.com',
  },
  updatedAt: '2026-08-10',
  programs: [
    {
      name: 'SOC 2 Type II',
      status: 'available',
      summary: 'Independent examination completed.',
    },
  ],
  documents: [
    {
      name: 'SOC 2 report',
      availability: 'request',
      description: 'Available to qualified customers under NDA.',
    },
  ],
};

describe('trust center profiles', () => {
  it('accepts a complete public profile', () => {
    expect(defineTrustCenterProfile(profile)).toEqual(profile);
    expect(isTrustCenterConfigured(profile)).toBe(true);
  });

  it('keeps a placeholder profile out of published-ready state', () => {
    expect(isTrustCenterConfigured({
      ...profile,
      organization: { ...profile.organization, name: 'Configure your organization' },
    })).toBe(false);
  });

  it('rejects private assessment fields from public trust-center configuration', () => {
    expect(() => defineTrustCenterProfile({
      ...profile,
      controlStatuses: [{ controlId: 'AC-1', notes: 'private evidence' }],
    } as unknown as TrustCenterProfile)).toThrow('Private assessment data is not allowed');
  });

  it('rejects unsafe document links', () => {
    expect(() => defineTrustCenterProfile({
      ...profile,
      documents: [{ ...profile.documents[0], url: 'javascript:alert(1)' }],
    })).toThrow('Trust center document URLs');
  });

  it('rejects protocol-relative links that escape the deployment origin', () => {
    expect(() => defineTrustCenterProfile({
      ...profile,
      documents: [{ ...profile.documents[0], url: '//example.invalid/report' }],
    })).toThrow('Trust center document URLs');
  });
});
