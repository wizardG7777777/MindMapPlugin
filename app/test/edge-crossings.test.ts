import assert from 'node:assert/strict';
import test from 'node:test';
import { EdgeCrossings, edgeColor } from '../src/edge-crossings.ts';

function line(id: string, x: number, y: number, dx: number, dy: number) {
  const length = Math.hypot(dx, dy);
  return { id, path: [x, y, dx, dy].join(','), measure: {
    getTotalLength: () => length,
    getPointAtLength: (d: number) => ({ x: x + dx * d / length, y: y + dy * d / length }),
  } };
}

test('crossing, overlapping and endpoint-only contacts are distinguished as paths move', () => {
  const layout = new EdgeCrossings(), a = line('a', 0, 0, 100, 100);
  const b = line('b', 0, 100, 100, -100), c = line('c', 0, 100, 0, 30);
  const first = layout.update([a, b, c]);
  assert.notEqual(first.get('a'), first.get('b'));
  assert.equal(first.get('c'), 0);
  assert.equal(layout.update([c, b, a]), first);
  const added = layout.update([line('0', 50, 0, 0, 100), a, b, c]);
  assert.equal(added.get('b'), first.get('b'));
  assert.equal(new Set(['0', 'a', 'b'].map(id => added.get(id))).size, 3);
  assert.deepEqual([...layout.update([a, line('b', 100, 100, 0, 50)]).values()], [0, 0]);
  const overlap = layout.update([a, line('b', 0, 0, 50, 50)]);
  assert.notEqual(overlap.get('a'), overlap.get('b'));
  assert.deepEqual([...layout.update([a])], [['a', 0]]);
});

test('a curved route conflicts where it bows across a segment, away from the endpoint chord', () => {
  const layout = new EdgeCrossings();
  const arc = { id: 'arc', path: 'upper semicircle', measure: {
    getTotalLength: () => Math.PI * 50,
    getPointAtLength: (s: number) => ({ x: 50 * Math.cos(s / 50), y: 50 * Math.sin(s / 50) }),
  } };
  const colors = layout.update([arc, line('line', 12, 42, 0, 12)]);
  assert.notEqual(colors.get('arc'), colors.get('line'));
});

test('more mutually crossing edges than palette entries still get distinct colors', () => {
  const routes = Array.from({ length: 10 }, (_, i) => line(String(i), -100, -10 * i, 200, 20 * i));
  const colors = new EdgeCrossings().update(routes);
  assert.equal(new Set([...colors.values()].map(edgeColor)).size, routes.length);
});

test('a point chart can distinguish parallel relationships even as they stop crossing',()=>{
  const cache=new EdgeCrossings();
  const a=line('a',0,0,100,0),b=line('b',0,20,100,0);
  const lanes=cache.update([{...a,bundle:'pair'},{...b,bundle:'pair'}]);
  assert.notEqual(lanes.get('a'),lanes.get('b'));
  const apart=cache.update([{...a,bundle:'pair'},{...b,bundle:'other'}]);
  assert.deepEqual([...apart.values()],[0,0]);
});
