import test from 'node:test';
import assert from 'node:assert/strict';
import { edgePath } from '../src/edge-tools.ts';
import type { Bounds, Position } from '../src/node-position.ts';

const normals = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const port = (box: Bounds, side: number, fraction = .5): Position => [
  { x: box.x + box.width * fraction, y: box.y }, { x: box.x + box.width, y: box.y + box.height * fraction },
  { x: box.x + box.width * fraction, y: box.y + box.height }, { x: box.x, y: box.y + box.height * fraction },
][side];
const vertices = (source: Bounds, target: Bounds, s: number, t: number, fraction = .5): Position[] => {
  const path = edgePath('orthogonal', port(source, s, fraction), port(target, t, fraction), source, target, false);
  assert.doesNotMatch(path, /NaN|Infinity/);
  return [...path.matchAll(/[ML](-?[\d.e+-]+),(-?[\d.e+-]+)/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) }));
};
const delta = (a: Position, b: Position) => ({ x: b.x - a.x, y: b.y - a.y });
const dot = (a: Position, b: Position) => a.x * b.x + a.y * b.y;

function assertContinuous(points: Position[], source: Bounds, target: Bounds, s: number, t: number, fraction = .5) {
  assert.deepEqual(points[0], port(source, s, fraction));
  assert.deepEqual(points.at(-1), port(target, t, fraction));
  assert.ok(dot(delta(points[0], points[1]), normals[s]) > 0, 'must leave the source outward');
  assert.ok(dot(delta(points.at(-2)!, points.at(-1)!), normals[t]) < 0, 'must enter the target inward');
  for (let i = 1; i < points.length; i++) {
    const vector = delta(points[i - 1], points[i]);
    assert.ok((vector.x === 0) !== (vector.y === 0), 'each segment must have length and be axis aligned');
    if (i > 1) assert.ok(dot(delta(points[i - 2], points[i - 1]), vector) === 0, 'every remaining bend must be 90 degrees, never a reversal');
    for (const box of [source, target]) {
      const a = points[i - 1], b = points[i];
      const crosses = vector.x === 0
        ? a.x > box.x && a.x < box.x + box.width && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height
        : a.y > box.y && a.y < box.y + box.height && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width;
      assert.equal(crosses, false, 'must not cut through either endpoint card');
    }
    // A path is one unbranched chain: non-adjacent segments cannot cross or overlap.
    for (let j = 1; j < i - 1; j++) {
      const a = points[i - 1], b = points[i], c = points[j - 1], d = points[j];
      const intersects = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) <= Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x))
        && Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) <= Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
      assert.equal(intersects, false, 'must not cross or retrace itself');
    }
  }
}

test('screenshot regression: top-to-top line uses two clean bends with modern above or below default', () => {
  const target = { x: 30, y: 294, width: 175, height: 130 };
  for (const y of [126, 294, 512]) {
    const source = { x: 580, y, width: 200, height: 150 };
    const points = vertices(source, target, 0, 0);
    assertContinuous(points, source, target, 0, 0);
    assert.equal(points.length, 4);
    assert.equal(points[1].y, Math.min(source.y, target.y) - 32);
    assert.equal(points[1].y, points[2].y);
  }
});

test('same-side routing rotates consistently for bottom, left and right ports', () => {
  const source = { x: 0, y: 0, width: 200, height: 150 };
  for (let side = 0; side < 4; side++) {
    const target = { ...source, x: 500, y: 350 };
    const points = vertices(source, target, side, side);
    assertContinuous(points, source, target, side, side);
    assert.equal(points.length, 4);
  }
});

test('close facing cards have no overshooting stubs and aligned ports simplify to one segment', () => {
  const source = { x: 0, y: 0, width: 200, height: 150 };
  for (const gap of [.5, 12, 40, 400]) {
    const target = { ...source, x: 200 + gap };
    const points = vertices(source, target, 1, 3);
    assertContinuous(points, source, target, 1, 3);
    assert.equal(points.length, 2);
    target.y += 30;
    assertContinuous(vertices(source, target, 1, 3), source, target, 1, 3);
  }
});

test('all 16 port directions remain continuous while a node moves above, below and past its peer', () => {
  const source = { x: 0, y: 0, width: 193, height: 144.75 };
  for (const x of [-600, -205, 0, 205, 600]) for (const y of [-500, -157, 0, 157, 500]) {
    if (x === 0 && y === 0) continue;
    const target = { x, y, width: 193, height: 144.75 };
    for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++) for (const fraction of [.2, .5, .8]) {
      assertContinuous(vertices(source, target, s, t, fraction), source, target, s, t, fraction);
    }
  }
});

test('routing is deterministic and only derives geometry without changing saved nodes or ports', () => {
  const source = { x: -150, y: 320, width: 200, height: 150 }, target = { x: 500, y: 0, width: 200, height: 150 };
  const before = structuredClone({ source, target });
  const first = vertices(source, target, 0, 0);
  vertices(source, { ...target, y: 600 }, 0, 0);
  assert.deepEqual(vertices(source, target, 0, 0), first);
  assert.deepEqual({ source, target }, before);
});

test('different card sizes and off-center ports retain the same routing guarantees', () => {
  let seed = 271828;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (let i = 0; i < 500; i++) {
    const source = { x: random() * 200, y: random() * 300, width: 100 + random() * 600, height: 100 + random() * 450 };
    const target = { x: source.x + source.width + 1 + random() * 600, y: random() * 1800 - 900,
      width: 100 + random() * 600, height: 100 + random() * 450 };
    const s = i % 4, t = Math.floor(i / 4) % 4, fraction = .01 + random() * .98;
    assertContinuous(vertices(source, target, s, t, fraction), source, target, s, t, fraction);
  }
});

test('temporary floating-card overlap does not fail the renderer', () => {
  const source = { x: 0, y: 0, width: 700, height: 525 };
  for (const x of [0, 100, 690]) for (const y of [0, 200, 520]) {
    const target = { x, y, width: 200, height: 150 };
    for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++) {
      assert.ok(vertices(source, target, s, t).length >= 2);
    }
  }
});
