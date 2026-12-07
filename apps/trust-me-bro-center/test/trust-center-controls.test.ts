import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NDA_TEXT, matchAccessRule, normalizeAccessRule, publicSnapshot, type AccessRule, type Subprocessor } from '../src/domain';
import { sha256Hex } from '../src/services';
import { stampLines, watermarkPdf } from '../src/watermark';
import { adminRequest, fixtureState, gatedDocument, jsonRequest, setup } from './support/memory-repository';

type Json = Record<string, any>;
const read = async <T = Json>(response: Response) => (await response.json()) as T;
const NOW = '2026-08-30T12:00:00.000Z';

function subscriber(email: string, index: number) {
  return {
    id: `sub-${index}`, email, status: 'active' as const, createdAt: NOW, confirmedAt: NOW,
    confirmTokenHash: null, confirmExpiresAt: null, unsubscribeToken: `unsub-${index}`
  };
}

function rule(overrides: Partial<AccessRule>): AccessRule {
  return {
    id: 'rule', domain: 'example.com', action: 'APPROVE', accessLevel: 'PARTIAL_ACCESS', ndaRequired: true,
    expiresInDays: null, note: '', createdAt: NOW, updatedAt: NOW, ...overrides
  };
}

async function samplePdf(pages = 2): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) pdf.addPage([612, 792]).drawText(`SOC 2 page ${index + 1}`, { x: 72, y: 700 });
  return pdf.save();
}

async function createSubprocessor(handler: (request: Request) => Promise<Response>, fields: Json) {
  const created = await read<{ resource: Json }>(await handler(adminRequest('/api/admin/resources/subprocessors', { name: 'Acme Analytics', purpose: 'Product analytics', location: 'EU', ...fields })));
  const id = created.resource.id as string;
  await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'review' }));
  return id;
}

