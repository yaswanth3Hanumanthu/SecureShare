import { evaluateSharePolicy } from '../engine/policyEngine.js';
import { FileModel } from '../models/File.js';
import { type IShare, type SecurityLevel, ShareModel } from '../models/Share.js';
import type { KeyManagementProvider } from '../providers/kms/index.js';
import type { StorageProvider } from '../providers/storage/index.js';
import {
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signShareDownloadJwt,
  verifyPassword,
} from '../utils/crypto.js';
import { AppError, Errors } from '../utils/errors.js';
import { logAccessEvent } from './auditLogService.js';
import {
  createDecryptedDownloadStream,
  decryptAndVerifyBuffer,
  INLINE_VERIFY_MAX_BYTES,
} from './encryptionService.js';

export const MAX_FAILED_PASSWORD_ATTEMPTS = 5;
export const SHARE_LOCK_DURATION_MINUTES = 15;

export interface CreateShareInput {
  ownerId: string;
  fileId: string;
  securityLevel: SecurityLevel;
  password?: string;
  recipientRestrictions?: {
    requireAuth?: boolean;
    allowedEmails?: string[];
  };
  expiresAt?: string;
  expiresInMinutes?: number;
  maxDownloads?: number;
  oneTimeDownload?: boolean;
  ipAddress?: string;
  userAgent?: string;
}

function serializeShare(share: IShare): Record<string, unknown> {
  const json = share.toJSON() as Record<string, unknown>;
  const now = new Date();
  const isTimeExpired =
    share.status === 'expired' || Boolean(share.expiresAt && share.expiresAt <= now);
  const isLimitReached = Boolean(share.maxDownloads && share.downloadCount >= share.maxDownloads);
  const isLocked = Boolean(share.lockedUntil && share.lockedUntil > now);

  let effectiveStatus = share.status;
  if (share.status === 'active' && (isTimeExpired || isLimitReached)) {
    effectiveStatus = 'expired';
  }

  return {
    ...json,
    hasPassword: Boolean(share.passwordHash),
    effectiveStatus,
    isLimitReached,
    isTimeExpired,
    isLocked,
    lockedUntil: isLocked ? share.lockedUntil : null,
  };
}

