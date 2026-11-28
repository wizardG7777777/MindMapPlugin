import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomaticPorts, connectionGeometry, cardinalPorts, closestPorts, graphWithAutomaticPorts, type NodeGeometry } from '../src/automatic-ports.ts';
import { layoutNodeSizes } from '../src/card-geometry.ts';
import { NodeDragGesture } from '../src/node-drag.ts';
import { nearestFreePosition } from '../src/node-position.ts';
import { parseGraph, serializeGraph, type Graph, type Shape } from '../src/model.ts';

const graph = (): Graph => ({ lang: 'zh-CN', title: '自动端点', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', shape: 'round-rect', classes: ['basic'], x: 0, y: 0, title: '主题调整', card: '', notes: '',
    edges: [{ id: 'ab', target: 'b', kind: 'bezier', label: '原说明', start: [1, .3], end: [0, .8] }] },
  { id: 'b', shape: 'round-rect', classes: ['basic'], x: 400, y: 0, title: '海洋', card: '', notes: '', edges: [] },
] });
const geometry = (model: Graph): Map<string, NodeGeometry> => new Map(model.nodes.map(n => [n.id,
  { x: n.x, y: n.y, width: 200, height: 150, shape: n.shape } satisfies NodeGeometry]));
const box: NodeGeometry = { x: 0, y: 0, width: 200, height: 150, shape: 'round-rect' };

test('relative node positions select facing cardinal ports, including the ocean-below screenshot', () => {
  for (const [x, y, start, end] of [
    [400, 0, [1, .5], [0, .5]], [-400, 0, [0, .5], [1, .5]],
    [0, 300, [.5, 1], [.5, 0]], [0, -300, [.5, 0], [.5, 1]],
  ] as const) assert.deepEqual(closestPorts(box, { ...box, x, y }), { start, end });
});

test('minimum uses actual outline points, node sizes and all 16 candidates', () => {
  const shapes: Shape[] = ['round-rect', 'rect', 'diamond', 'parallelogram', 'circle'];
  for (const sourceShape of shapes) for (const targetShape of shapes) for (const x of [-400, 100, 900]) for (const y of [-500, 250, 800]) {
    const source = { ...box, shape: sourceShape }, target = { ...box, x, y, width: 410, height: 290, shape: targetShape };
    const pair = closestPorts(source, target);
    const distance = (a: number[], b: number[]) => Math.hypot(source.x + a[0] * source.width - target.x - b[0] * target.width,
      source.y + a[1] * source.height - target.y - b[1] * target.height);
    const minimum = Math.min(...cardinalPorts(sourceShape).flatMap(a => cardinalPorts(targetShape).map(b => distance(a, b))));
    assert.ok(Math.abs(distance(pair.start, pair.end) - minimum) < 1e-8);
  }
  assert.deepEqual(cardinalPorts('parallelogram'), [[.5, .01], [.9, .5], [.5, .99], [.1, .5]]);
  assert.deepEqual(cardinalPorts('circle'), [[.5, .01], [.99, .5], [.5, .99], [.01, .5]]);
});

test('equal minima keep the previous pair and repeated idle sync never oscillates', () => {
  const a = { ...box, width: 200, height: 200 }, b = { ...a, x: 400, y: 400 };
  const preferred = { start: [.5, 1], end: [0, .5] } as const;
  assert.deepEqual(closestPorts(a, b, { start: [...preferred.start], end: [...preferred.end] }), preferred);
  const model = graph(), layout = new AutomaticPorts();
  layout.sync(model, geometry(model));
  for (let i = 0; i < 20; i++) assert.equal(layout.sync(model, geometry(model)), false);
});

