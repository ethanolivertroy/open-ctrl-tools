import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { composeAuthenticators, createProxyHeaderAuthenticator } from '../../src/node/auth';
import { OpenAiCompatibleAi } from '../../src/node/openai-ai';
import { MemoryRateLimiter } from '../../src/node/rate-limiter';
import { SmtpEmailSender } from '../../src/node/smtp';
import { FilesystemDocumentStore, S3DocumentStore } from '../../src/node/storage';

describe('Node runtime adapters', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()?.();
    }
  });

  describe('FilesystemDocumentStore', () => {
    it('stores, retrieves, and deletes files and rejects path traversal', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tmbc-fs-'));
      cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
      const store = new FilesystemDocumentStore(dir);

      const bytes = new TextEncoder().encode('%PDF-1.4 fake');
      await store.put('documents/soc2-2026.pdf', bytes, 'application/pdf');

      const loaded = await store.get('documents/soc2-2026.pdf');
      expect(loaded).not.toBeNull();
      expect(loaded?.contentType).toBe('application/pdf');
      expect(new TextDecoder().decode(loaded?.bytes)).toBe('%PDF-1.4 fake');

      await store.delete('documents/soc2-2026.pdf');
      expect(await store.get('documents/soc2-2026.pdf')).toBeNull();

      await expect(store.put('../escape.txt', bytes, 'text/plain')).rejects.toThrow();
      await expect(store.get('/etc/passwd')).rejects.toThrow();
      await expect(store.get('a/\0/b')).rejects.toThrow();
    });
  });

  describe('S3DocumentStore', () => {
    it('signs requests with AWS SigV4 and performs PUT, GET, DELETE against an S3-compatible endpoint', async () => {
      const objects = new Map<string, { body: Buffer; contentType: string }>();
      const seenAuthHeaders: string[] = [];

      const server = http.createServer((req, res) => {
        seenAuthHeaders.push(String(req.headers.authorization ?? ''));
        const key = req.url ?? '/';
        if (req.method === 'PUT') {
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => {
            objects.set(key, {
              body: Buffer.concat(chunks),
              contentType: String(req.headers['content-type'] ?? 'application/octet-stream')
            });
            res.statusCode = 200;
            res.end();
          });
          return;
        }
        if (req.method === 'GET') {
          const entry = objects.get(key);
          if (!entry) {
            res.statusCode = 404;
            res.end();
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', entry.contentType);
          res.end(entry.body);
          return;
        }
        if (req.method === 'DELETE') {
          objects.delete(key);
          res.statusCode = 204;
          res.end();
          return;
        }
        res.statusCode = 405;
        res.end();
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
      const port = (server.address() as net.AddressInfo).port;

      const store = new S3DocumentStore({
        bucket: 'trust-docs',
        region: 'us-east-1',
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        endpoint: `http://127.0.0.1:${port}`,
        forcePathStyle: true,
        prefix: 'prod'
      });

      await store.put('docs/report.txt', new TextEncoder().encode('confidential'), 'text/plain');
      expect(objects.has('/trust-docs/prod/docs/report.txt')).toBe(true);

      const loaded = await store.get('docs/report.txt');
      expect(loaded?.contentType).toBe('text/plain');
      expect(new TextDecoder().decode(loaded?.bytes)).toBe('confidential');

      await store.delete('docs/report.txt');
      expect(await store.get('docs/report.txt')).toBeNull();

      expect(seenAuthHeaders.length).toBe(4);
      for (const header of seenAuthHeaders) {
        expect(header).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=.*Signature=[0-9a-f]{64}$/);
      }
    });
  });

  describe('SmtpEmailSender', () => {
    it('completes EHLO, AUTH PLAIN, MAIL FROM, RCPT TO, DATA, and QUIT against an SMTP server', async () => {
      const receivedCommands: string[] = [];
      let receivedBody = '';

      const server = net.createServer((socket) => {
        let inData = false;
        let buffer = '';
        socket.write('220 mock-smtp.local ESMTP ready\r\n');

        socket.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          if (inData) {
            const endMarker = buffer.indexOf('\r\n.\r\n');
            if (endMarker !== -1) {
              receivedBody = buffer.slice(0, endMarker);
              buffer = buffer.slice(endMarker + 5);
              inData = false;
              socket.write('250 2.0.0 Queued\r\n');
            }
            return;
          }
          let idx = buffer.indexOf('\r\n');
          while (idx !== -1) {
            const line = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            receivedCommands.push(line);
            if (line.startsWith('EHLO')) {
              socket.write('250-mock-smtp.local\r\n250 AUTH PLAIN LOGIN\r\n');
            } else if (line.startsWith('AUTH PLAIN')) {
              socket.write('235 2.7.0 Authentication successful\r\n');
            } else if (line.startsWith('MAIL FROM:') || line.startsWith('RCPT TO:')) {
              socket.write('250 2.1.0 OK\r\n');
            } else if (line === 'DATA') {
              inData = true;
              socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
              break;
            } else if (line === 'QUIT') {
              socket.write('221 2.0.0 Bye\r\n');
              socket.end();
              break;
            } else {
              socket.write('500 Unknown command\r\n');
            }
            idx = buffer.indexOf('\r\n');
          }
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
      const port = (server.address() as net.AddressInfo).port;

      const sender = new SmtpEmailSender({
        host: '127.0.0.1',
        port,
        from: 'Northstar Trust <trust@northstar.example>',
        user: 'relay-user',
        pass: 'relay-pass',
        starttls: 'disabled'
      });

      await sender.send({
        to: 'reviewer@buyer.example',
        subject: 'Trust Center — Access Link',
        bodyText: 'Hello!\n.leading dot line\nDone.',
        template: 'viewer-access',
        headers: { 'List-Unsubscribe': '<https://trust.example/unsubscribe?token=abc>' }
      });

      expect(receivedCommands).toContain('MAIL FROM:<trust@northstar.example>');
      expect(receivedCommands).toContain('RCPT TO:<reviewer@buyer.example>');
      expect(receivedCommands.some((cmd) => cmd.startsWith('AUTH PLAIN '))).toBe(true);
      expect(receivedBody).toContain('List-Unsubscribe: <https://trust.example/unsubscribe?token=abc>');
      expect(receivedBody).toContain('Content-Transfer-Encoding: base64');

      // Decode the base64 MIME body to confirm exact content preservation.
      const [, base64Body] = receivedBody.split('\r\n\r\n');
      const decoded = Buffer.from((base64Body ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8');
      expect(decoded).toBe('Hello!\r\n.leading dot line\r\nDone.');
    });

    it('rejects malformed envelope addresses with header injection characters', async () => {
      const sender = new SmtpEmailSender({ host: '127.0.0.1', port: 1, from: 'trust@example.com' });
      await expect(sender.send({
        to: 'victim@example.com\r\nBcc: attacker@evil.example',
        subject: 'Hi',
        bodyText: 'Body',
        template: 'test'
      })).rejects.toThrow(/Invalid email address/);
    });
  });

  describe('MemoryRateLimiter', () => {
    it('enforces per-key quotas and resets after the window', async () => {
      let current = 1_000;
      const limiter = new MemoryRateLimiter(2, 60, () => current);
      expect(await limiter.allow('subscribe:1.2.3.4')).toBe(true);
      expect(await limiter.allow('subscribe:1.2.3.4')).toBe(true);
      expect(await limiter.allow('subscribe:1.2.3.4')).toBe(false);
      expect(await limiter.allow('subscribe:5.6.7.8')).toBe(true);

      current += 60_000;
      expect(await limiter.allow('subscribe:1.2.3.4')).toBe(true);
    });
  });

  describe('OpenAiCompatibleAi', () => {
    it('posts to /chat/completions and returns the assistant message text', async () => {
      let seenAuth = '';
      let seenUrl = '';
      const ai = new OpenAiCompatibleAi(
        { baseUrl: 'http://ollama.internal:11434/v1', model: 'llama3.1', apiKey: 'secret-key' },
        async (input, init) => {
          seenUrl = String(input);
          seenAuth = (init?.headers as Record<string, string>)?.authorization ?? '';
          return new Response(JSON.stringify({
            choices: [{ message: { content: 'We hold SOC 2 Type II.' } }]
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
      );

      const result = await ai.run('ignored', { messages: [{ role: 'user', content: 'SOC 2?' }] });
      expect(seenUrl).toBe('http://ollama.internal:11434/v1/chat/completions');
      expect(seenAuth).toBe('Bearer secret-key');
      expect(result).toEqual({ response: 'We hold SOC 2 Type II.' });
    });
  });

  describe('Proxy header authentication', () => {
    it('authenticates valid proxy headers and enforces optional shared proxy secret', async () => {
      const auth = createProxyHeaderAuthenticator({
        userHeader: 'X-Auth-Request-Email',
        secretHeader: 'X-Proxy-Secret',
        secretValue: 'shared-proxy-secret'
      });

      const missingSecret = new Request('https://trust.example/api/admin/state', {
        headers: { 'x-auth-request-email': 'sec@example.com' }
      });
      expect(await auth(missingSecret)).toBeNull();

      const wrongSecret = new Request('https://trust.example/api/admin/state', {
        headers: { 'x-auth-request-email': 'sec@example.com', 'x-proxy-secret': 'wrong' }
      });
      expect(await auth(wrongSecret)).toBeNull();

      const valid = new Request('https://trust.example/api/admin/state', {
        headers: { 'x-auth-request-email': 'sec@example.com', 'x-proxy-secret': 'shared-proxy-secret' }
      });
      expect(await auth(valid)).toEqual({ actor: 'sec@example.com' });

      const composed = composeAuthenticators([async () => null, auth]);
      expect(await composed!(valid)).toEqual({ actor: 'sec@example.com' });
    });
  });
});