function parseAccessControls(input: CreateShareInput, strictLevel5: boolean) {
  const trimmedPassword = input.password?.trim() ?? '';
  const requireAuth = Boolean(input.recipientRestrictions?.requireAuth);
  const allowedEmails = Array.from(
    new Set(
      (input.recipientRestrictions?.allowedEmails ?? [])
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  if (allowedEmails.length > 0 && !requireAuth) {
    throw Errors.badRequest(
      'Recipient authentication must be enabled when specifying allowed emails',
    );
  }

  if (strictLevel5) {
    if (trimmedPassword.length < 8) {
      throw Errors.badRequest(
        'Level 5 (Advanced Secure Sharing) requires a share password of at least 8 characters',
      );
    }
    if (!requireAuth) {
      throw Errors.badRequest(
        'Level 5 (Advanced Secure Sharing) requires recipient authentication to be enabled',
      );
    }
  } else {
    if (!trimmedPassword && !requireAuth) {
      throw Errors.badRequest(
        'Level 2 (Protected Sharing) requires a share password, recipient authentication, or both',
      );
    }
    if (trimmedPassword && trimmedPassword.length < 4) {
      throw Errors.badRequest('Share password must be at least 4 characters');
    }
  }

  return { trimmedPassword, requireAuth, allowedEmails };
}

function parseTimeAndDownloadControls(input: CreateShareInput, requireBoth: boolean) {
  if (input.expiresAt && input.expiresInMinutes) {
    throw Errors.badRequest('Specify either expiresAt or expiresInMinutes, not both');
  }

  let resolvedExpiresAt: Date | undefined;
  if (input.expiresAt) {
    const parsed = new Date(input.expiresAt);
    if (Number.isNaN(parsed.getTime())) {
      throw Errors.badRequest('Invalid expiration timestamp', undefined, 'INVALID_EXPIRATION');
    }
    if (parsed.getTime() <= Date.now()) {
      throw Errors.badRequest(
        'Expiration time must be in the future',
        undefined,
        'INVALID_EXPIRATION',
      );
    }
    resolvedExpiresAt = parsed;
  } else if (input.expiresInMinutes !== undefined) {
    if (input.expiresInMinutes <= 0) {
      throw Errors.badRequest(
        'Expiration duration must be greater than zero minutes',
        undefined,
        'INVALID_EXPIRATION',
      );
    }
    resolvedExpiresAt = new Date(Date.now() + input.expiresInMinutes * 60 * 1000);
  }

  let resolvedMaxDownloads: number | undefined;
  if (input.oneTimeDownload) {
    if (input.maxDownloads !== undefined && input.maxDownloads !== 1) {
      throw Errors.badRequest(
        'One-time download cannot be combined with maxDownloads greater than 1',
      );
    }
    resolvedMaxDownloads = 1;
  } else if (input.maxDownloads !== undefined) {
    resolvedMaxDownloads = input.maxDownloads;
  }

  if (requireBoth) {
    if (!resolvedExpiresAt || !resolvedMaxDownloads) {
      throw Errors.badRequest(
        'Level 5 (Advanced Secure Sharing) requires both an expiration time and a download limit',
      );
    }
  } else if (!resolvedExpiresAt && !resolvedMaxDownloads) {
    throw Errors.badRequest(
      'Level 4 (Time-Controlled Sharing) requires an expiration time, a download limit, or both',
    );
  }

  return { resolvedExpiresAt, resolvedMaxDownloads };
}

export async function createShare(input: CreateShareInput): Promise<{
  share: Record<string, unknown>;
  shareToken: string;
  file: Record<string, unknown>;
}> {
  const file = await FileModel.findOne({ _id: input.fileId, ownerId: input.ownerId });
  if (!file) {
    throw Errors.notFound('File not found or you do not own it');
  }

  if (
    (input.securityLevel === 3 || input.securityLevel === 5) &&
    file.encryptionStatus !== 'aes-256-gcm'
  ) {
    throw Errors.badRequest(
      `Level ${input.securityLevel} requires the file to be encrypted with AES-256-GCM first`,
      undefined,
      'FILE_NOT_ENCRYPTED',
    );
  }

  let passwordHash: string | undefined;
  let requireAuth = false;
  let allowedEmails: string[] = [];
  let resolvedExpiresAt: Date | undefined;
  let resolvedMaxDownloads: number | undefined;

  if (input.securityLevel === 2 || input.securityLevel === 5) {
    const access = parseAccessControls(input, input.securityLevel === 5);
    requireAuth = access.requireAuth;
    allowedEmails = access.allowedEmails;
    if (access.trimmedPassword) {
      passwordHash = await hashPassword(access.trimmedPassword);
    }
  }

  if (input.securityLevel === 4 || input.securityLevel === 5) {
    const limits = parseTimeAndDownloadControls(input, input.securityLevel === 5);
    resolvedExpiresAt = limits.resolvedExpiresAt;
    resolvedMaxDownloads = limits.resolvedMaxDownloads;
  }

  const rawToken = generateRandomToken(32);
  const shareTokenHash = sha256Hex(rawToken);

  const share = await ShareModel.create({
    fileId: file._id,
    ownerId: input.ownerId,
    shareTokenHash,
    securityLevel: input.securityLevel,
    ...(passwordHash ? { passwordHash } : {}),
    recipientRestrictions: {
      requireAuth,
      allowedEmails,
    },
    ...(resolvedExpiresAt ? { expiresAt: resolvedExpiresAt } : {}),
    ...(resolvedMaxDownloads ? { maxDownloads: resolvedMaxDownloads } : {}),
    status: 'active',
  });

  await logAccessEvent({
    ownerId: input.ownerId,
    shareId: share._id,
    fileId: file._id,
    actorUserId: input.ownerId,
    eventType: 'share_created',
    result: 'success',
    metadata: {
      securityLevel: share.securityLevel,
      encryptionStatus: file.encryptionStatus,
      hasPassword: Boolean(passwordHash),
      requireAuth,
      allowedEmailsCount: allowedEmails.length,
      expiresAt: resolvedExpiresAt?.toISOString() ?? null,
      maxDownloads: resolvedMaxDownloads ?? null,
      originalFilename: file.originalFilename,
    },
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return {
    share: serializeShare(share),
    shareToken: rawToken,
    file: file.toJSON() as Record<string, unknown>,
  };
}

export async function listOwnerShares(ownerId: string): Promise<Record<string, unknown>[]> {
  const shares = await ShareModel.find({ ownerId })
    .select('+passwordHash')
    .sort({ createdAt: -1 })
    .populate('fileId', 'originalFilename fileSize mimeType encryptionStatus integrityHash');

  return shares.map(serializeShare);
}

export async function revokeOwnerShare(
  ownerId: string,
  shareId: string,
  ctx: { ipAddress?: string; userAgent?: string },
): Promise<Record<string, unknown>> {
  const share = await ShareModel.findOne({ _id: shareId, ownerId }).select('+passwordHash');
  if (!share) {
    throw Errors.notFound('Share link not found');
  }

  if (share.status === 'revoked') {
    return serializeShare(share);
  }

  share.status = 'revoked';
  share.revokedAt = new Date();
  await share.save();

  await logAccessEvent({
    ownerId,
    shareId: share._id,
    fileId: share.fileId,
    actorUserId: ownerId,
    eventType: 'share_revoked',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return serializeShare(share);
}

export async function resetOwnerShareLock(
  ownerId: string,
  shareId: string,
  ctx: { ipAddress?: string; userAgent?: string },
): Promise<Record<string, unknown>> {
  const share = await ShareModel.findOneAndUpdate(
    { _id: shareId, ownerId },
    { $set: { failedPasswordAttempts: 0 }, $unset: { lockedUntil: '' } },
    { new: true },
  ).select('+passwordHash');

  if (!share) {
    throw Errors.notFound('Share link not found');
  }

  await logAccessEvent({
    ownerId,
    shareId: share._id,
    fileId: share.fileId,
    actorUserId: ownerId,
    eventType: 'share_lock_reset',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return serializeShare(share);
}

export async function getPublicShareMetadata(
  rawToken: string,
  storageProvider: StorageProvider,
  ctx: { actorUserId?: string; actorEmail?: string; ipAddress?: string; userAgent?: string },
) {
  const { share, file } = await evaluateSharePolicy(rawToken, storageProvider, {
    mode: 'metadata',
    actorUserId: ctx.actorUserId,
    actorEmail: ctx.actorEmail,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  const requireAuth = Boolean(share.recipientRestrictions?.requireAuth);
  const allowedEmails = share.recipientRestrictions?.allowedEmails ?? [];
  const isRecipientAuthenticated = Boolean(ctx.actorUserId);
  const isRecipientAuthorized = !requireAuth
    ? true
    : Boolean(
        ctx.actorUserId &&
          (allowedEmails.length === 0 ||
            (ctx.actorEmail && allowedEmails.includes(ctx.actorEmail.toLowerCase()))),
      );
  const now = new Date();
  const isLocked = Boolean(share.lockedUntil && share.lockedUntil > now);

  await logAccessEvent({
    ownerId: share.ownerId,
    shareId: share._id,
    fileId: file._id,
    actorUserId: ctx.actorUserId,
    eventType: 'share_metadata_viewed',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return {
    shareId: String(share._id),
    securityLevel: share.securityLevel,
    status: share.status,
    requiresPassword: Boolean(share.passwordHash),
    requiresAuth: requireAuth,
    isRecipientAuthenticated,
    isRecipientAuthorized,
    isLocked,
    lockedUntil: isLocked ? share.lockedUntil : null,
    downloadCount: share.downloadCount,
    maxDownloads: share.maxDownloads ?? null,
    remainingDownloads:
      share.maxDownloads !== undefined
        ? Math.max(0, share.maxDownloads - share.downloadCount)
        : null,
    expiresAt: share.expiresAt ?? null,
    createdAt: share.createdAt,
    file: {
      originalFilename: file.originalFilename,
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      encryptionStatus: file.encryptionStatus,
      // Minimize metadata exposure when recipient is not yet authorized
      integrityHash: isRecipientAuthorized ? file.integrityHash : null,
    },
  };
}

export async function verifySharePassword(
  rawToken: string,
  password: string,
  storageProvider: StorageProvider,
  ctx: { actorUserId?: string; actorEmail?: string; ipAddress?: string; userAgent?: string },
) {
  const { share, file } = await evaluateSharePolicy(rawToken, storageProvider, {
    mode: 'verify',
    actorUserId: ctx.actorUserId,
    actorEmail: ctx.actorEmail,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  if (!share.passwordHash) {
    throw Errors.badRequest('This share link does not require password verification');
  }

  const valid = await verifyPassword(share.passwordHash, password);
  if (!valid) {
    const updated = await ShareModel.findOneAndUpdate(
      { _id: share._id },
      { $inc: { failedPasswordAttempts: 1 } },
      { new: true },
    );

    const attempts = updated?.failedPasswordAttempts ?? share.failedPasswordAttempts + 1;
    if (attempts >= MAX_FAILED_PASSWORD_ATTEMPTS) {
      const lockedUntil = new Date(Date.now() + SHARE_LOCK_DURATION_MINUTES * 60 * 1000);
      await ShareModel.updateOne({ _id: share._id }, { $set: { lockedUntil } });

      await logAccessEvent({
        ownerId: share.ownerId,
        shareId: share._id,
        fileId: file._id,
        actorUserId: ctx.actorUserId,
        eventType: 'share_brute_force_locked',
        result: 'denied',
        reason: 'max_password_attempts_exceeded',
        metadata: { attempts, lockedUntil: lockedUntil.toISOString() },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });

      throw new AppError(
        429,
        'SHARE_LOCKED',
        `Too many failed password attempts. Share locked for ${SHARE_LOCK_DURATION_MINUTES} minutes.`,
        { lockedUntil: lockedUntil.toISOString() },
      );
    }

    const remainingAttempts = Math.max(0, MAX_FAILED_PASSWORD_ATTEMPTS - attempts);
    await logAccessEvent({
      ownerId: share.ownerId,
      shareId: share._id,
      fileId: file._id,
      actorUserId: ctx.actorUserId,
      eventType: 'share_access_denied',
      result: 'denied',
      reason: 'invalid_share_password',
      metadata: { attempts, remainingAttempts },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    throw new AppError(
      401,
      'INVALID_SHARE_PASSWORD',
      `Incorrect share password (${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining before lockout)`,
      { remainingAttempts },
    );
  }

  if (share.failedPasswordAttempts > 0 || share.lockedUntil) {
    await ShareModel.updateOne(
      { _id: share._id },
      { $set: { failedPasswordAttempts: 0 }, $unset: { lockedUntil: '' } },
    );
  }

  await logAccessEvent({
    ownerId: share.ownerId,
    shareId: share._id,
    fileId: file._id,
    actorUserId: ctx.actorUserId,
    eventType: 'share_password_verified',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  const expiresInSeconds = 300;
  const accessToken = signShareDownloadJwt(
    {
      shareId: String(share._id),
      ...(ctx.actorUserId ? { actorUserId: ctx.actorUserId } : {}),
    },
    expiresInSeconds,
  );

  return {
    accessToken,
    expiresInSeconds,
    integrityHash: file.integrityHash,
  };
}

export async function authorizeAndStreamDownload(
  rawToken: string,
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
  ctx: {
    actorUserId?: string;
    actorEmail?: string;
    downloadAccessToken?: string;
    ipAddress?: string;
    userAgent?: string;
  },
) {
  const startedAt = performance.now();
  const { share, file } = await evaluateSharePolicy(rawToken, storageProvider, {
    mode: 'download',
    actorUserId: ctx.actorUserId,
    actorEmail: ctx.actorEmail,
    downloadAccessToken: ctx.downloadAccessToken,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  const now = new Date();
  const updateFilter: Record<string, unknown> = {
    _id: share._id,
    status: 'active',
    $and: [
      { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }] },
      { $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lte: now } }] },
    ],
  };
  if (share.maxDownloads) {
    updateFilter.downloadCount = { $lt: share.maxDownloads };
  }

  const updated = await ShareModel.findOneAndUpdate(
    updateFilter,
    { $inc: { downloadCount: 1 } },
    { new: true },
  );

  if (!updated) {
    const latest = await ShareModel.findById(share._id);
    const isLocked = Boolean(latest?.lockedUntil && latest.lockedUntil > new Date());
    const isExpired =
      !latest ||
      latest.status === 'expired' ||
      Boolean(latest.expiresAt && latest.expiresAt <= new Date());
    const isRevoked = latest?.status === 'revoked';

    const reason = isRevoked
      ? 'share_revoked'
      : isLocked
        ? 'share_brute_force_locked'
        : isExpired
          ? 'share_expired'
          : 'download_limit_reached';

    await logAccessEvent({
      ownerId: share.ownerId,
      shareId: share._id,
      fileId: file._id,
      actorUserId: ctx.actorUserId,
      eventType: 'share_access_denied',
      result: 'denied',
      reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    if (isRevoked) {
      throw Errors.forbidden('This sharing link has been revoked by its owner', 'SHARE_REVOKED');
    }
    if (isLocked) {
      throw new AppError(
        429,
        'SHARE_LOCKED',
        'This share is temporarily locked due to repeated failed password attempts',
      );
    }
    if (isExpired) {
      throw Errors.gone('This sharing link has expired', 'SHARE_EXPIRED');
    }
    throw Errors.gone(
      'The maximum download limit for this share has been reached',
      'DOWNLOAD_LIMIT_REACHED',
    );
  }

  let stream: NodeJS.ReadableStream | undefined;
  let verifiedBuffer: Buffer | undefined;

  if (file.encryptionStatus === 'aes-256-gcm') {
    if (file.fileSize <= INLINE_VERIFY_MAX_BYTES) {
      try {
        verifiedBuffer = await decryptAndVerifyBuffer(file, storageProvider, kmsProvider);
      } catch (err) {
        await ShareModel.updateOne({ _id: share._id }, { $inc: { downloadCount: -1 } }).catch(
          () => undefined,
        );
        const message = err instanceof Error ? err.message : 'Integrity verification failed';
        await logAccessEvent({
          ownerId: share.ownerId,
          shareId: share._id,
          fileId: file._id,
          actorUserId: ctx.actorUserId,
          eventType: 'integrity_failed',
          result: 'denied',
          reason: message,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
        throw new AppError(
          422,
          'INTEGRITY_VERIFICATION_FAILED',
          'File failed cryptographic integrity verification and cannot be delivered',
        );
      }
    } else {
      stream = await createDecryptedDownloadStream(file, storageProvider, kmsProvider, async (err) => {
        await logAccessEvent({
          ownerId: share.ownerId,
          shareId: share._id,
          fileId: file._id,
          actorUserId: ctx.actorUserId,
          eventType: 'integrity_failed',
          result: 'denied',
          reason: err.message,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      });
    }
  } else {
    stream = await storageProvider.getStream(file.storageKey);
  }

  await logAccessEvent({
    ownerId: share.ownerId,
    shareId: share._id,
    fileId: file._id,
    actorUserId: ctx.actorUserId,
    eventType: 'share_download_success',
    result: 'success',
    metadata: {
      securityLevel: share.securityLevel,
      encryptionStatus: file.encryptionStatus,
      downloadCount: updated.downloadCount,
      maxDownloads: updated.maxDownloads ?? null,
      setupDurationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return {
    stream,
    verifiedBuffer,
    originalFilename: file.originalFilename,
    mimeType: file.mimeType,
    fileSize: file.fileSize,
    integrityHash: file.integrityHash,
    encryptionStatus: file.encryptionStatus,
  };
}
