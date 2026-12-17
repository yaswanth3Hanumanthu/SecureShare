import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { KeyManagementProvider, WrappedKeyMaterial } from './KeyManagementProvider.js';

/**
 * Envelope Key Management using a 256-bit Master Key (KEK) supplied via environment.
 * Wraps each file's unique Data Encryption Key (DEK) with AES-256-GCM and a fresh 96-bit IV.
 */
export class LocalMasterKeyProvider implements KeyManagementProvider {
  readonly providerType = 'local-master' as const;
  private readonly masterKey: Buffer;

  constructor(masterKeyHex: string) {
    const cleaned = masterKeyHex.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(cleaned)) {
      throw new Error('MASTER_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
    }
    this.masterKey = Buffer.from(cleaned, 'hex');
  }

  async wrapDek(dek: Buffer): Promise<WrappedKeyMaterial> {
    if (dek.length !== 32) {
      throw new Error('DEK must be 32 bytes for AES-256-GCM');
    }
    const wrapIv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, wrapIv);
    const encrypted = Buffer.concat([cipher.update(dek), cipher.final()]);
    const wrapAuthTag = cipher.getAuthTag();

    return {
      wrappedDek: encrypted.toString('base64'),
      wrapIv: wrapIv.toString('hex'),
      wrapAuthTag: wrapAuthTag.toString('hex'),
      kmsProvider: this.providerType,
    };
  }

  async unwrapDek(material: WrappedKeyMaterial): Promise<Buffer> {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.masterKey,
      Buffer.from(material.wrapIv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(material.wrapAuthTag, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(material.wrappedDek, 'base64')),
      decipher.final(),
    ]);
  }
}
