// Exercise the production launcher and a separate Windows browser client.
// The handoff travels in memory over a pipe; the temp folder only contains a normal chart.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtemp, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { parseDocument, serializeDocument } from '../../src/document-codec.ts';
import { RELEASE } from '../../src/model.ts';
import { checkBinding } from '../../scripts/open-editable.ts';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const script=fileURLToPath(import.meta.url);
const disposable='宿主跨进程写回.html';
const expected='已验证跨进程写回';

async function serve() {
  const directory=await realpath(await mkdtemp(join(tmpdir(),'mm-host-')));
  const file=join(directory,disposable);
  const doc=parseDocument(await readFile(join(root,'maps','studio.html'),'utf8'));
  const resource=ext=>pathToFileURL(join(root,'runtime',RELEASE,'app.'+ext)).href;
  doc.resources={css:[resource('css')],scripts:[resource('js')]};
  await writeFile(file,serializeDocument(doc),{flag:'wx'});
  const launcher=spawn(process.execPath,[join(root,'open-editable.mjs'),file],{stdio:['ignore','pipe','inherit'],windowsHide:true});
  const lines=createInterface({input:launcher.stdout});
  try {
    const {value}=await lines[Symbol.asyncIterator]().next();
    if(!value)throw Error('测试服务启动失败。');
    const panel=JSON.parse(value);
    if(process.argv.includes('--separate')) {
      // Only the test supervisor receives this private launch message. Do not log it.
      process.stdout.write(JSON.stringify(panel)+'\n');
    } else {
      const client=spawn(process.execPath,[script,'--client'],{stdio:['pipe','inherit','inherit'],windowsHide:true});
      client.stdin.end(value+'\n');
      const [code]=await once(client,'exit');assert.equal(code,0);
    }
    const deadline=Date.now()+90000;
    while(Date.now()<deadline) {
      const saved=parseDocument(await readFile(file,'utf8'));
      if(saved.views.find(v=>v.id===saved.active).name===expected){
        if(process.argv.includes('--separate'))await new Promise(resolve=>setTimeout(resolve,3000));
        console.log('Independent disk read confirmed, no destination picker.');
        return;
      }
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    throw Error('没有收到浏览器的实际写回。');
  } finally {
    lines.close();
    if(launcher.exitCode===null && launcher.signalCode===null) {
      const stopped=once(launcher,'exit');launcher.kill();await stopped;
    }
    await rm(directory,{recursive:true,force:true});
  }
}
async function client() {
  // Also accept a private stdin handoff between two independently launched host commands.
  if(process.stdin.isTTY)process.stdin.setRawMode(true);
  const reader=createInterface({input:process.stdin,terminal:false});
  const {value}=await reader[Symbol.asyncIterator]().next();
  reader.close();
  if(process.stdin.isTTY)process.stdin.setRawMode(false);
  const panel=JSON.parse(value);
  const url=new URL(panel.target.url);
  const params=new URLSearchParams(url.hash.slice(1));
  const key=params.get('mindmap-session')??'';
  const prefix='/'+key;
  const path=key.length===64&&url.pathname.startsWith(prefix+'/')?
    fileURLToPath(new URL(url.pathname.slice(prefix.length),'file:///')):'';
  if (panel.placement!=='right'||panel.target.type!=='browser'||url.protocol!=='http:'||
      url.hostname!=='127.0.0.1'||!path.endsWith(disposable)||
      !resolve(path).startsWith(resolve(await realpath(tmpdir()),'mm-host-')))throw Error('测试仅允许独立临时副本。');
  const port=params.get('port');
  await checkBinding(port);
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:906,height:901}});
    page.setDefaultTimeout(7000);
    await page.addInitScript(()=>{window.pickers=0;window.showSaveFilePicker=async()=>{window.pickers++;throw Error('unbound')}});
    const statuses=[];
    page.on('response',r=>{if(r.url().endsWith('/document'))statuses.push(r.request().method()+' '+r.status())});
    await page.goto(url.href);
    const save=page.locator('.mm-head [aria-label="保存"]');
    await save.waitFor();
    assert.equal(await save.getAttribute('data-save-mode'),'bound');
    const title=page.locator('.mm-title').first();
    await title.click();
    await page.locator('.mm-inline input').fill(expected);
    const saved=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
    await save.click();await saved;
    await page.getByRole('heading',{name:expected}).waitFor();
    assert.equal(await page.evaluate(()=>window.pickers),0);
    assert.ok(statuses.includes('GET 200')&&statuses.includes('PUT 204'));
    console.log('Host client: preflight OK, GET 200, PUT 204, saved refresh verified.');
  } finally { await browser.close(); }
}
try { if(process.argv.includes('--client'))await client();else await serve() }
catch(e) {
  // Error messages in browser libraries may contain the navigation URL.
  console.error('Host binding regression failed:', e.name, String(e.message).split('\n')[0].replace(/file:.*|[a-f0-9]{64}/ig,'[private]'));
  process.exitCode=1;
}
