// Regression checks for the alpha.42 findings. Historical behavior is recorded in 5023a04.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseGraph, serializeGraph, FORMAT, RELEASE, finishNode } from '../../app/src/model.ts';
import { checkSource } from '../../app/src/check-source.ts';
import { createNode } from '../../app/src/node-tools.ts';
import { copyNodes, deleteNodes, restoreDeletedNodes } from '../../app/src/object-commands.ts';
import { changeEdgeKind, findEdge, reconnectEdge, undoReconnect } from '../../app/src/edge-tools.ts';
import { changeEdgeLabel } from '../../app/src/edge-label.ts';
import { graphWithAutomaticPorts } from '../../app/src/automatic-ports.ts';
import { bezierLanes } from '../../app/src/bezier-routing.ts';
import { searchGraph } from '../../app/src/graph-search.ts';
import { openEditable } from '../../app/scripts/open-editable.ts';
import { preboundFile } from '../../app/src/prebound-file.ts';
import { readSnapshot } from '../../app/src/file-session.ts';

function sample() {
  const graph = { format: FORMAT, lang: 'zh-CN', title: 'A — B', classes: ['map'], nodes: [],
    resources: { scripts: ['./runtime/' + RELEASE + '/app.js'], css: [] } };
  for (const [i, id] of ['a', 'b', 'c'].entries()) {
    createNode(graph, 'rect', { x: i * 400, y: 0 }, () => id).title = id;
  }
  graph.nodes[0].edges.push({ id: 'u', target: 'b', direction: 'undirected', kind: 'bezier', label: '相邻' });
  return graph;
}
const search = graph => searchGraph(graph, { text: '相邻', nodes: false, edges: true });
test('v2 preserves the direction and a v1 document cannot carry a v2 direction', () => {
  const html = serializeGraph(sample());
  assert.match(html, /data-direction="undirected"/);
  assert.equal(checkSource(html).valid, true);
  const parsed = parseGraph(html, false);
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(parsed.graph, sample());
  const old = html.replace('mindmap/2', 'mindmap/1');
  assert.equal(checkSource(old).valid, false);
  assert.equal(parseGraph(old).graph, null);
});

test('binder rejects a lossy PUT and accepts a canonical update without changing direction', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mindmap-direction-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.html'), html = serializeGraph(sample());
  await writeFile(file, html);
  const binding = await openEditable(file);
  t.after(binding.close);
  const nativeFetch = globalThis.fetch, statuses = [];
  // Emulate the opaque file-page origin, as in app/test/prebound-file.test.ts.
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const headers = new Headers(init.headers);
    headers.set('Origin', 'null');
    const response = await nativeFetch(url, { ...init, headers });
    if (init.method === 'PUT') statuses.push(response.status);
    return response;
  });
  const handle = preboundFile(binding.panel.target.url);
  const before = await readSnapshot(handle);
  await assert.rejects(handle.replaceIfCurrent(before, html.replace(' data-direction="undirected"', '')));
  assert.equal(await readFile(file, 'utf8'), html);
  const model = parseGraph(before.source).graph;
  changeEdgeLabel(model, 'u', '步道');
  const rewritten = serializeGraph(model);
  assert.equal(await handle.replaceIfCurrent(before, rewritten), true);
  assert.deepEqual(statuses, [422, 204]);
  assert.deepEqual(parseGraph(await readFile(file, 'utf8')).graph, model);
});

test('one edge yields one search hit. Two opposite records yield two independent hits', () => {
  const graph = sample();
  assert.deepEqual(search(graph), [{ kind: 'edge', id: 'u' }]);
  const edge = graph.nodes[0].edges[0];
  edge.direction = 'directed';
  graph.nodes[1].edges.push({ ...edge, id: 'back', target: 'a' });
  assert.deepEqual(search(graph).map(hit => hit.id), ['u', 'back']);
  changeEdgeLabel(graph, 'u', '更改');
  assert.deepEqual(search(graph).map(hit => hit.id), ['back']);
});

test('copy and delete from either end, both ends and a self-loop handle one record once', () => {
  for (const ids of [['a'], ['b'], ['a', 'b'], ['loop']]) {
    const graph = sample(), loop = ids[0] === 'loop';
    if (loop) graph.nodes[0].edges[0].target = 'a';
    const selected = new Set(loop ? ['a'] : ids), original = structuredClone(graph);
    let serial = 0;
    const copy = copyNodes(graph, selected, kind => kind + (++serial));
    assert.equal(copy.edgeIds.length, 1);
    const { source, edge } = findEdge(graph, copy.edgeIds[0]);
    const mapped = id => copy.byOriginal.get(id) ?? id;
    assert.deepEqual([source.id, edge.target, edge.direction], [mapped('a'), mapped(loop ? 'a' : 'b'), 'undirected']);
    deleteNodes(graph, new Set(copy.byOriginal.values()));
    assert.deepEqual(graph, original);
    const removed = deleteNodes(graph, selected);
    assert.equal(removed.edges.length, 1);
    assert.equal(restoreDeletedNodes(graph, removed, new Set()), true);
    assert.deepEqual(graph, original);
  }
  for (const id of ['a', 'b']) {
    const graph = sample();
    finishNode(graph, id, { title: '', card: '', notes: '' });
    assert.equal(findEdge(graph, 'u'), undefined);
  }
});

test('reconnect, undo, change line style and compute ports retain an in-memory flag', () => {
  const graph = sample(), original = structuredClone(graph);
  for (const side of ['start', 'end']) {
    const change = reconnectEdge(graph, 'u', side, 'c');
    assert.equal(findEdge(graph, 'u').edge.direction, 'undirected');
    assert.equal(undoReconnect(graph, 'u', change), true);
    assert.deepEqual(graph, original);
  }
  const boxes = new Map(graph.nodes.map(n => [n.id, { ...n, width: 160, height: 120 }]));
  for (const kind of ['bezier', 'straight', 'orthogonal']) {
    changeEdgeKind(graph, 'u', kind);
    const { edge } = findEdge(graphWithAutomaticPorts(graph, boxes, new Map()), 'u');
    assert.deepEqual([edge.direction, edge.kind, edge.start, edge.end], ['undirected', kind, [1, .5], [0, .5]]);
  }
});

test('swapping the storage owner of A — B does not change the lane of A → B', () => {
  const graph = sample(), [a, b] = graph.nodes;
  a.edges.push({ id: 'd', target: 'b', direction: 'directed', kind: 'bezier', label: '依赖' });
  assert.equal(bezierLanes(graph).get('d'), 1);
  b.edges.push({ ...a.edges.shift(), target: 'a' });
  assert.equal(bezierLanes(graph).get('d'), 1);
});
