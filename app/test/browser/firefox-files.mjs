// Direct file://, the actual Firefox file input and download manager, and the HTTP editor.
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { firefox } from 'playwright-core';
import { charts } from '../../scripts/chart-api.ts';
import { bindFile } from '../../scripts/bind-file.ts';
import { parseGraph, RELEASE } from '../../src/model.ts';
import { parseDocument } from '../../src/document-codec.ts';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'mindmap-firefox-'));
const source=join(dir,'maps','组织架构 #1.html');
const downloads=join(dir,'下载');
const browser=await firefox.launch();
const errors=[];
async function open(url) {
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1500,height:820}});
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('.mm-head,article.node').first().waitFor();
  return page;
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function download(page,action,name) {
  const pending=page.waitForEvent('download');
  await action();
  const file=await pending;
  assert.equal(file.suggestedFilename(),name);
  const path=join(downloads,name);
  await file.saveAs(path);
  const html=await readFile(path,'utf8');
  assert.doesNotMatch(html,/mindmap-session|127\.0\.0\.1|data-mindmap-|blob:|\/[0-9a-f]{64}\//);
  return {url:pathToFileURL(path).href,html};
}
async function choose(page,file) {
  const pending=page.waitForEvent('filechooser');
  await button(page,'打开其他图').click();
  const chooser=await pending;
  if(file)await chooser.setFiles(file);
  else await chooser.element().evaluate(el=>el.dispatchEvent(new Event('cancel')));
  await page.locator('input[type=file]').waitFor({state:'detached'});
}
try {
  await mkdir(join(dir,'maps'));
  await mkdir(downloads);
  await cp(join(root,'runtime',RELEASE),join(dir,'runtime',RELEASE),{recursive:true});
  await cp(join(root,'maps','org.html'),source);
  const original=await readFile(source,'utf8');
  const page=await open(pathToFileURL(source).href);
  const save=button(page,'保存');
  assert.equal(await save.getAttribute('data-save-mode'),'download');
  assert.equal(await page.evaluate(()=>typeof window.showSaveFilePicker),'undefined');
  await page.locator('[data-plan-row="g5"]').click({position:{x:7,y:6}});
  await page.locator('select[aria-label="插入"]').selectOption('add');
  await page.locator('.plan-tree strong').filter({hasText:'新子项'}).waitFor();
  const first=await download(page,()=>save.click(),'组织架构 #1.html');
  const doc=parseDocument(first.html);
  const added=doc.datasets[0].rows.find(row=>row.values.label==='新子项');
  assert.ok(added && doc.relations.some(r=>r.source==='g5' && r.target===added.id));
  assert.equal(doc.assetBase,pathToFileURL(join(dir,'maps')+'/').href);
  assert.equal(await save.getAttribute('data-save-mode'),'download');
  assert.equal(await readFile(source,'utf8'),original);
  const reopened=await open(first.url);
  assert.equal(await reopened.locator('.plan-tree strong').count(),8);
  assert.equal(await reopened.locator('.mm-head').evaluate(el=>getComputedStyle(el).display),'flex');
  await reopened.close();
  await button(page,'撤销').click();
  assert.equal(await page.locator('.plan-tree strong').count(),7);
  await page.locator('.mm-title').click();
  const field=page.locator('.mm-inline input');
  await field.fill('快捷键保存');
  const second=await download(page,()=>field.press('Control+s'),'组织架构 #1.html');
  assert.equal(parseDocument(second.html).views[0].name,'快捷键保存');
  await choose(page,null);
  await choose(page,{name:'invalid.html',mimeType:'text/html',buffer:Buffer.from('<p>invalid</p>')});
  await page.locator('.mm-message.is-error').waitFor();
  assert.equal(await page.locator('.mm-title').innerText(),'快捷键保存');
  console.log('Firefox direct HTML: added child, download, reopen, undo, Ctrl+S, cancel and invalid input passed.');

  await choose(page,join(root,'maps','minimal.html'));
  await page.locator('.node-heading .title').first().click();
  const title=page.locator('.node-heading textarea');
  await title.fill('旧图编辑');
  const old=await download(page,()=>title.press('Control+s'),'minimal.html');
  assert.equal(parseGraph(old.html,false).graph.nodes[0].title,'旧图编辑');
  const legacy=await open(old.url);
  await legacy.locator('.node-heading .title').getByText('旧图编辑',{exact:true}).waitFor();
  await legacy.close();
  await page.close();
  console.log('Firefox imported legacy graph: file input, edited title and independent reopen passed.');

  const session=await charts.open(source);
  try {
    const editor=await open(session.url);
    assert.equal(await button(editor,'保存').getAttribute('data-save-mode'),'bound');
    await choose(editor,join(root,'maps','studio.html'));
    await editor.locator('[data-save-mode="download"]').waitFor();
    const other=await download(editor,()=>button(editor,'保存').click(),'studio.html');
    assert.equal(parseDocument(other.html).views.length,24);
    assert.equal(await readFile(source,'utf8'),original);
    await editor.close();
    const offline=await open(session.url);
    await offline.locator('.mm-title').click();
    await offline.locator('.mm-inline input').fill('断开后的修改');
    await offline.keyboard.press('Enter');
    charts.close(session);
    await offline.locator('[data-binding="offline"]').waitFor();
    const copy=await download(offline,()=>button(offline,'下载副本').click(),'组织架构 #1-副本.html');
    assert.equal(parseDocument(copy.html).views[0].name,'断开后的修改');
    assert.ok(await offline.locator('[data-binding="offline"]').isVisible());
    assert.equal(await readFile(source,'utf8'),original);
    await offline.close();
    for (const result of [copy,other]) {
      const local=await open(result.url);
      await local.locator('[data-save-mode="download"]').waitFor();
      await local.close();
    }
  } finally {charts.close(session)}
  const relative=await bindFile(source,'http');
  try {
    const editor=await open(relative.url);
    await choose(editor,join(root,'maps','org.html'));
    await editor.locator('[data-save-mode="download"]').waitFor();
    const imported=await download(editor,()=>button(editor,'保存').click(),'org.html');
    assert.equal(parseDocument(imported.html).resources.scripts[0],
      pathToFileURL(join(dir,'runtime',RELEASE,'app.js')).href);
    await editor.close();
  } finally {relative.close()}
  assert.deepEqual(errors,[]);
  console.log('Firefox HTTP editor: safe switch, outage recovery copy, no session URL and offline reopen passed.');
} finally {
  await browser.close();
  await rm(dir,{recursive:true,force:true});
}
