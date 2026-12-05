import { loadConfig } from '../config/env.js';
import { createDbConnection } from './client.js';
import { seedDatabase } from './seed.js';

async function runSeed() {
  const config = loadConfig();
  const db = createDbConnection();
  const summary = await seedDatabase(db, config);
  console.log('Seed completed:', summary);
  db.close();
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
