import test from 'node:test';
import assert from 'node:assert/strict';
import { floatingCardPosition, layoutNodeSizes, expandedWidthRange, fitMeasuredNodes, mergeRelocations, resolveMeasuredLayout, restoreRelocations, sameSizes } from '../src/card-geometry.ts';

test('expanded cards cover over half the viewport at different canvas scales and window sizes', () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 750, height: 988 }, { width: 1920, height: 1080 }]) {
    for (const scale of [0.25, 0.67409, 1, 2]) {
      const range = expandedWidthRange(viewport, scale);
      const width = range.min * scale, height = width * 3 / 4;
      assert.ok(width * height / (viewport.width * viewport.height) > 0.5);
      assert.ok(width <= viewport.width - 32 && height <= viewport.height - 32);
      assert.ok(range.min <= range.max);
      const largestWidth = range.max * scale;
      assert.ok(largestWidth <= viewport.width - 32 + 1e-9);
      assert.ok(largestWidth * 3 / 4 <= viewport.height - 32 + 1e-9);
    }
  }
});

test('extreme window shapes use the largest fully visible 4:3 card instead of clipping or distortion', () => {
  for (const viewport of [{ width: 320, height: 1000 }, { width: 2400, height: 400 }]) {
    const range = expandedWidthRange(viewport, 0.5);
    assert.equal(range.min, range.max);
    const width = range.min * 0.5, height = width * 3 / 4;
    assert.ok(width <= viewport.width - 32 && height <= viewport.height - 32);
    assert.ok(width === viewport.width - 32 || Math.abs(height - (viewport.height - 32)) < 1e-9);
  }
});

test('floating reading position leaves the graph view intact and fits within the viewport', () => {
  const viewport = { width: 1280, height: 720 };
  const view = { x: 40, y: 80, scale: 0.67409 };
  const width = expandedWidthRange(viewport, view.scale).min;
  const size = { width, height: width * 3 / 4 };
  const position = floatingCardPosition(size, viewport, view, 100);
  assert.equal(view.y + position.y * view.scale, 100);
  assert.ok(view.y + (position.y + size.height) * view.scale <= viewport.height - 16);
  assert.ok(Math.abs(view.x + (position.x + size.width / 2) * view.scale - viewport.width / 2) < 1e-9);
  assert.deepEqual(view, { x: 40, y: 80, scale: 0.67409 });
});

test('long floating content keeps the collapse control below the shell', () => {
  const viewport = { width: 1280, height: 720 }, scale = 0.67409, topClearance = 79;
  const range = expandedWidthRange(viewport, scale, topClearance);
  const size = { width: range.max, height: range.max * 3 / 4 };
  const view = { x: 40, y: 80, scale };
  const position = floatingCardPosition(size, viewport, view, topClearance);
  assert.ok(view.y + position.y * scale >= topClearance - 1e-9);
  assert.ok(view.y + (position.y + size.height) * scale <= 704 + 1e-9);
});

test('expansion and resized reading content do not displace any graph nodes', () => {
  const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 220, y: 0 }, { id: 'c', x: 440, y: 0 }];
  const before = structuredClone(nodes);
  const collapsed = new Map(nodes.map(node => [node.id, { width: 192, height: 144 }]));
  const measured = new Map(collapsed);
  measured.set('a', { width: 800, height: 600 });
  const footprints = new Map([['a', collapsed.get('a')!]]);
  assert.deepEqual(resolveMeasuredLayout(nodes, layoutNodeSizes(measured, footprints), 'a'), []);
  measured.set('a', { width: 1200, height: 900 });
  measured.set('b', { width: 800, height: 600 }); footprints.set('b', collapsed.get('b')!);
  assert.deepEqual(resolveMeasuredLayout(nodes, layoutNodeSizes(measured, footprints), 'b'), []);
  assert.deepEqual(resolveMeasuredLayout(nodes, layoutNodeSizes(collapsed, new Map())), []);
  assert.deepEqual(nodes, before);
  assert.equal(measured.get('a')!.width, 1200);
});

test('floating drag clamps temporary positions without mutating the view or keeping removed footprints', () => {
  const size = { width: 800, height: 600 }, viewport = { width: 1280, height: 720 };
  const view = { x: 100, y: 80, scale: 1 };
  for (const offset of [{ x: -9999, y: -9999 }, { x: 9999, y: 9999 }]) {
    const position = floatingCardPosition(size, viewport, view, 80, offset);
    assert.ok(position.x + view.x >= 16 && position.x + view.x + size.width <= 1264);
    assert.ok(position.y + view.y >= 80 && position.y + view.y + size.height <= 704);
  }
  assert.deepEqual(view, { x: 100, y: 80, scale: 1 });
  assert.equal(layoutNodeSizes(new Map(), new Map([['deleted', size]])).size, 0);
});

