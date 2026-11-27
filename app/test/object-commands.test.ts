import test from 'node:test';
import assert from 'node:assert/strict';
import { copyNodes, deleteNodes, restoreDeletedNodes, deleteObject, restoreDeletedObject, copyContent, copyNode, undoCopy, changeNodeShape } from '../src/object-commands.ts';
import { finishNode, parseGraph, serializeGraph, type Graph } from '../src/model.ts';
const fixture = (): Graph => ({ title: 'Object commands', lang: 'zh-CN', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', title: 'A', card: '**source**', notes: 'hidden', x: -120, y: 4, shape: 'diamond', classes: ['basic'], edges: [
    { id: 'self', target: 'a', label: 'loop', kind: 'bezier', start: [.5, 0], end: [1, .5] },
    { id: 'ab1', target: 'b', label: 'one', kind: 'straight' }, { id: 'ab2', target: 'b', label: 'two', kind: 'orthogonal' },
  ] },
  { id: 'b', title: 'B', card: '', notes: '', x: 600, y: 4, shape: 'circle', classes: ['basic'], edges: [
    { id: 'bc', target: 'c', label: 'unrelated first', kind: 'straight' }, { id: 'ba', target: 'a', label: 'incoming', kind: 'bezier' },
    { id: 'bb', target: 'b', label: 'unrelated last', kind: 'orthogonal' },
  ] },
  { id: 'c', title: 'C', card: 'third', notes: '', x: 1200, y: 4, shape: 'rect', classes: ['basic'], edges: [] },
] });
const edgeIds = (g: Graph) => g.nodes.flatMap(n => n.edges.map(e => e.id));

test('node deletion removes exactly its incident edges; one inverse restores order, content, ports and parallel edges', () => {
  const g = fixture(), before = structuredClone(g);
  const deleted = deleteObject(g, { kind: 'node', id: 'a' })!;
  assert.deepEqual(g.nodes.map(n => n.id), ['b', 'c']);
  assert.deepEqual(edgeIds(g), ['bc', 'bb']);
  assert.deepEqual(g.nodes[1], before.nodes[2]);
  assert.equal(restoreDeletedObject(g, deleted, new Set()), true);
  assert.deepEqual(g, before);
  assert.deepEqual(parseGraph(serializeGraph(g)).graph, g);
});

test('edge deletion never removes endpoints or its parallel sibling and is independently reversible', () => {
  const g = fixture(), before = structuredClone(g);
  const deleted = deleteObject(g, { kind: 'edge', id: 'ab1' })!;
  assert.equal(g.nodes.length, 3); assert.ok(edgeIds(g).includes('ab2'));
  assert.equal(restoreDeletedObject(g, deleted, new Set()), true);
  assert.deepEqual(g, before);
});

test('delete undo keeps unrelated live text edits instead of overwriting a graph snapshot', () => {
  const g = fixture(), deleted = deleteObject(g, { kind: 'node', id: 'a' })!;
  g.nodes.find(n => n.id === 'c')!.card = 'new unsaved input';
  assert.equal(restoreDeletedObject(g, deleted, new Set()), true);
  assert.equal(g.nodes.find(n => n.id === 'c')!.card, 'new unsaved input');
  assert.equal(deleteObject(g, { kind: 'node', id: 'missing' }), null);
});

test('missing or automatically deleted endpoints make deletion undo atomic and non-resurrecting', () => {
  const g = fixture(), deleted = deleteObject(g, { kind: 'node', id: 'a' })!;
  assert.equal(finishNode(g, 'b', { title: '', card: '', notes: 'still automatic' }), false);
  const after = structuredClone(g);
  assert.equal(restoreDeletedObject(g, deleted, new Set(['b', 'ba'])), false);
  assert.deepEqual(g, after);
});

test('ID reuse or a tombstoned edge does not partially restore a node or its relationships', () => {
  for (const tombstones of [new Set(['ab1']), new Set<string>()]) {
    const g = fixture(), deleted = deleteObject(g, { kind: 'node', id: 'a' })!;
    if (!tombstones.size) g.nodes[0].edges.push({ id: 'ab1', target: 'c', label: 'new ID owner', kind: 'straight' });
    const after = structuredClone(g);
    assert.equal(restoreDeletedObject(g, deleted, tombstones), false); assert.deepEqual(g, after);
  }
});

test('the last node may be deleted, saved as an empty graph, and restored in memory', () => {
  const g = fixture(); g.nodes = [g.nodes[0]]; g.nodes[0].edges = [g.nodes[0].edges[0]];
  const deleted = deleteObject(g, { kind: 'node', id: 'a' })!;
  assert.deepEqual(parseGraph(serializeGraph(g)).graph!.nodes, []);
  assert.equal(restoreDeletedObject(g, deleted, new Set()), true);
  assert.equal(g.nodes[0].edges[0].target, 'a');
});

