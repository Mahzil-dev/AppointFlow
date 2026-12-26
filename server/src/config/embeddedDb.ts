import net from 'net';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { env } from './env.js';

const execAsync = promisify(exec);

function isPortOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/**
 * In local development, if no external PostgreSQL server is listening on the configured port,
 * automatically starts an embedded PGlite PostgreSQL wire-protocol server so the app works
 * out of the box with zero external database setup.
 */
export async function ensureDatabaseAvailable(): Promise<void> {
  if (env.nodeEnv === 'production') return;

  let host = '127.0.0.1';
  let port = 5432;
  try {
    const parsed = new URL(env.databaseUrl);
    host = parsed.hostname || '127.0.0.1';
    port = Number(parsed.port) || 5432;
  } catch {
    // Fallback to defaults
  }

  if (host !== 'localhost' && host !== '127.0.0.1') return;

  const alreadyRunning = await isPortOpen(host, port);
  if (alreadyRunning) return;

  console.log(`No PostgreSQL detected on ${host}:${port} — starting embedded PGlite server...`);
  const dataDir = path.resolve(process.cwd(), 'prisma', 'dev-pgdata');
  const db = new PGlite(dataDir);
  await db.waitReady;

  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await server.start();
  console.log(`Embedded PostgreSQL listening on 127.0.0.1:${port}`);

  // Push Prisma schema to embedded DB if tables are not yet created
  const tableCheck = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'users') AS exists`,
  );
  if (!tableCheck.rows[0]?.exists) {
    console.log('Initializing schema in embedded PostgreSQL...');
    await execAsync('node ./node_modules/prisma/build/index.js db push --skip-generate');
  }
}
