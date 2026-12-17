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

describe('Level 2 Protected Sharing End-to-End', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-l2-'));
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

  it('validates Level 2 policy requirements and enforces Argon2id password protection', async () => {
    const ownerToken = await registerUser('Owner L2', 'owner-l2@example.com');

    const uploadRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('Top-secret Level 2 document'), 'secret-l2.txt');
    assert.equal(uploadRes.status, 201);
    const fileId = uploadRes.body.file.id as string;

    // Empty Level 2 policy rejected
    const emptyL2 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ fileId, securityLevel: 2 });
    assert.equal(emptyL2.status, 400);

    // Allowed emails without requireAuth rejected
    const missingAuthFlag = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 2,
        recipientRestrictions: { requireAuth: false, allowedEmails: ['a@b.com'] },
      });
    assert.equal(missingAuthFlag.status, 400);

    // Create password-protected Level 2 share
    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 2,
        password: 'CorrectHorseBattery99',
      });
    assert.equal(shareRes.status, 201);
    assert.equal(shareRes.body.share.securityLevel, 2);
    assert.equal(shareRes.body.share.hasPassword, true);
    assert.equal(shareRes.body.share.passwordHash, undefined);
    const rawToken = shareRes.body.shareToken as string;

    // Create a second share to test cross-share unlock token rejection
    const share2Res = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 2,
        password: 'AnotherPassword123',
      });
    const rawToken2 = share2Res.body.shareToken as string;

    // Direct download without verifying password must be blocked
    const unverifiedDownload = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(unverifiedDownload.status, 401);
    assert.equal(unverifiedDownload.body.error.code, 'SHARE_PASSWORD_REQUIRED');

    // Wrong password rejected and logged
    const badVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .send({ password: 'WrongPassword!' });
    assert.equal(badVerify.status, 401);
    assert.equal(badVerify.body.error.code, 'INVALID_SHARE_PASSWORD');

    // Correct password returns short-lived download accessToken
    const goodVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .send({ password: 'CorrectHorseBattery99' });
    assert.equal(goodVerify.status, 200);
    assert.equal(typeof goodVerify.body.accessToken, 'string');
    const accessToken = goodVerify.body.accessToken as string;

    // Access token from share 1 cannot unlock share 2
    const crossShareDownload = await request(app)
      .get(`/api/shares/public/${rawToken2}/download`)
      .set('X-Share-Access-Token', accessToken);
    assert.equal(crossShareDownload.status, 401);
    assert.equal(crossShareDownload.body.error.code, 'INVALID_SHARE_ACCESS_TOKEN');

    // Valid download with X-Share-Access-Token succeeds
    const validDownload = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('X-Share-Access-Token', accessToken);
    assert.equal(validDownload.status, 200);
    assert.equal(validDownload.text, 'Top-secret Level 2 document');

    // Revoking blocks verify & download
    await request(app)
      .post(`/api/shares/${shareRes.body.share.id}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`);

    const verifyAfterRevoke = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .send({ password: 'CorrectHorseBattery99' });
    assert.equal(verifyAfterRevoke.status, 403);
    assert.equal(verifyAfterRevoke.body.error.code, 'SHARE_REVOKED');
  });

  it('enforces recipient authentication, allowedEmails, and actor-bound unlock tokens', async () => {
    const ownerToken = await registerUser('Owner', 'owner-auth@example.com');
    const allowedToken = await registerUser('Allowed Recipient', 'allowed@example.com');
    const intruderToken = await registerUser('Other User', 'intruder@example.com');

    const uploadRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('Restricted recipient payload'), 'restricted.txt');
    const fileId = uploadRes.body.file.id as string;

    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fileId,
        securityLevel: 2,
        password: 'SharedSecretValue',
        recipientRestrictions: {
          requireAuth: true,
          allowedEmails: ['ALLOWED@example.com'],
        },
      });
    assert.equal(shareRes.status, 201);
    const rawToken = shareRes.body.shareToken as string;

    // 1. Anonymous metadata shows requirements without leaking allowedEmails
    const anonMeta = await request(app).get(`/api/shares/public/${rawToken}`);
    assert.equal(anonMeta.status, 200);
    assert.equal(anonMeta.body.share.requiresAuth, true);
    assert.equal(anonMeta.body.share.requiresPassword, true);
    assert.equal(anonMeta.body.share.isRecipientAuthenticated, false);
    assert.equal(anonMeta.body.share.isRecipientAuthorized, false);
    assert.equal(anonMeta.body.share.allowedEmails, undefined);

    // 2. Anonymous verify/download blocked
    const anonVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .send({ password: 'SharedSecretValue' });
    assert.equal(anonVerify.status, 401);
    assert.equal(anonVerify.body.error.code, 'RECIPIENT_AUTH_REQUIRED');

    const anonDownload = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(anonDownload.status, 401);
    assert.equal(anonDownload.body.error.code, 'RECIPIENT_AUTH_REQUIRED');

    // 3. Unauthorized signed-in user blocked
    const intruderMeta = await request(app)
      .get(`/api/shares/public/${rawToken}`)
      .set('Authorization', `Bearer ${intruderToken}`);
    assert.equal(intruderMeta.status, 200);
    assert.equal(intruderMeta.body.share.isRecipientAuthenticated, true);
    assert.equal(intruderMeta.body.share.isRecipientAuthorized, false);

    const intruderVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${intruderToken}`)
      .send({ password: 'SharedSecretValue' });
    assert.equal(intruderVerify.status, 403);
    assert.equal(intruderVerify.body.error.code, 'RECIPIENT_FORBIDDEN');

    // 4. Allowed user authenticates, verifies password, and downloads
    const allowedMeta = await request(app)
      .get(`/api/shares/public/${rawToken}`)
      .set('Authorization', `Bearer ${allowedToken}`);
    assert.equal(allowedMeta.status, 200);
    assert.equal(allowedMeta.body.share.isRecipientAuthorized, true);

    const allowedVerify = await request(app)
      .post(`/api/shares/public/${rawToken}/verify`)
      .set('Authorization', `Bearer ${allowedToken}`)
      .send({ password: 'SharedSecretValue' });
    assert.equal(allowedVerify.status, 200);
    const unlockToken = allowedVerify.body.accessToken as string;

    // Even if intruder steals unlockToken, it is bound to allowed user's ID and blocked
    const stolenDownload = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('Authorization', `Bearer ${intruderToken}`)
      .set('X-Share-Access-Token', unlockToken);
    assert.equal(stolenDownload.status, 403);

    const allowedDownload = await request(app)
      .get(`/api/shares/public/${rawToken}/download`)
      .set('Authorization', `Bearer ${allowedToken}`)
      .set('X-Share-Access-Token', unlockToken);
    assert.equal(allowedDownload.status, 200);
    assert.equal(allowedDownload.text, 'Restricted recipient payload');
  });
});
