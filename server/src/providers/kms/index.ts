import type { AppEnv } from '../../config/env.js';
import type { KeyManagementProvider } from './KeyManagementProvider.js';
import { LocalMasterKeyProvider } from './LocalMasterKeyProvider.js';

export type { KeyManagementProvider, WrappedKeyMaterial } from './KeyManagementProvider.js';

export function createKeyManagementProvider(config: AppEnv): KeyManagementProvider {
  switch (config.KMS_PROVIDER) {
    case 'local-master':
    default:
      return new LocalMasterKeyProvider(config.MASTER_ENCRYPTION_KEY);
  }
}
