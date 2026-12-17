import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { AccessLogModel } from '../models/AccessLog.js';
import { FileModel } from '../models/File.js';
import { ShareModel } from '../models/Share.js';
import { UserModel } from '../models/User.js';
import { LocalStorageProvider } from '../providers/storage/LocalStorageProvider.js';

let mongoServer: MongoMemoryServer;
const app = createApp();

describe('Health, Auth, Dashboard & Storage Adapter', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
  });

  after(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      FileModel.deleteMany({}),
      ShareModel.deleteMany({}),
      AccessLogModel.deleteMany({}),
    ]);
  });

  it('returns ok on /api/health', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database, 'connected');
    assert.equal(res.body.storageProvider, 'local');
  });

  it('registers a user, logs in, fetches profile, updates settings, and changes password', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Alice Tester',
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    });

    assert.equal(regRes.status, 201);
    assert.equal(typeof regRes.body.token, 'string');
    assert.equal(regRes.body.user.email, 'alice@example.com');
    assert.equal(regRes.body.user.passwordHash, undefined);

    const token = regRes.body.token as string;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.name, 'Alice Tester');

    const patchRes = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alice Updated', defaultSecurityLevel: 2 });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.user.name, 'Alice Updated');
    assert.equal(patchRes.body.user.defaultSecurityLevel, 2);

    const pwRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        currentPassword: 'StrongPassword123!',
        newPassword: 'NewStrongPassword456!',
      });
    assert.equal(pwRes.status, 200);

    const oldLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'NewStrongPassword456!',
    });
    assert.equal(newLogin.status, 200);
    assert.equal(typeof newLogin.body.token, 'string');
  });

  it('rejects unauthenticated dashboard access and returns real DB stats when authenticated', async () => {
    const unauth = await request(app).get('/api/dashboard/overview');
    assert.equal(unauth.status, 401);

    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Bob Builder',
      email: 'bob@example.com',
      password: 'SecurePassword999!',
    });
    const token = regRes.body.token as string;

    const overviewRes = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(overviewRes.status, 200);
    assert.deepEqual(overviewRes.body.stats, {
      totalFiles: 0,
      activeShares: 0,
      encryptedFiles: 0,
      expiringShares: 0,
    });
    assert.equal(Array.isArray(overviewRes.body.recentEvents), true);
    assert.ok(overviewRes.body.recentEvents.length >= 1);
    assert.equal(overviewRes.body.recentEvents[0].eventType, 'auth_register');
  });

  it('stores/streams objects safely and blocks path traversal in LocalStorageProvider', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-storage-'));
    try {
      const storage = new LocalStorageProvider(tempDir);
      const payload = Buffer.from('hello-secureshare-stream');
      const result = await storage.putStream('test-object.bin', Readable.from([payload]));

      assert.equal(result.size, payload.length);
      assert.equal(result.sha256.length, 64);
      assert.equal(await storage.exists('test-object.bin'), true);

      const stream = await storage.getStream('test-object.bin');
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.from(chunk));
      }
      assert.equal(Buffer.concat(chunks).toString('utf8'), 'hello-secureshare-stream');

      await assert.rejects(() => storage.getStream('../etc/passwd'), /Invalid storage key/);

      await storage.delete('test-object.bin');
      assert.equal(await storage.exists('test-object.bin'), false);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
