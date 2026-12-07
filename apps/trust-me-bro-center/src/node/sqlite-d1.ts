import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function toSqliteValue(value: unknown): SQLInputValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return String(value);
}

function toPlainRow<T = Record<string, unknown>>(row: unknown): T {
  return Object.assign({}, row) as T;
}

function makeMeta(changes: number, lastRowId = 0): D1Meta & Record<string, unknown> {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: changes,
    last_row_id: lastRowId,
    changed_db: changes > 0,
    changes
  };
}

class SqliteD1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: SQLInputValue[] = []
  ) {}

  bind(...values: unknown[]): SqliteD1PreparedStatement {
    return new SqliteD1PreparedStatement(this.db, this.sql, values.map(toSqliteValue));
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName !== undefined) {
      return (row[colName] ?? null) as T | null;
    }
    return toPlainRow<T>(row);
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const result = this.executeSync<T>();
    return result;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      results: [] as T[],
      success: true,
      meta: makeMeta(Number(info.changes), Number(info.lastInsertRowid))
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const stmt = this.db.prepare(this.sql);
    stmt.setReturnArrays(true);
    return stmt.all(...this.params) as T[];
  }

  executeSync<T = Record<string, unknown>>(): D1Result<T> {
    const stmt = this.db.prepare(this.sql);
    if (stmt.columns().length > 0) {
      const rows = stmt.all(...this.params).map((row) => toPlainRow<T>(row));
      return {
        results: rows,
        success: true,
        meta: makeMeta(0)
      };
    }
    const info = stmt.run(...this.params);
    return {
      results: [] as T[],
      success: true,
      meta: makeMeta(Number(info.changes), Number(info.lastInsertRowid))
    };
  }
}

/**
 * Wraps Node 22's built-in `node:sqlite` (`DatabaseSync`) behind the Cloudflare D1
 * interface used by `D1Repository`, allowing the same SQL and migrations to run
 * directly inside a container or on-prem host.
 */
export class SqliteD1Database {
  constructor(readonly raw: DatabaseSync) {}

  prepare(query: string): D1PreparedStatement {
    return new SqliteD1PreparedStatement(this.raw, query) as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    if (statements.length === 0) return [];
    const results: D1Result<T>[] = [];
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      for (const statement of statements) {
        if (!(statement instanceof SqliteD1PreparedStatement)) {
          throw new Error('SqliteD1Database.batch only accepts statements prepared by the same adapter');
        }
        results.push(statement.executeSync<T>());
      }
      this.raw.exec('COMMIT');
      return results;
    } catch (error) {
      try {
        this.raw.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors if SQLite already aborted the transaction.
      }
      throw error;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.raw.exec(query);
    return { count: 1, duration: 0 };
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }

  ping(): boolean {
    const row = this.raw.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined;
    return row?.ok === 1;
  }

  close(): void {
    this.raw.close();
  }
}

export function applySqliteMigrations(db: DatabaseSync, migrationsDir: string): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const applied = new Set<string>(
    (db.prepare('SELECT name FROM _migrations').all() as Array<{ name: string }>).map((row) => row.name)
  );

  const files = readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();

  const newlyApplied: string[] = [];
  const record = db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)');

  for (const name of files) {
    if (applied.has(name)) continue;
    const sql = readFileSync(join(migrationsDir, name), 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      record.run(name, new Date().toISOString());
      db.exec('COMMIT');
      newlyApplied.push(name);
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction already closed.
      }
      throw new Error(`Failed applying migration ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return newlyApplied;
}

export interface OpenedSqliteDatabase {
  adapter: SqliteD1Database;
  d1: D1Database;
  appliedMigrations: string[];
  ping(): boolean;
  close(): void;
}

export function openSqliteDatabase(options: {
  filePath: string;
  migrationsDir?: string;
  autoMigrate?: boolean;
}): OpenedSqliteDatabase {
  const { filePath, migrationsDir, autoMigrate = true } = options;
  if (filePath !== ':memory:') {
    mkdirSync(dirname(filePath), { recursive: true });
  }
  const raw = new DatabaseSync(filePath);
  if (filePath !== ':memory:') {
    raw.exec('PRAGMA journal_mode = WAL;');
  }
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec('PRAGMA busy_timeout = 5000;');

  const appliedMigrations = autoMigrate && migrationsDir
    ? applySqliteMigrations(raw, migrationsDir)
    : [];

  const adapter = new SqliteD1Database(raw);
  return {
    adapter,
    d1: adapter.asD1(),
    appliedMigrations,
    ping: () => adapter.ping(),
    close: () => adapter.close()
  };
}