describe('subprocessor notice window', () => {
  it('refuses a publish that would not give the configured notice', async () => {
    const { handler } = setup();
    const undated = await createSubprocessor(handler, {});
    const missing = await handler(adminRequest(`/api/admin/resources/subprocessors/${undated}/lifecycle`, { lifecycle: 'published' }));
    expect(missing.status).toBe(400);
    expect((await read(missing)).error).toContain('2026-09-29');

    const early = await createSubprocessor(handler, { effectiveDate: '2026-09-28' });
    expect((await handler(adminRequest(`/api/admin/resources/subprocessors/${early}/lifecycle`, { lifecycle: 'published' }))).status).toBe(400);
  });

  it('emails each subscriber once, stamps the notice, and shows the change as upcoming', async () => {
    const { handler, repository, emailSender, clock } = setup();
    repository.subscribers.push(subscriber('a@customer.example', 1), subscriber('b@customer.example', 2));
    const id = await createSubprocessor(handler, { effectiveDate: '2026-09-29' });

    const published = await read(await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'published' })));
    expect(published).toMatchObject({ lifecycle: 'published', notified: 2 });
    expect(emailSender.sent.map((email) => email.to)).toEqual(['a@customer.example', 'b@customer.example']);
    const notice = emailSender.sent[0]!;
    expect(notice.template).toBe('subprocessor-notice');
    expect(notice.subject).toContain('Acme Analytics (effective 2026-09-29)');
    expect(notice.bodyText).toContain('email security@northstar.example by 2026-09-14');
    expect(notice.bodyText).toContain('/unsubscribe?token=unsub-1');
    expect(notice.headers).toEqual({ 'List-Unsubscribe': '<https://trust.example/unsubscribe?token=unsub-1>' });
    expect(repository.audits).toContain('subprocessor.notified');

    const site = await read<{ subprocessors: Json[] }>(await handler(new Request('https://trust.example/api/site')));
    expect(site.subprocessors[0]).toMatchObject({
      name: 'Acme Analytics', effectiveDate: '2026-09-29', status: 'UPCOMING', noticeDate: '2026-08-30', objectionDeadline: '2026-09-14'
    });
    expect(site.subprocessors[0]).not.toHaveProperty('notifiedAt');
    expect(site.subprocessors[0]).not.toHaveProperty('lifecycle');

    clock.now = new Date('2026-09-29T00:00:00.000Z');
    const live = await read<{ subprocessors: Json[] }>(await handler(new Request('https://trust.example/api/site')));
    expect(live.subprocessors[0]).toMatchObject({ status: 'ACTIVE', objectionDeadline: null });

    // Archiving and republishing is not a new appointment.
    await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'archived' }));
    await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'draft' }));
    await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'review' }));
    expect(await read(await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'published' })))).toMatchObject({ notified: 0 });
    expect(emailSender.sent).toHaveLength(2);
  });

  it('stamps the notice even with no subscribers, and honors an explicit emergency skip', async () => {
    const { handler, repository } = setup();
    const id = await createSubprocessor(handler, { effectiveDate: '2026-08-31' });
    const skipped = await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'published', skipNoticeWindow: true }));
    expect(skipped.status).toBe(200);
    expect(repository.state.subprocessors[0]?.notifiedAt).toBe(NOW);
    expect(repository.audits).toContain('subprocessors.notice_window_skipped');
  });

  it('accepts any date when the notice window is disabled', async () => {
    const { handler, repository } = setup();
    repository.state.site.subprocessorNoticeDays = 0;
    const id = await createSubprocessor(handler, {});
    expect((await handler(adminRequest(`/api/admin/resources/subprocessors/${id}/lifecycle`, { lifecycle: 'published' }))).status).toBe(200);
  });

  it('validates window settings and keeps private settings out of the public profile', async () => {
    const { handler } = setup();
    expect((await handler(adminRequest('/api/admin/site', { subprocessorNoticeDays: 400 }, 'PATCH'))).status).toBe(400);
    const saved = await read(await handler(adminRequest('/api/admin/site', { subprocessorNoticeDays: '45', subprocessorObjectionDays: 0, ndaText: 'Custom terms.' }, 'PATCH')));
    expect(saved.site).toMatchObject({ subprocessorNoticeDays: 45, subprocessorObjectionDays: 0, ndaText: 'Custom terms.' });
    const site = await read(await handler(new Request('https://trust.example/api/site')));
    expect(site.site).toMatchObject({ subprocessorNoticeDays: 45 });
    expect(site.site).not.toHaveProperty('ndaText');
    expect(site.site).not.toHaveProperty('watermarkDocuments');
  });

  it('computes upcoming status in the snapshot', () => {
    const state = fixtureState();
    const base: Subprocessor = { id: 's', name: 'S', description: '', purpose: '', location: '', url: '', effectiveDate: null, notifiedAt: null, lifecycle: 'published', sortOrder: 0 };
    state.subprocessors = [base, { ...base, id: 'later', effectiveDate: '2026-10-01', notifiedAt: NOW }];
    const [current, later] = publicSnapshot(state, { today: '2026-09-01' }).subprocessors;
    expect(current).toMatchObject({ status: 'ACTIVE', noticeDate: null, objectionDeadline: null });
    expect(later).toMatchObject({ status: 'UPCOMING', objectionDeadline: '2026-09-14' });
  });
});

