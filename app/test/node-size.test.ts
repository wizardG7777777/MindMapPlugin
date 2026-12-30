import assert from 'node:assert/strict';
import test from 'node:test';
import { fitNodeRatio, NODE_RATIOS, RESIZE_HANDLES, resizeNode, validNodeSize, type ResizeHandle } from '../src/node-size.ts';

const origin = { x: -255.25, y: 44.5 };
const start = { width: 320, height: 180 };
const close = (a: number, b: number) => assert.ok(Math.abs(a-b)<1e-7, `${a} ≠ ${b}`);

test('free edges ignore transverse motion and changing a corner keeps its opposite corner fixed', () => {
  const delta = {x: 55.75, y: -25.25};
  assert.deepEqual(resizeNode(origin, start, 'w', delta), {
    x: -199.5, y: 44.5, size: {width: 264.25, height: 180},
  });
  assert.deepEqual(resizeNode(origin, start, 'sw', delta), {
    x: -199.5, y: 44.5, size: {width: 264.25, height: 154.75},
  });
  assert.deepEqual(resizeNode(origin, start, 'ne', delta), {
    x: -255.25, y: 19.25, size: {width: 375.75, height: 205.25},
  });
  assert.deepEqual(resizeNode(origin, start, 's', delta), { ...origin, size: {width: 320, height: 154.75} });
});

test('five presets keep area and center; all eight grips preserve their anchors even at the limits', () => {
  for (const ratio of NODE_RATIOS) {
    const frame = fitNodeRatio(origin, start, ratio), size = frame.size;
    close(frame.x + size.width/2, origin.x + start.width/2);
    close(frame.y + size.height/2, origin.y + start.height/2);
    close(size.width * size.height, start.width * start.height);
    for (const handle of Object.keys(RESIZE_HANDLES) as ResizeHandle[]) {
      const x = handle.includes('w') ? 1 : handle.includes('e') ? 0 : .5;
      const y = handle.includes('n') ? 1 : handle.includes('s') ? 0 : .5;
      for (const step of [-30000, -45.25, 63.75, 30000]) {
        const delta = { x: step * (1-2*x), y: step * (1-2*y) };
        const next = resizeNode(frame, size, handle, delta);
        assert.ok(validNodeSize(next.size));
        assert.equal(next.size.ratio, ratio);
        assert.equal(next.size.width > size.width, step > 0);
        close(next.x + next.size.width*x, frame.x + size.width*x);
        close(next.y + next.size.height*y, frame.y + size.height*y);
      }
    }
  }
});

test('invalid manual sizes and ratios are rejected', () => {
  assert.ok(validNodeSize(start));
  for (const value of [{ width: 127 }, {height: 79}, {height: 4097}, {width: 4097}, {ratio: '3:2'},
    {ratio: '4:3'}, {ratio: null}, {locked: 'true'}, {x: 0}]) {
    assert.equal(validNodeSize({...start, ...value}), false);
  }
});
