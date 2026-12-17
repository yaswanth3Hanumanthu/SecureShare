import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { PassThrough, type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EncryptionKeyModel } from '../models/EncryptionKey.js';
import type { IFile } from '../models/File.js';
import type { KeyManagementProvider } from '../providers/kms/index.js';
import type { StorageProvider } from '../providers/storage/index.js';
import { Errors } from '../utils/errors.js';

export interface EncryptedUploadResult {
  plaintextSize: number;
  plaintextSha256: string;
  ciphertextSize: number;
  ivHex: string;
  authTagHex: string;
  wrappedKey: Awaited<ReturnType<KeyManagementProvider['wrapDek']>>;
  durationMs: number;
}

export async function encryptAndStoreStream(
  inputStream: Readable,
  storageKey: string,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
): Promise<EncryptedUploadResult> {
  const startedAt = performance.now();
  const dek = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dek, iv);

  const plaintextHash = createHash('sha256');
  let plaintextSize = 0;

  const plaintextMeter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      plaintextSize += chunk.length;
      plaintextHash.update(chunk);
      callback(null, chunk);
    },
  });

  const encryptedPassThrough = new PassThrough();

  try {
    const [, stored] = await Promise.all([
      pipeline(inputStream, plaintextMeter, cipher, encryptedPassThrough),
      storageProvider.putStream(storageKey, encryptedPassThrough, 'application/octet-stream'),
    ]);

    const authTag = cipher.getAuthTag();
    const wrappedKey = await kmsProvider.wrapDek(dek);

    return {
      plaintextSize,
      plaintextSha256: plaintextHash.digest('hex'),
      ciphertextSize: stored.size,
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      wrappedKey,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  } finally {
    dek.fill(0);
  }
}

export const INLINE_VERIFY_MAX_BYTES = 16 * 1024 * 1024; // 16 MB

export async function decryptAndVerifyBuffer(
  file: IFile,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
): Promise<Buffer> {
  const meta = file.encryptionMetadata;
  if (!meta?.iv || !meta?.authTag || !meta?.keyId) {
    throw Errors.badRequest('File encryption metadata is incomplete');
  }

  const keyDoc = await EncryptionKeyModel.findById(meta.keyId).select(
    '+wrappedDek +wrapIv +wrapAuthTag',
  );
  if (!keyDoc) {
    throw Errors.notFound('Encryption key record not found');
  }

  const dek = await kmsProvider.unwrapDek({
    wrappedDek: keyDoc.wrappedDek,
    wrapIv: keyDoc.wrapIv,
    wrapAuthTag: keyDoc.wrapAuthTag,
    kmsProvider: keyDoc.kmsProvider,
  });

  const decipher = createDecipheriv('aes-256-gcm', dek, Buffer.from(meta.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(meta.authTag, 'hex'));
  dek.fill(0);

  const hash = createHash('sha256');
  const chunks: Buffer[] = [];
  const collector = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      chunks.push(chunk);
      callback();
    },
  });

  const encryptedStream = await storageProvider.getStream(file.storageKey);
  await pipeline(encryptedStream, decipher, collector);

  const digest = hash.digest('hex');
  if (digest !== file.integrityHash) {
    throw new Error('SHA-256 integrity mismatch after decryption');
  }

  return Buffer.concat(chunks);
}