describe('domain access rules', () => {
  it('normalizes domains and picks the most specific rule', () => {
    expect(normalizeAccessRule({ domain: '@Example.COM', action: 'APPROVE' }, 'r', NOW).domain).toBe('example.com');
    expect(normalizeAccessRule({ domain: '*.example.com', action: 'DENY' }, 'r', NOW).domain).toBe('example.com');
    expect(() => normalizeAccessRule({ domain: 'not a domain', action: 'APPROVE' }, 'r', NOW)).toThrow('email domain');
    expect(() => normalizeAccessRule({ domain: 'example.com', action: 'MAYBE' }, 'r', NOW)).toThrow('Rule action');

    const rules = [rule({ id: 'parent', domain: 'example.com' }), rule({ id: 'child', domain: 'contractors.example.com', action: 'DENY' })];
    expect(matchAccessRule('a@example.com', rules)?.id).toBe('parent');
    expect(matchAccessRule('a@eu.example.com', rules)?.id).toBe('parent');
    expect(matchAccessRule('a@contractors.example.com', rules)?.id).toBe('child');
    expect(matchAccessRule('a@notexample.com', rules)).toBeNull();
    expect(matchAccessRule('a@com', rules)).toBeNull();
  });

  it('manages rules through the admin API', async () => {
    const { handler, repository } = setup();
    expect((await handler(adminRequest('/api/admin/access-rules', { domain: 'bad', action: 'APPROVE' }))).status).toBe(400);
    const created = await read(await handler(adminRequest('/api/admin/access-rules', { domain: 'customer.example', action: 'APPROVE', expiresInDays: 90 })));
    expect(created).toMatchObject({ domain: 'customer.example', action: 'APPROVE', accessLevel: 'PARTIAL_ACCESS', ndaRequired: true, expiresInDays: 90 });
    expect((await handler(adminRequest('/api/admin/access-rules', { domain: 'CUSTOMER.example', action: 'DENY' }))).status).toBe(409);
    const updated = await read(await handler(adminRequest(`/api/admin/access-rules/${created.id}`, { accessLevel: 'FULL_ACCESS' }, 'PATCH')));
    expect(updated).toMatchObject({ domain: 'customer.example', accessLevel: 'FULL_ACCESS', expiresInDays: 90 });
    const listed = await read(await handler(adminRequest('/api/admin/access-rules', undefined, 'GET')));
    expect(listed.results).toHaveLength(1);
    expect((await handler(adminRequest(`/api/admin/access-rules/${created.id}`, undefined, 'DELETE'))).status).toBe(204);
    expect(repository.accessRules).toEqual([]);
    expect(repository.audits).toEqual(expect.arrayContaining(['access_rule.created', 'access_rule.updated', 'access_rule.deleted']));
  });

  it('auto-approves a matching request without an admin alert', async () => {
    const { handler, repository, emailSender } = setup();
    repository.accessRules.push(rule({ domain: 'customer.example', expiresInDays: 30 }));
    const response = await handler(jsonRequest('/api/access-requests', { name: 'Riley', email: 'riley@eu.customer.example', company: 'Customer', documentIds: ['gated'] }));
    expect(response.status).toBe(202);
    expect(await read(response)).toEqual({ ok: true, message: 'If the request is eligible, the security team will review it.' });

    expect(repository.accessRequests[0]?.status).toBe('approved');
    expect(repository.viewers[0]).toMatchObject({
      email: 'riley@eu.customer.example', accessLevel: 'PARTIAL_ACCESS', resourceIds: ['gated'], ndaRequired: true,
      expiresAt: '2026-09-29T12:00:00.000Z', addedBy: 'rule:customer.example'
    });
    expect(emailSender.sent.map((email) => [email.to, email.template])).toEqual([['riley@eu.customer.example', 'viewer-access']]);
    expect(repository.auditRows.find((row) => row.action === 'access_request.reviewed')?.actor).toBe('rule:customer.example');
  });

  it('silently denies a matching deny rule', async () => {
    const { handler, repository, emailSender } = setup();
    repository.accessRules.push(rule({ domain: 'competitor.example', action: 'DENY' }));
    const response = await handler(jsonRequest('/api/access-requests', { name: 'Sam', email: 'sam@competitor.example', company: 'Rival', documentIds: ['gated'] }));
    expect(response.status).toBe(202);
    expect(repository.accessRequests[0]).toMatchObject({ status: 'denied', denialReason: 'Denied by the competitor.example domain rule' });
    expect(repository.viewers).toEqual([]);
    expect(emailSender.sent).toEqual([]);
  });

  it('leaves requests beyond the rule, and revoked viewers, for a person', async () => {
    const { handler, repository, emailSender } = setup();
    repository.accessRules.push(rule({ domain: 'customer.example', accessLevel: 'PARTIAL_ACCESS' }));
    await handler(jsonRequest('/api/access-requests', { name: 'Full', email: 'full@customer.example', company: 'Customer', accessLevel: 'FULL_ACCESS' }));
    expect(repository.accessRequests[0]?.status).toBe('pending');
    expect(emailSender.sent[0]?.template).toBe('access-request-notification');

    repository.viewers.push({
      id: 'old', email: 'revoked@customer.example', name: 'Old', companyName: 'Customer', accessLevel: 'PARTIAL_ACCESS', resourceIds: ['gated'],
      ndaRequired: false, ndaAcceptedAt: null, expiresAt: null, tokenHash: null, addedBy: 'admin', accessRequestId: null,
      inviteSentAt: null, createdAt: NOW, updatedAt: NOW, removedAt: NOW
    });
    await handler(jsonRequest('/api/access-requests', { name: 'Old', email: 'revoked@customer.example', company: 'Customer', documentIds: ['gated'] }));
    expect(repository.accessRequests.find((entry) => entry.email === 'revoked@customer.example')?.status).toBe('pending');
  });
});

