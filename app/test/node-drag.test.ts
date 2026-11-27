import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeDragGesture, NODE_DRAG_HOLD_MS, type ScreenPoint } from '../src/node-drag.ts';
import { freeGroupDelta, nearestFreePosition, type Bounds } from '../src/node-position.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

function setup() {
  let now = 0, sequence = 0;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  const calls: unknown[] = [];
  const gesture = new NodeDragGesture({
    begin: (id, point) => { calls.push(['begin', id, point]); return true; },
    move: point => { calls.push(['move', point]); }, end: cancel => { calls.push(['end', cancel]); },
  }, {
    set(fn, ms) { const token = ++sequence; tasks.set(token, { at: now + ms, fn }); return token; },
    clear(token) { tasks.delete(token as number); },
  });
  const advance = (ms: number) => {
    now += ms;
    for (const [token, task] of [...tasks]) if (task.at <= now) { tasks.delete(token); task.fn(); }
  };
  return { gesture, calls, tasks, advance };
}

test('node dragging starts at exactly 500 ms; lifting alone never moves or expands a node', () => {
  const f = setup(); assert.equal(NODE_DRAG_HOLD_MS, 500);
  f.gesture.start('node', 1, { x: 10, y: 20 });
  f.advance(499); assert.deepEqual(f.calls, []); assert.equal(f.gesture.dragging, false);
  f.advance(1); assert.equal(f.gesture.dragging, true); assert.equal(f.gesture.pointerId, 1);
  assert.deepEqual(f.calls, [['begin', 'node', { x: 10, y: 20 }]]);
  f.gesture.finish(); assert.deepEqual(f.calls.at(-1), ['end', false]);
  assert.equal(f.gesture.pointerId, null);
});

test('early release, excessive motion and explicit cancellation remove waiting timers', () => {
  for (const stop of ['release', 'motion', 'cancel']) {
    const f = setup(); f.gesture.start('node', 1, { x: 10, y: 20 });
    const stale = [...f.tasks.values()][0].fn;
    f.advance(250);
    if (stop === 'motion') f.gesture.move(1, { x: 20, y: 20 });
    else f.gesture.finish(stop === 'cancel');
    assert.equal(f.tasks.size, 0);
    f.advance(1000); stale();
    assert.deepEqual(f.calls, [], stop);
    assert.equal(f.gesture.dragging, false);
  }
});

test('small jitter preserves the hold but does not move the node before activation', () => {
  const f = setup(); f.gesture.start('node', 1, { x: 10, y: 20 });
  f.advance(250); f.gesture.move(1, { x: 13, y: 24 });
  assert.deepEqual(f.calls, []);
  f.advance(250);
  assert.deepEqual(f.calls, [['begin', 'node', { x: 13, y: 24 }]]);
  f.gesture.move(1, { x: -300, y: 900 });
  assert.deepEqual(f.calls.at(-1), ['move', { x: -300, y: 900 }]);
});

test('other pointers and stale timers cannot steal a replacement gesture', () => {
  const f = setup(); f.gesture.start('old', 1, { x: 0, y: 0 });
  const stale = [...f.tasks.values()][0].fn;
  assert.equal(f.gesture.start('other', 2, { x: 0, y: 0 }), false);
  f.gesture.finish(true); f.gesture.start('new', 2, { x: 20, y: 30 });
  stale(); assert.deepEqual(f.calls, []);
  f.advance(1000); assert.equal(f.gesture.pointerId, 2);
  assert.equal(f.gesture.move(1, { x: 900, y: 900 }), false);
  f.gesture.finish(true); f.gesture.finish(true);
  assert.deepEqual(f.calls, [['begin', 'new', { x: 20, y: 30 }], ['end', true]]);
});

test('activation rejected by a deleted node or stale document does not leave a live gesture', () => {
  let callback = () => {};
  const gesture = new NodeDragGesture({ begin: () => false, move: () => assert.fail('stale move'), end: () => assert.fail('stale end') },
    { set: fn => { callback = fn; return 1; }, clear: () => {} });
  gesture.start('deleted', 1, { x: 0, y: 0 }); callback();
  assert.equal(gesture.pointerId, null);
  assert.equal(gesture.move(1, { x: 50, y: 50 }), false);
  assert.equal(gesture.finish(), false);
});

