import test from 'node:test';
import assert from 'node:assert/strict';
import { bezierLanes } from '../src/bezier-routing.ts';
import { ARROW_SIZE, edgePath, changeEdgeKind } from '../src/edge-tools.ts';
import { AutomaticPorts } from '../src/automatic-ports.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const graph = (): Graph => ({ lang: 'zh-CN', title: '双向环', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', shape: 'round-rect', classes: ['basic'], x: 0, y: 0, title: '主题调整', card: '', notes: '',
    edges: [{ id: 'ab', target: 'b', kind: 'bezier', label: '去向' }] },
  { id: 'b', shape: 'round-rect', classes: ['basic'], x: 400, y: 0, title: '默认', card: '', notes: '',
    edges: [{ id: 'ba', target: 'a', kind: 'bezier', label: '返回' }] },
] });
const numbers = (path: string) => {
  assert.doesNotMatch(path, /NaN|Infinity/);
  return [...path.matchAll(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)].map(m => Number(m[0]));
};
const near = (a: number[], b: number[]) => a.every((value, i) => Math.abs(value - b[i]) < 1e-8);

test('outside curves meet the arrow shaft smoothly on all four sides, even across long spans', () => {
  for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    for (const span of [-1075, 240, 10000]) {
      const source = { x: 0, y: 0, width: 192, height: 118 };
      const target = { ...source, x: -ny * span + nx * 30, y: nx * span + ny * 30 };
      const port = (box: typeof source) => ({
        x: box.x + (1 + nx) * box.width / 2, y: box.y + (1 + ny) * box.height / 2,
      });
      const start = port(source), end = port(target);
      const path = edgePath('bezier', start, end, source, target, false, 1, 1);
      const points = numbers(path);
      assert.ok(near(points.slice(0, 2), [start.x, start.y]));
      assert.ok(near(points.slice(-2), [end.x, end.y]));
      assert.ok(near(points.slice(-4, -2), [end.x + nx * ARROW_SIZE, end.y + ny * ARROW_SIZE]));
      // The last control handle must be collinear with the shaft and point inward.
      const dx = points.at(-6)! - end.x, dy = points.at(-5)! - end.y;
      assert.ok(Math.abs(dx * ny - dy * nx) < 1e-7);
      assert.ok(dx * nx + dy * ny > ARROW_SIZE);
    }
  }
});

test('reciprocal and parallel curves receive distinct, direction-aware lanes without changing the graph', () => {
  const model = graph();
  model.nodes[0].edges.push({ id: 'ab-2', target: 'b', kind: 'bezier', label: '' });
  const before = structuredClone(model), lanes = bezierLanes(model);
  assert.equal(lanes.get('ab'), 1); assert.equal(lanes.get('ab-2'), 2); assert.equal(lanes.get('ba'), 1);
  assert.deepEqual(model, before);
  model.nodes.reverse(); model.nodes.forEach(n => n.edges.reverse());
  assert.deepEqual([...bezierLanes(model)].sort(), [...lanes].sort());
});

test('unidirectional curves fan out symmetrically and a single edge keeps its original path', () => {
  const model = graph(); model.nodes[1].edges = [];
  assert.equal(bezierLanes(model).get('ab'), 0);
  model.nodes[0].edges.push({ id: 'ab-2', target: 'b', kind: 'bezier', label: '' }, { id: 'ab-3', target: 'b', kind: 'bezier', label: '' });
  assert.deepEqual([...bezierLanes(model).values()], [-1, 0, 1]);
  const a = { x: 0, y: 0, width: 200, height: 150 }, b = { ...a, x: 400 };
  assert.equal(edgePath('bezier', { x: 200, y: 75 }, { x: 400, y: 75 }, a, b, false),
    edgePath('bezier', { x: 200, y: 75 }, { x: 400, y: 75 }, a, b, false, 0));
});

