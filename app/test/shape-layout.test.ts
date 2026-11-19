import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPE_LAYOUTS, type ReadingShape } from '../src/shape-layout.ts';

const sizes: Record<ReadingShape, number[]> = { diamond: [320, 420, 576], circle: [288, 320, 480], parallelogram: [288, 420, 544] };
function inside(shape: ReadingShape, x: number, y: number) {
  if (shape === 'diamond') return Math.abs(x - .5) + Math.abs(y - .5) <= .49 + 1e-9;
  if (shape === 'circle') return (x - .5) ** 2 + (y - .5) ** 2 <= .49 ** 2 + 1e-9;
  const left = .19 - (y - .01) * .18 / .98;
  return y >= .01 && y <= .99 && x >= left - 1e-9 && x <= left + .8 + 1e-9;
}

test('shape-specific reading regions stay within the actual contour at minimum and maximum card sizes', () => {
  for (const [shape, widths] of Object.entries(sizes) as [ReadingShape, number[]][]) for (const width of widths) {
    const height = shape === 'circle' ? width : width * .75, layout = SHAPE_LAYOUTS[shape];
    for (const region of [layout.title, layout.body]) {
      const left = region.x + (region.insetLeft ?? 0) / width;
      const right = region.x + region.width - (region.insetRight ?? 0) / width;
      for (const x of [left, right]) for (const y of [region.y, region.y + region.height]) {
        assert.ok(inside(shape, x, y), `${shape} ${width}px: reading corner ${x},${y} must remain inside`);
      }
      assert.ok((right - left) * width >= 96, 'room for ordinary title/body words without reducing type');
    }
    assert.ok(layout.title.height * height >= 28, 'one complete 20px title line fits');
    assert.ok(layout.body.height * height >= 70.4, 'two 16px body lines plus paragraph spacing fit');
    assert.ok(layout.title.y + layout.title.height <= layout.cap + 1e-9, 'title stays within its colored cap');
    assert.ok(layout.body.y > layout.cap, 'body starts below the colored cap');
  }
});

test('the 26px expand button stays inside each shape and does not cover the title or body', () => {
  for (const [shape, widths] of Object.entries(sizes) as [ReadingShape, number[]][]) for (const width of widths) {
    const height = shape === 'circle' ? width : width * .75, layout = SHAPE_LAYOUTS[shape];
    const cx = layout.button.x * width, cy = layout.button.y * height;
    for (let step = 0; step < 360; step++) {
      const angle = step * Math.PI / 180;
      assert.ok(inside(shape, (cx + 13 * Math.cos(angle)) / width, (cy + 13 * Math.sin(angle)) / height), `${shape}: button clips contour`);
    }
    for (const region of [layout.title, layout.body]) {
      const left = region.x * width + (region.insetLeft ?? 0), right = (region.x + region.width) * width - (region.insetRight ?? 0);
      const top = region.y * height, bottom = (region.y + region.height) * height;
      assert.ok(cx + 13 <= left || cx - 13 >= right || cy + 13 <= top || cy - 13 >= bottom, `${shape}: button overlaps reading region`);
    }
  }
});
