import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseNodeShape, NODE_SHAPES, nodeSidePort, submenuState, type SubmenuState } from '../src/node-tools.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const graph = (): Graph => ({ lang: 'zh-CN', title: '菜单测试', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', shape: 'round-rect', classes: ['basic'], x: 0, y: 0, title: '原节点', card: '**正文**', notes: '笔记', edges: [{ id: 'ab', target: 'b', label: '保持', kind: 'bezier' }] },
  { id: 'b', shape: 'rect', classes: ['basic'], x: 500, y: 0, title: '目标', card: '', notes: '', edges: [] },
] });

test('hover opens temporarily, crossing into the menu retains it, leaving the combined region closes it', () => {
  let state: SubmenuState = 'closed';
  state = submenuState(state, 'enter'); assert.equal(state, 'hover');
  state = submenuState(state, 'enter'); assert.equal(state, 'hover');
  state = submenuState(state, 'leave'); assert.equal(state, 'closed');
});

test('clicking a hover-open trigger pins it; pointer leave does not close it; outside dismissal does', () => {
  let state = submenuState('closed', 'enter');
  state = submenuState(state, 'click'); assert.equal(state, 'pinned');
  state = submenuState(state, 'leave'); assert.equal(state, 'pinned');
  state = submenuState(state, 'enter'); assert.equal(state, 'pinned');
  state = submenuState(state, 'dismiss'); assert.equal(state, 'closed');
  assert.equal(submenuState(submenuState('closed', 'click'), 'click'), 'closed');
  assert.equal(submenuState('closed', 'pin'), 'pinned');
});

test('all menu shapes change only the focused node shape, preserving source data, links and order', () => {
  for (const choice of NODE_SHAPES) {
    const model = graph(), before = structuredClone(model);
    const change = chooseNodeShape(model, 'a', choice.value, { x: 12, y: 34 }, () => { throw new Error('must not create'); });
    assert.equal(model.nodes.length, 2);
    assert.deepEqual(model.nodes[0], { ...before.nodes[0], shape: choice.value });
    assert.deepEqual(model.nodes[1], before.nodes[1]);
    if (choice.value === 'round-rect') assert.equal(change, null);
    else assert.equal(change?.kind, 'shape');
    const loaded = parseGraph(serializeGraph(model));
    assert.deepEqual(loaded.graph?.nodes, model.nodes);
  }
});

test('without node focus a shape creates one valid independent node; duplicate IDs never mutate the graph', () => {
  for (const choice of NODE_SHAPES) {
    const model = graph(), before = structuredClone(model.nodes);
    const change = chooseNodeShape(model, null, choice.value, { x: 30, y: 40 }, () => 'new-node');
    assert.equal(change?.kind, 'create');
    assert.deepEqual(model.nodes.slice(0, 2), before);
    assert.deepEqual(model.nodes[2], { id: 'new-node', classes: ['basic'], shape: choice.value, x: 30, y: 40, title: '新节点', card: '', notes: '', edges: [] });
    assert.deepEqual(parseGraph(serializeGraph(model)).graph?.nodes, model.nodes);
    assert.throws(() => chooseNodeShape(model, null, choice.value, { x: 0, y: 0 }, () => 'ab'));
    assert.equal(model.nodes.length, 3);
  }
});

test('edge endpoints follow collapsed shape boundaries and return to the reading rectangle when expanded', () => {
  const size = { width: 300, height: 225 };
  assert.deepEqual(nodeSidePort(size, 'parallelogram', true, false), { x: 270, y: 112.5 });
  assert.deepEqual(nodeSidePort(size, 'parallelogram', false, false), { x: 30, y: 112.5 });
  for (const shape of NODE_SHAPES) {
    assert.deepEqual(nodeSidePort(size, shape.value, true, true), { x: 300, y: 112.5 });
    assert.deepEqual(nodeSidePort(size, shape.value, false, true), { x: 0, y: 112.5 });
  }
});
