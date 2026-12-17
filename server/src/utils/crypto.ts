import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface AuthJwtPayload {
  sub: string;
  email: string;
  name: string;
  type: 'access';
}

export interface ShareDownloadJwtPayload {
  shareId: string;
  actorUserId?: string;
  type: 'share_download';
}

export async function hashPassword(plainText: string): Promise<string> {
  return argon2.hash(plainText, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plainText: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainText);
  } catch {
    return false;
  }
}

export function generateRandomToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function signAuthJwt(payload: Omit<AuthJwtPayload, 'type'>): string {
  const fullPayload: AuthJwtPayload = { ...payload, type: 'access' };
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(fullPayload, env.JWT_SECRET, options);
}

export function verifyAuthJwt(token: string): AuthJwtPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as AuthJwtPayload;
  if (!decoded || decoded.type !== 'access' || !decoded.sub) {
    throw new Error('Invalid token payload');
  }
  return decoded;
}

export function signShareDownloadJwt(
  payload: Omit<ShareDownloadJwtPayload, 'type'>,
  expiresInSeconds = 300,
): string {
  const fullPayload: ShareDownloadJwtPayload = { ...payload, type: 'share_download' };
  return jwt.sign(fullPayload, env.SHARE_TOKEN_JWT_SECRET, {
    expiresIn: expiresInSeconds,
  });
}

export function verifyShareDownloadJwt(token: string): ShareDownloadJwtPayload {
  const decoded = jwt.verify(token, env.SHARE_TOKEN_JWT_SECRET) as ShareDownloadJwtPayload;
  if (!decoded || decoded.type !== 'share_download' || !decoded.shareId) {
    throw new Error('Invalid share download token');
  }
  return decoded;
}
