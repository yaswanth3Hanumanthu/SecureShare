import { FileModel, type IFile } from '../models/File.js';
import { type IShare, ShareModel } from '../models/Share.js';
import type { StorageProvider } from '../providers/storage/index.js';
import { logAccessEvent } from '../services/auditLogService.js';
import { sha256Hex, verifyShareDownloadJwt } from '../utils/crypto.js';
import { AppError, Errors } from '../utils/errors.js';

export interface PolicyEvaluationContext {
  mode: 'metadata' | 'verify' | 'download';
  actorUserId?: string;
  actorEmail?: string;
  downloadAccessToken?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface PolicyEvaluationResult {
  share: IShare;
  file: IFile;
}

/**
 * Centralized Sharing Policy Engine.
 * Every share metadata, verification, and download request passes through this gate.
 */
export async function evaluateSharePolicy(
  rawToken: string,
  storageProvider: StorageProvider,
  ctx: PolicyEvaluationContext,
): Promise<PolicyEvaluationResult> {
  if (!rawToken || rawToken.length < 16) {
    throw Errors.notFound('Sharing link is invalid or does not exist', 'SHARE_NOT_FOUND');
  }

  const tokenHash = sha256Hex(rawToken);
  const share = await ShareModel.findOne({ shareTokenHash: tokenHash }).select('+passwordHash');

  if (!share) {
    throw Errors.notFound('Sharing link is invalid or does not exist', 'SHARE_NOT_FOUND');
  }

  const deny = async (reason: string, error: Error): Promise<never> => {
    await logAccessEvent({
      ownerId: share.ownerId,
      shareId: share._id,
      fileId: share.fileId,
      actorUserId: ctx.actorUserId,
      eventType: 'share_access_denied',
      result: 'denied',
      reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
    throw error;
  };

  if (share.status === 'revoked') {
    await deny(
      'share_revoked',
      Errors.forbidden('This sharing link has been revoked by its owner', 'SHARE_REVOKED'),
    );
  }

  const now = new Date();
  if (share.status === 'expired' || (share.expiresAt && share.expiresAt <= now)) {
    if (share.status === 'active') {
      await ShareModel.updateOne(
        { _id: share._id, status: 'active' },
        { $set: { status: 'expired' } },
      );
      share.status = 'expired';
    }
    await deny('share_expired', Errors.gone('This sharing link has expired', 'SHARE_EXPIRED'));
  }

  if (share.maxDownloads && share.downloadCount >= share.maxDownloads) {
    await deny(
      'download_limit_reached',
      Errors.gone(
        'The maximum download limit for this share has been reached',
        'DOWNLOAD_LIMIT_REACHED',
      ),
    );
  }

  // Enforce per-share brute-force lock on verify and download operations
  if (
    (ctx.mode === 'verify' || ctx.mode === 'download') &&
    share.lockedUntil &&
    share.lockedUntil > now
  ) {
    await deny(
      'share_brute_force_locked',
      new AppError(
        429,
        'SHARE_LOCKED',
        'This share is temporarily locked due to repeated failed password attempts',
      ),
    );
  }

  // Enforce recipient authentication for verify and download modes
  if (ctx.mode === 'verify' || ctx.mode === 'download') {
    if (share.recipientRestrictions?.requireAuth && !ctx.actorUserId) {
      await deny(
        'recipient_auth_required',
        new AppError(
          401,
          'RECIPIENT_AUTH_REQUIRED',
          'Recipient authentication is required to access this file',
        ),
      );
    }

    if (
      share.recipientRestrictions?.requireAuth &&
      share.recipientRestrictions.allowedEmails.length > 0 &&
      (!ctx.actorEmail ||
        !share.recipientRestrictions.allowedEmails.includes(ctx.actorEmail.toLowerCase()))
    ) {
      await deny(
        'recipient_not_authorized',
        Errors.forbidden('Your account is not authorized to access this share', 'RECIPIENT_FORBIDDEN'),
      );
    }
  }

  // Enforce share password verification token on download
  if (ctx.mode === 'download' && share.passwordHash) {
    if (!ctx.downloadAccessToken) {
      await deny(
        'share_password_required',
        new AppError(
          401,
          'SHARE_PASSWORD_REQUIRED',
          'Password verification is required before downloading this file',
        ),
      );
    }

    try {
      const decoded = verifyShareDownloadJwt(ctx.downloadAccessToken!);
      const shareMatches = decoded.shareId === String(share._id);
      const actorMatches =
        !share.recipientRestrictions?.requireAuth || decoded.actorUserId === ctx.actorUserId;
      if (!shareMatches || !actorMatches) {
        await deny(
          'invalid_share_access_token',
          new AppError(
            401,
            'INVALID_SHARE_ACCESS_TOKEN',
            'Unlock token does not match this share or recipient session',
          ),
        );
      }
    } catch {
      await deny(
        'invalid_share_access_token',
        new AppError(
          401,
          'INVALID_SHARE_ACCESS_TOKEN',
          'Your unlock session has expired; please re-enter the share password',
        ),
      );
    }
  }

  const file = await FileModel.findById(share.fileId).select('+storageKey');
  if (!file) {
    await deny(
      'file_missing',
      Errors.gone('The shared file has been deleted by its owner', 'FILE_UNAVAILABLE'),
    );
  }

  const existsInStorage = await storageProvider.exists(file!.storageKey);
  if (!existsInStorage) {
    await deny(
      'storage_object_missing',
      Errors.gone('The file content is no longer available in storage', 'FILE_UNAVAILABLE'),
    );
  }

  if ((share.securityLevel === 3 || share.securityLevel === 5) && file!.encryptionStatus !== 'aes-256-gcm') {
    await deny(
      'encryption_policy_mismatch',
      Errors.forbidden(
        `File does not satisfy Level ${share.securityLevel} encryption policy`,
        'ENCRYPTION_REQUIRED',
      ),
    );
  }

  if (
    share.securityLevel === 5 &&
    (!share.passwordHash ||
      !share.recipientRestrictions?.requireAuth ||
      !share.expiresAt ||
      !share.maxDownloads)
  ) {
    await deny(
      'level5_policy_invariant_failed',
      Errors.forbidden('Share record does not satisfy Level 5 security invariants', 'POLICY_INVARIANT_FAILED'),
    );
  }

  return { share, file: file! };
}