export async function createDecryptedDownloadStream(
  file: IFile,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
  onIntegrityFailure?: (err: Error) => Promise<void> | void,
): Promise<Readable> {
  const meta = file.encryptionMetadata;
  if (!meta?.iv || !meta?.authTag || !meta?.keyId) {
    throw Errors.badRequest('File encryption metadata is incomplete');
  }

  const keyDoc = await EncryptionKeyModel.findById(meta.keyId).select(
    '+wrappedDek +wrapIv +wrapAuthTag',
  );
  if (!keyDoc) {
    throw Errors.notFound('Encryption key record not found');
  }

  const dek = await kmsProvider.unwrapDek({
    wrappedDek: keyDoc.wrappedDek,
    wrapIv: keyDoc.wrapIv,
    wrapAuthTag: keyDoc.wrapAuthTag,
    kmsProvider: keyDoc.kmsProvider,
  });

  const decipher = createDecipheriv('aes-256-gcm', dek, Buffer.from(meta.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(meta.authTag, 'hex'));
  dek.fill(0);

  const hash = createHash('sha256');
  const integrityVerifier = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
    flush(callback) {
      const digest = hash.digest('hex');
      if (digest !== file.integrityHash) {
        callback(new Error('SHA-256 integrity mismatch after decryption'));
        return;
      }
      callback();
    },
  });

  const encryptedStream = await storageProvider.getStream(file.storageKey);
  const outputStream = new PassThrough();

  pipeline(encryptedStream, decipher, integrityVerifier, outputStream).catch(async (err) => {
    const error = err instanceof Error ? err : new Error('Decryption stream failed');
    if (onIntegrityFailure) {
      await Promise.resolve(onIntegrityFailure(error)).catch(() => undefined);
    }
    outputStream.destroy(error);
  });

  return outputStream;
}

export interface IntegrityCheckResult {
  verified: boolean;
  encryptionStatus: IFile['encryptionStatus'];
  gcmAuthenticated: boolean | null;
  sha256Matches: boolean;
  expectedSha256: string;
  computedSha256: string | null;
  durationMs: number;
  error?: string;
}

export async function verifyStoredFileIntegrity(
  file: IFile,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
): Promise<IntegrityCheckResult> {
  const startedAt = performance.now();

  if (file.encryptionStatus === 'none') {
    const stream = await storageProvider.getStream(file.storageKey);
    const hash = createHash('sha256');
    for await (const chunk of stream) {
      hash.update(Buffer.from(chunk));
    }
    const computedSha256 = hash.digest('hex');
    const sha256Matches = computedSha256 === file.integrityHash;
    return {
      verified: sha256Matches,
      encryptionStatus: file.encryptionStatus,
      gcmAuthenticated: null,
      sha256Matches,
      expectedSha256: file.integrityHash,
      computedSha256,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  }

  const meta = file.encryptionMetadata;
  if (!meta?.iv || !meta?.authTag || !meta?.keyId) {
    return {
      verified: false,
      encryptionStatus: file.encryptionStatus,
      gcmAuthenticated: false,
      sha256Matches: false,
      expectedSha256: file.integrityHash,
      computedSha256: null,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      error: 'Missing encryption metadata',
    };
  }

  const keyDoc = await EncryptionKeyModel.findById(meta.keyId).select(
    '+wrappedDek +wrapIv +wrapAuthTag',
  );
  if (!keyDoc) {
    return {
      verified: false,
      encryptionStatus: file.encryptionStatus,
      gcmAuthenticated: false,
      sha256Matches: false,
      expectedSha256: file.integrityHash,
      computedSha256: null,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      error: 'Encryption key record missing',
    };
  }

  const dek = await kmsProvider.unwrapDek({
    wrappedDek: keyDoc.wrappedDek,
    wrapIv: keyDoc.wrapIv,
    wrapAuthTag: keyDoc.wrapAuthTag,
    kmsProvider: keyDoc.kmsProvider,
  });

  const decipher = createDecipheriv('aes-256-gcm', dek, Buffer.from(meta.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(meta.authTag, 'hex'));
  dek.fill(0);

  const hash = createHash('sha256');
  const hashSink = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      callback();
    },
  });

  try {
    const encryptedStream = await storageProvider.getStream(file.storageKey);
    await pipeline(encryptedStream, decipher, hashSink);
    const computedSha256 = hash.digest('hex');
    const sha256Matches = computedSha256 === file.integrityHash;

    return {
      verified: sha256Matches,
      encryptionStatus: file.encryptionStatus,
      gcmAuthenticated: true,
      sha256Matches,
      expectedSha256: file.integrityHash,
      computedSha256,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  } catch (err) {
    return {
      verified: false,
      encryptionStatus: file.encryptionStatus,
      gcmAuthenticated: false,
      sha256Matches: false,
      expectedSha256: file.integrityHash,
      computedSha256: null,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      error: err instanceof Error ? err.message : 'AES-256-GCM authentication failed',
    };
  }
}
