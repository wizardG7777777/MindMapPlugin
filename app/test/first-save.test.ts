import test from 'node:test';
import assert from 'node:assert/strict';
import { saveTemporaryGraph } from '../src/first-save.ts';
import { FileSession, readSnapshot, type FileHandle } from '../src/file-session.ts';

function setup(content = '', name = '保存的图.html') {
  let bytes = content, revision = 1, current = true, prepares = 0, commits = 0, discards = 0;
  let adopted: FileHandle | null = null;
  const handle: FileHandle = {
    name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => ({ size: bytes.length, lastModified: revision, text: async () => bytes }),
    createWritable: async () => {
      let pending = '';
      return { write: async source => { pending = source; }, close: async () => { bytes = pending; revision++; }, abort: async () => {} };
    },
  };
  const options = {
    pick: async () => handle, source: () => 'edited graph', active: () => current,
    prepare: async (_: FileHandle) => { prepares++; return { commit() { commits++; }, async discard() { discards++; } }; },
    saved: (target: FileHandle) => { adopted = target; },
  };
  return { options, handle, stale() { current = false; }, external() { bytes = 'external change'; revision++; },
    get state() { return { bytes, adopted, prepares, commits, discards }; } };
}

for (const before of ['', 'a different file']) {
  test('temporary graph adopts the chosen destination only after saving: ' + (before || 'new file'), async () => {
    const f = setup(before);
    await saveTemporaryGraph(f.options);
    assert.equal(f.state.bytes, 'edited graph'); assert.equal(f.state.commits, 1);
    assert.equal(f.state.adopted, f.handle);
    const next = new FileSession(f.handle, await readSnapshot(f.handle), () => {}, error => { throw error; });
    assert.ok(await next.save('second edit', Promise.resolve('granted')));
    assert.equal(f.state.bytes, 'second edit');
  });
}
test('cancel, invalid destination, lost permission and write errors leave the draft unbound', async () => {
  for (const problem of ['cancel', 'extension', 'denied', 'write', 'storage']) {
    const f = setup('old file', problem === 'extension' ? 'not-html.txt' : 'different.html');
    if (problem === 'cancel') f.options.pick = async () => { throw new DOMException('cancel', 'AbortError'); };
    if (problem === 'denied') f.handle.getFile = async () => { throw new DOMException('denied', 'NotAllowedError'); };
    if (problem === 'write') f.handle.createWritable = async () => { throw Error('write failed'); };
    if (problem === 'storage') f.options.prepare = async () => { throw Error('storage failed'); };
    await assert.rejects(saveTemporaryGraph(f.options));
    assert.equal(f.state.bytes, 'old file'); assert.equal(f.state.commits, 0); assert.equal(f.state.adopted, null);
  }
});
test('conflict after picking a destination never adopts or overwrites it', async () => {
  const f = setup('old');
  f.options.source = () => { f.external(); return 'draft'; };
  await assert.rejects(saveTemporaryGraph(f.options), /发生了变化/);
  assert.equal(f.state.bytes, 'external change'); assert.equal(f.state.adopted, null); assert.equal(f.state.commits, 0);
});
test('abandoned picker or preparation cannot switch the active document', async () => {
  for (const stage of ['pick', 'prepare']) {
    const f = setup('before');
    if (stage === 'pick') f.options.pick = async () => { f.stale(); return f.handle; };
    else { const prepare = f.options.prepare; f.options.prepare = async handle => { f.stale(); return prepare(handle); }; }
    await saveTemporaryGraph(f.options);
    assert.equal(f.state.bytes, 'before'); assert.equal(f.state.adopted, null); assert.equal(f.state.commits, 0);
    assert.equal(f.state.discards, stage === 'prepare' ? 1 : 0);
  }
});
