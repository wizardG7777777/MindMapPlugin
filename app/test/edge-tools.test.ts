import test from 'node:test';
import assert from 'node:assert/strict';
import { changeEdgeKind, connectEndpoint, edgePath, findEdge, reconnectEdge, undoReconnect, LINE_KINDS, nearestNodePort } from '../src/edge-tools.ts';
import { toolbarMenuState, type ToolbarMenuState } from '../src/node-tools.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const graph = (): Graph => ({ lang: 'zh-CN', title: '连线测试', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', shape: 'round-rect', classes: ['basic'], x: 0, y: 0, title: '起点', card: '内容', notes: '', edges: [] },
  { id: 'b', shape: 'rect', classes: ['basic'], x: 400, y: 0, title: '终点', card: '', notes: '笔记', edges: [] },
] });

test('each line preset waits for both endpoints and preserves supplied port data before automatic layout', () => {
  for (const kind of LINE_KINDS) {
    const model = graph(), before = structuredClone(model);
    const first = connectEndpoint(model, { kind: kind.value, start: null }, { nodeId: 'a', point: [.2, 0] }, () => { throw new Error('first click must not allocate an edge'); });
    assert.deepEqual(model, before); assert.ok(first.draft); assert.equal(first.created, undefined);
    const second = connectEndpoint(model, first.draft, { nodeId: 'b', point: [1, .8] }, () => 'ab');
    assert.equal(second.draft, null);
    assert.deepEqual(model.nodes[0].edges, [{ id: 'ab', target: 'b', kind: kind.value, label: '', start: [.2, 0], end: [1, .8] }]);
    assert.deepEqual(model.nodes[1], before.nodes[1]);
    assert.deepEqual(parseGraph(serializeGraph(model)).graph?.nodes, model.nodes);
  }
});

test('cancelling a draft, stale nodes, invalid ports and duplicate IDs never leave partial edges', () => {
  const model = graph(), before = structuredClone(model);
  const first = connectEndpoint(model, { kind: 'straight', start: null }, { nodeId: 'a', point: [.5, 0] }, () => 'unused');
  assert.deepEqual(model, before); // Discarding first.draft is cancellation, with no model mutation.
  assert.equal(connectEndpoint(model, first.draft!, { nodeId: 'missing', point: [.5, 0] }, () => 'bad').draft, null);
  assert.equal(connectEndpoint(model, first.draft!, { nodeId: 'b', point: [NaN, 0] }, () => 'bad').draft, null);
  assert.throws(() => connectEndpoint(model, first.draft!, { nodeId: 'b', point: [1, .5] }, () => 'a'));
  assert.deepEqual(model, before);
  model.nodes = model.nodes.filter(n => n.id !== 'a');
  assert.equal(connectEndpoint(model, first.draft!, { nodeId: 'b', point: [0, .5] }, () => 'stale').draft, null);
  assert.deepEqual(model.nodes[0].edges, []);
});

test('self loops, parallel edges and directed cycles remain allowed and distinct', () => {
  const model = graph();
  for (const [source, target, id] of [['a', 'a', 'aa'], ['a', 'b', 'ab1'], ['a', 'b', 'ab2'], ['b', 'a', 'ba']]) {
    const result = connectEndpoint(model, { kind: 'bezier', start: { nodeId: source, point: [1, .5] } }, { nodeId: target, point: [0, .5] }, () => id);
    assert.equal(result.created?.edge.id, id);
  }
  assert.deepEqual(model.nodes.map(n => n.edges.length), [3, 1]);
  assert.deepEqual(parseGraph(serializeGraph(model)).graph?.nodes, model.nodes);
});

test('toolbar line changes preserve edge identity, description, direction and endpoint positions', () => {
  const model = graph();
  connectEndpoint(model, { kind: 'bezier', start: { nodeId: 'a', point: [.3, 0] } }, { nodeId: 'b', point: [0, .7] }, () => 'ab');
  findEdge(model, 'ab')!.edge.label = '用户已有说明';
  const before = structuredClone(model);
  assert.equal(changeEdgeKind(model, 'ab', 'orthogonal'), 'bezier');
  assert.deepEqual(findEdge(model, 'ab')!.edge, { ...before.nodes[0].edges[0], kind: 'orthogonal' });
  assert.equal(changeEdgeKind(model, 'ab', 'orthogonal'), null);
  assert.equal(changeEdgeKind(model, 'missing', 'straight'), null);
  changeEdgeKind(model, 'ab', 'bezier');
  assert.deepEqual(model, before);
});

test('click projection uses nearby outline positions and handles round corners, slanted edges and circles', () => {
  const size = { width: 200, height: 200 };
  assert.deepEqual(nearestNodePort(size, 'rect', { x: 32, y: 4 }), [.16, 0]);
  assert.deepEqual(nearestNodePort(size, 'rect', { x: 196, y: 130 }), [1, .65]);
  assert.deepEqual(nearestNodePort(size, 'circle', { x: 100, y: 0 }), [.5, .01]);
  assert.deepEqual(nearestNodePort(size, 'circle', { x: 100, y: 100 }), [.99, .5]);
  const rounded = nearestNodePort(size, 'round-rect', { x: 0, y: 0 });
  assert.ok(rounded[0] > 0 && rounded[1] > 0 && Math.abs(rounded[0] - rounded[1]) < 1e-9);
  const diamond = nearestNodePort(size, 'diamond', { x: 150, y: 30 });
  assert.ok(Math.abs(diamond[0] - diamond[1] - .49) < 1e-9);
  const slanted = nearestNodePort(size, 'parallelogram', { x: 185, y: 100 });
  assert.ok(slanted[0] < .99 && slanted[0] > .81);
  assert.deepEqual(nearestNodePort(size, 'diamond', { x: 32, y: 4 }, true), [.16, 0]);
});

