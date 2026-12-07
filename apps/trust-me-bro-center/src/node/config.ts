import { resolve } from 'node:path';
import { createAccessAuthenticator } from '../access';
import { createHandler } from '../app';
import { D1Repository } from '../d1-repository';
import { ConsoleEmailSender, drainOutbox, type EmailSender } from '../email';
import { json } from '../http';
import { isMcpPath } from '../mcp-tools';
import type { AppServices, DocumentStore, PublicRateLimiter } from '../services';
import { createTurnstileVerifier } from '../worker-services';
import { composeAuthenticators, createProxyHeaderAuthenticator } from './auth';
import { createNodeMcpHandler } from './mcp-http';
import { OpenAiCompatibleAi } from './openai-ai';
import { openPostgresDatabase } from './postgres-d1';
import { MemoryRateLimiter, PostgresRateLimiter } from './rate-limiter';
import { SmtpEmailSender } from './smtp';
import { openSqliteDatabase } from './sqlite-d1';
import { createStaticAssetHandler } from './static';
import { FilesystemDocumentStore, S3DocumentStore } from './storage';

export type NodeEnv = Record<string, string | undefined>;

export interface NodeAppOptions {
  /** Override base directory used to resolve default `public/`, `migrations/`, and `migrations-postgres/` paths. */
  appRoot?: string;
  /** Override document store (useful in tests). */
  documents?: DocumentStore;
  /** Override email sender (useful in tests). */
  emailSender?: EmailSender;
}

export interface NodeDatabase {
  backend: 'sqlite' | 'postgres';
  d1: D1Database;
  appliedMigrations: string[];
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export interface NodeApp {
  fetch(request: Request): Promise<Response>;
  services: AppServices;
  database: NodeDatabase;
  trustProxy: boolean;
  outboxDrainIntervalSeconds: number;
  drainOutboxOnce(limit?: number): Promise<{ sent: number; failed: number } | null>;
  waitForBackground(timeoutMs?: number): Promise<void>;
  close(): Promise<void>;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  const lower = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  return fallback;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function createNodeDocumentStore(env: NodeEnv): DocumentStore {
  const backend = (env.STORAGE_BACKEND ?? (env.S3_BUCKET ? 's3' : 'filesystem')).trim().toLowerCase();
  if (backend === 's3') {
    const bucket = env.S3_BUCKET?.trim();
    const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
    const region = (env.S3_REGION?.trim() || 'us-east-1');
    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('S3 storage requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY');
    }
    return new S3DocumentStore({
      bucket,
      region,
      accessKeyId,
      secretAccessKey,
      sessionToken: env.S3_SESSION_TOKEN?.trim() || undefined,
      endpoint: env.S3_ENDPOINT?.trim() || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE !== undefined ? parseBool(env.S3_FORCE_PATH_STYLE, false) : undefined,
      prefix: env.S3_PREFIX?.trim() || undefined
    });
  }
  if (backend === 'filesystem' || backend === 'fs' || backend === 'local') {
    const dir = env.STORAGE_DIR?.trim() || resolve(env.DATA_DIR?.trim() || './data', 'documents');
    return new FilesystemDocumentStore(dir);
  }
  throw new Error(`Unsupported STORAGE_BACKEND "${backend}". Use "filesystem" or "s3".`);
}

export function createNodeEmailSender(env: NodeEnv): EmailSender | undefined {
  if (parseBool(env.EMAIL_LOG_ONLY, false)) return new ConsoleEmailSender();
  const host = env.SMTP_HOST?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!host || !from) return undefined;

  const secure = parseBool(env.SMTP_SECURE, false);
  const defaultPort = secure ? 465 : 587;
  const port = parsePositiveInt(env.SMTP_PORT, defaultPort) || defaultPort;
  const starttlsRaw = env.SMTP_STARTTLS?.trim().toLowerCase();
  const starttls = starttlsRaw === 'required' || starttlsRaw === 'disabled' ? starttlsRaw : 'auto';

  return new SmtpEmailSender({
    host,
    port,
    from,
    secure,
    starttls,
    user: env.SMTP_USER?.trim() || undefined,
    pass: env.SMTP_PASS || undefined,
    ehloHost: env.SMTP_EHLO_HOST?.trim() || undefined,
    rejectUnauthorized: parseBool(env.SMTP_TLS_REJECT_UNAUTHORIZED, true),
    timeoutMs: parsePositiveInt(env.SMTP_TIMEOUT_MS, 15_000) || 15_000
  });
}

function isPostgresEnv(env: NodeEnv): boolean {
  const explicit = env.DATABASE_BACKEND?.trim().toLowerCase();
  if (explicit === 'postgres' || explicit === 'postgresql') return true;
  if (explicit === 'sqlite') return false;
  const url = env.DATABASE_URL?.trim() ?? '';
  return /^postgres(?:ql)?:\/\//i.test(url);
}

