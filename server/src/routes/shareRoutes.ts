import { Router } from 'express';
import mongoose from 'mongoose';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { shareVerifyRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import type { KeyManagementProvider } from '../providers/kms/index.js';
import type { StorageProvider } from '../providers/storage/index.js';
import {
  authorizeAndStreamDownload,
  createShare,
  getPublicShareMetadata,
  listOwnerShares,
  resetOwnerShareLock,
  revokeOwnerShare,
  verifySharePassword,
} from '../services/shareService.js';
import { Errors } from '../utils/errors.js';

const createShareSchema = z.object({
  fileId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid fileId'),
  securityLevel: z
    .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
    .default(1),
  password: z.string().max(128).optional(),
  recipientRestrictions: z
    .object({
      requireAuth: z.boolean().optional(),
      allowedEmails: z.array(z.string().trim().email('Invalid allowed recipient email')).max(50).optional(),
    })
    .optional(),
  expiresAt: z.string().optional(),
  expiresInMinutes: z.coerce.number().int().positive().max(525600).optional(),
  maxDownloads: z.coerce.number().int().positive().max(10000).optional(),
  oneTimeDownload: z.boolean().optional(),
});

const verifySharePasswordSchema = z.object({
  password: z.string().min(1, 'Password is required').max(128),
});

function sanitizeDownloadHeaderFilename(filename: string): string {
  return filename.replace(/["\\\r\n]/g, '_');
}

export function createShareRouter(
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
) {
  const router = Router();

  // Public / semi-public recipient routes (passed through centralized Policy Engine)
  router.get('/public/:token', optionalAuth, async (req, res, next) => {
    try {
      const metadata = await getPublicShareMetadata(String(req.params.token), storageProvider, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ share: metadata });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/public/:token/verify',
    shareVerifyRateLimiter,
    optionalAuth,
    validateBody(verifySharePasswordSchema),
    async (req, res, next) => {
      try {
        const result = await verifySharePassword(
          String(req.params.token),
          req.body.password,
          storageProvider,
          {
            actorUserId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
          },
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/public/:token/download', optionalAuth, async (req, res, next) => {
    try {
      const accessTokenHeader = req.get('x-share-access-token');
      const download = await authorizeAndStreamDownload(
        String(req.params.token),
        storageProvider,
        kmsProvider,
        {
          actorUserId: req.user?.id,
          actorEmail: req.user?.email,
          downloadAccessToken: accessTokenHeader?.trim() || undefined,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        },
      );

      const safeFilename = sanitizeDownloadHeaderFilename(download.originalFilename);
      res.setHeader('Content-Type', download.mimeType || 'application/octet-stream');
      if (download.verifiedBuffer || download.encryptionStatus === 'none') {
        res.setHeader('Content-Length', String(download.fileSize));
      }
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(download.originalFilename)}`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-File-Integrity-SHA256', download.integrityHash);
      res.setHeader('Cache-Control', 'no-store');

      if (download.verifiedBuffer) {
        res.send(download.verifiedBuffer);
        return;
      }

      if (download.stream) {
        await pipeline(download.stream, res);
      }
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy();
      }
    }
  });

  // Owner-authenticated share management routes
  router.post('/', requireAuth, validateBody(createShareSchema), async (req, res, next) => {
    try {
      const result = await createShare({
        ownerId: req.user!.id,
        fileId: req.body.fileId,
        securityLevel: req.body.securityLevel,
        password: req.body.password,
        recipientRestrictions: req.body.recipientRestrictions,
        expiresAt: req.body.expiresAt,
        expiresInMinutes: req.body.expiresInMinutes,
        maxDownloads: req.body.maxDownloads,
        oneTimeDownload: req.body.oneTimeDownload,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requireAuth, async (req, res, next) => {
    try {
      const shares = await listOwnerShares(req.user!.id);
      res.json({ shares });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/revoke', requireAuth, async (req, res, next) => {
    try {
      const shareId = String(req.params.id);
      if (!mongoose.isValidObjectId(shareId)) {
        throw Errors.badRequest('Invalid share ID');
      }
      const share = await revokeOwnerShare(req.user!.id, shareId, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ share });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reset-lock', requireAuth, async (req, res, next) => {
    try {
      const shareId = String(req.params.id);
      if (!mongoose.isValidObjectId(shareId)) {
        throw Errors.badRequest('Invalid share ID');
      }
      const share = await resetOwnerShareLock(req.user!.id, shareId, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ share });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
