import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { D1Repository } from '../../src/d1-repository';
import type { AccessRequestRecord, ViewerRecord } from '../../src/domain';
import { MAX_EMAIL_ATTEMPTS, type OutgoingEmail } from '../../src/email';
import { openSqliteDatabase, type OpenedSqliteDatabase } from '../../src/node/sqlite-d1';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../migrations');
const NOW = '2026-08-30T12:00:00.000Z';
const CONFIRM_EXPIRES = '2026-09-01T12:00:00.000Z';

function letter(to: string, template = 'test-letter'): OutgoingEmail {
  return {
    to,
    subject: `Subject for ${to}`,
    bodyText: 'Body text',
    template,
    headers: { 'List-Unsubscribe': '<https://trust.example/unsubscribe?token=x>' }
  };
}

describe('SqliteD1Database + D1Repository', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) {
      cleanups.pop()?.();
    }
  });

  function createDb(filePath = ':memory:'): OpenedSqliteDatabase {
    const opened = openSqliteDatabase({ filePath, migrationsDir: MIGRATIONS_DIR, autoMigrate: true });
    cleanups.push(() => opened.close());
    return opened;
  }

  it('applies all 11 migrations idempotently on a file-backed SQLite database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tmbc-sqlite-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, 'trust.sqlite');

    const first = openSqliteDatabase({ filePath: dbPath, migrationsDir: MIGRATIONS_DIR, autoMigrate: true });
    expect(first.appliedMigrations).toHaveLength(11);
    expect(first.ping()).toBe(true);
    first.close();

    const second = openSqliteDatabase({ filePath: dbPath, migrationsDir: MIGRATIONS_DIR, autoMigrate: true });
    cleanups.push(() => second.close());
    expect(second.appliedMigrations).toEqual([]);
    expect(second.ping()).toBe(true);
  });

  it('serves the migrated demo dataset and runs full subscription + outbox workflows', async () => {
    const db = createDb();
    const repo = new D1Repository(db.d1);

    const publicState = await repo.getPublicState();
    expect(publicState.site.companyName).toBe('Northstar Labs');
    expect(publicState.documents.length).toBeGreaterThan(0);

    // Subscription request -> throttle -> resend -> confirm -> list -> unsubscribe -> delete
    const req = (hash: string, unsub: string) => ({
      email: 'alice@example.com',
      confirmTokenHash: hash,
      confirmExpiresAt: CONFIRM_EXPIRES,
      unsubscribeToken: unsub,
      createdAt: NOW
    });

    expect(await repo.requestSubscription(req('hash-1', 'unsub-1'), letter('alice@example.com'), '2026-09-01T11:50:00.000Z')).toBe('pending');
    expect(await repo.requestSubscription(req('hash-2', 'unsub-2'), letter('alice@example.com'), '2026-09-01T11:50:00.000Z')).toBe('throttled');
    expect(await repo.requestSubscription(req('hash-3', 'unsub-3'), letter('alice@example.com'), '2026-09-01T12:00:01.000Z')).toBe('pending');

    // Outbox listing (uses SELECT inside db.batch)
    const sendable = await repo.listSendableEmails(10);
    expect(sendable).toHaveLength(2);
    expect(sendable[0]?.headers).toEqual({ 'List-Unsubscribe': '<https://trust.example/unsubscribe?token=x>' });

    // Claim, fail to exhaustion, then retry
    const emailId = sendable[0]!.id;
    expect(await repo.claimEmail(emailId, 0)).toBe(true);
    expect(await repo.claimEmail(emailId, 0)).toBe(false);
    await repo.markEmailFailed(emailId, 'SMTP 550', true);
    await repo.retryEmail(emailId, 'admin');
    expect((await repo.listSendableEmails(10)).some((item) => item.id === emailId)).toBe(true);

    // Mark second email sent
    const secondId = sendable[1]!.id;
    expect(await repo.claimEmail(secondId, 0)).toBe(true);
    await repo.markEmailSent(secondId, NOW);

    // Confirm and unsubscribe
    expect(await repo.confirmSubscription('hash-3', NOW)).toBe(true);
    expect((await repo.listActiveSubscribers()).map((s) => s.email)).toEqual(['alice@example.com']);
    expect(await repo.unsubscribe('unsub-3', NOW)).toBe(true);
    expect(await repo.listActiveSubscribers()).toEqual([]);

    expect(MAX_EMAIL_ATTEMPTS).toBeGreaterThan(0);
  });

  it('supports access requests, viewer creation, NDA acceptance, and atomic batch rollback', async () => {
    const db = createDb();
    const repo = new D1Repository(db.d1);

    const accessReq: AccessRequestRecord = {
      id: 'req-1',
      name: 'Sam Reviewer',
      email: 'sam@buyer.example',
      company: 'Buyer Inc',
      reason: 'Vendor review',
      requestedResources: ['soc2-report'],
      accessLevel: 'PARTIAL_ACCESS',
      status: 'pending',
      denialReason: null,
      createdAt: NOW,
      updatedAt: NOW
    };
    const created = await repo.createAccessRequest(accessReq, letter('security@northstar.example'));
    expect(created.created).toBe(true);

    const viewer: ViewerRecord = {
      id: 'viewer-1',
      email: 'sam@buyer.example',
      name: 'Sam Reviewer',
      companyName: 'Buyer Inc',
      accessLevel: 'PARTIAL_ACCESS',
      resourceIds: ['soc2-report'],
      ndaRequired: true,
      ndaAcceptedAt: null,
      expiresAt: '2026-09-30T00:00:00.000Z',
      tokenHash: 'tok-hash-1',
      addedBy: 'admin',
      accessRequestId: 'req-1',
      inviteSentAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      removedAt: null
    };
    await repo.approveAccessRequest('req-1', viewer, letter('sam@buyer.example'), 'admin', NOW);

    const acceptedFirst = await repo.acceptViewerNda({
      id: 'nda-1',
      viewerId: 'viewer-1',
      email: 'sam@buyer.example',
      signerName: 'Sam Reviewer',
      companyName: 'Buyer Inc',
      ndaSha256: 'abc123',
      ipAddress: '203.0.113.10',
      userAgent: 'Vitest',
      acceptedAt: NOW
    }, 'Confidentiality Agreement v1');
    expect(acceptedFirst).toBe(true);

    // Second acceptance is rejected atomically.
    const acceptedSecond = await repo.acceptViewerNda({
      id: 'nda-2',
      viewerId: 'viewer-1',
      email: 'sam@buyer.example',
      signerName: 'Sam Reviewer',
      companyName: 'Buyer Inc',
      ndaSha256: 'abc123',
      ipAddress: '203.0.113.10',
      userAgent: 'Vitest',
      acceptedAt: NOW
    }, 'Confidentiality Agreement v1');
    expect(acceptedSecond).toBe(false);

    // Batch failure rolls back earlier statements in the same batch.
    await expect(db.d1.batch([
      db.d1.prepare("INSERT INTO audit_log (id, actor, action, detail_json, created_at) VALUES ('rollback-test', 'admin', 'test', '{}', ?)").bind(NOW),
      db.d1.prepare('INSERT INTO nonexistent_table (x) VALUES (1)')
    ])).rejects.toThrow();

    const leaked = await db.d1.prepare("SELECT id FROM audit_log WHERE id = 'rollback-test'").first();
    expect(leaked).toBeNull();
  });
});
