import { defineTrustCenterProfile } from '../lib/trust-center';

/**
 * Public trust-center content.
 *
 * Keep private assessment records, evidence, provider keys, and internal notes
 * out of this file. The build validates the profile before publishing it.
 */
export const trustCenterProfile = defineTrustCenterProfile({
  organization: {
    name: 'Configure your organization',
    summary: 'Edit src/data/trust-center-profile.ts with the public security and compliance information your organization is ready to share.',
    securityContact: 'security@example.com',
  },
  updatedAt: 'Not yet published',
  programs: [],
  documents: [],
  disclosure: 'This public trust center is intentionally separated from private selfgap assessment records stored in browser IndexedDB.',
});
