import Busboy from 'busboy';
import { Router } from 'express';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import type { KeyManagementProvider } from '../providers/kms/index.js';
import type { StorageProvider } from '../providers/storage/index.js';
import {
  deleteOwnerFile,
  encryptExistingFile,
  getFileSecurityDetails,
  listOwnerFiles,
  uploadFileStream,
  verifyOwnerFileIntegrity,
} from '../services/fileService.js';
import { AppError, Errors } from '../utils/errors.js';

export function createFileRouter(
  storageProvider: StorageProvider,
  kmsProvider: KeyManagementProvider,
) {
  const router = Router();

  router.use(requireAuth);

  router.post('/upload', (req, res, next) => {
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.includes('multipart/form-data')) {
      next(Errors.badRequest('Upload must use multipart/form-data'));
      return;
    }

    const encrypt = req.query.encrypt === 'true' || req.query.encrypt === '1';
    const maxBytes = env.MAX_FILE_SIZE_MB * 1024 * 1024;
    const busboy = Busboy({
      headers: req.headers,
      limits: {
        files: 1,
        fileSize: maxBytes,
      },
    });

    let fileReceived = false;
    let limitExceeded = false;
    let uploadPromise: Promise<Record<string, unknown>> | null = null;
    let settled = false;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      req.unpipe(busboy);
      next(err);
    };

    busboy.on('file', (fieldname, fileStream, info) => {
      if (fieldname !== 'file' || fileReceived) {
        fileStream.resume();
        return;
      }

      fileReceived = true;

      fileStream.on('limit', () => {
        limitExceeded = true;
        fileStream.resume();
      });

      uploadPromise = uploadFileStream({
        ownerId: req.user!.id,
        originalFilename: info.filename ?? 'uploaded-file',
        mimeType: info.mimeType || 'application/octet-stream',
        stream: fileStream,
        storageProvider,
        kmsProvider,
        encrypt,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
    });

    busboy.on('filesLimit', () => {
      fail(Errors.badRequest('Only one file can be uploaded per request'));
    });

    busboy.on('error', (err) => {
      fail(err);
    });

    busboy.on('finish', async () => {
      if (settled) return;

      if (!fileReceived || !uploadPromise) {
        fail(Errors.badRequest('No file field named "file" was provided'));
        return;
      }

      try {
        const file = await uploadPromise;
        if (limitExceeded) {
          if (file && typeof file === 'object' && 'id' in file) {
            await deleteOwnerFile(req.user!.id, String(file.id), storageProvider, {
              ipAddress: req.ip,
              userAgent: req.get('user-agent'),
            }).catch(() => undefined);
          }
          fail(
            new AppError(
              413,
              'FILE_TOO_LARGE',
              `File exceeds the maximum allowed size of ${env.MAX_FILE_SIZE_MB} MB`,
            ),
          );
          return;
        }
        settled = true;
        res.status(201).json({ file });
      } catch (err) {
        fail(err);
      }
    });

    req.pipe(busboy);
  });

  router.get('/', async (req, res, next) => {
    try {
      const files = await listOwnerFiles(req.user!.id);
      res.json({ files });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/security', async (req, res, next) => {
    try {
      const fileId = String(req.params.id);
      if (!mongoose.isValidObjectId(fileId)) {
        throw Errors.badRequest('Invalid file ID');
      }
      const details = await getFileSecurityDetails(req.user!.id, fileId);
      res.json(details);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/verify', async (req, res, next) => {
    try {
      const fileId = String(req.params.id);
      if (!mongoose.isValidObjectId(fileId)) {
        throw Errors.badRequest('Invalid file ID');
      }
      const integrity = await verifyOwnerFileIntegrity(
        req.user!.id,
        fileId,
        storageProvider,
        kmsProvider,
        {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        },
      );
      res.json({ integrity });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/encrypt', async (req, res, next) => {
    try {
      const fileId = String(req.params.id);
      if (!mongoose.isValidObjectId(fileId)) {
        throw Errors.badRequest('Invalid file ID');
      }
      const file = await encryptExistingFile(
        req.user!.id,
        fileId,
        storageProvider,
        kmsProvider,
        {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        },
      );
      res.json({ file });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const fileId = String(req.params.id);
      if (!mongoose.isValidObjectId(fileId)) {
        throw Errors.badRequest('Invalid file ID');
      }
      await deleteOwnerFile(req.user!.id, fileId, storageProvider, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.json({ message: 'File deleted successfully' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
