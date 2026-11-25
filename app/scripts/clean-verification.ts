import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const retentionMs = 30 * 24 * 60 * 60 * 1000;

// Inspect individual files: saving an existing HTML need not change its parent's mtime.
async function isExpired(directory: string, cutoff: number): Promise<boolean> {
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.mtimeMs >= cutoff) return false;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === '.keep' || entry.isSymbolicLink()) return false;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!await isExpired(path, cutoff)) return false;
    } else {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.mtimeMs >= cutoff) return false;
      if (/\.html?$/i.test(entry.name) && stat.atimeMs >= cutoff) return false;
    }
  }
  return true;
}

export async function cleanVerification(results: string, apply: boolean, now = Date.now()) {
  const temporary = join(results, 'tmp');
  for (const directory of [results, temporary]) {
    const stat = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat) return [];
    if (!stat.isDirectory()) throw new Error(`Expected a local directory: ${directory}`);
  }
  const expired: string[] = [];
  for (const entry of await readdir(temporary, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^html-manual-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
    const directory = join(temporary, entry.name);
    try {
      if (!await isExpired(directory, now - retentionMs)) continue;
      if (apply) await rm(directory, { recursive: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    expired.push(directory);
  }
  return expired;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === '--apply')) {
    throw new Error('Usage: npm run clean:verification [-- --apply]');
  }
  const results = fileURLToPath(new URL('../../test-results/', import.meta.url));
  const apply = args.length === 1;
  const expired = await cleanVerification(results, apply);
  console.log(`${apply ? '已清理' : '可清理'} ${expired.length} 个过期测试目录。`);
  for (const path of expired) console.log(path);
}