const clear = (p: ScreenPoint, size: { width: number; height: number }, obstacles: Bounds[], gap = 0) =>
  obstacles.every(o => p.x + size.width + gap <= o.x || o.x + o.width + gap <= p.x || p.y + size.height + gap <= o.y || o.y + o.height + gap <= p.y);

test('unobstructed coordinates stay exact and a collision uses the nearest free position', () => {
  const size = { width: 60, height: 40 }, obstacles = [{ x: 100, y: 100, width: 100, height: 100 }];
  assert.deepEqual(nearestFreePosition({ x: -20, y: -30 }, size, obstacles, 0), { x: -20, y: -30 });
  assert.deepEqual(nearestFreePosition({ x: 120, y: 120 }, size, obstacles, 0), { x: 120, y: 60 });
  assert.deepEqual(nearestFreePosition({ x: 40, y: 100 }, size, obstacles, 0), { x: 40, y: 100 });
});

test('collision projection matches an independent boundary-grid oracle for overlapping obstacles and mixed sizes', () => {
  let seed = 12345;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (let sample = 0; sample < 100; sample++) {
    const desired = { x: random() * 600 - 300, y: random() * 600 - 300 };
    const size = { width: 50 + random() * 300, height: 30 + random() * 400 }, gap = 12;
    const obstacles = Array.from({ length: 8 }, () => ({ x: random() * 600 - 300, y: random() * 600 - 300, width: 40 + random() * 300, height: 40 + random() * 400 }));
    const result = nearestFreePosition(desired, size, obstacles, gap);
    const allowed = (p: ScreenPoint) => obstacles.every(o => !(p.x > o.x - size.width - gap && p.x < o.x + o.width + gap && p.y > o.y - size.height - gap && p.y < o.y + o.height + gap));
    assert.ok(allowed(result));
    const xs = [desired.x, ...obstacles.flatMap(o => [o.x - size.width - gap, o.x + o.width + gap])];
    const ys = [desired.y, ...obstacles.flatMap(o => [o.y - size.height - gap, o.y + o.height + gap])];
    let best = Infinity;
    for (const x of xs) for (const y of ys) if (allowed({ x, y })) best = Math.min(best, (x - desired.x) ** 2 + (y - desired.y) ** 2);
    assert.ok(Math.abs(best - ((result.x - desired.x) ** 2 + (result.y - desired.y) ** 2)) < 1e-8);
  }
});

test('expanded-card bounds avoid collisions without moving neighbors or changing graph content', () => {
  const obstacles = [{ x: 400, y: 0, width: 520, height: 460 }, { x: 400, y: 500, width: 360, height: 300 }];
  const snapshot = structuredClone(obstacles), size = { width: 360, height: 300 };
  const result = nearestFreePosition({ x: 420, y: 100 }, size, obstacles);
  assert.ok(clear(result, size, obstacles, 12));
  assert.deepEqual(obstacles, snapshot);
  const graph: Graph = { lang: 'zh-CN', title: 'drag', classes: ['map'], resources: { css: [], scripts: [] }, nodes: [
    { id: 'a', title: 'A', card: '**正文**', notes: '隐藏笔记', classes: ['basic'], shape: 'round-rect', x: 0, y: 0,
      edges: [{ id: 'e', target: 'b', label: '关系', kind: 'bezier' }] },
    { id: 'b', title: 'B', card: '', notes: '', classes: ['basic'], shape: 'round-rect', x: 400, y: 0, edges: [] },
  ] };
  Object.assign(graph.nodes[0], result);
  assert.deepEqual(parseGraph(serializeGraph(graph)).graph, graph);
});

test('group placement avoids a collision as one rigid formation and leaves its interior gaps usable', () => {
  const members = [0, 180].map(x => ({ x, y: 0, width: 40, height: 30 }));
  const obstacles = [{ x: 90, y: 0, width: 40, height: 30 }];
  assert.deepEqual(freeGroupDelta({ x: 0, y: 0 }, members, obstacles), { x: 0, y: 0 });
  assert.deepEqual(freeGroupDelta({ x: 50, y: 0 }, members, obstacles), { x: 38, y: 0 });
  const delta = freeGroupDelta({ x: 0, y: 0 }, members, members);
  assert.equal(Math.hypot(delta.x, delta.y), 42);
});
