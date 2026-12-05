import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { seedDatabase } from './db/seed.js';

async function main() {
  const config = loadConfig();
  const instance = createApp({ config });

  if (config.NODE_ENV !== 'production') {
    await seedDatabase(instance.ctx.db, config);
  }

  const expiryInterval = setInterval(() => {
    void instance.workers.runScheduledMaintenance();
  }, 5 * 60 * 1000);

  const server = instance.app.listen(config.PORT, () => {
    instance.ctx.logger.info('server.started', {
      port: config.PORT,
      env: config.NODE_ENV,
      commerceEnabled: config.COMMERCE_ENABLED,
      rentalEnabled: config.RENTAL_ENABLED,
    });
  });

  const shutdown = (signal: string) => {
    instance.ctx.logger.info('server.shutdown_initiated', { signal });
    clearInterval(expiryInterval);
    server.close(() => {
      instance.ctx.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