export async function createNodeApp(env: NodeEnv = process.env, options: NodeAppOptions = {}): Promise<NodeApp> {
  const appRoot = resolve(options.appRoot ?? process.cwd());
  const dataDir = env.DATA_DIR?.trim() || resolve(appRoot, 'data');
  const publicDir = env.PUBLIC_DIR?.trim() || resolve(appRoot, 'public');
  const autoMigrate = parseBool(env.AUTO_MIGRATE, true);
  const rateLimitMax = parsePositiveInt(env.RATE_LIMIT_MAX, 10);
  const rateLimitWindowSeconds = parsePositiveInt(env.RATE_LIMIT_WINDOW_SECONDS, 60) || 60;

  let database: NodeDatabase;
  let rateLimiter: PublicRateLimiter | undefined;

  if (isPostgresEnv(env)) {
    const connectionString = env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new Error('PostgreSQL backend requires DATABASE_URL');
    }
    const sslRaw = env.DATABASE_SSL?.trim().toLowerCase();
    const sslMode = sslRaw === 'require' || sslRaw === 'verify-full' || sslRaw === 'disable'
      ? sslRaw
      : undefined;
    const migrationsDir = env.POSTGRES_MIGRATIONS_DIR?.trim() || resolve(appRoot, 'migrations-postgres');
    const maxConnections = parsePositiveInt(env.DATABASE_POOL_MAX, 10) || 10;

    const opened = await openPostgresDatabase({
      connectionString,
      sslMode,
      maxConnections,
      migrationsDir,
      autoMigrate
    });

    database = {
      backend: 'postgres',
      d1: opened.d1,
      appliedMigrations: opened.appliedMigrations,
      ping: () => opened.ping(),
      close: () => opened.close()
    };

    if (rateLimitMax > 0) {
      rateLimiter = new PostgresRateLimiter(opened.pool, rateLimitMax, rateLimitWindowSeconds);
    }
  } else {
    const databasePath = env.DATABASE_PATH?.trim() || resolve(dataDir, 'trust-center.sqlite');
    const migrationsDir = env.MIGRATIONS_DIR?.trim() || resolve(appRoot, 'migrations');
    const opened = openSqliteDatabase({
      filePath: databasePath,
      migrationsDir,
      autoMigrate
    });

    database = {
      backend: 'sqlite',
      d1: opened.d1,
      appliedMigrations: opened.appliedMigrations,
      ping: async () => opened.ping(),
      close: async () => opened.close()
    };

    if (rateLimitMax > 0) {
      rateLimiter = new MemoryRateLimiter(rateLimitMax, rateLimitWindowSeconds);
    }
  }

  const repository = new D1Repository(database.d1);
  const documents = options.documents ?? createNodeDocumentStore({ ...env, DATA_DIR: dataDir });
  const emailSender = options.emailSender ?? createNodeEmailSender(env);

  const authenticators = [];
  if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    authenticators.push(createAccessAuthenticator({
      teamDomain: env.ACCESS_TEAM_DOMAIN,
      aud: env.ACCESS_AUD
    }));
  }
  if (env.AUTH_PROXY_HEADER?.trim()) {
    authenticators.push(createProxyHeaderAuthenticator({
      userHeader: env.AUTH_PROXY_HEADER,
      secretHeader: env.AUTH_PROXY_SECRET_HEADER,
      secretValue: env.AUTH_PROXY_SECRET
    }));
  }

  const ai = env.AI_BASE_URL?.trim() && env.AI_MODEL?.trim()
    ? new OpenAiCompatibleAi({
        baseUrl: env.AI_BASE_URL.trim(),
        model: env.AI_MODEL.trim(),
        apiKey: env.AI_API_KEY?.trim() || undefined
      })
    : undefined;

  const turnstileEnabled = Boolean(env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY);

  const backgroundTasks = new Set<Promise<unknown>>();
  const waitUntil = (promise: Promise<unknown>): void => {
    const tracked = promise.catch((error) => {
      console.error(JSON.stringify({ context: 'background_task', error: error instanceof Error ? error.message : 'UnknownError' }));
    }).finally(() => {
      backgroundTasks.delete(tracked);
    });
    backgroundTasks.add(tracked);
  };

  const services: AppServices = {
    repository,
    documents,
    adminToken: env.ADMIN_TOKEN ?? '',
    authenticate: composeAuthenticators(authenticators),
    emailSender,
    ai,
    waitUntil,
    baseUrl: env.PUBLIC_BASE_URL?.trim() || undefined,
    rateLimiter,
    verifyTurnstile: turnstileEnabled ? createTurnstileVerifier(env.TURNSTILE_SECRET_KEY as string) : undefined,
    turnstileSiteKey: turnstileEnabled ? env.TURNSTILE_SITE_KEY : undefined,
    notifyEmail: env.ACCESS_REQUEST_NOTIFY_EMAIL?.trim() || undefined
  };

  const apiHandler = createHandler(services);
  const mcpHandler = createNodeMcpHandler(services);
  const staticHandler = createStaticAssetHandler(publicDir);

  const fetchHandler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'GET' && pathname === '/healthz') {
      return json({ ok: true });
    }
    if (request.method === 'GET' && pathname === '/readyz') {
      try {
        if (await database.ping()) return json({ ok: true, backend: database.backend });
      } catch {
        // Fall through to 503.
      }
      return json({ ok: false, error: 'Database unavailable' }, 503);
    }

    if (isMcpPath(pathname)) {
      return mcpHandler(request);
    }

    const appOwned = pathname.startsWith('/api/') || pathname === '/robots.txt' || pathname === '/sitemap.xml';
    if (appOwned) {
      return apiHandler(request);
    }

    return staticHandler(request);
  };

  const waitForBackground = async (timeoutMs = 5_000): Promise<void> => {
    if (backgroundTasks.size === 0) return;
    await Promise.race([
      Promise.allSettled(Array.from(backgroundTasks)),
      new Promise<void>((resolveTimer) => setTimeout(resolveTimer, timeoutMs))
    ]);
  };

  return {
    fetch: fetchHandler,
    services,
    database,
    trustProxy: parseBool(env.TRUST_PROXY, false),
    outboxDrainIntervalSeconds: parsePositiveInt(env.OUTBOX_DRAIN_INTERVAL_SECONDS, 300),
    async drainOutboxOnce(limit = 100) {
      if (!emailSender) return null;
      return drainOutbox(repository, emailSender, limit);
    },
    waitForBackground,
    async close() {
      await waitForBackground();
      await database.close();
    }
  };
}
