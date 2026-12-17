import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
import { sweepExpiredShares } from '../services/expiryCleanupService.js';

let mongoServer: MongoMemoryServer;
let storageDir: string;
let app: ReturnType<typeof createApp>;

async function registerUser(name: string, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'StrongPassword123!',
  });
  assert.equal(res.status, 201);
  return res.body.token as string;
}

describe('Level 4 Time-Controlled Sharing End-to-End', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-l4-'));
    app = createApp({ storageProvider: new LocalStorageProvider(storageDir) });
  });

  after(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    if (storageDir) {
      await rm(storageDir, { recursive: true, force: true });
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

  it('validates Level 4 rules, enforces expiration on every request, and supports background sweep', async () => {
    const token = await registerUser('Time Owner', 'time-owner@example.com');
    const upRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('Time-controlled file payload'), 'ephemeral.txt');
    const fileId = upRes.body.file.id as string;

    // Missing both expiry and download limit -> rejected
    const emptyL4 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId, securityLevel: 4 });
    assert.equal(emptyL4.status, 400);

    // Past expiration -> rejected
    const pastL4 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
    assert.equal(pastL4.status, 400);
    assert.equal(pastL4.body.error.code, 'INVALID_EXPIRATION');

    // Conflicting oneTimeDownload + maxDownloads > 1 -> rejected
    const conflictL4 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        oneTimeDownload: true,
        maxDownloads: 3,
      });
    assert.equal(conflictL4.status, 400);

    // Create share expiring in 2 hours + another in 48 hours -> check dashboard expiringShares
    const soonShare = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        expiresInMinutes: 120,
      });
    assert.equal(soonShare.status, 201);

    const laterShare = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        expiresInMinutes: 2880,
      });
    assert.equal(laterShare.status, 201);

    const dashBefore = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dashBefore.body.stats.activeShares, 2);
    assert.equal(dashBefore.body.stats.expiringShares, 1);

    // Simulate clock passing expiry while status in DB is still 'active' (no cleanup run yet!)
    await ShareModel.updateOne(
      { _id: soonShare.body.share.id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const rawSoonToken = soonShare.body.shareToken as string;
    const expiredMeta = await request(app).get(`/api/shares/public/${rawSoonToken}`);
    assert.equal(expiredMeta.status, 410);
    assert.equal(expiredMeta.body.error.code, 'SHARE_EXPIRED');

    const expiredDownload = await request(app).get(`/api/shares/public/${rawSoonToken}/download`);
    assert.equal(expiredDownload.status, 410);
    assert.equal(expiredDownload.body.error.code, 'SHARE_EXPIRED');

    // Test background sweep marks stale expired shares without needing prior access
    await ShareModel.updateOne(
      { _id: laterShare.body.share.id },
      { $set: { expiresAt: new Date(Date.now() - 5000) } },
    );
    const sweptCount = await sweepExpiredShares();
    assert.equal(sweptCount, 1);
    const sweptDoc = await ShareModel.findById(laterShare.body.share.id);
    assert.equal(sweptDoc?.status, 'expired');
  });

  it('enforces one-time download, max download limits, and prevents simultaneous request bypasses', async () => {
    const token = await registerUser('Concurrency Owner', 'conc-owner@example.com');
    const payload = Buffer.from('Atomic download counter payload');
    const upRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', payload, 'limited.txt');
    const fileId = upRes.body.file.id as string;

    // 1. One-time download under 10 simultaneous requests
    const oneTimeRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        oneTimeDownload: true,
        expiresInMinutes: 60,
      });
    assert.equal(oneTimeRes.status, 201);
    assert.equal(oneTimeRes.body.share.maxDownloads, 1);
    const oneTimeToken = oneTimeRes.body.shareToken as string;

    const oneTimeRace = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).get(`/api/shares/public/${oneTimeToken}/download`),
      ),
    );

    const oneTimeSuccess = oneTimeRace.filter((r) => r.status === 200);
    const oneTimeRejected = oneTimeRace.filter((r) => r.status === 410);
    assert.equal(oneTimeSuccess.length, 1, 'Exactly one request must succeed for one-time link');
    assert.equal(oneTimeRejected.length, 9);
    assert.equal(oneTimeSuccess[0].text, payload.toString('utf8'));

    const oneTimeDb = await ShareModel.findById(oneTimeRes.body.share.id);
    assert.equal(oneTimeDb?.downloadCount, 1);

    // Exhausted one-time link must no longer count as active or expiring in dashboard
    const dashAfterOneTime = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dashAfterOneTime.body.stats.activeShares, 0);
    assert.equal(dashAfterOneTime.body.stats.expiringShares, 0);

    // 2. Max 3 downloads under 12 simultaneous requests
    const max3Res = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId,
        securityLevel: 4,
        maxDownloads: 3,
      });
    assert.equal(max3Res.status, 201);
    const max3Token = max3Res.body.shareToken as string;

    const max3Race = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(app).get(`/api/shares/public/${max3Token}/download`),
      ),
    );

    const max3Success = max3Race.filter((r) => r.status === 200);
    const max3Rejected = max3Race.filter((r) => r.status === 410);
    assert.equal(max3Success.length, 3, 'Exactly 3 simultaneous requests must succeed');
    assert.equal(max3Rejected.length, 9);

    const max3Db = await ShareModel.findById(max3Res.body.share.id);
    assert.equal(max3Db?.downloadCount, 3);

    // Metadata check also reports limit reached
    const metaAfterExhausted = await request(app).get(`/api/shares/public/${max3Token}`);
    assert.equal(metaAfterExhausted.status, 410);
    assert.equal(metaAfterExhausted.body.error.code, 'DOWNLOAD_LIMIT_REACHED');
  });

  it('supports manual revocation of an active Level 4 share', async () => {
    const token = await registerUser('Revoke L4', 'revoke-l4@example.com');
    const upRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('Revocable L4 payload'), 'rev-l4.txt');

    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fileId: upRes.body.file.id,
        securityLevel: 4,
        expiresInMinutes: 60,
        maxDownloads: 5,
      });
    assert.equal(shareRes.status, 201);

    const revokeRes = await request(app)
      .post(`/api/shares/${shareRes.body.share.id}/revoke`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(revokeRes.status, 200);

    const dlAfterRevoke = await request(app).get(
      `/api/shares/public/${shareRes.body.shareToken}/download`,
    );
    assert.equal(dlAfterRevoke.status, 403);
    assert.equal(dlAfterRevoke.body.error.code, 'SHARE_REVOKED');
  });
});
