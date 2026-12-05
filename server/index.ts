import { CONFIG } from './config.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { isRentalEnabled } from './modules/rental/featureFlag.js';
import { startRentalExpiryScheduler } from './modules/rental/service.js';

const db = createDatabase();
const app = createApp(db);

if (isRentalEnabled()) {
  startRentalExpiryScheduler(db);
}

app.listen(CONFIG.port, () => {
  console.log(`Folio Room API listening on http://localhost:${CONFIG.port}`);
});
