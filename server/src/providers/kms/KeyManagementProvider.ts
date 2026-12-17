import type { KmsProviderType } from '../../models/EncryptionKey.js';

export interface WrappedKeyMaterial {
  wrappedDek: string;
  wrapIv: string;
  wrapAuthTag: string;
  kmsProvider: KmsProviderType;
}

export interface KeyManagementProvider {
  readonly providerType: KmsProviderType;
  wrapDek(dek: Buffer): Promise<WrappedKeyMaterial>;
  unwrapDek(material: WrappedKeyMaterial): Promise<Buffer>;
}
