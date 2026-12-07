import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EmailSender, OutgoingEmail } from '../../src/email';
import { startNodeServer, type RunningNodeServer } from '../../src/node/server';

const APP_ROOT = resolve(import.meta.dirname, '../..');
const ADMIN_TOKEN = 'test-container-admin-token-0123456789abcdef';

describe('Node HTTP server (container entrypoint)', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()?.();
    }
  });

  async function boot(
    envOverrides: Record<string, string | undefined> = {},
    sentEmails: OutgoingEmail[] = []
  ): Promise<RunningNodeServer> {
    const dataDir = mkdtempSync(join(tmpdir(), 'tmbc-server-'));
    cleanups.push(() => rmSync(dataDir, { recursive: true, force: true }));

    const emailSender: EmailSender = {
      async send(email) {
        sentEmails.push(email);
      }
    };

    const running = await startNodeServer(
      {
        HOST: '127.0.0.1',
        PORT: '0',
        DATA_DIR: dataDir,
        ADMIN_TOKEN,
        OUTBOX_DRAIN_INTERVAL_SECONDS: '0',
        ...envOverrides
      },
      { appRoot: APP_ROOT, emailSender }
    );
    cleanups.push(() => running.close());
    return running;
  }

  it('serves health probes, static assets with _headers parity, clean URLs, and 404 pages', async () => {
    const running = await boot();

    const health = await fetch(`${running.url}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const ready = await fetch(`${running.url}/readyz`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ ok: true, backend: 'sqlite' });

    const home = await fetch(`${running.url}/`);
    expect(home.status).toBe(200);
    expect(home.headers.get('content-type')).toContain('text/html');
    expect(home.headers.get('x-frame-options')).toBe('DENY');
    expect(home.headers.get('x-content-type-options')).toBe('nosniff');
    expect(home.headers.get('content-security-policy')).toContain("default-src 'self'");

    const adminRedirect = await fetch(`${running.url}/admin`, { redirect: 'manual' });
    expect(adminRedirect.status).toBe(308);
    expect(adminRedirect.headers.get('location')).toBe('/admin/');

    const adminPage = await fetch(`${running.url}/admin/`);
    expect(adminPage.status).toBe(200);
    expect(adminPage.headers.get('cache-control')).toBe('no-store');
    expect(adminPage.headers.get('x-robots-tag')).toBe('noindex, nofollow');

    const accessPage = await fetch(`${running.url}/access`);
    expect(accessPage.status).toBe(200);
    expect(accessPage.headers.get('cache-control')).toBe('no-store');

    const headersLeak = await fetch(`${running.url}/_headers`);
    expect(headersLeak.status).toBe(404);

    const traversal = await fetch(`${running.url}/%2e%2e/package.json`);
    expect(traversal.status).toBe(404);

    const missing = await fetch(`${running.url}/does-not-exist`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('text/html');
  });

  it('runs the full trust center workflow: upload gated doc, approve viewer, watermark download, and MCP over HTTP', async () => {
    const sentEmails: OutgoingEmail[] = [];
    const running = await boot({ PUBLIC_BASE_URL: 'https://trust.corp.example' }, sentEmails);

    // Public API + SEO routes
    const siteRes = await fetch(`${running.url}/api/site`);
    expect(siteRes.status).toBe(200);
    const siteBody = await siteRes.json() as { site: { companyName: string } };
    expect(siteBody.site.companyName).toBe('Northstar Labs');

    const robotsRes = await fetch(`${running.url}/robots.txt`);
    expect(robotsRes.status).toBe(200);
    expect(await robotsRes.text()).toContain('Sitemap: https://trust.corp.example/sitemap.xml');

    // Admin upload of a request-only text document
    const form = new FormData();
    form.set('title', 'Pen Test Summary 2026');
    form.set('description', 'Annual external penetration test');
    form.set('visibility', 'request');
    form.set('file', new File(['Zero critical findings.'], 'pentest.txt', { type: 'text/plain' }));

    const uploadRes = await fetch(`${running.url}/api/admin/documents/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      body: form
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = await uploadRes.json() as { document: { id: string } };
    const docId = uploaded.document.id;

    // Publish it via MCP over stateless Streamable HTTP
    const mcpUnauth = await fetch(`${running.url}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } } })
    });
    expect(mcpUnauth.status).toBe(401);

    const mcpHeaders = {
      authorization: `Bearer ${ADMIN_TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    };

    const listToolsRes = await fetch(`${running.url}/mcp`, {
      method: 'POST',
      headers: mcpHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    });
    expect(listToolsRes.status).toBe(200);
    const listToolsBody = await listToolsRes.json() as { result: { tools: Array<{ name: string }> } };
    expect(listToolsBody.result.tools.some((t) => t.name === 'set_lifecycle')).toBe(true);

    // Move draft -> review -> published via MCP over stateless Streamable HTTP
    const reviewRes = await fetch(`${running.url}/mcp`, {
      method: 'POST',
      headers: mcpHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'set_lifecycle',
          arguments: { kind: 'documents', id: docId, lifecycle: 'review' }
        }
      })
    });
    expect(reviewRes.status).toBe(200);
    const reviewBody = await reviewRes.json() as { result: { isError?: boolean } };
    expect(reviewBody.result.isError).toBeUndefined();

    const publishRes = await fetch(`${running.url}/mcp`, {
      method: 'POST',
      headers: mcpHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'set_lifecycle',
          arguments: { kind: 'documents', id: docId, lifecycle: 'published' }
        }
      })
    });
    expect(publishRes.status).toBe(200);
    const publishBody = await publishRes.json() as { result: { isError?: boolean } };
    expect(publishBody.result.isError).toBeUndefined();

    // Add a viewer directly and verify emailed access link + watermarked download
    const addViewerRes = await fetch(`${running.url}/api/admin/viewers`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'auditor@enterprise.example',
        name: 'Jordan Auditor',
        companyName: 'Enterprise Corp',
        accessLevel: 'PARTIAL_ACCESS',
        resourceIds: [docId],
        isNdaRequired: false
      })
    });
    expect(addViewerRes.status).toBe(201);
    await running.app.waitForBackground();

    expect(sentEmails).toHaveLength(1);
    const match = sentEmails[0]!.bodyText.match(/https:\/\/trust\.corp\.example\/access\?token=([A-Za-z0-9_-]+)/);
    expect(match?.[1]).toBeTruthy();
    const viewerToken = match![1]!;

    const downloadRes = await fetch(`${running.url}/api/viewer/${viewerToken}/documents/${docId}`);
    expect(downloadRes.status).toBe(200);
    const downloadedText = await downloadRes.text();
    expect(downloadedText).toContain('Zero critical findings.');
    expect(downloadedText).toContain('auditor@enterprise.example');
    expect(downloadedText).toContain('Enterprise Corp');
  });

  it('prevents IP rate-limit spoofing when TRUST_PROXY is false and supports OIDC proxy header auth', async () => {
    const running = await boot({
      TRUST_PROXY: 'false',
      RATE_LIMIT_MAX: '2',
      RATE_LIMIT_WINDOW_SECONDS: '60',
      AUTH_PROXY_HEADER: 'X-Auth-Request-Email',
      AUTH_PROXY_SECRET_HEADER: 'X-Proxy-Secret',
      AUTH_PROXY_SECRET: 'ingress-secret'
    });

    // Even when attacker varies X-Forwarded-For, TRUST_PROXY=false pins them to socket IP.
    const postSub = (spoofIp: string, email: string) => fetch(`${running.url}/api/subscribe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': spoofIp,
        'cf-connecting-ip': spoofIp
      },
      body: JSON.stringify({ email })
    });

    expect((await postSub('198.51.100.1', 'a@example.com')).status).toBe(202);
    expect((await postSub('198.51.100.2', 'b@example.com')).status).toBe(202);
    expect((await postSub('198.51.100.3', 'c@example.com')).status).toBe(429);

    // Proxy header auth works when both user header and shared secret match.
    const denied = await fetch(`${running.url}/api/admin/site`, {
      headers: { 'x-auth-request-email': 'ops@corp.example' }
    });
    expect(denied.status).toBe(401);

    const allowed = await fetch(`${running.url}/api/admin/site`, {
      headers: { 'x-auth-request-email': 'ops@corp.example', 'x-proxy-secret': 'ingress-secret' }
    });
    expect(allowed.status).toBe(200);
  });
});
