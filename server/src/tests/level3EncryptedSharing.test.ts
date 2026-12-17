import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { AccessLogModel } from '../models/AccessLog.js';
import { EncryptionKeyModel } from '../models/EncryptionKey.js';
import { FileModel } from '../models/File.js';
import { ShareModel } from '../models/Share.js';
import { UserModel } from '../models/User.js';
import { LocalMasterKeyProvider } from '../providers/kms/LocalMasterKeyProvider.js';
import { LocalStorageProvider } from '../providers/storage/LocalStorageProvider.js';

let mongoServer: MongoMemoryServer;
let storageDir: string;
let storageProvider: LocalStorageProvider;
let app: ReturnType<typeof createApp>;

const TEST_MASTER_KEY = 'a'.repeat(64);

async function registerUser(name: string, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'StrongPassword123!',
  });
  assert.equal(res.status, 201);
  return res.body.token as string;
}

describe('Level 3 Encrypted Sharing End-to-End', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
    storageDir = await mkdtemp(path.join(os.tmpdir(), 'secureshare-l3-'));
    storageProvider = new LocalStorageProvider(storageDir);
    app = createApp({
      storageProvider,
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

  it('encrypts at rest with AES-256-GCM, uses unique nonces, decrypts on download, and cleans up keys', async () => {
    const token = await registerUser('Crypto Owner', 'crypto@example.com');
    const plaintext = Buffer.from('Highly confidential AES-256-GCM test payload 1234567890!');
    const expectedSha256 = createHash('sha256').update(plaintext).digest('hex');

    // Upload twice with encrypt=true -> verify unique nonces and ciphertext at rest
    const up1 = await request(app)
      .post('/api/files/upload?encrypt=true')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', plaintext, 'vault-1.txt');
    assert.equal(up1.status, 201);
    assert.equal(up1.body.file.encryptionStatus, 'aes-256-gcm');
    assert.equal(up1.body.file.integrityHash, expectedSha256);
    assert.equal(up1.body.file.fileSize, plaintext.length);

    const up2 = await request(app)
      .post('/api/files/upload?encrypt=true')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', plaintext, 'vault-2.txt');
    assert.equal(up2.status, 201);

    assert.notEqual(
      up1.body.file.encryptionMetadata.iv,
      up2.body.file.encryptionMetadata.iv,
      'Each encryption operation must use a unique nonce/IV',
    );

    // Check raw file on disk is NOT plaintext
    const fileDoc1 = await FileModel.findById(up1.body.file.id).select('+storageKey');
    assert.ok(fileDoc1);
    const rawStoredBytes = await readFile(path.join(storageDir, fileDoc1.storageKey));
    assert.equal(rawStoredBytes.toString('utf8').includes('Highly confidential'), false);

    // Check Security Details endpoint never exposes wrappedDek
    const secRes = await request(app)
      .get(`/api/files/${up1.body.file.id}/security`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(secRes.status, 200);
    assert.equal(secRes.body.encryptionKey.kmsProvider, 'local-master');
    assert.equal(secRes.body.encryptionKey.wrappedDek, undefined);

    // Dashboard reflects encryptedFiles count
    const dashRes = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dashRes.body.stats.encryptedFiles, 2);

    // Create Level 3 share & download decrypted plaintext
    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId: up1.body.file.id, securityLevel: 3 });
    assert.equal(shareRes.status, 201);
    const rawToken = shareRes.body.shareToken as string;

    const dlRes = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.text, plaintext.toString('utf8'));
    assert.equal(dlRes.headers['x-file-integrity-sha256'], expectedSha256);

    // Integrity verification passes
    const verifyRes = await request(app)
      .post(`/api/files/${up1.body.file.id}/verify`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.integrity.verified, true);
    assert.equal(verifyRes.body.integrity.gcmAuthenticated, true);
    assert.equal(verifyRes.body.integrity.sha256Matches, true);

    // Deleting encrypted file cleans up EncryptionKey record
    const keyId = up1.body.file.encryptionMetadata.keyId as string;
    const delRes = await request(app)
      .delete(`/api/files/${up1.body.file.id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(delRes.status, 200);
    const keyAfterDelete = await EncryptionKeyModel.findById(keyId);
    assert.equal(keyAfterDelete, null);
  });

  it('rejects Level 3 on unencrypted files, upgrades via /encrypt, and detects ciphertext tampering', async () => {
    const token = await registerUser('Tamper Tester', 'tamper@example.com');
    const payload = Buffer.from('Original unencrypted payload before Level 3 upgrade');

    // Upload standard unencrypted file
    const upRes = await request(app)
      .post('/api/files/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', payload, 'upgrade-me.txt');
    const fileId = upRes.body.file.id as string;

    // Creating Level 3 share on unencrypted file is rejected
    const badL3 = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId, securityLevel: 3 });
    assert.equal(badL3.status, 400);
    assert.equal(badL3.body.error.code, 'FILE_NOT_ENCRYPTED');

    // Encrypt existing file at rest
    const encRes = await request(app)
      .post(`/api/files/${fileId}/encrypt`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(encRes.status, 200);
    assert.equal(encRes.body.file.encryptionStatus, 'aes-256-gcm');

    // Now Level 3 share succeeds
    const shareRes = await request(app)
      .post('/api/shares')
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId, securityLevel: 3 });
    assert.equal(shareRes.status, 201);
    const rawToken = shareRes.body.shareToken as string;

    // Tamper 1 byte in stored ciphertext
    const fileDoc = await FileModel.findById(fileId).select('+storageKey');
    assert.ok(fileDoc);
    const diskPath = path.join(storageDir, fileDoc.storageKey);
    const bytes = await readFile(diskPath);
    bytes[0] = bytes[0] ^ 0xff;
    await writeFile(diskPath, bytes);

    // Integrity check detects tampering immediately
    const verifyRes = await request(app)
      .post(`/api/files/${fileId}/verify`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.integrity.verified, false);
    assert.equal(verifyRes.body.integrity.gcmAuthenticated, false);

    // Download of tampered file is blocked with 422 INTEGRITY_VERIFICATION_FAILED (zero corrupted bytes sent)
    const dlRes = await request(app).get(`/api/shares/public/${rawToken}/download`);
    assert.equal(dlRes.status, 422);
    assert.equal(dlRes.body.error.code, 'INTEGRITY_VERIFICATION_FAILED');
  });
});
