// Run after npm run build:site. Optional flags: --url=https://mindmap-plugin.vercel.app/ --firefox --screenshots
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser, useFirefox } from '../../app/test/browser/launch.mjs';
import { parseDocument } from '../../app/src/document-codec.ts';
import { RELEASE } from '../../app/src/model.ts';
import { serve } from './server.mjs';

const target = process.argv.find(arg => arg.startsWith('--url='))?.slice(6);
const server = target ? null : await serve();
const url = new URL('?lang=zh-CN#mind-map', target || server.url);
let browser;
try {
  browser = await launchBrowser();
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1520, height: 1180 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(target ? 30000 : 6500);
  const errors = [], writes = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.method());
  });
  await page.goto(url.href);
  const editor = page.frameLocator('#editor');
  const nodes = editor.locator('article.node');
  const root = editor.locator('article[data-node-id="mind-map-1"]');
  const branch = editor.locator('article[data-node-id="mind-map-2"]');
  const action = name => editor.getByRole('menuitem', { name, exact: true });
  const toolbar = name => editor.getByRole('button', { name, exact: true });
  const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const menu = async (node, command, value) => {
    await node.click({ button: 'right' });
    await action(command).click();
    if (value) await editor.getByRole('menuitemradio', { name: value, exact: true }).click();
    await settle();
  };
  let directory;
  if (process.argv.includes('--screenshots')) {
    await mkdir('test-results', { recursive: true });
    directory = await mkdtemp('test-results/showcase-nodes-');
    console.log('Screenshots:', directory);
  }
  const capture = async name => {
    if (directory) await page.locator('#editor').screenshot({ path: join(directory, name + '.png') });
  };
  await editor.locator('[data-embed-view="mind-map"]').waitFor();
  await page.locator('.boot').waitFor({ state: 'hidden' });
  const catalog = await page.evaluate(() => window.mindmapCatalog);
  assert.equal(catalog.release, RELEASE);
  assert.equal(catalog.cliVersion, RELEASE);
  assert.equal(catalog.themes.length, 7);
  assert.notEqual(await editor.locator('.mm-head [aria-label="保存"]').getAttribute('data-save-mode'), 'bound');
  console.log(useFirefox ? 'Firefox' : 'Chromium', url.origin, 'mind-map', RELEASE);

  // Exercise the host's theme switch and inspect the painted titles inside the iframe.
  const painted = () => nodes.evaluateAll(elements => elements.map(node => {
    const title = getComputedStyle(node.querySelector('.node-heading .title'));
    return {
      slot: node.dataset.themeSlot,
      token: node.style.getPropertyValue('--node-theme-color'),
      fill: title.backgroundColor + ' ' + title.backgroundImage,
      border: getComputedStyle(node).borderTopColor,
    };
  }));
  const choose = async id => {
    const index = catalog.themes.findIndex(theme => theme.id === id);
    await page.locator('.theme-more').click();
    await page.locator('[data-tint="' + index + '"]').click();
    await editor.locator('.mm-node-graph[data-palette="' + id + '"] article.node').first().waitFor();
    await settle();
  };
  const colors = new Map();
  for (const {id, colors: palette} of catalog.themes) {
    await choose(id);
    const rows = await painted();
    assert.deepEqual(rows.map(r => r.slot), ['0', '1', '2', '3', '4'], id);
    assert.deepEqual(rows.map(r => r.token), palette.slice(0, 5), id);
    assert.equal(new Set(rows.map(r => r.fill)).size, 5, id + ' distinct title colors');
    colors.set(id, rows);
    if (id === 'ocean' || id === 'miami-night') await capture(id);
  }
  for (let i = 1; i < 5; i++) {
    assert.equal(new Set([...colors.values()].map(rows => rows[i].fill)).size, 7, 'branch ' + i);
  }
  await choose('ocean');
  await menu(branch, '修改颜色', '紫色');
  await choose('sky');
  assert.equal(await branch.getAttribute('data-custom-color'), '#8a5aa0');
  assert.equal((await painted())[1].border, 'rgb(138, 90, 160)');
  await toolbar('主题').click();
  await action('恢复主题配色').click();
  await settle();
  assert.equal(await branch.getAttribute('data-custom-color'), null);
  assert.deepEqual(await painted(), colors.get('sky'));
  console.log('PASS: seven rendered palettes, manual override and restore', [...colors].map(([key, rows]) => [key, rows[1].token]));

  const size = () => root.evaluate(n => {
    const {width, height} = n.getBoundingClientRect();
    return {width, height};
  });
  const drag = async (edge, dx, dy, shot) => {
    await root.hover();
    const grip = root.locator('[data-resize-handle="' + edge + '"]');
    await grip.hover();
    const box = await grip.boundingBox();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 5 });
    await settle();
    if (shot) await capture(shot);
    await page.mouse.up();
    await settle();
    return size();
  };
  const initial = await size();
  const free = await drag('e', 36, 18);
  assert.ok(Math.abs(free.width - initial.width - 36) < 1.1);
  assert.equal(free.height, initial.height);
  await menu(root, '锁定大小');
  await root.hover();
  assert.equal(await root.locator('[data-resize-handle]:visible').count(), 0);
  await root.click({ button: 'right' });
  assert.ok(await action('锁定比例').isDisabled());
  await action('解锁大小').click();
  await root.hover();
  assert.equal(await root.locator('[data-resize-handle]:visible').count(), 8);
  assert.deepEqual(await size(), free);
  console.log('PASS: free resize, lock and unlock', initial, free);

  for (const ratio of ['4:3', '1:1', '3:4', '9:16', '16:9']) {
    await menu(root, '锁定比例', ratio);
    const [w, h] = ratio.split(':').map(Number);
    const before = await size();
    const after = await drag('se', 30, 11, ratio === '16:9' ? 'ratio-drag' : null);
    for (const box of [before, after]) assert.ok(Math.abs(box.width - box.height * w / h) < .1, ratio);
    assert.ok(after.width > before.width && after.height > before.height);
    console.log('PASS:', ratio, before, after);
    if (ratio !== '16:9') {
      await toolbar('撤销').click();
      await toolbar('撤销').click();
      assert.deepEqual(await size(), free);
    }
  }
  await root.click({ button: 'right' });
  await action('锁定比例').click();
  assert.equal(await editor.getByRole('menuitemradio', {name: '16:9'}).getAttribute('aria-checked'), 'true');
  await capture('ratio-menu');
  await page.keyboard.press('Escape');
  await menu(root, '锁定大小');
  const locked = await size();
  await root.locator('.node-body').click();
  const text = '多行内容在卡片内滚动。'.repeat(20);
  await root.locator('.node-body textarea').fill(text);
  await settle();
  assert.deepEqual(await size(), locked);
  assert.ok(await root.locator('.node-body').evaluate(n => n.scrollHeight > n.clientHeight));
  // Download to Playwright's disposable browser context. No user files are linked.
  await editor.locator('summary[aria-label="文件"]').click();
  const pending = page.waitForEvent('download');
  await editor.locator('.mm-file-panel button').filter({hasText: '导出独立 HTML'}).click();
  const doc = parseDocument(await readFile(await (await pending).path(), 'utf8'));
  const sizeOnDisk = doc.views.find(v => v.id === 'mind-map').layout.cards['mind-map-1'].size;
  assert.equal(sizeOnDisk.locked, true);
  assert.equal(sizeOnDisk.ratio, '16:9');
  assert.equal(doc.datasets.find(d => d.id === 'mind-map').rows[0].values.card, text);
  assert.ok(doc.resources.scripts[0].endsWith('/runtime/' + RELEASE + '/app.js'));
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log('PASS: stable long text, standalone export and no server writes', sizeOnDisk);
} finally {
  await browser?.close();
  server?.close();
}