function gestureFixture() {
  const model = graph(), layout = new AutomaticPorts();
  layout.sync(model, geometry(model));
  let timer = () => {}, previous = { x: 0, y: 0 }, snapshot = layout.snapshot(), finished = 0;
  const gesture = new NodeDragGesture({
    begin() { previous = { x: model.nodes[1].x, y: model.nodes[1].y }; snapshot = layout.snapshot(); return true; },
    move(point) {
      Object.assign(model.nodes[1], nearestFreePosition(point, box, [{ ...box }]));
      layout.sync(model, geometry(model), true);
    },
    end(cancel) {
      if (cancel) { Object.assign(model.nodes[1], previous); layout.restore(snapshot); }
      else finished++;
      layout.sync(model, geometry(model));
    },
  }, { set(fn) { timer = fn; return 1; }, clear() { timer = () => {}; } });
  return { model, layout, gesture, activate: () => timer(), finished: () => finished,
    undo: () => { Object.assign(model.nodes[1], previous); layout.restore(snapshot); layout.sync(model, geometry(model)); } };
}

test('active dragging freezes both endpoints through multiple quadrants and release switches once', () => {
  const f = gestureFixture(), initial = f.layout.snapshot();
  f.gesture.start('b', 1, { x: 400, y: 0 }); f.activate();
  for (const point of [{ x: 0, y: 300 }, { x: -400, y: 0 }, { x: 0, y: -300 }, { x: 0, y: 300 }]) {
    f.gesture.move(1, point); assert.deepEqual(f.layout.snapshot(), initial);
  }
  f.gesture.finish();
  assert.deepEqual(f.layout.get('ab'), { start: [.5, 1], end: [.5, 0] });
  assert.equal(f.finished(), 1);
  assert.equal(f.layout.sync(f.model, geometry(f.model)), false);
});

test('release uses the final collision-resolved position and undo restores position plus ports', () => {
  const f = gestureFixture(), initial = f.layout.snapshot();
  f.gesture.start('b', 1, { x: 400, y: 0 }); f.activate();
  f.gesture.move(1, { x: 0, y: 80 }); // Intersects the source; actual landing is y=162.
  assert.equal(f.model.nodes[1].y, 162);
  assert.deepEqual(f.layout.snapshot(), initial);
  f.gesture.finish();
  assert.deepEqual(f.layout.get('ab'), { start: [.5, 1], end: [.5, 0] });
  f.undo();
  assert.equal(f.model.nodes[1].x, 400); assert.equal(f.model.nodes[1].y, 0);
  assert.deepEqual(f.layout.snapshot(), initial);
});

test('cancelled dragging and early release do not commit a new endpoint choice', () => {
  const f = gestureFixture(), before = structuredClone(f.model), initial = f.layout.snapshot();
  f.gesture.start('b', 1, { x: 400, y: 0 }); f.gesture.finish();
  f.gesture.start('b', 2, { x: 400, y: 0 }); f.activate(); f.gesture.move(2, { x: 0, y: -300 }); f.gesture.finish(true);
  assert.deepEqual(f.model, before); assert.deepEqual(f.layout.snapshot(), initial); assert.equal(f.finished(), 0);
});

test('parallel, incoming and outgoing edges all use automatic ports without changing identities or self loops', () => {
  const model = graph();
  model.nodes[0].edges.push({ ...model.nodes[0].edges[0], id: 'ab2', kind: 'orthogonal' });
  model.nodes[1].edges.push({ id: 'ba', target: 'a', kind: 'straight', label: '' },
    { id: 'bb', target: 'b', kind: 'bezier', label: '自环', start: [.2, 0], end: [.7, 0] });
  model.nodes[1].x = 0; model.nodes[1].y = 300;
  const before = structuredClone(model), layout = new AutomaticPorts(); layout.sync(model, geometry(model));
  assert.deepEqual(layout.get('ab'), layout.get('ab2'));
  assert.deepEqual(layout.get('ba'), { start: [.5, 0], end: [.5, 1] });
  assert.equal(layout.get('bb'), undefined); assert.deepEqual(model, before);
  const saved = graphWithAutomaticPorts(model, geometry(model), layout.snapshot());
  assert.deepEqual(saved.nodes[1].edges[1], before.nodes[1].edges[1]);
  assert.deepEqual(saved.nodes[0].edges[0], { ...before.nodes[0].edges[0], start: [.5, 1], end: [.5, 0] });
  assert.deepEqual(parseGraph(serializeGraph(saved)).graph?.nodes, saved.nodes);
});

