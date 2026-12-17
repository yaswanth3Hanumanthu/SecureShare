import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { AccessLogModel } from '../models/AccessLog.js';
import { EncryptionKeyModel } from '../models/EncryptionKey.js';
import { FileModel } from '../models/File.js';
import { ShareModel } from '../models/Share.js';
import type { KeyManagementProvider } from '../providers/kms/index.js';
import type { StorageProvider } from '../providers/storage/index.js';
import { Errors } from '../utils/errors.js';
import { logAccessEvent } from './auditLogService.js';
import { encryptAndStoreStream, verifyStoredFileIntegrity } from './encryptionService.js';

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path
    .basename(rawName || 'untitled')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') {
    return 'uploaded-file';
  }
  return base.slice(0, 200);
}

export interface UploadFileInput {
  ownerId: string;
  originalFilename: string;
  mimeType: string;
  stream: Readable;
  storageProvider: StorageProvider;
  kmsProvider: KeyManagementProvider;
  encrypt?: boolean;
  ipAddress?: string;
  userAgent?: string;
}

export async function uploadFileStream(input: UploadFileInput): Promise<Record<string, unknown>> {
  const safeName = sanitizeOriginalFilename(input.originalFilename);
  const storageKey = `${randomUUID()}.bin`;

  if (input.encrypt) {
    const encrypted = await encryptAndStoreStream(
      input.stream,
      storageKey,
      input.storageProvider,
      input.kmsProvider,
    );

    if (encrypted.plaintextSize === 0) {
      await input.storageProvider.delete(storageKey).catch(() => undefined);
      throw Errors.badRequest('Uploaded file cannot be empty');
    }

    const keyDoc = await EncryptionKeyModel.create({
      ownerId: input.ownerId,
      kmsProvider: encrypted.wrappedKey.kmsProvider,
      algorithm: 'aes-256-gcm',
      wrappedDek: encrypted.wrappedKey.wrappedDek,
      wrapIv: encrypted.wrappedKey.wrapIv,
      wrapAuthTag: encrypted.wrappedKey.wrapAuthTag,
    });

    const file = await FileModel.create({
      ownerId: input.ownerId,
      originalFilename: safeName,
      mimeType: input.mimeType || 'application/octet-stream',
      fileSize: encrypted.plaintextSize,
      storageKey,
      storageProvider: input.storageProvider.providerType,
      encryptionStatus: 'aes-256-gcm',
      encryptionMetadata: {
        algorithm: 'aes-256-gcm',
        iv: encrypted.ivHex,
        authTag: encrypted.authTagHex,
        keyId: String(keyDoc._id),
      },
      integrityHash: encrypted.plaintextSha256,
    });

    keyDoc.fileId = file._id;
    await keyDoc.save();

    await logAccessEvent({
      ownerId: input.ownerId,
      fileId: file._id,
      actorUserId: input.ownerId,
      eventType: 'file_encrypted',
      result: 'success',
      metadata: {
        algorithm: 'aes-256-gcm',
        kmsProvider: keyDoc.kmsProvider,
        fileSize: file.fileSize,
        ciphertextSize: encrypted.ciphertextSize,
        durationMs: encrypted.durationMs,
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    return file.toJSON() as Record<string, unknown>;
  }

  const stored = await input.storageProvider.putStream(
    storageKey,
    input.stream,
    input.mimeType || 'application/octet-stream',
  );

  if (stored.size === 0) {
    await input.storageProvider.delete(storageKey).catch(() => undefined);
    throw Errors.badRequest('Uploaded file cannot be empty');
  }

  const file = await FileModel.create({
    ownerId: input.ownerId,
    originalFilename: safeName,
    mimeType: input.mimeType || 'application/octet-stream',
    fileSize: stored.size,
    storageKey,
    storageProvider: input.storageProvider.providerType,
    encryptionStatus: 'none',
    integrityHash: stored.sha256,
  });

  await logAccessEvent({
    ownerId: input.ownerId,
    fileId: file._id,
    actorUserId: input.ownerId,
    eventType: 'file_uploaded',
    result: 'success',
    metadata: {
      fileSize: file.fileSize,
      storageProvider: file.storageProvider,
    },
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return file.toJSON() as Record<string, unknown>;
}

export async function encryptExistingFile(
  ownerId: string,
  fileId: string,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
  ctx: { ipAddress?: string; userAgent?: string },
): Promise<Record<string, unknown>> {
  const file = await FileModel.findOne({ _id: fileId, ownerId }).select('+storageKey');
  if (!file) {
    throw Errors.notFound('File not found');
  }

  if (file.encryptionStatus === 'aes-256-gcm') {
    return file.toJSON() as Record<string, unknown>;
  }

  const oldStorageKey = file.storageKey;
  const newStorageKey = `${randomUUID()}.bin`;
  const plainStream = await storageProvider.getStream(oldStorageKey);

  const encrypted = await encryptAndStoreStream(
    plainStream,
    newStorageKey,
    storageProvider,
    kmsProvider,
  );

  const keyDoc = await EncryptionKeyModel.create({
    ownerId: file.ownerId,
    fileId: file._id,
    kmsProvider: encrypted.wrappedKey.kmsProvider,
    algorithm: 'aes-256-gcm',
    wrappedDek: encrypted.wrappedKey.wrappedDek,
    wrapIv: encrypted.wrappedKey.wrapIv,
    wrapAuthTag: encrypted.wrappedKey.wrapAuthTag,
  });

  file.storageKey = newStorageKey;
  file.encryptionStatus = 'aes-256-gcm';
  file.encryptionMetadata = {
    algorithm: 'aes-256-gcm',
    iv: encrypted.ivHex,
    authTag: encrypted.authTagHex,
    keyId: String(keyDoc._id),
  };
  file.integrityHash = encrypted.plaintextSha256;
  await file.save();

  await storageProvider.delete(oldStorageKey).catch(() => undefined);

  await logAccessEvent({
    ownerId,
    fileId: file._id,
    actorUserId: ownerId,
    eventType: 'file_encrypted',
    result: 'success',
    metadata: {
      algorithm: 'aes-256-gcm',
      kmsProvider: keyDoc.kmsProvider,
      durationMs: encrypted.durationMs,
    },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return file.toJSON() as Record<string, unknown>;
}

export async function listOwnerFiles(ownerId: string) {
  const files = await FileModel.find({ ownerId }).sort({ createdAt: -1 });
  const fileIds = files.map((f) => f._id);

  const shareCounts = await ShareModel.aggregate<{
    _id: string;
    activeCount: number;
    totalCount: number;
  }>([
    { $match: { fileId: { $in: fileIds } } },
    {
      $group: {
        _id: { $toString: '$fileId' },
        totalCount: { $sum: 1 },
        activeCount: {
          $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] },
        },
      },
    },
  ]);

  const countMap = new Map(shareCounts.map((c) => [c._id, c]));

  return files.map((file) => {
    const json = file.toJSON() as Record<string, unknown>;
    const counts = countMap.get(String(file._id));
    return {
      ...json,
      activeSharesCount: counts?.activeCount ?? 0,
      totalSharesCount: counts?.totalCount ?? 0,
    };
  });
}

export async function getFileSecurityDetails(ownerId: string, fileId: string) {
  const file = await FileModel.findOne({ _id: fileId, ownerId });
  if (!file) {
    throw Errors.notFound('File not found');
  }

  const [keyRecord, shares, logs] = await Promise.all([
    file.encryptionMetadata?.keyId
      ? EncryptionKeyModel.findById(file.encryptionMetadata.keyId)
      : Promise.resolve(null),
    ShareModel.find({ fileId: file._id, ownerId }).select('+passwordHash').sort({ createdAt: -1 }),
    AccessLogModel.find({ fileId: file._id, ownerId }).sort({ timestamp: -1 }).limit(25),
  ]);

  return {
    file: file.toJSON(),
    encryptionKey: keyRecord ? keyRecord.toJSON() : null,
    shares: shares.map((s) => ({
      ...(s.toJSON() as Record<string, unknown>),
      hasPassword: Boolean(s.passwordHash),
    })),
    logs: logs.map((l) => l.toJSON()),
  };
}

export async function verifyOwnerFileIntegrity(
  ownerId: string,
  fileId: string,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
  ctx: { ipAddress?: string; userAgent?: string },
) {
  const file = await FileModel.findOne({ _id: fileId, ownerId }).select('+storageKey');
  if (!file) {
    throw Errors.notFound('File not found');
  }

  const result = await verifyStoredFileIntegrity(file, storageProvider, kmsProvider);

  await logAccessEvent({
    ownerId,
    fileId: file._id,
    actorUserId: ownerId,
    eventType: result.verified ? 'integrity_verified' : 'integrity_failed',
    result: result.verified ? 'success' : 'denied',
    reason: result.error,
    metadata: {
      gcmAuthenticated: result.gcmAuthenticated,
      sha256Matches: result.sha256Matches,
      durationMs: result.durationMs,
    },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return result;
}

export async function deleteOwnerFile(
  ownerId: string,
  fileId: string,
  storageProvider: StorageProvider,
  ctx: { ipAddress?: string; userAgent?: string },
) {
  const file = await FileModel.findOne({ _id: fileId, ownerId }).select('+storageKey');
  if (!file) {
    throw Errors.notFound('File not found');
  }

  await ShareModel.updateMany(
    { fileId: file._id, ownerId, status: 'active' },
    { $set: { status: 'revoked', revokedAt: new Date() } },
  );

  await storageProvider.delete(file.storageKey);
  await EncryptionKeyModel.deleteMany({ fileId: file._id });
  await FileModel.deleteOne({ _id: file._id });

  await logAccessEvent({
    ownerId,
    fileId: file._id,
    actorUserId: ownerId,
    eventType: 'file_deleted',
    result: 'success',
    metadata: { originalFilename: file.originalFilename },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });
}
