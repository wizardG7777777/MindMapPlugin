import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cleanVerification } from '../scripts/clean-verification.ts';

test('only expired generated runs are removed, with preview and retention for edited or read maps', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mindmap-clean-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const old = new Date(Date.now() - 31 * 86400_000);
  async function run(name: string, option = '') {
    const directory = join(root, 'tmp', name);
    const maps = join(directory, 'maps');
    const graph = join(maps, 'graph.html');
    await mkdir(maps, { recursive: true });
    await writeFile(graph, 'test');
    await utimes(graph, option === 'read' ? new Date() : old, option === 'edited' ? new Date() : old);
    if (option === 'keep') await writeFile(join(directory, '.keep'), '');
    if (option === 'link') await symlink(join(root, 'retained'), join(directory, 'linked'));
    await utimes(maps, old, old);
    await utimes(directory, old, old);
    return directory;
  }
  await mkdir(join(root, 'retained'));
  const expired = await run('html-manual-old123');
  const saved = await run('html-manual-new123', 'edited');
  const read = await run('html-manual-red123', 'read');
  const pinned = await run('html-manual-pin123', 'keep');
  const linked = await run('html-manual-lnk123', 'link');
  const unknown = await run('another-test');
  assert.deepEqual(await cleanVerification(root, false), [expired]);
  assert.ok((await lstat(expired)).isDirectory());
  assert.deepEqual(await cleanVerification(root, true), [expired]);
  assert.deepEqual(await cleanVerification(root, true), []);
  await assert.rejects(lstat(expired), { code: 'ENOENT' });
  for (const path of [saved, read, pinned, linked, unknown, join(root, 'retained')]) {
    assert.ok((await lstat(path)).isDirectory());
  }
});

test('missing temp root is harmless and a symlinked root is refused', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mindmap-clean-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.deepEqual(await cleanVerification(root, true), []);
  await symlink(tmpdir(), join(root, 'tmp'), 'dir');
  await assert.rejects(cleanVerification(root, true), /Expected a local directory/);
});
