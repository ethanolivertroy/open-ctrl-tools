import { createNodeApp } from './config';
import { startNodeServer } from './server';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));

  if (args.has('--migrate')) {
    const app = await createNodeApp({ ...process.env, AUTO_MIGRATE: 'true' });
    const count = app.database.appliedMigrations.length;
    console.log(JSON.stringify({ event: 'migrations.complete', backend: app.database.backend, applied: app.database.appliedMigrations, count }));
    await app.close();
    return;
  }

  if (args.has('--drain-outbox')) {
    const app = await createNodeApp(process.env);
    try {
      const outcome = await app.drainOutboxOnce(100);
      if (!outcome) {
        console.log(JSON.stringify({ event: 'outbox.skipped', reason: 'no_email_sender_configured' }));
      } else {
        console.log(JSON.stringify({ event: 'outbox.drained', ...outcome }));
      }
    } finally {
      await app.close();
    }
    return;
  }

  const running = await startNodeServer(process.env);
  console.log(JSON.stringify({
    event: 'server.listening',
    host: running.host,
    port: running.port,
    backend: running.app.database.backend,
    migrationsApplied: running.app.database.appliedMigrations.length
  }));

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ event: 'server.shutdown', signal }));
    void running.close().then(() => process.exit(0), () => process.exit(1));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main().catch((error) => {
  console.error(JSON.stringify({ event: 'fatal', error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
