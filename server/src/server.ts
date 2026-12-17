import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { startExpiryCleanupJob } from './services/expiryCleanupService.js';

async function bootstrap() {
  await connectDatabase(env.MONGODB_URI);
  startExpiryCleanupJob(60_000);

  const app = createApp();
  app.listen(env.PORT, () => {
    console.log(
      `[SecureShare API] Listening on http://localhost:${env.PORT} (storage=${env.STORAGE_PROVIDER})`,
    );
  });
}

bootstrap().catch((err) => {
  console.error('[SecureShare API] Failed to start:', err);
  process.exit(1);
});
