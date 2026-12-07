import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { D1Repository } from '../../src/d1-repository';
import type { AccessRequestRecord, ViewerRecord } from '../../src/domain';
import type { OutgoingEmail } from '../../src/email';
import { openPostgresDatabase, translateSqliteToPostgres, type OpenedPostgresDatabase } from '../../src/node/postgres-d1';
import { PostgresRateLimiter } from '../../src/node/rate-limiter';

const PG_MIGRATIONS_DIR = resolve(import.meta.dirname, '../../migrations-postgres');
const TEST_PG_URL = process.env.TEST_POSTGRES_URL?.trim();

describe('translateSqliteToPostgres', () => {
  it('converts positional ? placeholders outside string literals to $1..$n', () => {
    const sql = "SELECT * FROM faqs WHERE question = ? AND answer != 'why?' AND lifecycle = ?";
    expect(translateSqliteToPostgres(sql)).toBe("SELECT * FROM faqs WHERE question = $1 AND answer != 'why?' AND lifecycle = $2");
  });

  it('handles escaped single quotes inside literals', () => {
    const sql = "SELECT * FROM t WHERE a = 'it''s?' AND b = ?";
    expect(translateSqliteToPostgres(sql)).toBe("SELECT * FROM t WHERE a = 'it''s?' AND b = $1");
  });

  it('translates INSERT OR IGNORE and chatbot rowid ordering', () => {
    expect(
      translateSqliteToPostgres('INSERT OR IGNORE INTO nda_agreements (sha256, body, created_at) VALUES (?, ?, ?)')
    ).toBe('INSERT INTO nda_agreements (sha256, body, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING');

    expect(
      translateSqliteToPostgres('SELECT * FROM chatbot_messages WHERE conversation_id = ? ORDER BY created_at, rowid')
    ).toBe('SELECT * FROM chatbot_messages WHERE conversation_id = $1 ORDER BY created_at, seq');
  });
});

describe.skipIf(!TEST_PG_URL)('PostgresD1Database integration (TEST_POSTGRES_URL)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()?.();
    }
  });

  async function openDb(): Promise<OpenedPostgresDatabase> {
    const opened = await openPostgresDatabase({
      connectionString: TEST_PG_URL!,
      migrationsDir: PG_MIGRATIONS_DIR,
      autoMigrate: true
    });
    cleanups.push(() => opened.close());
    return opened;
  }

  it('applies migrations idempotently and runs full repository + rate-limit workflows on real Postgres', async () => {
    const db = await openDb();
    expect(await db.ping()).toBe(true);

    // Re-opening is idempotent and applies 0 new migrations.
    const second = await openDb();
    expect(second.appliedMigrations).toEqual([]);

    const repo = new D1Repository(db.d1);
    const pub = await repo.getPublicState();
    expect(pub.site.companyName).toBe('Northstar Labs');
    expect(pub.certifications.length).toBeGreaterThanOrEqual(3);

    const now = '2026-08-30T12:00:00.000Z';
    const expires = '2026-09-01T12:00:00.000Z';
    const letter = (to: string): OutgoingEmail => ({
      to,
      subject: 'Hello',
      bodyText: 'Body',
      template: 'test',
      headers: { 'List-Unsubscribe': '<https://trust.example/unsubscribe?token=x>' }
    });

    // Subscription + trigger + outbox
    const email = `pg-${crypto.randomUUID()}@example.com`;
    const confirmHash = `hash-${crypto.randomUUID()}`;
    const unsubToken = `unsub-${crypto.randomUUID()}`;
    expect(await repo.requestSubscription({
      email,
      confirmTokenHash: confirmHash,
      confirmExpiresAt: expires,
      unsubscribeToken: unsubToken,
      createdAt: now
    }, letter(email), '2026-09-01T11:50:00.000Z')).toBe('pending');
    expect(await repo.confirmSubscription(confirmHash, now)).toBe(true);

    const sendable = await repo.listSendableEmails(20);
    expect(sendable.some((item) => item.to === email)).toBe(true);

    // Access request -> approve -> viewer -> NDA (tests INSERT OR IGNORE translation!)
    const reqId = `req-${crypto.randomUUID()}`;
    const viewerId = `viewer-${crypto.randomUUID()}`;
    const buyerEmail = `buyer-${crypto.randomUUID()}@corp.example`;
    const accessReq: AccessRequestRecord = {
      id: reqId,
      name: 'Taylor',
      email: buyerEmail,
      company: 'Corp',
      reason: 'Audit',
      requestedResources: ['soc2-report'],
      accessLevel: 'PARTIAL_ACCESS',
      status: 'pending',
      denialReason: null,
      createdAt: now,
      updatedAt: now
    };
    const created = await repo.createAccessRequest(accessReq, letter('security@northstar.example'));
    expect(created.created).toBe(true);

    const viewer: ViewerRecord = {
      id: viewerId,
      email: buyerEmail,
      name: 'Taylor',
      companyName: 'Corp',
      accessLevel: 'PARTIAL_ACCESS',
      resourceIds: ['soc2-report'],
      ndaRequired: true,
      ndaAcceptedAt: null,
      expiresAt: '2026-10-01T00:00:00.000Z',
      tokenHash: `tok-${crypto.randomUUID()}`,
      addedBy: 'admin',
      accessRequestId: reqId,
      inviteSentAt: now,
      createdAt: now,
      updatedAt: now,
      removedAt: null
    };
    await repo.approveAccessRequest(reqId, viewer, letter(buyerEmail), 'admin', now);

    const ndaSha = `sha-${crypto.randomUUID()}`;
    expect(await repo.acceptViewerNda({
      id: `nda-${crypto.randomUUID()}`,
      viewerId,
      email: buyerEmail,
      signerName: 'Taylor',
      companyName: 'Corp',
      ndaSha256: ndaSha,
      ipAddress: '203.0.113.5',
      userAgent: 'Vitest',
      acceptedAt: now
    }, 'Enterprise NDA Text')).toBe(true);

    // Chatbot conversation + messages (tests ORDER BY created_at, rowid -> seq translation)
    const convId = `conv-${crypto.randomUUID()}`;
    await repo.appendChatbotMessages({
      id: convId,
      firstMessage: 'Do you have SOC 2?',
      numMessages: 2,
      userEmail: null,
      isPublicConversation: true,
      createdAt: now,
      updatedAt: now
    }, [
      { id: `m1-${crypto.randomUUID()}`, conversationId: convId, role: 'USER', message: 'Do you have SOC 2?', references: [], createdAt: now },
      { id: `m2-${crypto.randomUUID()}`, conversationId: convId, role: 'ASSISTANT', message: 'Yes.', references: ['certification:soc2-type-ii'], createdAt: now }
    ]);
    const convo = await repo.getChatbotConversation(convId);
    expect(convo?.messages.map((m) => m.role)).toEqual(['USER', 'ASSISTANT']);

    // Shared Postgres rate limiter across replicas
    let clock = 10_000;
    const limiterA = new PostgresRateLimiter(db.pool, 2, 60, () => clock);
    const limiterB = new PostgresRateLimiter(second.pool, 2, 60, () => clock);
    const key = `ha-limit:${crypto.randomUUID()}`;
    expect(await limiterA.allow(key)).toBe(true);
    expect(await limiterB.allow(key)).toBe(true);
    expect(await limiterA.allow(key)).toBe(false);
    clock += 61_000;
    expect(await limiterB.allow(key)).toBe(true);
  });
});
