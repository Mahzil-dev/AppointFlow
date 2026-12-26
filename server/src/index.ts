import { createApp } from './app.js';
import { env } from './config/env.js';
import { ensureDbConstraints } from './config/db.js';
import { ensureDatabaseAvailable } from './config/embeddedDb.js';
import { startBackgroundJobs } from './services/jobService.js';
import { seedIfEmpty } from './data/seed.js';

async function bootstrap() {
  await ensureDatabaseAvailable();
  await ensureDbConstraints();
  await seedIfEmpty();
  await startBackgroundJobs();

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`AppointFlow API listening on http://localhost:${env.port}`);
    console.log(`Swagger docs available at http://localhost:${env.port}/api/docs`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
