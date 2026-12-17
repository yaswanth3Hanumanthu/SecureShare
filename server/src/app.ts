import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createKeyManagementProvider, type KeyManagementProvider } from './providers/kms/index.js';
import { createStorageProvider, type StorageProvider } from './providers/storage/index.js';
import { authRouter } from './routes/authRoutes.js';
import { dashboardRouter } from './routes/dashboardRoutes.js';
import { createFileRouter } from './routes/fileRoutes.js';
import { healthRouter } from './routes/healthRoutes.js';
import { createShareRouter } from './routes/shareRoutes.js';

export interface CreateAppOptions {
  storageProvider?: StorageProvider;
  kmsProvider?: KeyManagementProvider;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const storageProvider = options.storageProvider ?? createStorageProvider(env);
  const kmsProvider = options.kmsProvider ?? createKeyManagementProvider(env);

  app.set('trust proxy', 1);
  app.use(
    helmet({
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: false,
      exposedHeaders: ['Content-Disposition', 'X-File-Integrity-SHA256'],
    }),
  );

  if (env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
  }

  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/files', createFileRouter(storageProvider, kmsProvider));
  app.use('/api/shares', createShareRouter(storageProvider, kmsProvider));

  if (process.env.DEMO_CLIENT_DIR) {
    const root = process.env.DEMO_CLIENT_DIR;
    app.use(express.static(root));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => res.sendFile('index.html', { root }));
  }
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
