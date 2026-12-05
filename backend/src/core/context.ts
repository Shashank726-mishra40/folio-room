import type { BackendConfig } from '../config/env.js';
import type { Logger } from '../core/logger.js';
import type { DbConnection } from '../db/client.js';
import type { EmailProvider, MemoryEmailProvider } from '../integrations/email.js';
import type { PaymentGatewayRegistry } from '../integrations/payments.js';
import type { RedisStore } from '../integrations/redis.js';
import type { StorageProvider } from '../integrations/storage.js';
import type { JobQueue } from '../jobs/queue.js';

export interface AppContext {
  config: BackendConfig;
  db: DbConnection;
  redis: RedisStore;
  logger: Logger;
  storage: StorageProvider;
  email: EmailProvider;
  emailOutbox: MemoryEmailProvider['outbox'];
  gateways: PaymentGatewayRegistry;
  queue: JobQueue;
}
