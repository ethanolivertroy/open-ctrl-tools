import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { createNodeApp, type NodeApp, type NodeAppOptions, type NodeEnv } from './config';

const MAX_REQUEST_BODY_BYTES = 16 * 1024 * 1024; // 16 MiB upper guard (uploads cap at 10 MiB)

function sanitizeRemoteAddress(address: string | undefined): string | null {
  if (!address) return null;
  if (address.startsWith('::ffff:')) return address.slice(7);
  return address;
}

function toWebRequest(req: IncomingMessage, trustProxy: boolean): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const remoteIp = sanitizeRemoteAddress(req.socket.remoteAddress);
  if (!trustProxy) {
    // Prevent spoofed rate-limit / NDA IP headers when not behind a trusted proxy.
    headers.delete('cf-connecting-ip');
    headers.delete('x-forwarded-for');
    headers.delete('x-forwarded-proto');
    headers.delete('x-forwarded-host');
    if (remoteIp) headers.set('x-forwarded-for', remoteIp);
  } else if (!headers.get('cf-connecting-ip') && !headers.get('x-forwarded-for') && remoteIp) {
    headers.set('x-forwarded-for', remoteIp);
  }

  const forwardedProto = trustProxy ? headers.get('x-forwarded-proto')?.split(',')[0]?.trim() : undefined;
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : 'http';
  const forwardedHost = trustProxy ? headers.get('x-forwarded-host')?.split(',')[0]?.trim() : undefined;
  const host = forwardedHost || headers.get('host') || '127.0.0.1';
  const url = `${proto}://${host}${req.url ?? '/'}`;

  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';

  const init: RequestInit & { duplex?: 'half' } = {
    method,
    headers
  };

  if (hasBody) {
    init.body = Readable.toWeb(req) as unknown as BodyInit;
    init.duplex = 'half';
  }

  return new Request(url, init);
}

async function writeWebResponse(webResponse: Response, res: ServerResponse): Promise<void> {
  res.statusCode = webResponse.status;
  for (const [key, value] of webResponse.headers.entries()) {
    res.setHeader(key, value);
  }
  if (!webResponse.body) {
    res.end();
    return;
  }
  const nodeStream = Readable.fromWeb(webResponse.body as unknown as WebReadableStream);
  await new Promise<void>((resolveStream, rejectStream) => {
    nodeStream.on('error', rejectStream);
    res.on('error', rejectStream);
    res.on('finish', resolveStream);
    nodeStream.pipe(res);
  });
}

export interface RunningNodeServer {
  server: http.Server;
  app: NodeApp;
  url: string;
  port: number;
  host: string;
  close(): Promise<void>;
}

export async function startNodeServer(
  env: NodeEnv = process.env,
  options: NodeAppOptions = {}
): Promise<RunningNodeServer> {
  const app = await createNodeApp(env, options);
  const host = env.HOST?.trim() || '0.0.0.0';
  const port = env.PORT !== undefined && env.PORT !== '' ? Number.parseInt(env.PORT, 10) : 8787;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    await app.close();
    throw new Error(`Invalid PORT "${env.PORT}"`);
  }

  const server = http.createServer((req, res) => {
    const contentLength = Number(req.headers['content-length'] ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
      res.statusCode = 413;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Request body is too large.' }));
      return;
    }

    void (async () => {
      try {
        const webRequest = toWebRequest(req, app.trustProxy);
        const webResponse = await app.fetch(webRequest);
        await writeWebResponse(webResponse, res);
      } catch (error) {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'The request could not be completed.' }));
        } else if (!res.writableEnded) {
          res.end();
        }
        console.error(JSON.stringify({ context: 'http_server', error: error instanceof Error ? error.name : 'UnknownError' }));
      }
    })();
  });

  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 65_000;

  let drainTimer: NodeJS.Timeout | null = null;
  let draining = false;
  if (app.outboxDrainIntervalSeconds > 0 && app.services.emailSender) {
    drainTimer = setInterval(() => {
      if (draining) return;
      draining = true;
      void app.drainOutboxOnce(100)
        .catch((error) => {
          console.error(JSON.stringify({ context: 'outbox_drain', error: error instanceof Error ? error.message : 'UnknownError' }));
        })
        .finally(() => {
          draining = false;
        });
    }, app.outboxDrainIntervalSeconds * 1000);
    drainTimer.unref();
  }

  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(port, host, () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });
  } catch (error) {
    if (drainTimer) clearInterval(drainTimer);
    await app.close();
    throw error;
  }

  const address = server.address() as AddressInfo;
  const boundPort = address.port;
  const connectHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;

  let closed = false;
  return {
    server,
    app,
    host,
    port: boundPort,
    url: `http://${connectHost}:${boundPort}`,
    async close() {
      if (closed) return;
      closed = true;
      if (drainTimer) clearInterval(drainTimer);
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      await app.close();
    }
  };
}