test('copy duplicates only one node and every incident edge once, retaining external endpoints and originals', () => {
  const g = fixture(), before = structuredClone(g); let next = 0;
  const copied = copyNode(g, 'a', kind => `${kind}-${++next}`)!;
  const node = g.nodes.find(n => n.id === copied.nodeId)!;
  assert.equal(g.nodes.length, 4); assert.equal(copied.edgeIds.length, 4);
  assert.equal(node.title, 'A'); assert.equal(node.shape, 'diamond'); assert.equal(node.notes, 'hidden');
  assert.deepEqual(node.edges.map(e => e.target), [node.id, 'b', 'b']);
  assert.equal(g.nodes[1].edges.at(-1)!.target, node.id);
  assert.deepEqual(g.nodes[0], before.nodes[0]);
  assert.deepEqual(g.nodes[1].edges.slice(0, 3), before.nodes[1].edges);
  node.card = 'independent'; assert.equal(g.nodes[0].card, '**source**');
  assert.equal(undoCopy(g, copied, new Set()), true); assert.deepEqual(g, before);
});

test('copy resolves an empty-title draft only in the clone; invalid drafts and ID collisions never mutate source', () => {
  const g = fixture(), before = structuredClone(g); let next = 0;
  const draft = { title: ' ', card: 'new title', notes: 'draft note' };
  assert.deepEqual(copyContent(g.nodes[0], draft), { title: 'new title', card: ' ', notes: 'draft note' });
  assert.equal(copyNode(g, 'a', () => 'collision', { title: '', card: ' ', notes: 'only notes' }), null);
  assert.deepEqual(g, before);
  assert.throws(() => copyNode(g, 'a', () => 'bc')); assert.deepEqual(g, before);
  assert.throws(() => copyNode(g, 'a', () => 'same-id')); assert.deepEqual(g, before);
  const copied = copyNode(g, 'a', kind => `${kind}-${++next}`, draft)!;
  assert.equal(g.nodes.at(-1)!.title, 'new title'); assert.deepEqual(g.nodes[0], before.nodes[0]);
  assert.deepEqual(draft, { title: ' ', card: 'new title', notes: 'draft note' });
  assert.ok(undoCopy(g, copied, new Set()));
});

test('shape commands with a stale or identical target cannot create nodes', () => {
  const g = fixture(), before = structuredClone(g);
  assert.equal(changeNodeShape(g, 'missing', 'circle'), null);
  assert.equal(changeNodeShape(g, 'a', 'diamond'), null); assert.deepEqual(g, before);
  assert.equal(changeNodeShape(g, 'b', 'parallelogram'), 'circle');
  assert.deepEqual(g.nodes[0], before.nodes[0]); assert.equal(g.nodes.length, 3);
});

test('batch duplication maps internal, parallel and self edges exactly once and retains external endpoints', () => {
  const graph = fixture(), before = structuredClone(graph);
  graph.nodes[2].edges.push({ id: 'ca', target: 'a', label: '入向', kind: 'bezier' });
  let serial = 0;
  const copy = copyNodes(graph, new Set(['b', 'a']), kind => kind + ++serial)!;
  const [a, b] = copy.byOriginal.values();
  assert.deepEqual([...copy.byOriginal.keys()], ['a', 'b']);
  assert.deepEqual(graph.nodes[3].edges.map(e => e.target), [a, b, b]);
  assert.deepEqual(graph.nodes[4].edges.map(e => e.target), ['c', a, b]);
  assert.deepEqual(graph.nodes[2].edges.map(e => e.target), ['a', a]);
  assert.deepEqual(graph.nodes[3].edges[0].start, before.nodes[0].edges[0].start);
  assert.equal(copy.edgeIds.length, 7);
  assert.deepEqual(graph.nodes.slice(0, 2), before.nodes.slice(0, 2));
});

test('batch delete and undo preserve source order, unrelated edits and the automatic-deletion boundary', () => {
  const graph = fixture(), before = structuredClone(graph);
  const removed = deleteNodes(graph, new Set(['a', 'c']));
  assert.deepEqual(graph.nodes.map(n => n.id), ['b']);
  assert.deepEqual(edgeIds(graph), ['bb']);
  graph.nodes[0].card = 'later edit';
  assert.equal(restoreDeletedNodes(graph, removed, new Set(['ca', 'a'])), false);
  assert.deepEqual(graph.nodes.map(n => n.id), ['b']);
  assert.ok(restoreDeletedNodes(graph, removed, new Set()));
  before.nodes[1].card = 'later edit';
  assert.deepEqual(graph, before);
});
