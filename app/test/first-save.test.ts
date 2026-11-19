import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareFirstSave } from '../src/first-save.ts';
import { FileSession, type FileHandle, type Writer } from '../src/file-session.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const fixture = (): Graph => ({ lang: 'zh-CN', title: '首次保存', classes: ['map', 'default'], resources: { css: ['runtime/app.css'], scripts: ['runtime/app.js'] }, nodes: [
  { id: 'a', title: 'A', card: '原正文', notes: '', shape: 'round-rect', classes: ['basic'], x: 0, y: 0,
    edges: [0, 1, 2].map(i => ({ id: `edge-${i}`, target: 'b', kind: 'bezier' as const, label: `旧说明 ${i}` })) },
  { id: 'b', title: 'B', card: '', notes: '', shape: 'circle', classes: ['basic'], x: 500, y: 0, edges: [] },
] });
const entryURL = 'file:///test/graph.html';
class MemoryFile implements FileHandle {
  name = 'graph.html'; content = serializeGraph(fixture()); modified = 1;
  permission: PermissionState = 'granted'; writes = 0; reads = 0;
  queryPermission = async () => this.permission;
  requestPermission = async () => this.permission;
  async getFile() { this.reads++; return { text: async () => this.content, size: this.content.length, lastModified: this.modified }; }
  async createWritable(): Promise<Writer> {
    let pending = this.content;
    return { write: async value => { pending = value; this.writes++; }, close: async () => { this.content = pending; this.modified++; }, abort: async () => {} };
  }
}
function setup(handle: FileHandle = new MemoryFile()) {
  let commits = 0, preparations = 0, discards = 0, active = true;
  return { handle, get commits() { return commits; }, get preparations() { return preparations; }, get discards() { return discards; },
    deactivate: () => { active = false; },
    options: { loadedSource: serializeGraph(fixture()), entryURL, pick: async () => [handle], active: () => active,
      prepare: async () => { preparations++; return { commit: () => { commits++; }, discard: async () => { discards++; } }; } },
  };
}

test('first save writes all three in-memory edge edits to a real file without loading old contents over them', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mindmap-first-save-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'graph.html'), original = fixture(), edited = structuredClone(original);
  edited.nodes[0].edges.forEach((edge, i) => { edge.label = `用户修改 ${i} 😀`; });
  const source = serializeGraph(original); await writeFile(path, source);
  const handle: FileHandle = {
    name: 'graph.html', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => { const info = await stat(path); return { text: () => readFile(path, 'utf8'), size: info.size, lastModified: info.mtimeMs }; },
    createWritable: async () => { let pending = ''; return { write: async value => { pending = value; }, close: async () => { await writeFile(path, pending); }, abort: async () => {} }; },
  };
  const f = setup(handle), prepared = await prepareFirstSave(f.options);
  assert.ok(prepared); assert.equal(await readFile(path, 'utf8'), source); assert.equal(f.commits, 0);
  prepared.commit(); assert.equal(f.commits, 1);
  const reasons: string[] = [], errors: unknown[] = [];
  const session = new FileSession(prepared.handle, prepared.snapshot, reason => reasons.push(reason), error => errors.push(error));
  assert.equal(await session.save(serializeGraph(edited), Promise.resolve('granted')), true);
  const saved = parseGraph(await readFile(path, 'utf8'), false);
  assert.deepEqual(saved.diagnostics, []); assert.deepEqual(saved.graph, edited);
  assert.deepEqual(reasons, ['saved']); assert.deepEqual(errors, []);
});

test('browser-normalized HTML can match its original file without comparing the edited graph', async () => {
  const f = setup(); f.options.loadedSource = f.options.loadedSource.replaceAll('"', "'");
  assert.ok(await prepareFirstSave(f.options)); assert.equal(f.preparations, 1);
});

test('wrong filenames, changed disk contents, resource versions and invalid sources cannot be bound or overwritten', async () => {
  for (const kind of ['name', 'text', 'resource', 'invalid']) {
    const handle = new MemoryFile(), f = setup(handle);
    if (kind === 'name') handle.name = 'another.html';
    if (kind === 'text') handle.content = handle.content.replace('旧说明 0', 'Agent 新修改');
    if (kind === 'resource') handle.content = handle.content.replace('runtime/app.js', 'runtime/other/app.js');
    if (kind === 'invalid') handle.content = '<html>not a graph</html>';
    const before = handle.content;
    await assert.rejects(prepareFirstSave(f.options), /请选择|不一致|无法核对/);
    assert.equal(handle.content, before); assert.equal(handle.writes, 0); assert.equal(f.preparations, 0); assert.equal(f.commits, 0);
  }
});

test('denied permission and picker cancellation do not bind a file or write data', async () => {
  const handle = new MemoryFile(), f = setup(handle); handle.permission = 'denied';
  await assert.rejects(prepareFirstSave(f.options), /当前修改仍保留/);
  assert.equal(handle.reads, 0); assert.equal(handle.writes, 0); assert.equal(f.preparations, 0);
  f.options.pick = async () => { throw new DOMException('cancelled', 'AbortError'); };
  await assert.rejects(prepareFirstSave(f.options), { name: 'AbortError' });
  assert.equal(handle.writes, 0); assert.equal(f.preparations, 0);
});

test('an abandoned picker or preparation cannot bind a capability into a replacement editor', async () => {
  const f = setup(); f.options.pick = async () => { f.deactivate(); return [f.handle]; };
  assert.equal(await prepareFirstSave(f.options), null); assert.equal(f.preparations, 0);
  const g = setup(), originalPrepare = g.options.prepare;
  g.options.prepare = async () => { const result = await originalPrepare(); g.deactivate(); return result; };
  assert.equal(await prepareFirstSave(g.options), null); assert.equal(g.commits, 0); assert.equal(g.discards, 1);
});

test('capability storage failure happens before any file write and leaves source contents intact', async () => {
  const handle = new MemoryFile(), f = setup(handle), before = handle.content;
  f.options.prepare = async () => { throw new Error('storage unavailable'); };
  await assert.rejects(prepareFirstSave(f.options), /storage unavailable/);
  assert.equal(handle.content, before); assert.equal(handle.writes, 0);
});

test('read failures preserve the draft and do not direct the user through destructive Open', async () => {
  const handle = new MemoryFile(), f = setup(handle);
  handle.getFile = async () => { throw new DOMException('blocked', 'NotAllowedError'); };
  await assert.rejects(prepareFirstSave(f.options), error => {
    assert.match((error as Error).message, /当前修改仍保留/);
    assert.doesNotMatch((error as Error).message, /打开其他图/); return true;
  });
  assert.equal(handle.writes, 0); assert.equal(f.preparations, 0);
});

test('disk changes after first-save preparation still prevent a stale overwrite', async () => {
  const handle = new MemoryFile(), f = setup(handle), prepared = await prepareFirstSave(f.options); assert.ok(prepared);
  prepared.commit(); const refreshes: string[] = [];
  const session = new FileSession(handle, prepared.snapshot, reason => refreshes.push(reason), () => {});
  handle.content = handle.content.replace('旧说明 0', '外部更新'); handle.modified++;
  assert.equal(await session.save(f.options.loadedSource, Promise.resolve('granted')), false);
  assert.equal(handle.writes, 0); assert.match(handle.content, /外部更新/);
  assert.deepEqual(refreshes, ['disk-change-before-save']);
});
