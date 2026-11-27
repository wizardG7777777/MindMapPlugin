import test from 'node:test';
import assert from 'node:assert/strict';
import { searchGraph, nextResult, emptyQuery } from '../src/graph-search.ts';
import type { Graph, GraphNode } from '../src/model.ts';

const node: GraphNode = { id: 'a', classes: [], shape: 'rect', x: 10, y: 20, title: 'RAIN', card: 'rain',
  notes: '', edges: [{ id: 'ab', target: 'b', kind: 'straight', label: 'rain' }] };
const graph: Graph = { lang: 'zh', title: '', classes: [], resources: { css: [], scripts: [] },
  nodes: [node, { ...node, id: 'b', title: 'B', card: '', notes: '![rain](test.png)', edges: [] }] };
test('finds source fields once per object, including hidden notes, in document order', () => {
  const query = { ...emptyQuery, text: 'Rain' };
  const ids = (nodes: boolean, edges: boolean) => searchGraph(graph, { ...query, nodes, edges }).map(r => r.id);
  assert.deepEqual(ids(false, false), ['a', 'ab', 'b']);
  assert.deepEqual(ids(true, true), ids(false, false));
  assert.deepEqual(ids(false, true), ['ab']);
  assert.deepEqual(ids(true, false), ['a', 'b']);
  assert.deepEqual(searchGraph(graph, emptyQuery), []);
  assert.deepEqual(searchGraph(graph, { ...query, text: '^RAIN' }), []);
  const hits = searchGraph(graph, query);
  assert.equal(nextResult(hits, null, -1)?.id, 'b');
  assert.equal(nextResult(hits, null, 1)?.id, 'a');
  assert.equal(nextResult(hits, 'b', 1)?.id, 'a');
  assert.equal(nextResult(hits, 'a', -1)?.id, 'b');
  assert.equal(nextResult([], null, 1), undefined);
});
