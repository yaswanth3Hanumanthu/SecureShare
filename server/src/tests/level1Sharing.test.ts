import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

let mongoServer: MongoMemoryServer;
let storageDir: string;
let storageProvider: LocalStorageProvider;
let app: ReturnType<typeof createApp>;

async function registerAndGetToken(name: string, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'StrongPassword123!',
  });
  assert.equal(res.status, 201);
  return res.body.token as string;
}

describe('Level 1 Basic Sharing End-to-End', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-l1-'));
    storageProvider = new LocalStorageProvider(storageDir);
    app = createApp({ storageProvider });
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

  it('uploads a file, creates a Level 1 share, downloads publicly, and revokes access', async () => {
    const token = await registerAndGetToken('Sender One', 'sender1@example.com');
    const payload = Buffer.from('SecureShare Level 1 payload content 1234567890');
    const expectedHash = createHash('sha256').update(payload).digest('hex');

    // 1. Upload file
    const uploadRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', payload, 'confidential-report.txt');

    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.body.file.originalFilename, 'confidential-report.txt');
    assert.equal(uploadRes.body.file.fileSize, payload.length);
    assert.equal(uploadRes.body.file.integrityHash, expectedHash);
    assert.equal(uploadRes.body.file.storageKey, undefined);

    const fileId = uploadRes.body.file.id as string;

    // 2. Reject unimplemented security levels
    const l3Res = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId, securityLevel: 3 });
    assert.equal(l3Res.status, 400);

    // 3. Create Level 1 share
    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId, securityLevel: 1 });

    assert.equal(shareRes.status, 201);
    assert.equal(shareRes.body.share.securityLevel, 1);
    assert.equal(shareRes.body.share.shareTokenHash, undefined);
    const rawToken = shareRes.body.shareToken as string;
    assert.ok(rawToken.length >= 32);

    // Verify raw token is NOT stored in DB
    const dbShare = await ShareModel.findById(shareRes.body.share.id).select('+shareTokenHash');
    assert.ok(dbShare);
    assert.notEqual(dbShare.shareTokenHash, rawToken);

    // 4. Recipient views metadata (no auth required)
    const metaRes = await request(app).get(`/api/shares/public/${rawToken}`);
    assert.equal(metaRes.status, 200);
    assert.equal(metaRes.body.share.file.originalFilename, 'confidential-report.txt');
    assert.equal(metaRes.body.share.file.integrityHash, expectedHash);

    // 5. Recipient downloads file (no auth required)
    const downloadRes = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(downloadRes.headers['x-file-integrity-sha256'], expectedHash);
    assert.equal(downloadRes.text, payload.toString('utf8'));

    // Check downloadCount incremented and dashboard stats reflect real DB values
    const dashRes = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dashRes.status, 200);
    assert.deepEqual(dashRes.body.stats, {
      totalFiles: 1,
      activeShares: 1,
      encryptedFiles: 0,
      expiringShares: 0,
    });

    // 6. Owner revokes share
    const revokeRes = await request(app)
      .post(`/api/shares/${shareRes.body.share.id}/revoke`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.share.status, 'revoked');

    // 7. Subsequent recipient download/metadata is blocked by Policy Engine
    const blockedMeta = await request(app).get(`/api/shares/public/${rawToken}`);
    assert.equal(blockedMeta.status, 403);
    assert.equal(blockedMeta.body.error.code, 'SHARE_REVOKED');

    const blockedDownload = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(blockedDownload.status, 403);
    assert.equal(blockedDownload.body.error.code, 'SHARE_REVOKED');
  });

  it('enforces owner isolation, invalid tokens, and deletes file + storage object cleanly', async () => {
    const ownerToken = await registerAndGetToken('Owner A', 'ownera@example.com');
    const otherToken = await registerAndGetToken('Other B', 'otherb@example.com');

    const uploadRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('private-bytes'), 'secret.pdf');
    const fileId = uploadRes.body.file.id as string;

    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ fileId, securityLevel: 1 });
    const rawToken = shareRes.body.shareToken as string;
    const shareId = shareRes.body.share.id as string;

    // Cross-user isolation
    const crossShare = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ fileId, securityLevel: 1 });
    assert.equal(crossShare.status, 404);

    const crossRevoke = await request(app)
      .post(`/api/shares/${shareId}/revoke`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(crossRevoke.status, 404);

    const crossDelete = await request(app)
      .delete(`/api/files/${fileId}`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(crossDelete.status, 404);

    // Invalid token
    const invalidTokenRes = await request(app).get('/api/shares/public/non-existent-random-token');
    assert.equal(invalidTokenRes.status, 404);
    assert.equal(invalidTokenRes.body.error.code, 'SHARE_NOT_FOUND');

    // Owner deletes file -> removes storage object and revokes share
    const dbFile = await FileModel.findById(fileId).select('+storageKey');
    assert.ok(dbFile);
    assert.equal(await storageProvider.exists(dbFile.storageKey), true);

    const deleteRes = await request(app)
      .delete(`/api/files/${fileId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(deleteRes.status, 200);
    assert.equal(await storageProvider.exists(dbFile.storageKey), false);

    const afterDeleteShare = await request(app).get(`/api/shares/public/${rawToken}`);
    assert.equal(afterDeleteShare.status, 403);
  });
});