test('path presets produce their respective geometry and same-node connections remain visible', () => {
  const source = { x: 0, y: 0, width: 200, height: 150 }, target = { x: 400, y: 200, width: 200, height: 150 };
  const start = { x: 200, y: 50 }, end = { x: 400, y: 280 };
  assert.equal(edgePath('straight', start, end, source, target, false), 'M200,50 L400,280');
  assert.match(edgePath('bezier', start, end, source, target, false), / C/);
  const orthogonal = edgePath('orthogonal', start, end, source, target, false);
  const points = [...orthogonal.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
  assert.ok(points.length >= 4);
  for (let i = 1; i < points.length; i++) assert.ok(points[i][0] === points[i - 1][0] || points[i][1] === points[i - 1][1]);
  for (const kind of LINE_KINDS) {
    const loop = edgePath(kind.value, start, start, source, source, true);
    assert.ok(loop.length > 50); assert.doesNotMatch(loop, /NaN|Infinity/);
    assert.match(loop, /248/); // Goes outside the card instead of disappearing beneath it.
  }
});

test('node and line menus share hover/pin rules and hovering a second tool cannot steal a pinned menu', () => {
  let state: ToolbarMenuState = { tool: null, mode: 'closed' };
  state = toolbarMenuState(state, { tool: 'node', event: 'enter' });
  state = toolbarMenuState(state, { tool: 'node', event: 'click' });
  state = toolbarMenuState(state, { tool: 'edge', event: 'enter' });
  assert.deepEqual(state, { tool: 'node', mode: 'pinned' });
  state = toolbarMenuState(state, { tool: 'edge', event: 'click' });
  assert.deepEqual(state, { tool: 'edge', mode: 'pinned' });
  state = toolbarMenuState(state, { tool: 'edge', event: 'leave' });
  assert.equal(state.mode, 'pinned');
  state = toolbarMenuState(state, { tool: 'edge', event: 'dismiss' });
  state = toolbarMenuState(state, { tool: 'edge', event: 'enter' });
  assert.equal(state.mode, 'hover');
  state = toolbarMenuState(state, { tool: 'edge', event: 'leave' });
  assert.deepEqual(state, { tool: null, mode: 'closed' });
});

test('reconnecting preserves edge identity, parallel siblings and order, including undo from a loop', () => {
  const model = graph();
  for (const id of ['first', 'moved', 'last']) {
    connectEndpoint(model, { kind: 'orthogonal', start: { nodeId: 'a', point: [1, .3] } },
      { nodeId: 'b', point: [0, .7] }, () => id);
  }
  const edge = findEdge(model, 'moved')!.edge;
  edge.label = '原说明';
  const before = structuredClone(model);
  for (const end of ['start', 'end'] as const) {
    const same = end === 'start' ? 'a' : 'b', other = end === 'start' ? 'b' : 'a';
    assert.equal(reconnectEdge(model, edge.id, end, same), null);
    assert.equal(reconnectEdge(model, edge.id, end, 'unknown'), null);
    const changed = reconnectEdge(model, edge.id, end, other)!;
    const found = findEdge(model, edge.id)!;
    assert.equal(found.edge, edge);
    assert.equal(found.source.id, edge.target);
    assert.equal(edge.label, '原说明');
    assert.equal(edge.start, undefined);
    assert.equal(edge.end, undefined);
    assert.deepEqual(parseGraph(serializeGraph(model)).graph?.nodes, model.nodes);
    assert.ok(undoReconnect(model, edge.id, changed));
    assert.deepEqual(model, before);
  }
});

test('sliding either attachment, reconnecting and undo preserve the other pin and edge order', () => {
  const model = graph();
  const { edges } = model.nodes[0];
  edges.push({ id: 'first', target: 'b', kind: 'straight', label: '' },
    { id: 'ab', target: 'b', kind: 'bezier', label: '往返' });
  const before = structuredClone(model);
  const a = reconnectEdge(model, 'ab', 'start', 'a', [1, .3])!;
  const b = reconnectEdge(model, 'ab', 'end', 'b', [.8, 0])!;
  const pinned = structuredClone(model);
  const c = reconnectEdge(model, 'ab', 'start', 'b', [0, .4])!;
  const loop = findEdge(model, 'ab')!.edge;
  assert.equal(loop.fixedEnd, true); assert.deepEqual(loop.end, [.8, 0]);
  assert.deepEqual(parseGraph(serializeGraph(model)).graph, model);
  undoReconnect(model, 'ab', c); assert.deepEqual(model, pinned);
  undoReconnect(model, 'ab', b); undoReconnect(model, 'ab', a); assert.deepEqual(model, before);
});