test('content-size changes keep the active card anchored and move only colliding neighbors', () => {
  const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 220, y: 0 }, { id: 'c', x: 900, y: 0 }];
  const before = structuredClone(nodes);
  const small = new Map(nodes.map(n => [n.id, { width: 192, height: 144 }]));
  assert.deepEqual(resolveMeasuredLayout(nodes, small), []);
  const larger = new Map(small); larger.set('a', { width: 320, height: 240 });
  const changes = resolveMeasuredLayout(nodes, larger, 'a');
  assert.deepEqual(changes, [{ id: 'b', before: { x: 220, y: 0 }, after: { x: 332, y: 0 } }]);
  assert.deepEqual(nodes, before);
  assert.deepEqual(resolveMeasuredLayout(nodes, larger, 'b').map(c => c.id), ['a']);
});

test('shrinking does not compact the graph and fractional sizes are respected', () => {
  const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 400.5, y: 0 }];
  const sizes = new Map([['a', { width: 388.5, height: 291.375 }], ['b', { width: 192, height: 144 }]]);
  assert.deepEqual(resolveMeasuredLayout(nodes, sizes), []);
  sizes.set('a', { width: 389, height: 291.75 });
  assert.equal(resolveMeasuredLayout(nodes, sizes)[0].after.x, 401);
  sizes.set('a', { width: 192, height: 144 });
  assert.deepEqual(resolveMeasuredLayout(nodes, sizes), []);
});

test('fit uses measured bounds including negative coordinates and handles an empty graph', () => {
  assert.deepEqual(fitMeasuredNodes([], new Map(), { width: 800, height: 600 }), { x: 400, y: 300, scale: 1 });
  const nodes = [{ id: 'a', x: -300, y: -150 }, { id: 'b', x: 100, y: 100 }];
  const sizes = new Map([['a', { width: 192, height: 144 }], ['b', { width: 640, height: 480 }]]);
  const view = fitMeasuredNodes(nodes, sizes, { width: 800, height: 600 });
  assert.equal(view.scale, Math.min(1, 620 / 1040, 440 / 730));
  for (const node of nodes) {
    const size = sizes.get(node.id)!;
    assert.ok(view.x + node.x * view.scale >= 0);
    assert.ok(view.y + node.y * view.scale >= 0);
    assert.ok(view.x + (node.x + size.width) * view.scale <= 800);
    assert.ok(view.y + (node.y + size.height) * view.scale <= 600);
  }
});

test('one collapsed-content edit coalesces its layout changes into one reversible result', () => {
  const changes = mergeRelocations([{ id: 'b', before: { x: 200, y: 0 }, after: { x: 320, y: 0 } }],
    [{ id: 'b', before: { x: 320, y: 0 }, after: { x: 400, y: 0 } }]);
  assert.deepEqual(changes, [{ id: 'b', before: { x: 200, y: 0 }, after: { x: 400, y: 0 } }]);
  const nodes = [{ id: 'b', x: 400, y: 0 }]; restoreRelocations(nodes, changes);
  assert.deepEqual(nodes, [{ id: 'b', x: 200, y: 0 }]);
  assert.deepEqual(mergeRelocations(changes, [{ id: 'b', before: { x: 400, y: 0 }, after: { x: 200, y: 0 } }]), []);
});

test('geometry undo preserves independent later changes and never recreates a deleted node', () => {
  const nodes = [{ id: 'b', x: 500, y: 100 }];
  restoreRelocations(nodes, [
    { id: 'b', before: { x: 200, y: 0 }, after: { x: 400, y: 0 } },
    { id: 'removed', before: { x: 0, y: 0 }, after: { x: 200, y: 0 } },
  ]);
  assert.deepEqual(nodes, [{ id: 'b', x: 500, y: 100 }]);
  assert.ok(sameSizes(new Map([['b', { width: 192, height: 144 }]]), new Map([['b', { width: 192, height: 144 }]])));
  assert.ok(!sameSizes(new Map([['b', { width: 192, height: 144 }]]), new Map([['b', { width: 256, height: 192 }]])));
});
