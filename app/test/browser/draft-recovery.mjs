// After npm run build: node app/test/browser/draft-recovery.mjs [--edge|--firefox]
// Every reopen uses a fresh binding and a fresh browser context. The only
// persistent state here belongs to this isolated temporary directory.
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { charts } from '../../scripts/chart-api.ts';
import { standalone } from '../../scripts/document-resources.ts';
import { launchBrowser } from './launch.mjs';

const work=await mkdtemp(join(tmpdir(),'mindmap-draft-'));
process.env.MINDMAP_DATA_HOME=join(work,'assets');
const source=join(work,'source.html'),file=join(work,'图 #1.html');
const race=join(work,'并发保存.html'),merge=join(work,'独立修改.html');
const errors=[];
let browser;
const noteValues=path=>charts.read(path).chart.datasets[0].rows.map(r=>r.values.notes);
const writeAgent=(path,field,value)=>charts.update(path,{revision:charts.read(path).revision,
  changes:[{op:'replace',path:'/datasets/0/rows/1/values/'+field,value}]});

async function open(path,run) {
  const session=await charts.open(path);
  let page;
  try {
    page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});
    page.setDefaultTimeout(10000);
    page.on('pageerror',err=>errors.push(err.message));
    const writes=[];
    page.on('request',r=>{if(r.method()==='PUT' && r.url().endsWith('/document'))writes.push(r.method())});
    const [listed]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='GET' && r.url().endsWith('/drafts')),
      page.goto(session.url),
    ]);
    assert.equal(listed.status(),200);
    const drafts=await listed.json();
    await page.locator('.mm-head [data-save-mode=bound]').waitFor();
    const node=id=>page.locator('article[data-node-id="'+id+'"]');
    await node('child').waitFor();
    const expand=id=>node(id).locator('button.expand');
    const notes=id=>node(id).locator('.notes textarea');
    const button=name=>page.getByRole('button',{name,exact:true});
    const backed=()=>page.locator('[data-draft-status="backed"]').waitFor({state:'attached'});
    const conflict=()=>page.locator('[data-draft-conflict]').waitFor({state:'attached'});
    await run({page,drafts,writes,node,expand,notes,button,backed,conflict});
  } finally {
    await page?.close();
    charts.close(session);
  }
}