describe('watermarked downloads', () => {
  async function viewerWithFile(bytes: Uint8Array, contentType = 'application/pdf', fileName = 'soc2.pdf') {
    const harness = setup();
    harness.repository.state.documents = [gatedDocument({ sourceType: 'r2', url: null, objectKey: 'documents/soc2', fileName, mimeType: contentType })];
    await harness.documents.put('documents/soc2', bytes, contentType);
    await harness.handler(adminRequest('/api/admin/viewers', { email: 'auditor@customer.example', name: 'Ada Auditor', companyName: 'Customer Inc', accessLevel: 'PARTIAL_ACCESS', resourceIds: ['gated'] }));
    return harness;
  }

  it('stamps every page with the viewer and logs the download reference', async () => {
    const original = await samplePdf(3);
    const { handler, repository } = await viewerWithFile(original);
    const response = await handler(new Request('https://trust.example/api/viewer/test-token-1/documents/gated'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const stamped = new Uint8Array(await response.arrayBuffer());
    expect(stamped).not.toEqual(original);

    const parsed = await PDFDocument.load(stamped);
    expect(parsed.getPageCount()).toBe(3);
    expect(parsed.getSubject()).toContain('Prepared for Ada Auditor <auditor@customer.example> Customer Inc');
    const download = repository.auditRows.find((row) => row.action === 'documents.downloaded');
    expect(download).toMatchObject({ actor: 'viewer:auditor@customer.example', detail: { documentId: 'gated', watermarked: true } });
    expect(parsed.getSubject()).toContain(`Ref ${download?.detail.downloadId as string}`);
  });

  it('fails closed when a PDF cannot be stamped', async () => {
    const { handler, repository } = await viewerWithFile(new TextEncoder().encode('%PDF-1.7\nnot really a pdf'));
    const response = await handler(new Request('https://trust.example/api/viewer/test-token-1/documents/gated'));
    expect(response.status).toBe(503);
    expect(repository.audits).toContain('documents.watermark_failed');
  });

  it('adds a header and footer to text files', async () => {
    const { handler } = await viewerWithFile(new TextEncoder().encode('# Pen test summary\n'), 'text/markdown', 'pentest.md');
    const body = await (await handler(new Request('https://trust.example/api/viewer/test-token-1/documents/gated'))).text();
    expect(body.startsWith('Northstar Labs confidential. Prepared for Ada Auditor')).toBe(true);
    expect(body).toContain('# Pen test summary');
  });

  it('serves the original file when watermarking is turned off', async () => {
    const original = await samplePdf(1);
    const { handler, repository } = await viewerWithFile(original);
    repository.state.site.watermarkDocuments = false;
    const response = await handler(new Request('https://trust.example/api/viewer/test-token-1/documents/gated'));
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(original);
    expect(repository.auditRows.find((row) => row.action === 'documents.downloaded')?.detail.watermarked).toBe(false);
  });

  it('replaces characters the standard fonts cannot encode', async () => {
    const stamp = { companyName: 'Northstar', viewerName: 'Zoë 王', viewerEmail: 'z@example.com', viewerCompany: '', issuedAt: NOW, downloadId: 'd1' };
    expect(stampLines(stamp).footer).toContain('Prepared for Zoë ? <z@example.com>');
    await expect(watermarkPdf(await samplePdf(1), stamp)).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe('confidentiality agreement records', () => {
  async function ndaViewer() {
    const harness = setup();
    await harness.handler(adminRequest('/api/admin/viewers', { email: 'v@example.com', name: 'V', companyName: 'Co', isNdaRequired: true, accessLevel: 'PARTIAL_ACCESS', resourceIds: ['gated'] }));
    const snapshot = await read(await harness.handler(new Request('https://trust.example/api/viewer/test-token-1')));
    return { ...harness, nda: snapshot.viewer.nda as { text: string; sha256: string } };
  }

  it('shows the current text with its hash and requires both name and hash to accept', async () => {
    const { handler, nda } = await ndaViewer();
    expect(nda).toEqual({ text: DEFAULT_NDA_TEXT, sha256: await sha256Hex(DEFAULT_NDA_TEXT) });
    expect((await handler(jsonRequest('/api/viewer/test-token-1/nda', { ndaSha256: nda.sha256 }))).status).toBe(400);
    expect((await handler(jsonRequest('/api/viewer/test-token-1/nda', { ndaSha256: 'f'.repeat(64), signerName: 'V' }))).status).toBe(409);
    expect((await handler(new Request('https://trust.example/api/viewer/test-token-1/nda', { method: 'POST' }))).status).toBe(400);
  });

  it('refuses an acceptance of text the admin has since changed', async () => {
    const { handler, nda } = await ndaViewer();
    await handler(adminRequest('/api/admin/site', { ndaText: 'Revised terms.' }, 'PATCH'));
    expect((await handler(jsonRequest('/api/viewer/test-token-1/nda', { ndaSha256: nda.sha256, signerName: 'V' }))).status).toBe(409);
  });

  it('records the signer, text hash, network, and agent once', async () => {
    const { handler, repository, nda } = await ndaViewer();
    const accept = () => handler(jsonRequest('/api/viewer/test-token-1/nda', { ndaSha256: nda.sha256, signerName: 'Vee Viewer' }, 'POST', {
      'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Mozilla/5.0 test'
    }));
    expect(await read(await accept())).toEqual({ ok: true, ndaAcceptedAt: NOW });
    expect(await read(await accept())).toEqual({ ok: true, ndaAcceptedAt: NOW });
    expect(repository.ndaAcceptances).toHaveLength(1);

    const viewerId = repository.viewers[0]!.id;
    const detail = await read(await handler(adminRequest(`/api/admin/viewers/${viewerId}`, undefined, 'GET')));
    expect(detail.ndaAcceptances).toEqual([{
      id: expect.any(String), viewerId, email: 'v@example.com', signerName: 'Vee Viewer', companyName: 'Co',
      ndaSha256: nda.sha256, ipAddress: '203.0.113.9', userAgent: 'Mozilla/5.0 test', acceptedAt: NOW
    }]);
    const agreement = await read(await handler(adminRequest(`/api/admin/nda-agreements/${nda.sha256}`, undefined, 'GET')));
    expect(agreement).toMatchObject({ sha256: nda.sha256, body: DEFAULT_NDA_TEXT });
    expect((await handler(adminRequest('/api/admin/nda-agreements/not-a-hash', undefined, 'GET'))).status).toBe(404);
    expect(repository.auditRows.find((row) => row.action === 'viewer.nda_accepted')?.actor).toBe('viewer:v@example.com');
  });
});
