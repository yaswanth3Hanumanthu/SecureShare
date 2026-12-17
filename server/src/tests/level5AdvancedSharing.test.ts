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
import { loadEnv } from '../config/env.js';
import { AccessLogModel } from '../models/AccessLog.js';
import { EncryptionKeyModel } from '../models/EncryptionKey.js';
import { FileModel } from '../models/File.js';
import { ShareModel } from '../models/Share.js';
import { UserModel } from '../models/User.js';
import { LocalMasterKeyProvider } from '../providers/kms/LocalMasterKeyProvider.js';
import { LocalStorageProvider } from '../providers/storage/LocalStorageProvider.js';

let mongoServer: MongoMemoryServer;
let storageDir: string;
let app: ReturnType<typeof createApp>;

const TEST_MASTER_KEY = 'b'.repeat(64);

async function registerUser(name: string, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'StrongPassword123!',
  });
  assert.equal(res.status, 201);
  return res.body.token as string;
}

describe('Level 5 Advanced Secure Sharing & Security Hardening', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-l5-'));
    app = createApp({
      storageProvider: new LocalStorageProvider(storageDir),
      kmsProvider: new LocalMasterKeyProvider(TEST_MASTER_KEY),
    });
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
      EncryptionKeyModel.deleteMany({}),
      AccessLogModel.deleteMany({}),
    ]);
  });

  it('enforces all Level 5 creation rules and Policy Engine invariants', async () => {
    const ownerToken = await registerUser('L5 Owner', 'l5-owner@example.com');

    // Upload unencrypted file -> Level 5 must reject
    const plainUp = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('plain'), 'plain.txt');

    const unencryptedL5 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId: plainUp.body.file.id,
        securityLevel: 5,
        password: 'VeryStrongPassword!9',
        recipientRestrictions: { requireAuth: true, allowedEmails: [] },
        expiresInMinutes: 60,
        oneTimeDownload: true,
      });
    assert.equal(unencryptedL5.status, 400);
    assert.equal(unencryptedL5.body.error.code, 'FILE_NOT_ENCRYPTED');

    // Upload encrypted file
    const encUp = await request(app)
      .post('/api/files/upload?encrypt=true')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('Top Secret Level 5 Vault Data'), 'vault-l5.txt');
    assert.equal(encUp.status, 201);
    const fileId = encUp.body.file.id as string;

    // Weak password (<8 chars) rejected
    const weakPw = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 5,
        password: 'short',
        recipientRestrictions: { requireAuth: true },
        expiresInMinutes: 60,
        oneTimeDownload: true,
      });
    assert.equal(weakPw.status, 400);

    // Missing requireAuth rejected
    const noAuth = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 5,
        password: 'StrongPassword#2026',
        recipientRestrictions: { requireAuth: false },
        expiresInMinutes: 60,
        oneTimeDownload: true,
      });
    assert.equal(noAuth.status, 400);

    // Missing download limit rejected
    const noLimit = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 5,
        password: 'StrongPassword#2026',
        recipientRestrictions: { requireAuth: true },
        expiresInMinutes: 60,
      });
    assert.equal(noLimit.status, 400);

    // Valid Level 5 creation
    const validRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 5,
        password: 'StrongPassword#2026',
        recipientRestrictions: { requireAuth: true },
        expiresInMinutes: 60,
        maxDownloads: 2,
      });
    assert.equal(validRes.status, 201);

    // Simulate tampered/corrupt DB share record missing expiry -> Policy Engine rejects invariant
    await ShareModel.updateOne(
      { _id: validRes.body.share.id },
      { $unset: { expiresAt: '' } },
    );
    const invariantRes = await request(app).get(
      `/api/shares/public/${validRes.body.shareToken}`,
    );
    assert.equal(invariantRes.status, 403);
    assert.equal(invariantRes.body.error.code, 'POLICY_INVARIANT_FAILED');
  });

  it('enforces Level 5 end-to-end flow, metadata redaction, brute-force lockout, notifications, and audit logs', async () => {
    const ownerToken = await registerUser('Owner Five', 'owner5@example.com');
    const recipientToken = await registerUser('Alice Five', 'alice5@example.com');
    const intruderToken = await registerUser('Eve Intruder', 'eve@example.com');

    const payload = Buffer.from('Ultra Confidential Level 5 Nuclear Launch Codes (Demo)');
    const expectedSha256 = createHash('sha256').update(payload).digest('hex');

    const upRes = await request(app)
      .post('/api/files/upload?encrypt=true')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', payload, 'l5-restricted.bin');
    assert.equal(upRes.status, 201);

    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId: upRes.body.file.id,
        securityLevel: 5,
        password: 'UltraSecureL5!Password',
        recipientRestrictions: {
          requireAuth: true,
          allowedEmails: ['alice5@example.com'],
        },
        expiresInMinutes: 60,
        maxDownloads: 2,
      });
    assert.equal(shareRes.status, 201);
    const shareId = shareRes.body.share.id as string;
    const rawToken = shareRes.body.shareToken as string;

    // Security header check (no-referrer prevents raw token leakage)
    const anonMeta = await request(app).get(`/api/shares/public/${rawToken}`);
    assert.equal(anonMeta.status, 200);
    assert.equal(anonMeta.headers['referrer-policy'], 'no-referrer');
    assert.equal(anonMeta.body.share.isRecipientAuthorized, false);
    assert.equal(anonMeta.body.share.file.integrityHash, null);

    // Intruder rejected
    const intruderVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${intruderToken}`)
      .send({ password: 'UltraSecureL5!Password' });
    assert.equal(intruderVerify.status, 403);

    // 5 wrong password attempts by authorized user trigger brute-force lockout
    for (let i = 1; i <= 4; i++) {
      const attempt = await request(app)
        .post(`/api/shares/public/${rawToken}/verify`)
        .set('Authorization', `Bearer ${recipientToken}`)
        .send({ password: `WrongAttempt#${i}` });
      assert.equal(attempt.status, 401);
      assert.equal(attempt.body.error.code, 'INVALID_SHARE_PASSWORD');
    }

    const fifthAttempt = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ password: 'WrongAttempt#5' });
    assert.equal(fifthAttempt.status, 429);
    assert.equal(fifthAttempt.body.error.code, 'SHARE_LOCKED');

    // Even the correct password is blocked while locked
    const whileLocked = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ password: 'UltraSecureL5!Password' });
    assert.equal(whileLocked.status, 429);
    assert.equal(whileLocked.body.error.code, 'SHARE_LOCKED');

    // Owner sees critical notification
    const notifRes = await request(app)
      .get('/api/dashboard/notifications')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(notifRes.status, 200);
    assert.ok(
      notifRes.body.notifications.some(
        (n: { severity: string; title: string }) =>
          n.severity === 'critical' && n.title.includes('Brute-force'),
      ),
    );

    // Owner resets the brute-force lock
    const resetRes = await request(app)
      .post(`/api/shares/${shareId}/reset-lock`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.share.isLocked, false);

    // Recipient verifies password and downloads decrypted, verified content
    const recipientMeta = await request(app)
      .get(`/api/shares/public/${rawToken}`)
      .set('Authorization', `Bearer ${recipientToken}`);
    assert.equal(recipientMeta.status, 200);
    assert.equal(recipientMeta.body.share.file.integrityHash, expectedSha256);

    const verifyOk = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ password: 'UltraSecureL5!Password' });
    assert.equal(verifyOk.status, 200);
    const accessToken = verifyOk.body.accessToken as string;

    const dl1 = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .set('X-Share-Access-Token', accessToken);
    assert.equal(dl1.status, 200);
    assert.equal(dl1.headers['x-file-integrity-sha256'], expectedSha256);
    assert.equal(Buffer.isBuffer(dl1.body), true);
    assert.equal(dl1.body.toString('utf8'), payload.toString('utf8'));

    const dl2 = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .set('X-Share-Access-Token', accessToken);
    assert.equal(dl2.status, 200);

    const dl3 = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .set('X-Share-Access-Token', accessToken);
    assert.equal(dl3.status, 410);
    assert.equal(dl3.body.error.code, 'DOWNLOAD_LIMIT_REACHED');

    // Enriched audit logs include populated file and share level
    const logsRes = await request(app)
      .get('/api/dashboard/logs?result=denied')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.body.logs.length >= 5);
    assert.equal(logsRes.body.logs[0].fileId.originalFilename, 'l5-restricted.bin');
    assert.equal(logsRes.body.logs[0].shareId.securityLevel, 5);
  });

  it('rejects default development secrets when NODE_ENV=production', () => {
    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'dev-secureshare-jwt-secret-change-in-prod-32chars',
        }),
      /Production deployment cannot use default/,
    );
  });
});
