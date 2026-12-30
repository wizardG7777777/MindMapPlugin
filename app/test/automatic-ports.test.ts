import test from 'node:test';
import { readFileSync } from 'node:fs';
import { nearestNodePort } from '../src/edge-tools.ts';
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
  const aPorts = [layout.get('ab')!.start, layout.get('ab2')!.start, layout.get('ba')!.end];
  assert.equal(new Set(aPorts.map(p => p[0])).size, 3);
  assert.ok(aPorts.every(p => p[1] === 1));
  assert.deepEqual(layout.get('bb'), { start: [.2, 0], end: [.7, 0] }); assert.deepEqual(model, before);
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
  layout.sync(model, geometry(model)); assert.notDeepEqual(layout.get('new')!.start, layout.get('ab')!.start);
  assert.notDeepEqual(layout.get('new')!.end, layout.get('ab')!.end);
  model.nodes[0].edges = []; layout.sync(model, geometry(model)); assert.equal(layout.snapshot().size, 0);
  layout.restore(new Map()); assert.equal(layout.snapshot().size, 0);
});

test('return edges choose opposing exterior sides and keep stable lanes across source reordering', () => {
  const model = graph(), ports = new AutomaticPorts();
  model.nodes[0].edges.push({ id: 'ab2', target: 'b', kind: 'orthogonal', label: '' });
  model.nodes[1].edges.push({ id: 'ba', target: 'a', kind: 'bezier', label: '' });
  ports.sync(model, geometry(model));
  assert.deepEqual(ports.get('ab'), { start: [.5, 1], end: [.5, 1], outsideLane: 1 });
  const parallel = ports.get('ab2')!;
  assert.equal(parallel.start[1], 1); assert.equal(parallel.end[1], 1);
  assert.ok(parallel.start[0] > .5 && parallel.end[0] > .5);
  assert.equal(parallel.outsideLane, 2);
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

test('crowded automatic attachments respect coincident manual pins on all five shapes after save and reopen', () => {
  for (const shape of ['round-rect', 'rect', 'diamond', 'parallelogram', 'circle'] as const) {
    const model = graph(), a = model.nodes[0], b = model.nodes[1];
    a.shape = shape;
    const pin = cardinalPorts(shape)[1];
    a.edges.push({ id: 'pin', kind: 'straight', target: b.id, label: '', start: pin, fixedStart: true },
      { id: 'loop', kind: 'bezier', target: a.id, label: '', start: pin, end: pin, fixedEnd: true });
    const layout = new AutomaticPorts();
    layout.sync(model, geometry(model));
    const initial = layout.snapshot(), auto = [layout.get('ab')!.start, layout.get('loop')!.start];
    assert.deepEqual(layout.get('pin')!.start, pin);
    assert.deepEqual(layout.get('loop')!.end, pin);
    for (const [index, point] of auto.entries()) {
      for (const other of [pin, ...auto.slice(0, index)]) {
        assert.ok(Math.hypot((point[0] - other[0]) * box.width, (point[1] - other[1]) * box.height) >= 24 - 1e-7);
      }
      const outline = nearestNodePort(box, shape, { x: point[0] * box.width, y: point[1] * box.height });
      assert.ok(point.every((value, i) => Math.abs(value - outline[i]) < 1e-7));
    }
    const reopened = parseGraph(serializeGraph(graphWithAutomaticPorts(model, geometry(model), initial))).graph!;
    const fresh = new AutomaticPorts();
    fresh.sync(reopened, geometry(reopened));
    assert.deepEqual(fresh.snapshot(), initial);
  }
});

function fanIn(x: number, y: number) {
  const model = graph();
  const source = model.nodes[0];
  model.nodes.push({ ...source, id: 'c', x, y, edges: [{ id: 'cb', target: 'b', kind: 'bezier', label: '' }] });
  return model;
}

test('modern web: both branches keep their spatial order for all 24 edge ID assignments', () => {
  const model = graph(), root = model.nodes[0];
  const cards = [[-335, -124, 215.828], [-335, 124, 212], [335, -124, 252.406], [335, 124, 210.688]];
  const sizes = new Map([[root.id, { width: 200.703, height: 118.375 }]]);
  model.nodes = [root, ...cards.map(([x, y, width], i) => {
    const id = ['html', 'css', 'js', 'http'][i];
    sizes.set(id, { width, height: 118.375 });
    return { ...model.nodes[1], id, x, y, edges: [] };
  })];
  const boxes = connectionGeometry(model, sizes);
  function check(ids: string[]) {
    if (ids.length < 4) {
      for (const id of ['a1', 'a2', 'a3', 'a4']) if (!ids.includes(id)) check([...ids, id]);
      return;
    }
    root.edges = ids.map((id, i) => ({ id, target: model.nodes[i+1].id, kind: 'bezier', label: '' }));
    const ports = new AutomaticPorts();
    ports.sync(model, boxes);
    for (const i of [0, 2]) {
      const upper = ports.get(ids[i])!.start, lower = ports.get(ids[i+1])!.start;
      assert.equal(upper[0], i / 2);
      assert.equal(lower[0], upper[0]);
      assert.ok((lower[1] - upper[1]) * sizes.get(root.id)!.height >= 24 - 1e-7, ids.join(','));
    }
    root.edges.reverse();
    assert.equal(ports.sync(model, boxes), false);
  }
  check([]);
});

test('automatic slots follow neighbours on all four faces, across edge kinds, directions and drag release', () => {
  for (const horizontal of [true, false]) for (const sign of [-1, 1]) {
    const model = graph(), [root, peer] = model.nodes;
    model.format = 'mindmap/2';
    const offset = (d: number) => horizontal ? { x: sign * 900, y: d } : { x: d, y: sign * 900 };
    Object.assign(peer, offset(-170));
    root.edges = [{ id: 'first', target: 'b', kind: 'bezier', label: '', direction: 'directed' }];
    model.nodes.push({ ...peer, ...offset(0), id: 'c', edges: [
      { id: 'middle', target: 'a', kind: 'orthogonal', label: '', direction: 'undirected' },
    ] }, { ...peer, ...offset(170), id: 'd', edges: [
      { id: 'last', target: 'a', kind: 'straight', label: '', direction: 'directed' },
    ] });
    const layout = new AutomaticPorts(), axis = horizontal ? 1 : 0;
    const points = () => [layout.get('first')!.start, layout.get('middle')!.end, layout.get('last')!.end];
    layout.sync(model, geometry(model));
    const before = points();
    assert.ok(before.every(p => p[1-axis] === (sign > 0 ? 1 : 0)));
    assert.ok(before[0][axis] < before[1][axis] && before[1][axis] < before[2][axis]);
    Object.assign(peer, offset(170));
    Object.assign(model.nodes[3], offset(-170));
    assert.equal(layout.sync(model, geometry(model), true), false);
    assert.deepEqual(points(), before);
    layout.sync(model, geometry(model));
    assert.deepEqual(points(), before.slice().reverse());
    assert.equal(layout.sync(model, geometry(model)), false);
  }
});

test('a fixed local pin occupies its slot and fixed remote pins determine automatic order', () => {
  const model = graph(), [root] = model.nodes;
  root.edges = [
    { id: 'z-upper', kind: 'bezier', target: 'b', label: '', end: [0, .2], fixedEnd: true },
    { id: 'a-lower', kind: 'bezier', target: 'b', label: '', end: [0, .8], fixedEnd: true },
    { id: 'pinned', kind: 'straight', target: 'b', label: '', start: [1, .5], fixedStart: true },
  ];
  const ports = new AutomaticPorts();
  ports.sync(model, geometry(model));
  assert.deepEqual(ports.get('pinned')!.start, [1, .5]);
  assert.deepEqual(ports.get('z-upper')!.end, [0, .2]);
  assert.deepEqual(ports.get('a-lower')!.end, [0, .8]);
  assert.ok((.5 - ports.get('z-upper')!.start[1]) * box.height >= 24 - 1e-7);
  assert.ok((ports.get('a-lower')!.start[1] - .5) * box.height >= 24 - 1e-7);
  model.nodes.reverse();
  assert.equal(ports.sync(model, geometry(model)), false);
});

test('moved R&D card keeps five spaced ports, two exterior lanes and the same saved layout', () => {
  const source = readFileSync(new URL('../../verification/undirected-edges/mixed.html', import.meta.url), 'utf8');
  const model = parseGraph(source).graph!;
  Object.assign(model.nodes.find(n => n.id === 'dev')!, { x: -470, y: 280 });
  const ports = new AutomaticPorts(), boxes = geometry(model);
  ports.sync(model, boxes);
  const top = ports.get('return')!, bottom = ports.get('submit')!;
  assert.equal(top.outsideLane, 1);
  assert.equal(bottom.outsideLane, 1);
  assert.deepEqual(top.end, [.5, 0]);
  assert.deepEqual(bottom.start, [.5, 1]);
  const side = [ports.get('drawing')!.end, ports.get('joint')!.start, ports.get('supply')!.end];
  assert.ok(side.every(p => p[0] === 1));
  assert.ok(side[0][1] < side[1][1] && side[1][1] < side[2][1]);
  const all = [top.end, bottom.start, ...side];
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
    assert.ok(Math.hypot((a[0]-b[0])*box.width, (a[1]-b[1])*box.height) >= 24 - 1e-7);
  }
  const reopened = parseGraph(serializeGraph(graphWithAutomaticPorts(model, boxes, ports.snapshot()))).graph!;
  const restored = new AutomaticPorts();
  restored.sync(reopened, geometry(reopened));
  assert.deepEqual(restored.snapshot(), ports.snapshot());
});

test('aligned and diagonal sources enter different facing sides in all four orientations', () => {
  for (const [x, y, end] of [[0, 300, [.5, 1]], [0, -300, [.5, 0]],
    [800, 300, [.5, 1]], [800, -300, [.5, 0]]] as const) {
    const model = fanIn(x, y);
    model.nodes[0].x = x;
    const ports = new AutomaticPorts();
    ports.sync(model, geometry(model));
    assert.deepEqual(ports.get('ab')!.end, [x ? 1 : 0, .5]);
    assert.deepEqual(ports.get('cb')!.end, [...end]);
    assert.deepEqual(ports.get('cb')!.start, [x ? 0 : 1, .5]);
    const before = ports.snapshot();
    model.nodes.reverse();
    assert.equal(ports.sync(model, geometry(model)), false);
    const saved = graphWithAutomaticPorts(model, geometry(model), before);
    const reopened = parseGraph(serializeGraph(saved)).graph!;
    const fresh = new AutomaticPorts(); fresh.sync(reopened, geometry(reopened));
    assert.deepEqual(fresh.snapshot(), before);
  }
});

test('near-collinear incoming edges share a side and a fixed target stays on its chosen contour', () => {
  const model = fanIn(-400, 30), ports = new AutomaticPorts();
  ports.sync(model, geometry(model));
  assert.equal(ports.get('ab')!.end[0], 0); assert.equal(ports.get('cb')!.end[0], 0);
  const diagonal = model.nodes[2], edge = diagonal.edges[0];
  Object.assign(diagonal, { x: 0, y: 300 });
  edge.end = [0, .65]; edge.fixedEnd = true;
  ports.sync(model, geometry(model));
  assert.deepEqual(ports.get('cb')!.end, edge.end);
  assert.equal(ports.get('ab')!.end[0], 0);
});

test('vertical arrivals retain the direct top entry and use a free side for a diagonal source', () => {
  const model = fanIn(240, -400), target = model.nodes[1];
  Object.assign(target, { x: 0, y: 0 });
  Object.assign(model.nodes[0], { x: 0, y: -400 });
  const layout = new AutomaticPorts(); layout.sync(model, geometry(model));
  assert.deepEqual(layout.get('ab')!.end, [.5, 0]);
  assert.deepEqual(layout.get('cb')!.end, [1, .5]);
  // Reserve that side with a fourth node's manual pin; the remaining arrivals share the top.
  model.nodes.push({ ...model.nodes[0], id: 'd', x: 600, y: 0, edges: [
    { id: 'db', target: target.id, kind: 'straight', label: '', fixedEnd: true, end: [1, .3] },
  ] });
  layout.sync(model, geometry(model));
  assert.deepEqual(layout.get('db')!.end, [1, .3]);
  assert.equal(layout.get('cb')!.end[1], 0); assert.equal(layout.get('ab')!.end[1], 0);
});
