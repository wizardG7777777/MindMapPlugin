// Run with npm run test:save-browser, or use --firefox for the download path.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser, useFirefox } from './launch.mjs';
import { parseGraph, RELEASE, serializeGraph } from '../../src/model.ts';
import { checkEdgeDismissal } from './edge-focus.ts';
import { checkReaderFootprint } from './reader-footprint.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const work = await realpath(await mkdtemp(join(tmpdir(), 'mindmap-save-')));
const target = join(work, '测试图.html');
const runtime = resolve(repo, 'dist/html/runtime', RELEASE);
const mixed = process.argv.includes('--mixed');
const fixturePath = mixed ? 'undirected-edges/mixed.html' : 'context-menu-editing/shape-fixture.html';
const graph = parseGraph(await readFile(join(repo, 'verification', fixturePath), 'utf8')).graph;
const selector = '[data-edge-id="' + (mixed ? 'review' : 'plan-current') + '"] .edge-label-text';
graph.resources = { css: [pathToFileURL(join(runtime, 'app.css')).href], scripts: [pathToFileURL(join(runtime, 'app.js')).href] };
await writeFile(target, serializeGraph(graph));
const diskLabel = source => {
  const saved = parseGraph(source).graph;
  if (mixed) assert.deepEqual(saved.nodes.flatMap(n => n.edges.map(e => [e.id, e.direction])),
    graph.nodes.flatMap(n => n.edges.map(e => [e.id, e.direction])));
  return saved.nodes[0].edges[0].label;
};
const launcher = spawn(process.execPath, [resolve(repo, 'dist/html/open-editable.mjs'), target], { stdio: ['ignore', 'pipe', 'inherit'] });
const lines = createInterface({ input: launcher.stdout });
let browser;
try {
  const { value } = await lines[Symbol.asyncIterator]().next();
  const { placement, target: request } = JSON.parse(value);
  assert.equal(placement, 'right'); assert.equal(request.type, 'browser');
  browser = await launchBrowser();
  const page = await browser.newPage();
  const edit = async (tab, value) => {
    await tab.locator(selector).dblclick();
    await tab.getByRole('textbox', { name: '连线说明' }).fill(value);
  };
  const save = async (tab, shortcut) => {
    const saved = tab.waitForEvent('console', { predicate: msg => msg.text().includes('"reason":"saved"') });
    if (shortcut) await tab.keyboard.press('Meta+s');
    else await tab.getByRole('button', { name: '保存', exact: true }).click();
    await saved;
    await tab.locator(selector).waitFor();
    assert.equal(await tab.locator('.warnings').count(), 0);
  };
  await page.addInitScript(() => {
    window.showOpenFilePicker = window.showSaveFilePicker = () => { throw Error('unexpected picker'); };
  });
  await page.goto(request.url);
  await checkReaderFootprint(page, mixed ? 'design' : 'theme-plan');
  await checkEdgeDismissal(page, mixed ? 'review' : 'plan-current');
  for (const [value, shortcut] of [['按钮写回', false], ['快捷键写回', true]]) {
    await edit(page, value);
    assert.equal(await page.locator('.warnings').count(), 0);
    await save(page, shortcut);
    assert.equal(diskLabel(await readFile(target, 'utf8')), value);
  }
  await page.close();

  if (useFirefox) {
    const ordinary = await browser.newPage({acceptDownloads:true});
    await ordinary.goto(pathToFileURL(target).href);
    await ordinary.getByText(/会下载 HTML 副本/).waitFor();
    await edit(ordinary, '普通文件草稿');
    const pending = ordinary.waitForEvent('download');
    await ordinary.keyboard.press('Control+s');
    const downloaded = await pending;
    assert.equal(diskLabel(await readFile(await downloaded.path(), 'utf8')), '普通文件草稿');
    assert.equal(diskLabel(await readFile(target, 'utf8')), '快捷键写回');
    await ordinary.close();
    console.log('Firefox bound saves, focus and download of edited edge labels passed.');
  } else {
    const ordinary = await browser.newPage();
    await ordinary.goto(pathToFileURL(target).href);
    await ordinary.getByText('首次保存需要授权写入原文件。').waitFor();
    await edit(ordinary, '普通文件草稿');
    await ordinary.evaluate(() => {
      window.picks=0;
      window.showSaveFilePicker = window.showOpenFilePicker = async () => { window.picks++;throw new DOMException('cancel', 'AbortError'); };
    });
    await ordinary.keyboard.press('Meta+s');
    await ordinary.getByRole('dialog',{name:'允许写回原文件'}).waitFor();
    assert.equal(await ordinary.evaluate(()=>window.picks),0);
    await ordinary.getByRole('button',{name:'取消'}).click();
    assert.equal(diskLabel(await readFile(target,'utf8')),'快捷键写回');
    // The modal takes focus and commits the label to the in-memory graph.
    assert.equal(await ordinary.locator(selector).innerText(),'普通文件草稿');
    await ordinary.locator(selector).dblclick();
    assert.equal(await ordinary.getByRole('textbox', { name: '连线说明' }).inputValue(), '普通文件草稿');
    await ordinary.close();

    // Chrome exposes origin-private file handles on localhost, but not on file URLs.
    // Serve the same HTML and runtime to this isolated test origin for the destination-picker cases.
    const entry = 'http://localhost/maps/图.html';
    const fixture = { ...graph, resources: { css: [`../runtime/${RELEASE}/app.css`], scripts: [`../runtime/${RELEASE}/app.js`] } };
    for (const existing of [false, true]) {
      const tab = await browser.newPage();
      await tab.route('http://localhost/**', async route => {
        const path = decodeURIComponent(new URL(route.request().url()).pathname);
        if (path === '/maps/图.html') return route.fulfill({ contentType: 'text/html', body: serializeGraph(fixture) });
        for (const [name, type] of [['app.js', 'application/javascript'], ['app.css', 'text/css']]) {
          if (path === `/runtime/${RELEASE}/${name}`) return route.fulfill({ path: join(runtime, name), contentType: type });
        }
        await route.abort();
      });
      await tab.goto(entry);
      await tab.getByText('这是一个临时图，需要选定一个位置保存。').waitFor();
      // Replace the native location dialog only. The editor writes and restores a
      // real browser FileSystemFileHandle, including its IndexedDB serialization.
      await tab.evaluate(async existing => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('另一目录', { create: true });
        const file = await dir.getFileHandle('自选名称.html', { create: true });
        if (existing) {
          const writer = await file.createWritable(); await writer.write('覆盖前的内容'); await writer.close();
        }
        window.testDestination = file;
        window.pickerCalls = 0;
        window.showSaveFilePicker = async () => {
          if (++window.pickerCalls === 1) throw new DOMException('cancel', 'AbortError');
          return file;
        };
      }, existing);
      await edit(tab, '临时图草稿');
      await tab.keyboard.press('Meta+s');
      assert.equal(await tab.getByRole('textbox', { name: '连线说明' }).inputValue(), '临时图草稿');
      await save(tab, false);
      const readDestination = () => tab.evaluate(async () => (await window.testDestination.getFile()).text());
      assert.equal(diskLabel(await readDestination()), '临时图草稿');
      await edit(tab, '继续原地保存'); await save(tab, true);
      assert.equal(await tab.evaluate(() => window.pickerCalls), 2);
      const savedHTML = await readDestination();
      assert.equal(diskLabel(savedHTML), '继续原地保存');
      assert.equal(diskLabel(await readFile(target, 'utf8')), '快捷键写回');
      const otherDir = join(work, existing ? '覆盖' : '新建');
      await mkdir(otherDir);
      const copy = join(otherDir, '自选名称.html');
      await writeFile(copy, savedHTML); // Reopen the exact saved bytes outside the original folder.
      await tab.goto(pathToFileURL(copy).href);
      await tab.locator(selector).filter({ hasText: '继续原地保存' }).waitFor();
      assert.ok(await tab.locator('article.node').first().evaluate(el => getComputedStyle(el).position === 'absolute'));
      await tab.close();
    }
    console.log('通过：编辑打开请求、按钮与 Cmd+S 的原文件读回、临时图取消/新建/覆盖、持续写回及跨目录重开。');
  }
} finally {
  await browser?.close();
  const stopped = launcher.exitCode !== null || launcher.signalCode !== null ? Promise.resolve() : once(launcher, 'exit');
  launcher.kill(); await stopped;
  await rm(work, { recursive: true, force: true });
}
