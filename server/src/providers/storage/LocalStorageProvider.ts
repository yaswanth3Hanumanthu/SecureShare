import { createHash } from 'node:crypto';
import { mkdir, open, unlink, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export class LocalStorageProvider {
  readonly providerType = 'local';
  constructor(private root: string) {}
  private path(key: string) {
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(key)) throw new Error('Invalid storage key');
    return join(this.root, key);
  }
  async putStream(key: string, stream: Readable, _mime?: string) {
    const path = this.path(key);
    await mkdir(this.root, {recursive:true, mode:0o700});
    const file = await open(path, 'wx', 0o600);
    const hash = createHash('sha256');
    let size = 0;
    try {
      await pipeline(stream, new Transform({transform(chunk, _, done) {
        size += chunk.length;
        hash.update(chunk);
        done(null, chunk);
      }}), file.createWriteStream());
      return {size, sha256:hash.digest('hex')};
    } catch (error) {
      await unlink(path).catch(() => {});
      throw error;
    }
  }
  async getStream(key: string) {
    return (await open(this.path(key), constants.O_RDONLY | constants.O_NOFOLLOW)).createReadStream();
  }
  async delete(key: string) { await unlink(this.path(key)); }
  async exists(key: string) {
    try { return (await stat(this.path(key))).isFile(); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
}
