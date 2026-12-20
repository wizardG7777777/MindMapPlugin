import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { openEditable } from '../scripts/open-editable.ts';
import { preboundFile } from '../src/prebound-file.ts';
import { FileSession, readSnapshot } from '../src/file-session.ts';
import { recoverBinding } from '../src/binding-recovery.ts';
import { parseGraph, RELEASE, serializeGraph } from '../src/model.ts';

test('plain file navigation has no binding; invalid session metadata never becomes a network destination', () => {
  assert.equal(preboundFile('file:///graph.html#node-id'), null);
  assert.throws(() => preboundFile('file:///graph.html#mindmap-session=abc&port=1234'));
});

test('a prebound real HTML session saves twice and rejects misbound pages and stale edits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mindmap-bind-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const model = parseGraph(await readFile(new URL('../../verification/context-menu-editing/shape-fixture.html', import.meta.url), 'utf8')).graph!;
  model.resources = { scripts: [`./runtime/${RELEASE}/app.js`], css: [`./runtime/${RELEASE}/app.css`] };
  const original = serializeGraph(model);
  const target = join(root, '主题方案.html'), otherDir = join(root, 'other');
  await mkdir(otherDir);
  const other = join(otherDir, '主题方案.html');
  for (const path of [target, other]) await writeFile(path, original);
  const binding = await openEditable(target);
  t.after(binding.close);
  const { target: panelTarget, placement } = binding.panel;
  assert.equal(placement, 'right'); assert.equal(panelTarget.type, 'browser');
  assert.equal(panelTarget.url.split('#')[0], pathToFileURL(await realpath(target)).href);
  const nativeFetch = globalThis.fetch;
  // Node fetch has no browser origin. Supply the opaque origin sent by the file page.
  t.mock.method(globalThis, 'fetch', (url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers); headers.set('Origin', 'null');
    return nativeFetch(url, { ...init, headers });
  });
  const handle = preboundFile(panelTarget.url)!;
  const wrong = pathToFileURL(other); wrong.hash = new URL(panelTarget.url).hash;
  await assert.rejects(preboundFile(wrong.href)!.getFile());
  const forged = new URL(panelTarget.url);
  forged.hash = forged.hash.replace(/mindmap-session=[a-f0-9]+/, 'mindmap-session=' + '0'.repeat(64));
  await assert.rejects(preboundFile(forged.href)!.getFile());
  const stale = await readSnapshot(handle);
  for (const text of ['第一次文字', '第二次文字']) {
    const refreshes: string[] = [];
    const session = new FileSession(handle, await readSnapshot(handle), reason => refreshes.push(reason), error => { throw error; });
    model.nodes[0].edges[0].label = text;
    assert.equal(await session.save(serializeGraph(model), Promise.resolve('granted')), true);
    assert.deepEqual(refreshes, ['saved']);
    assert.equal(parseGraph(await readFile(target, 'utf8')).graph!.nodes[0].edges[0].label, text);
  }
  const fresh = await readSnapshot(handle);
  assert.equal(await handle.replaceIfCurrent(stale, original), false);
  await writeFile(target, original);
  assert.equal(await handle.replaceIfCurrent(fresh, fresh.source), false);
  assert.equal(await readFile(target, 'utf8'), original);
  assert.equal(await readFile(other, 'utf8'), original);
});

test('the HTTP launcher serves only the bound graph and declared resources and writes the original file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mindmap-http-bind-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const maps = join(root, 'maps'), runtime = join(root, 'runtime', RELEASE);
  await mkdir(maps, { recursive: true }); await mkdir(runtime, { recursive: true });
  const target = join(maps, '主题方案.html'), other = join(maps, '其他图.html');
  const scriptPath = join(runtime, 'app.js'), stylePath = join(runtime, 'app.css');
  const model = parseGraph(await readFile(new URL('../../verification/context-menu-editing/shape-fixture.html', import.meta.url), 'utf8')).graph!;
  model.resources = { scripts: [pathToFileURL(scriptPath).href], css: [pathToFileURL(stylePath).href] };
  const original = serializeGraph(model);
  await writeFile(target, original); await writeFile(other, original);
  await writeFile(scriptPath, 'runtime js'); await writeFile(stylePath, 'runtime css');
  const binding = await openEditable(target, 'http');
  t.after(binding.close);
  const url = new URL(binding.panel.target.url);
  const key = new URLSearchParams(url.hash.slice(1)).get('mindmap-session')!;
  assert.equal(url.protocol, 'http:'); assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/' + key + pathToFileURL(await realpath(target)).pathname);
  const entry = await fetch(url);
  const served = await entry.text();
  assert.equal(entry.status, 200); assert.notEqual(served, original);
  const scriptURL = new URL(url); scriptURL.pathname = '/' + key + pathToFileURL(scriptPath).pathname; scriptURL.hash = '';
  const script = await fetch(scriptURL);
  assert.equal(script.status, 200); assert.equal(await script.text(), 'runtime js');
  const deniedURL = new URL(url); deniedURL.pathname = '/' + key + pathToFileURL(other).pathname;
  assert.equal((await fetch(deniedURL)).status, 404);
  const handle = preboundFile(url.href)!;
  const { snapshot } = await recoverBinding({ handle, entry: served, reason: 'offline' });
  model.nodes[0].title = 'HTTP 写回';
  assert.equal(await handle.replaceIfCurrent(snapshot, serializeGraph(model)), true);
  assert.equal(parseGraph(await readFile(target, 'utf8')).graph!.nodes[0].title, 'HTTP 写回');
  assert.equal(await readFile(other, 'utf8'), original);
});