test('a larger reader keeps the underlying card geometry for automatic ports and saving', () => {
  const model = graph(), layout = new AutomaticPorts(), base = geometry(model);
  const footprint = new Map([['b', base.get('b')!]]);
  const measured = new Map(base); measured.set('b', { ...box, x: 0, y: 400, width: 600, height: 450 });
  layout.sync(model, base); const initial = layout.snapshot();
  const anchors = connectionGeometry(model, layoutNodeSizes(measured, footprint));
  assert.deepEqual(anchors, base);
  assert.equal(layout.sync(model, anchors), false);
  const edge = graphWithAutomaticPorts(model, anchors, initial).nodes[0].edges[0];
  assert.deepEqual({ start: edge.start, end: edge.end }, initial.get('ab'));
});

test('new edges initialize automatically and removed edges or document resets leave no stale ports', () => {
  const model = graph(), layout = new AutomaticPorts(); layout.sync(model, geometry(model));
  const saved = layout.snapshot(); saved.get('ab')!.start[0] = 0;
  assert.deepEqual(layout.get('ab')!.start, [1, .5]);
  model.nodes[0].edges.push({ id: 'new', target: 'b', kind: 'straight', label: '' });
  layout.sync(model, geometry(model)); assert.deepEqual(layout.get('new'), layout.get('ab'));
  model.nodes[0].edges = []; layout.sync(model, geometry(model)); assert.equal(layout.snapshot().size, 0);
  layout.restore(new Map()); assert.equal(layout.snapshot().size, 0);
});

test('return edges choose opposing exterior sides and keep stable lanes across source reordering', () => {
  const model = graph(), ports = new AutomaticPorts();
  model.nodes[0].edges.push({ id: 'ab2', target: 'b', kind: 'orthogonal', label: '' });
  model.nodes[1].edges.push({ id: 'ba', target: 'a', kind: 'bezier', label: '' });
  ports.sync(model, geometry(model));
  assert.deepEqual(ports.get('ab'), { start: [.5, 1], end: [.5, 1], outsideLane: 1 });
  assert.deepEqual(ports.get('ab2'), { start: [.5, 1], end: [.5, 1], outsideLane: 2 });
  assert.deepEqual(ports.get('ba'), { start: [.5, 0], end: [.5, 0], outsideLane: 1 });
  model.nodes[0].edges.reverse();
  assert.equal(ports.sync(model, geometry(model)), false);
  Object.assign(model.nodes[1], { x: 0, y: 400 });
  ports.sync(model, geometry(model));
  assert.deepEqual(ports.get('ab')!.start, [0, .5]);
  assert.deepEqual(ports.get('ba')!.start, [1, .5]);
});

test('a pinned endpoint survives movement, floating-card display and the saved-file round trip independently', () => {
  const model = graph(), edge = model.nodes[0].edges[0];
  edge.fixedStart = true;
  model.nodes[0].shape = 'diamond';
  edge.start = [.75, .26]; // on the upper right slope, well away from either vertex
  const ports = new AutomaticPorts(), base = geometry(model), floating = new Map(base);
  floating.set('a', { ...box, width: 600, height: 450 });
  ports.sync(model, connectionGeometry(model, layoutNodeSizes(floating, base)));
  assert.deepEqual(ports.get('ab')!.start, edge.start);
  model.nodes[1].x = 0; model.nodes[1].y = 400;
  const saved = graphWithAutomaticPorts(model, geometry(model), ports.snapshot());
  const reopened = parseGraph(serializeGraph(saved)).graph!;
  const pin = reopened.nodes[0].edges[0];
  assert.deepEqual(pin.start, [.75, .26]); assert.equal(pin.fixedStart, true);
  assert.deepEqual(pin.end, [.5, 0]); assert.equal(pin.fixedEnd, undefined);
  ports.sync(reopened, geometry(reopened)); assert.deepEqual(ports.get('ab')!.start, pin.start);
});
