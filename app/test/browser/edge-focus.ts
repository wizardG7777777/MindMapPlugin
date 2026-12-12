import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';

/** Exercise both focusable parts of an edge with actual mouse and keyboard input. */
export async function checkEdgeDismissal(page: Page, id: string) {
  const edge = page.locator(`g.edge[data-edge-id="${id}"]`);
  const button = edge.locator('g[role="button"]');
  const label = page.locator(`[data-edge-id="${id}"] .edge-label-text`);
  await label.waitFor();
  const linePoint = await edge.locator('.edge-hit').evaluate(el => {
    const path = el as unknown as SVGPathElement;
    for (let i = 1; i < 40; i++) {
      const p = path.getPointAtLength(path.getTotalLength() * i / 40).matrixTransform(path.getScreenCTM()!);
      if (document.elementFromPoint(p.x, p.y) === path) return { x: p.x, y: p.y };
    }
    throw Error('未找到可点击的连线段');
  });
  const blank = await page.locator('.canvas').evaluate(canvas => {
    for (let y = 40; y < innerHeight; y += 30) for (let x = 40; x < innerWidth; x += 30) {
      if (document.elementFromPoint(x, y) === canvas) return { x, y };
    }
    throw Error('未找到可点击的空白画布');
  });
  for (const select of [
    () => page.mouse.click(linePoint.x, linePoint.y),
    () => label.click(),
  ]) {
    await select();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await page.mouse.click(blank.x, blank.y);
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.edge-endpoint').count(), 0);
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[data-edge-id]')), false, '空白点击后键盘焦点仍停在已取消选中的连线上');
    await page.keyboard.press('F2');
    assert.equal(await page.getByRole('textbox', { name: '连线说明' }).count(), 0);
    await page.keyboard.press('Delete');
    assert.equal(await edge.count(), 1);
  }
  // Tab back from the label to the line and use the app's keyboard focus indicator.
  await button.focus();
  await page.keyboard.press('Tab');
  assert.ok(await label.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await button.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
  assert.equal(await edge.locator('.edge-focus-outline').evaluate(el => getComputedStyle(el).stroke), 'rgb(40, 120, 232)');
  await page.keyboard.press('Enter');
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: '连线说明', exact: true }).waitFor();
  await page.mouse.click(blank.x, blank.y);
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.getByRole('textbox', { name: '连线说明' }).count(), 0);
}
