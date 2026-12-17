import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const DEFAULT_JWT_SECRET = 'dev-secureshare-jwt-secret-change-in-prod-32chars';
const DEFAULT_SHARE_SECRET = 'dev-secureshare-download-secret-change-in-prod-32chars';
const DEFAULT_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/secureshare'),
  JWT_SECRET: z.string().min(16).default(DEFAULT_JWT_SECRET),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SHARE_TOKEN_JWT_SECRET: z.string().min(16).default(DEFAULT_SHARE_SECRET),
  KMS_PROVIDER: z.enum(['local-master', 'aws-kms', 'gcp-kms']).default('local-master'),
  MASTER_ENCRYPTION_KEY: z.string().default(DEFAULT_MASTER_KEY),
  MAX_FILE_SIZE_MB: z.coerce.number().int().positive().default(500),
  STORAGE_PROVIDER: z.enum(['local', 's3', 'gcs']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('./storage'),
  AWS_REGION: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  GCP_PROJECT_ID: z.string().optional(),
  GCP_GCS_BUCKET: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  const parsed = envSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    if (
      data.JWT_SECRET === DEFAULT_JWT_SECRET ||
      data.SHARE_TOKEN_JWT_SECRET === DEFAULT_SHARE_SECRET ||
      data.MASTER_ENCRYPTION_KEY === DEFAULT_MASTER_KEY
    ) {
      throw new Error(
        'Production deployment cannot use default development JWT or encryption secrets',
      );
    }
  }

  return data;
}

export const env = loadEnv();
