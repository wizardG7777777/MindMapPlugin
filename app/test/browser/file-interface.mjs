// Host-neutral pipe contract. Never log the launch descriptor, including on test failure.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { launchBrowser, useFirefox } from './launch.mjs';
import { RELEASE } from '../../src/model.ts';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const cli=process.env.MINDMAP_TEST_CLI??join(root,'mindmap.mjs');
const dir=await mkdtemp(join(tmpdir(),'mindmap-interface-'));
process.env.MINDMAP_DATA_HOME=join(dir,'shared data');
const file=join(dir,'maps','统一接口 #1.html');
function run(args,input,expected=0) {
  const child=spawnSync(process.execPath,[cli,...args],{
    input:input&&JSON.stringify(input),encoding:'utf8',windowsHide:true,timeout:15000
  });
  assert.equal(child.status,expected,args[0]+' failed');
  return expected===0?JSON.parse(child.stdout):JSON.parse(child.stderr);
}
const read=()=>run(['read',file]);
async function session(callback) {
  const server=spawn(process.execPath,[cli,'open',file,'--url','--stdio'],{windowsHide:true});
  const lines=createInterface({input:server.stdout});
  let status='';
  server.stderr.setEncoding('utf8').on('data',chunk=>{status+=chunk;});
  const done=once(server,'close');
  try{
    const {value}=await lines[Symbol.asyncIterator]().next();
    const entry=JSON.parse(value);
    assert.deepEqual(Object.keys(entry).sort(),['mode','url']);
    assert.equal(entry.mode,'edit');
    assert.ok(!status.includes('MindMap connected'));
    await callback(entry.url);
  } finally {
    lines.close();
    if(server.exitCode===null)server.stdin.end('close\n');
    // Firefox can keep a speculative connection with no HTTP requests open
    // for slightly over five seconds after closing the page. Still require
    // a clean process exit rather than accepting a killed server.
    const timeout=setTimeout(()=>server.kill(),useFirefox?12000:5000);
    const [code]=await done;
    clearTimeout(timeout);
    assert.equal(code,0,'close should release the session');
  }
  assert.equal(status.match(/MindMap connected/g)?.length,1,'missing or repeated browser sync confirmation');
  assert.ok(!/mindmap-session|https?:|[a-f0-9]{64}/i.test(status),'status contained private data');
}
let browser;
const label='跨宿主原地保存';
async function edit(url,first) {
  const page=await browser.newPage();
  try {
    page.setDefaultTimeout(8000);
    const events=[];
    page.on('response',r=>{if(r.url().endsWith('/document'))events.push(r.request().method()+' '+r.status())});
    await page.addInitScript(()=>{window.pickers=0;window.showSaveFilePicker=async()=>{window.pickers++;throw Error('unexpected picker')}});
    await page.goto(url);
    const save=page.locator('.mm-head [data-save-mode="bound"]');
    await save.waitFor();
    assert.equal(await page.locator('.binding-problem').count(),0);
    const title=page.locator('.mm-title').first();
    if(first) {
      await title.click();
      const input=page.locator('.mm-inline input');
      await input.fill(label);await input.press('Enter');
      const event=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
      await save.click();await event;
      assert.ok(events.includes('PUT 204'));
      assert.equal(await page.evaluate(()=>window.pickers),0);
    }
    await page.getByRole('heading',{name:label,exact:true}).waitFor();
    assert.ok(events.includes('GET 200'));
    if(!first) {
      const {revision,chart}=read();
      const index=chart.views.findIndex(v=>v.id===chart.active);
      run(['update',file],{revision,changes:[{op:'replace',path:'/views/'+index+'/name',value:'外部更新'}]});
      await page.getByRole('heading',{name:'外部更新',exact:true}).waitFor();
    }
  } finally {await page.close()}
}
try {
  await mkdir(join(dir,'maps'));
  const fresh=run(['create',file,'草稿']);
  assert.equal(fresh.chart.title,'草稿');
  run(['create',file],undefined,2);
  assert.equal(read().revision,fresh.revision);
  fresh.chart.title='统一保存';
  assert.equal(run(['save',file],fresh).chart.title,'统一保存');
  run(['save',file],fresh,2);
  assert.ok(run(['validate',file]).valid);
  console.log('CLI create, read, save, stale-writer rejection and validate passed.');
  browser=await launchBrowser();
  const view=run(['open',file,'--view','--url']);
  assert.equal(view.mode,'view');
  const plain=await browser.newPage();
  await plain.goto(view.url);
  await plain.locator('.mm-head [data-save-mode="'+(useFirefox?'download':'temporary')+'"]').waitFor({timeout:8000});
  await plain.locator('article.node').first().waitFor({timeout:8000});
  await plain.close();
  console.log('Direct HTML opened without a server or implicit write access.');
  const original=await readFile(join(root,'maps','studio.html'),'utf8');
  // An old package may not be present on a fresh checkout. A sentinel makes accidental
  // execution of the file-only editor fail even if it happens to render a chart.
  const old='1.0.0-alpha.62';
  await mkdir(join(dir,'runtime',old),{recursive:true});
  await writeFile(join(dir,'runtime',old,'app.js'),'document.title="old file-only client";');
  const older=original.replaceAll('runtime/'+RELEASE+'/','runtime/'+old+'/');
  assert.ok(older!==original, 'the legacy fixture must point to the previous runtime');
  await writeFile(file,older);
  const copy=join(dir,'新副本.html');
  run(['upgrade',file,copy]);
  assert.equal(await readFile(file,'utf8'),older);
  assert.ok(run(['validate',copy]).valid);
  for(const [kind,source] of [['current',original],['previous',older]]){
    await writeFile(file,source);
    const before=read();
    await session(url=>edit(url,true));
    const after=read();
    assert.notEqual(before.revision,after.revision);
    assert.equal(after.chart.views.find(v=>v.id===after.chart.active).name,label);
    assert.deepEqual(after.chart.resources,before.chart.resources);
    assert.deepEqual(after.chart.datasets,before.chart.datasets);
    const disk=await readFile(file,'utf8');
    assert.ok(!disk.includes('mindmap-session')&&!disk.includes('data-mindmap-ref')&&!disk.includes('127.0.0.1'));
    await session(url=>edit(url,false));
    console.log(kind+': GET 200, PUT 204, no picker, disk verified, fresh open and external refresh passed.');
  }
  console.log('MindMap unified interface PASS');
} catch(e) {
  console.error('Interface failure:',e.name,String(e.message).split('\n')[0].replace(/https?:\S+|file:\S+|[a-f0-9]{64}/ig,'[private]'),
    e.stack?.split('\n').filter(s=>s.includes('file-interface.mjs:')).map(s=>s.split('file-interface.mjs:').at(-1)));
  process.exitCode=1;
} finally {
  await browser?.close();
  await rm(dir,{recursive:true,force:true});
}
