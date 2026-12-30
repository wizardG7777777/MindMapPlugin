import test from 'node:test';
import assert from 'node:assert/strict';
import { floatingCardPosition, layoutNodeSizes, readerLimits, fitMeasuredNodes, mergeRelocations, resolveMeasuredLayout, restoreRelocations, sameSizes } from '../src/card-geometry.ts';

test('reader fits the free pane and keeps its screen dimensions across zoom levels', () => {
  const pane = { width: 760, height: 620, leftClearance: 104, topClearance: 90 };
  const limits = readerLimits(pane, 1);
  assert.ok(limits.width <= 640 && limits.maxHeight <= 514);
  assert.equal(limits.width / limits.maxHeight, 4 / 3);
  assert.deepEqual(readerLimits(pane, .25), { width: limits.width * 4, maxHeight: limits.maxHeight * 4 });
});

test('oversized readers start below the shell and can be dragged to the far edge', () => {
  const size = { width: 1940, height: 1000 }, viewport = { width: 640, height: 480 };
  const view = { x: 0, y: 0, scale: 1 };
  assert.deepEqual(floatingCardPosition(size, viewport, view, 80), { x: 16, y: 80 });
  const end = floatingCardPosition(size, viewport, view, 80, { x: -9999, y: -9999 });
  assert.equal(end.x + size.width, viewport.width - 16);
  assert.equal(end.y + size.height, viewport.height - 16);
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

test('a narrow split pane reserves proportional margins and keeps the entire graph in view', () => {
  const nodes = [{ id: 'a', x: -200, y: -100 }, { id: 'b', x: 600, y: 400 }];
  const sizes = new Map(nodes.map(n => [n.id, { width: 200, height: 150 }]));
  const viewport = { width: 160, height: 120 };
  const { x, y, scale } = fitMeasuredNodes(nodes, sizes, viewport);
  assert.ok(scale >= 0.08);
  for (const n of nodes) {
    assert.ok(x + n.x * scale >= 0 && x + (n.x + 200) * scale <= viewport.width);
    assert.ok(y + n.y * scale >= 0 && y + (n.y + 150) * scale <= viewport.height);
  }
});

test('restored zoom overrides fit, centers the graph, and works with empty maps', () => {
  const viewport = { width: 800, height: 600 };
  const nodes = [{ id: 'a', x: 100, y: 20 }, { id: 'b', x: 1900, y: 20 }];
  const sizes = new Map(nodes.map(n => [n.id, { width: 100, height: 60 }]));
  const view = fitMeasuredNodes(nodes, sizes, viewport, 1.75);
  assert.equal(view.scale, 1.75);
  assert.equal(view.x + 1050 * view.scale, 440);
  assert.equal(view.y + 50 * view.scale, 340);
  assert.deepEqual(fitMeasuredNodes([], new Map(), viewport, 0.8), { scale: 0.8, x: 400, y: 300 });
});

test('workspace zoom fits measured cards between the tools and the far edges on first open', () => {
  const nodes = [{ id: 'a', x: -700, y: -600 }, { id: 'b', x: 1200, y: 600 }];
  const sizes = new Map(nodes.map(n => [n.id, { width: 260, height: 120 }]));
  const area = { width: 912, height: 996, leftClearance: 100, topClearance: 156 };
  for (const height of [996, 550]) {
    const fit = fitMeasuredNodes(nodes, sizes, { ...area, height }, .72);
    assert.equal(fit.scale, Math.min((912-100-16)/2160, (height-156-16)/1320));
    assert.ok(fit.x - 700*fit.scale >= 100-1e-6 && fit.x + 1460*fit.scale <= 912-16+1e-6);
    assert.ok(fit.y - 600*fit.scale >= 156-1e-6 && fit.y + 720*fit.scale <= height-16+1e-6);
  }
  assert.equal(fitMeasuredNodes(nodes, sizes, area, .2).scale, .2);
  assert.equal(fitMeasuredNodes(nodes, sizes, area, .97, true).scale, .97);
  assert.equal(fitMeasuredNodes(nodes.slice(0,1), sizes, area, 1.75).scale, 1.75);
});