test('horizontal, vertical and diagonal reciprocal curves bow to opposite sides with the right arrow destinations', () => {
  for (const [x, y] of [[400, 0], [0, 400], [400, 300], [-400, 300], [520, -340]]) {
    const model = graph(); Object.assign(model.nodes[1], { x, y });
    const geometry = new Map(model.nodes.map(n => [n.id, { ...n, width: 200, height: 150 }]));
    const layout = new AutomaticPorts(); layout.sync(model, geometry);
    const a = geometry.get('a')!, b = geometry.get('b')!, ports = layout.get('ab')!;
    const start = { x: a.x + ports.start[0] * a.width, y: a.y + ports.start[1] * a.height };
    const end = { x: b.x + ports.end[0] * b.width, y: b.y + ports.end[1] * b.height };
    const forward = numbers(edgePath('bezier', start, end, a, b, false, 1));
    const reverse = numbers(edgePath('bezier', end, start, b, a, false, 1));
    assert.equal(forward.length, 14); assert.equal(reverse.length, 14);
    assert.ok(near(forward.slice(0, 2), [start.x, start.y])); assert.ok(near(forward.slice(-2), [end.x, end.y]));
    assert.ok(near(reverse.slice(0, 2), [end.x, end.y])); assert.ok(near(reverse.slice(-2), [start.x, start.y]));
    assert.ok(Math.hypot(forward[6] - reverse[6], forward[7] - reverse[7]) >= 48 - 1e-8, 'middle arcs must be visibly separated in graph coordinates');
    const old = numbers(edgePath('bezier', start, end, a, b, false));
    const baseMiddle = [(old[0] + 3 * old[2] + 3 * old[4] + old[6]) / 8, (old[1] + 3 * old[3] + 3 * old[5] + old[7]) / 8];
    assert.ok(near([(forward[6] + reverse[6]) / 2, (forward[7] + reverse[7]) / 2], baseMiddle));
    // Splitting must not introduce a corner, or point either endpoint arrow sideways.
    assert.ok(near([forward[6] - forward[4], forward[7] - forward[5]], [forward[8] - forward[6], forward[9] - forward[7]]));
    const first = [forward[2] - forward[0], forward[3] - forward[1]];
    const last = [forward[12] - forward[10], forward[13] - forward[11]];
    assert.ok((first[0] === 0) !== (first[1] === 0)); assert.ok((last[0] === 0) !== (last[1] === 0));
  }
});

test('dragging keeps port choices and lanes stable; undo and line-kind changes rebuild the correct curves', () => {
  const model = graph(), layout = new AutomaticPorts();
  const geometry = () => new Map(model.nodes.map(n => [n.id, { ...n, width: 200, height: 150 }]));
  layout.sync(model, geometry()); const before = layout.snapshot(), lanes = [...bezierLanes(model)];
  model.nodes[1].y = 400; layout.sync(model, geometry(), true);
  assert.deepEqual(layout.snapshot(), before); assert.deepEqual([...bezierLanes(model)], lanes);
  layout.sync(model, geometry()); model.nodes[1].y = 0; layout.restore(before); layout.sync(model, geometry());
  assert.deepEqual(layout.snapshot(), before);
  const previous = changeEdgeKind(model, 'ba', 'straight')!;
  assert.equal(bezierLanes(model).get('ab'), 0); assert.equal(bezierLanes(model).has('ba'), false);
  changeEdgeKind(model, 'ba', previous); assert.deepEqual([...bezierLanes(model)], lanes);
  model.nodes[1].edges = []; assert.equal(bezierLanes(model).get('ab'), 0);
});

test('curve separation is display-only and preserves both directed edges through serialization', () => {
  const model = graph(), before = structuredClone(model);
  bezierLanes(model);
  assert.deepEqual(model, before);
  const source = serializeGraph(model);
  assert.deepEqual(parseGraph(source).graph?.nodes, before.nodes);
  assert.doesNotMatch(source, /data-lane|data-offset|control-point/);
});

test('self loops and other line kinds keep their paths; near-coincident paired geometry remains finite', () => {
  const model = graph(); model.nodes[0].edges.push({ id: 'aa', target: 'a', kind: 'bezier', label: '' });
  assert.equal(bezierLanes(model).has('aa'), false);
  const a = { x: 0, y: 0, width: 200, height: 150 }, b = { ...a, x: 400 };
  const start = { x: 200, y: 75 }, end = { x: 400, y: 75 };
  for (const kind of ['straight', 'orthogonal'] as const) assert.equal(edgePath(kind, start, end, a, b, false, 2), edgePath(kind, start, end, a, b, false));
  assert.equal(edgePath('bezier', start, start, a, a, true, 2), edgePath('bezier', start, start, a, a, true));
  for (const gap of [0, .00001, 1, 12]) {
    const target = { ...b, x: 200 + gap };
    assert.equal(numbers(edgePath('bezier', start, { x: target.x, y: 75 }, a, target, false, 1)).length, 14);
  }
});
