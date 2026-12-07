import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool, types, type PoolClient, type PoolConfig } from 'pg';

// Parse PostgreSQL INT8 (BIGINT, OID 20) as JS Number so COUNT(*) matches D1's number type.
types.setTypeParser(20, (value: string) => Number(value));

const MIGRATION_ADVISORY_LOCK_ID = 782914231;

/**
 * Translates the SQLite/D1 SQL dialect used in `D1Repository` to PostgreSQL:
 * - Converts `?` placeholders outside single-quoted string literals to `$1, $2, ...`
 * - Converts `INSERT OR IGNORE INTO ...` to `INSERT INTO ... ON CONFLICT DO NOTHING`
 * - Maps `ORDER BY created_at, rowid` to `ORDER BY created_at, seq`
 */
export function translateSqliteToPostgres(sql: string): string {
  let translated = sql.replace(/\bORDER\s+BY\s+created_at\s*,\s*rowid\b/gi, 'ORDER BY created_at, seq');

  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(translated)) {
    translated = translated.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
    translated = translated.replace(/;\s*$/, '');
    translated = `${translated} ON CONFLICT DO NOTHING`;
  }

  let out = '';
  let paramIndex = 1;
  let inSingleQuote = false;
  for (let i = 0; i < translated.length; i += 1) {
    const ch = translated[i]!;
    if (ch === "'") {
      if (inSingleQuote && translated[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      out += `$${paramIndex}`;
      paramIndex += 1;
      continue;
    }
    out += ch;
  }

  return out;
}

function toPostgresValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return value;
}

function makeMeta(changes: number): D1Meta & Record<string, unknown> {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: changes,
    last_row_id: 0,
    changed_db: changes > 0,
    changes
  };
}

class PostgresD1PreparedStatement {
  private readonly pgSql: string;

  constructor(
    private readonly pool: Pool,
    readonly sql: string,
    readonly params: unknown[] = []
  ) {
    this.pgSql = translateSqliteToPostgres(sql);
  }

  bind(...values: unknown[]): PostgresD1PreparedStatement {
    return new PostgresD1PreparedStatement(this.pool, this.sql, values.map(toPostgresValue));
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const res = await this.pool.query(this.pgSql, this.params);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName !== undefined) return (row[colName] ?? null) as T | null;
    return { ...row } as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executeOn(this.pool);
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const res = await this.pool.query(this.pgSql, this.params);
    return {
      results: [] as T[],
      success: true,
      meta: makeMeta(res.rowCount ?? 0)
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const res = await this.pool.query({ text: this.pgSql, values: this.params, rowMode: 'array' });
    return res.rows as T[];
  }

  async executeOn<T = Record<string, unknown>>(executor: Pool | PoolClient): Promise<D1Result<T>> {
    const res = await executor.query(this.pgSql, this.params);
    const rows = res.rows.map((row) => ({ ...row }) as T);
    return {
      results: rows,
      success: true,
      meta: makeMeta(res.command === 'SELECT' ? 0 : (res.rowCount ?? 0))
    };
  }
}

/**
 * Wraps a PostgreSQL `pg.Pool` behind the Cloudflare D1 interface used by `D1Repository`,
 * enabling multi-replica HA deployments on Kubernetes, AWS RDS, and GCP Cloud SQL
 * without duplicating repository logic.
 */
export class PostgresD1Database {
  constructor(readonly pool: Pool) {}

  prepare(query: string): D1PreparedStatement {
    return new PostgresD1PreparedStatement(this.pool, query) as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    if (statements.length === 0) return [];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const results: D1Result<T>[] = [];
      for (const statement of statements) {
        if (!(statement instanceof PostgresD1PreparedStatement)) {
          throw new Error('PostgresD1Database.batch only accepts statements prepared by the same adapter');
        }
        results.push(await statement.executeOn<T>(client));
      }
      await client.query('COMMIT');
      return results;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure if connection aborted.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    await this.pool.query(query);
    return { count: 1, duration: 0 };
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }

  async ping(): Promise<boolean> {
    const res = await this.pool.query('SELECT 1 AS ok');
    return Number((res.rows[0] as { ok?: number } | undefined)?.ok) === 1;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Applies PostgreSQL migrations idempotently under a session advisory lock so
 * concurrent Kubernetes replicas booting simultaneously never race.
 */
export async function applyPostgresMigrations(pool: Pool, migrationsDir: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      )
    `);

    const appliedRes = await client.query<{ name: string }>('SELECT name FROM _migrations');
    const applied = new Set(appliedRes.rows.map((row) => row.name));

    const files = readdirSync(migrationsDir)
      .filter((name) => /^\d{4}_.+\.sql$/.test(name))
      .sort();

    const newlyApplied: string[] = [];
    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = readFileSync(join(migrationsDir, name), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _migrations (name, applied_at) VALUES ($1, $2)', [name, new Date().toISOString()]);
        await client.query('COMMIT');
        newlyApplied.push(name);
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback failure.
        }
        throw new Error(`Failed applying Postgres migration ${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return newlyApplied;
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
    } catch {
      // Connection closing anyway.
    }
    client.release();
  }
}

export interface OpenedPostgresDatabase {
  adapter: PostgresD1Database;
  d1: D1Database;
  pool: Pool;
  appliedMigrations: string[];
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export async function openPostgresDatabase(options: {
  connectionString: string;
  sslMode?: 'disable' | 'require' | 'verify-full';
  maxConnections?: number;
  migrationsDir?: string;
  autoMigrate?: boolean;
}): Promise<OpenedPostgresDatabase> {
  const poolConfig: PoolConfig = {
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000
  };

  if (options.sslMode === 'require') {
    poolConfig.ssl = { rejectUnauthorized: false };
  } else if (options.sslMode === 'verify-full') {
    poolConfig.ssl = { rejectUnauthorized: true };
  }

  const pool = new Pool(poolConfig);
  const adapter = new PostgresD1Database(pool);
  try {
    const appliedMigrations = options.autoMigrate !== false && options.migrationsDir
      ? await applyPostgresMigrations(pool, options.migrationsDir)
      : [];
    return {
      adapter,
      d1: adapter.asD1(),
      pool,
      appliedMigrations,
      ping: () => adapter.ping(),
      close: () => adapter.close()
    };
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
}
