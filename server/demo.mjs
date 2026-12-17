import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
const db = await MongoMemoryServer.create({
  binary: { systemBinary: process.env.MONGOD_PATH || '/usr/bin/mongod' },
  instance: { ip: '127.0.0.1', args: ['--wiredTigerCacheSizeGB', '0.25', '--setParameter', 'diagnosticDataCollectionEnabled=false'] }
});
Object.assign(process.env, {
  NODE_ENV: 'production', MONGODB_URI: db.getUri('demo'),
  DEMO_CLIENT_DIR: resolve('../client/dist'), STORAGE_PROVIDER: 'local',
  LOCAL_STORAGE_DIR: mkdtempSync(resolve(tmpdir(), 'demo-files-')),
  MAX_FILE_SIZE_MB: '5', CLIENT_ORIGIN: process.env.RENDER_EXTERNAL_URL || 'http://localhost:3100',
});
for (const key of ['JWT_SECRET','SHARE_TOKEN_JWT_SECRET','MASTER_ENCRYPTION_KEY'])
  process.env[key] = randomBytes(32).toString('hex');
await import('./dist/server.js');
