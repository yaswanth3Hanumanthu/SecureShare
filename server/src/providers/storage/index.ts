import { LocalStorageProvider } from './LocalStorageProvider.js';
export type StorageProvider = LocalStorageProvider;
export function createStorageProvider(config: {STORAGE_PROVIDER:string, LOCAL_STORAGE_DIR:string}) {
  if (config.STORAGE_PROVIDER !== 'local') throw new Error('Only local storage is installed');
  return new LocalStorageProvider(config.LOCAL_STORAGE_DIR);
}
