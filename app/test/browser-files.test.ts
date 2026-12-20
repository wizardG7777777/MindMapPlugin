import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareCopy } from '../src/browser-files.ts';
import { RELEASE } from '../src/model.ts';

const runtime = 'file:///C:/package/runtime/' + RELEASE + '/app.js';
const resources = { scripts:['../runtime/1.0.0-alpha.63/app.js'], css:['../runtime/1.0.0-alpha.63/app.css'] };

test('a downloaded graph uses the local editor and the original image base', () => {
  const graph = { resources, assetBase: undefined };
  prepareCopy(graph, 'file:///C:/demo/maps/a%23b.html', runtime);
  assert.deepEqual(graph.resources, { scripts:[runtime], css:[runtime.replace('.js','.css')] });
  assert.equal(graph.assetBase, 'file:///C:/demo/maps/');
});

test('an imported snapshot does not borrow the launching page directory or run imported scripts', () => {
  const graph = { resources: { ...resources, scripts:['https://example.org/runtime/' + RELEASE + '/app.js'] } };
  prepareCopy(graph, null, runtime);
  assert.equal('assetBase' in graph, false);
  assert.deepEqual(graph.resources.scripts, [runtime]);
  const anchored = { resources, assetBase:'file:///D:/images/' };
  prepareCopy(anchored, null, runtime);
  assert.equal(anchored.assetBase, 'file:///D:/images/');
});

test('transient editor URLs and invalid runtime paths cannot be persisted in downloads', () => {
  for (const script of ['', 'blob:local', runtime+'?token=123', 'http://127.0.0.1:1234/'+'a'.repeat(64)+'/runtime/'+RELEASE+'/app.js']) {
    assert.throws(()=>prepareCopy({resources}, null, script), /编辑器资源/);
  }
});

test('native picker keeps the original release and resolves its paths before moving directories', () => {
  const graph = { resources };
  prepareCopy(graph, 'file:///C:/demo/maps/org.html');
  assert.deepEqual(graph.resources.scripts, ['file:///C:/demo/runtime/1.0.0-alpha.63/app.js']);
  assert.deepEqual(graph.resources.css, ['file:///C:/demo/runtime/1.0.0-alpha.63/app.css']);
});