try {
  const initial=charts.create(source,'项目树');
  const {datasets:[dataset],views:[view],relations}=initial.chart;
  const root=dataset.rows[0].id;
  dataset.rows[0].values={title:'项目树',card:'概览',notes:'原始笔记'};
  dataset.rows.push({id:'child',values:{title:'子项',card:'说明',notes:''}});
  view.layout.cards.child={x:400,y:0,shape:'round-rect',classes:['basic']};
  relations.push({id:'edge',dataset:dataset.id,source:root,target:'child',label:'',direction:'directed'});
  charts.save(source,initial);
  await standalone(source,file);
  await copyFile(file,race);
  await copyFile(file,merge);
  browser=await launchBrowser();

  const local=['根节点的笔记\n第二行','子项尚未失焦的笔记'];
  await open(file,async({page,drafts,node,expand,notes,backed,writes})=>{
    assert.equal(drafts.length,0);
    writeAgent(file,'title','Agent 新标题');
    await node('child').locator('.node-heading').filter({hasText:'Agent 新标题'}).waitFor();
    assert.equal(await page.locator('[data-draft-conflict]').count(),0);
    const baseline=charts.read(file).revision;
    await expand(root).click();
    await notes(root).fill(local[0]);
    await expand(root).click();
    await expand('child').click();
    await notes('child').fill(local[1]);
    await backed();
    assert.ok(await notes('child').evaluate(el=>document.activeElement===el));
    assert.equal(charts.read(file).revision,baseline);
    assert.equal(writes.length,0);
  });
  await open(file,async({page,drafts,button,expand,notes})=>{
    assert.ok(drafts.length>0);
    await button('恢复草稿').click();
    for(const [id,value] of [[root,local[0]],['child',local[1]]]){
      await expand(id).click();
      assert.equal(await notes(id).inputValue(),value);
      await expand(id).click();
    }
    const saved=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/document'));
    await button('保存').click();
    assert.equal((await saved).status(),204);
    await page.locator('[data-draft-status=saved]').waitFor({state:'attached'});
    assert.deepEqual(noteValues(file),local);
  });
  console.log('Clean refresh, uncommitted multi-node notes, recovery across bindings and explicit save passed.');

  const edit='用户尚未保存的新内容',agent='Agent 同时修改同一条笔记';
  await open(file,async({page,drafts,button,expand,notes,conflict,backed,writes})=>{
    assert.equal(drafts.length,0,'successful save must clear its recovery record');
    assert.equal(await page.locator('[data-draft-recovery]').count(),0);
    await expand('child').click();
    await notes('child').fill(edit);
    // No blur or draft timer before the Agent writes to the real file.
    const disk=writeAgent(file,'notes',agent);
    await conflict();
    await page.getByText('原文件已更新',{exact:false}).first().waitFor();
    assert.ok(await button('保存').isDisabled(),'conflict must disable the original save action');
    assert.equal(await notes('child').inputValue(),edit);
    assert.ok(await notes('child').evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Control+s');
    await backed();
    await button('检查合并').click();
    await page.getByText(/双方修改了同一处内容/).first().waitFor();
    assert.ok(await button('保存').isDisabled());
    const pending=page.waitForEvent('download');
    await button('下载当前副本').click();
    const copy=join(work,'冲突副本.html');
    await (await pending).saveAs(copy);
    assert.deepEqual(noteValues(copy),[local[0],edit]);
    assert.equal(charts.validate(copy).valid,true);
    assert.equal(charts.read(file).revision,disk.revision);
    assert.deepEqual(noteValues(file),[local[0],agent]);
    assert.equal(writes.length,0);
  });
  await open(file,async({page,button,expand,notes,conflict,writes})=>{
    await button('恢复草稿').click();
    await conflict();
    await expand('child').click();
    assert.equal(await notes('child').inputValue(),edit);
    await page.keyboard.press('Control+s');
    await button('保留草稿并加载磁盘版').click();
    await page.locator('[data-draft-conflict]').waitFor({state:'detached'});
    await button('恢复草稿').waitFor();
    await expand('child').click();
    assert.equal(await notes('child').inputValue(),agent);
    assert.equal(writes.length,0);
  });
  console.log('Concurrent Agent edit preserved both versions, including after download, restart and disk reload.');

  await open(merge,async({page,drafts,node,button,expand,notes,conflict,writes})=>{
    assert.equal(drafts.length,0,'different files must never share recovery records');
    await expand('child').click();
    await notes('child').fill(edit);
    const disk=writeAgent(merge,'title','合并后的标题');
    await conflict();
    await button('检查合并').click();
    await page.locator('[data-draft-conflict]').waitFor({state:'detached'});
    await node('child').locator('.node-heading').filter({hasText:'合并后的标题'}).waitFor();
    await page.locator('.mm-head [data-save-mode=bound]:enabled').waitFor();
    assert.equal(charts.read(merge).revision,disk.revision,'merging must not silently write a file');
    assert.equal(writes.length,0);
    await page.keyboard.press('Control+s');
    await page.locator('[data-draft-status=saved]').waitFor({state:'attached'});
    const row=charts.read(merge).chart.datasets[0].rows[1];
    assert.equal(row.values.title,'合并后的标题');
    assert.equal(row.values.notes,edit);
    assert.equal(writes.length,1);
  });
  console.log('Distinct edits merged in memory and Ctrl+S kept both changes.');

  // Force a real 412 even if the editor rechecks just before saving.
  await open(race,async({page,button,expand,notes,conflict,writes})=>{
    await expand('child').click();
    await notes('child').fill(edit);
    await page.route('**/document',route=>{
      if(route.request().method()==='PUT')writeAgent(race,'notes',agent);
      return route.continue();
    });
    const result=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/document'));
    await button('保存').click();
    assert.equal((await result).status(),412);
    await conflict();
    assert.equal(writes.length,1);
    assert.deepEqual(noteValues(race),['原始笔记',agent]);
    const retained=await page.locator('article[data-node-id=child] .notes')
      .evaluate(el=>el.querySelector('textarea')?.value??el.innerText);
    assert.equal(retained,edit);
  });
  console.log('Stale save refused without discarding the in-page note.');

  // A failed backup cannot be used as permission to drop an in-memory edit.
  await open(merge,async({page,button,expand,notes,conflict,writes})=>{
    await page.route('**/drafts',route=>route.request().method()==='PUT'
      ?route.fulfill({status:507}):route.continue());
    await expand('child').click();
    const unsaved='草稿存储空间不足时仍保留在本页';
    await notes('child').fill(unsaved);
    await page.locator('[data-draft-status=limited]').waitFor({state:'attached'});
    const disk=writeAgent(merge,'notes',agent);
    await conflict();
    await button('保留草稿并加载磁盘版').click();
    await page.getByText(/无法确认草稿已备份/).first().waitFor();
    assert.equal(await notes('child').inputValue(),unsaved);
    assert.equal(charts.read(merge).revision,disk.revision);
    assert.equal(writes.length,0);
  });
  assert.deepEqual(errors,[]);
  console.log('Unavailable draft storage blocked destructive reload and kept the local note.');

  // A double-clicked standalone has no loopback process. Verify a fresh
  // page in the same browser profile can still find the file's local draft.
  const context=await browser.newContext();
  const first=await context.newPage();
  const direct=pathToFileURL(file).href,revision=charts.read(file).revision;
  await first.goto(direct);
  await first.locator('[data-node-id=child] button.expand').click();
  const localText='本地独立 HTML 草稿';
  await first.locator('[data-node-id=child] .notes textarea').fill(localText);
  await first.locator('[data-draft-status=backed]').waitFor({state:'attached',timeout:5000});
  await first.close();
  const another=await context.newPage();
  await another.goto(pathToFileURL(race).href);
  await another.locator('article.node').first().waitFor();
  assert.equal(await another.locator('[data-draft-recovery]').count(),0);
  await another.goto(direct);
  await another.getByRole('button',{name:'恢复草稿',exact:true}).click({timeout:5000});
  await another.locator('[data-node-id=child] button.expand').click();
  assert.equal(await another.locator('[data-node-id=child] .notes textarea').inputValue(),localText);
  assert.equal(charts.read(file).revision,revision);
  await context.close();
  console.log('Direct local HTML restored its own draft in the same profile without writing the original.');
} catch(error) {
  // Playwright diagnostics can include the private launch descriptor.
  console.error('Draft recovery:',String(error.stack).replace(/https?:\S+|[a-f0-9]{64}/gi,'[private]').slice(0,1400));
  process.exitCode=1;
} finally {
  await browser?.close();
  await rm(work,{recursive:true,force:true});
}
