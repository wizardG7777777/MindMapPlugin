import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { standalone } from '../../scripts/document-resources.ts';
import { serializeDocument } from '../../src/document-codec.ts';
import { launchBrowser } from './launch.mjs';
import { makeGraphDoc, checkGraphFit } from './graph-fit-checks.mjs';

async function checkTools(page) {
  const slider = page.locator('.zoom-control input');
  for (const [width, percent] of [[912,72], [912,400], [480,100], [320,1], [280,72], [912,72]]) {
    await page.setViewportSize({width, height:996});
    await slider.fill(String(percent));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await slider.getAttribute('aria-valuetext'), percent + '%');
    const { zoom, value, home, find, left, alpha } = await page.locator('.navigation-tools').evaluate(nav => {
      const rect = el => el.getBoundingClientRect().toJSON();
      const [label,home,find] = nav.children;
      // The apparent collision was a card title visible through the transparent gap.
      const context = document.createElement('canvas').getContext('2d');
      context.fillStyle = getComputedStyle(nav).backgroundColor;
      context.fillRect(0,0,1,1);
      return {zoom:rect(label), value:rect(label.querySelector('.zoom-value')), home:rect(home), find:rect(find),
        left:rect(document.querySelector('.toolbar')).right, alpha:context.getImageData(0,0,1,1).data[3]};
    });
    assert.equal(alpha,255,'Canvas text must not show through the navigation bar');
    assert.ok(value.right <= zoom.right - 8 && value.left > zoom.left);
    for (const box of [zoom,home,find]) assert.ok(box.left > left && box.right <= width);
    assert.ok(home.right + 5 <= find.left);
    // Native slider heights differ between Chrome and Firefox. Compare row centers.
    if (width === 912) assert.ok(zoom.right + 5 <= home.left && Math.abs(zoom.top+zoom.height/2-home.top-home.height/2) < 1);
    else assert.ok(zoom.bottom + 5 <= home.top && home.top === find.top);
  }
}

const browser = await launchBrowser();
const work = await mkdtemp(join(tmpdir(), 'mindmap-viewport-'));
try {
  process.env.MINDMAP_DATA_HOME = join(work, 'profile');
  const file = join(work, 'graph.html'), output = join(work, 'standalone.html');
  await writeFile(file, serializeDocument(makeGraphDoc()));
  await standalone(file, output);
  const body = await readFile(output);
  const page = await browser.newPage({viewport:{width:912,height:996}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  // ResizeObserver loop errors are dispatched to window, not always to Playwright's pageerror.
  await page.addInitScript(() => window.addEventListener('error', e => {
    if (e.message?.includes('ResizeObserver')) console.error(e.message);
  }));
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({contentType:'text/html; charset=utf-8', body}) : route.fulfill({status:204}));
  await page.goto('http://localhost/standalone.html');
  await page.locator('article.node').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await checkGraphFit(page);
  await checkTools(page);
  assert.deepEqual(errors, []);
  console.log('Graph fit, zoom controls and resize notifications passed.');
} finally {
  await browser.close();
  await rm(work,{recursive:true,force:true});
}
