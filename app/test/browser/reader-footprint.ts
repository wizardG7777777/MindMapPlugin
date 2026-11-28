import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';

/** Opening and moving a reader must not reroute even a single frame of its edges. */
export async function checkReaderFootprint(page: Page, id: string) {
  const node = page.locator(`article.node[data-node-id="${id}"]`);
  await node.waitFor();
  const before = await node.boundingBox();
  assert.ok(before);
  const checkBounds = (box: typeof before | null) => {
    assert.ok(box);
    // Writing a measured CSS length back to style may round it by a layout subpixel.
    for (const key of ['x', 'y', 'width', 'height'] as const) assert.ok(Math.abs(before[key] - box[key]) < .05, key);
  };
  const capture = await page.evaluateHandle(id => {
    const ids = [...document.querySelectorAll(`section.map article#${CSS.escape(id)} .links a`)].map(a => a.id);
    const paths = ids.map(edge => document.querySelector<SVGPathElement>(`g.edge[data-edge-id="${CSS.escape(edge)}"] .edge-visible`)!);
    if (!paths.length || paths.some(p => !p)) throw Error('Expected rendered outgoing edges');
    const initial = paths.map(p => p.getAttribute('d'));
    const changed: string[] = [];
    const observer = new MutationObserver(records => {
      for (const r of records) if (paths.includes(r.target as SVGPathElement)) changed.push(r.oldValue ?? '');
    });
    observer.observe(document.querySelector('.edges')!, { subtree: true, attributes: true, attributeFilter: ['d'], attributeOldValue: true });
    return { paths, initial, changed, observer };
  }, id);
  try {
    await node.getByRole('button', { name: '展开节点' }).click();
    const shadow = page.locator(`[data-footprint-id="${id}"]`);
    checkBounds(await shadow.boundingBox());
    const reader = await node.boundingBox();
    assert.ok(reader);
    const x = reader.x + reader.width / 3, y = reader.y + 16;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.waitForFunction(() => document.querySelector('.canvas')?.hasAttribute('data-node-dragging'));
    await page.mouse.move(x, y + 90, { steps: 8 }); await page.mouse.up();
    const moved = await node.boundingBox();
    assert.ok(moved && Math.abs(moved.y - reader.y) > 10);
    checkBounds(await shadow.boundingBox());
    await node.getByRole('button', { name: '收起节点' }).click();
    assert.equal(await shadow.count(), 0);
    checkBounds(await node.boundingBox());
    const snapshot = await capture.evaluate(({ paths, initial, changed }) => ({
      original: initial, final: paths.map(p => p.isConnected ? p.getAttribute('d') : null), changed,
    }));
    assert.deepEqual(snapshot.final, snapshot.original);
    assert.deepEqual(snapshot.changed, []);
  } finally {
    await capture.evaluate(({ observer }) => observer.disconnect());
    await capture.dispose();
  }
}
