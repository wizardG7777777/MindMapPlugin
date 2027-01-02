// Use ordinary file URLs and browsers with extensions disabled.
// Default to a fresh user home, installation and login startup directory.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile,mkdir,readdir,realpath,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,delimiter} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {charts} from '../../scripts/chart-api.ts';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const work=await realpath(await mkdtemp(join(tmpdir(),'mindmap-browser-')));
const args=process.argv.slice(2);
const installed=args[0]==='--installed';
if(installed)args.shift();
const example=args[0]&&resolve(args[0]);
const chromiumPath=process.env.MINDMAP_TEST_CHROMIUM;
let cli=process.env.MINDMAP_TEST_CLI??join(root,'mindmap.mjs');
const home=join(work,'user'),prefix=join(work,'cli');
const env=installed?process.env:{...process.env,USERPROFILE:home,HOME:home,
  APPDATA:join(home,'AppData','Roaming'),LOCALAPPDATA:join(home,'AppData','Local'),
  XDG_CONFIG_HOME:join(home,'.config'),MINDMAP_DATA_HOME:join(home,'data'),
  PATH:(process.platform==='win32'?prefix:join(prefix,'bin'))+delimiter+process.env.PATH};
function run(...args){
  return JSON.parse(execFileSync(process.execPath,[cli,...args],{cwd:work,env,encoding:'utf8',windowsHide:true,maxBuffer:32000000}));
}
let registered=false;
async function verify(channel,source,kind){
  const context=await chromium.launchPersistentContext('',{channel,executablePath:channel==='chromium'?chromiumPath:undefined,
    viewport:{width:1600,height:920},args:['--disable-extensions']});
  try{
    const browser=context.browser();
    const dir=await mkdtemp(join(work,channel+'-')),other=dir+'-other';
    await mkdir(other);
    const name='装备树 #1.html',file=join(dir,name),twin=join(other,name);
    if(kind==='shared')run('create',file,'原图保存');
    else run('standalone',source,file);
    const seed=await readFile(file);
    await writeFile(twin,seed);
    const baseline=charts.read(file).chart;
    assert.ok(baseline.localOpen);
    if(kind==='old')assert.deepEqual(baseline.datasets,charts.read(source).chart.datasets);
    const notes=()=>charts.read(file).chart.datasets[0].rows.map(r=>r.values.notes);
    const expected=notes();
    const pickers=[],downloads=[],errors=[];
    await context.addInitScript(()=>{
      for(const name of ['showOpenFilePicker','showSaveFilePicker','showDirectoryPicker']){
        const api=window[name];
        if(api)window[name]=(...args)=>{console.log('PICK:'+name);return api.apply(window,args)};
      }
    });
    context.on('console',m=>{if(m.text().startsWith('PICK:'))pickers.push(m.text())});
    context.on('page',page=>{
      page.on('download',()=>downloads.push(true));
      page.on('pageerror',e=>errors.push(e.name));
    });
    context.setDefaultTimeout(12000);
    const open=async()=>{
      const p=await context.newPage();
      const steps=[];
      p.on('framenavigated',f=>{if(f===p.mainFrame())steps.push(new URL(f.url()).protocol)});
      p.on('response',r=>{if(/\/(ready|open)\//.test(r.url()))console.log('handoff',r.status())});
      await p.goto(pathToFileURL(file).href,{waitUntil:'commit'});
      await p.locator('[data-save-mode=bound]').waitFor();
      assert.deepEqual(steps,['file:','http:']);
      assert.equal(new URL(p.url()).hostname,'127.0.0.1');
      return p;
    };
    const note=async p=>{
      const node=p.locator('article[data-node-id="'+baseline.datasets[0].rows[0].id+'"]');
      await node.locator('button.expand').click();
      return node.locator('.notes textarea');
    };
    const page=await open();
    assert.ok((await readFile(file)).equals(seed),'opening must leave the file intact');
    assert.equal(charts.read(file).chart.datasets[0].rows.length,expected.length);
    for(const shortcut of [false,true]){
      expected[0]=channel+(shortcut?' Ctrl+S':' 保存按钮')+'写回';
      await (await note(page)).fill(expected[0]);
      const result=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/document'));
      if(shortcut)await page.keyboard.press('Control+s');
      else await page.getByRole('button',{name:'保存',exact:true}).click();
      assert.equal((await result).status(),204);
      await page.locator('[data-draft-status=saved]').waitFor({state:'attached'});
      assert.deepEqual(notes(),expected);
      assert.ok(JSON.stringify(charts.read(file).chart.resources)===JSON.stringify(baseline.resources));
      assert.ok((await readFile(twin)).equals(seed));
      assert.deepEqual(await readdir(dir),[name]);
    }
    await page.close();
    if(expected.length===1){
      const copy=await context.newPage();
      await copy.goto(pathToFileURL(twin).href);
      await copy.locator('[data-save-mode=original]').waitFor();
      assert.equal(new URL(copy.url()).protocol,'file:');
      await copy.close();
      // Reopening with a file-origin draft must keep that editor visible.
      const prior=await context.newPage();
      await prior.addInitScript(()=>{
        if(location.protocol==='file:'){
          const id='saved-before-install';
          localStorage.setItem('mindmap-draft-v1:'+encodeURIComponent(location.pathname)+':'+id,
            JSON.stringify({id,base:'mindmap-draft-1',updated:Date.now(),data:JSON.stringify({original:'{}',working:'{}'})}));
        }
      });
      await prior.goto(pathToFileURL(file).href);
      await prior.locator('[data-draft-recovery]').waitFor({state:'attached'});
      assert.equal(new URL(prior.url()).protocol,'file:');
      await prior.getByRole('button',{name:'删除草稿'}).click();
      await prior.getByRole('button',{name:'确认删除'}).click();
      await prior.locator('[data-draft-recovery]').waitFor({state:'detached'});
      await prior.close();
      const ordinary=await context.newPage();
      const plain=join(other,'普通页面.html');
      await writeFile(plain,'<!doctype html><title>普通页面</title><p>普通本地页面</p>');
      await ordinary.goto(pathToFileURL(plain).href);
      await ordinary.getByText('普通本地页面').waitFor();
      assert.equal(ordinary.url(),pathToFileURL(plain).href);
      await ordinary.close();
    }
    const reopened=await open();
    const change=value=>JSON.parse(execFileSync(process.execPath,[cli,'update',file],{env,cwd:work,
      encoding:'utf8',windowsHide:true,maxBuffer:32000000,input:JSON.stringify({revision:charts.read(file).revision,
      changes:[{op:'replace',path:'/datasets/0/rows/0/values/notes',value}]})}));
    assert.equal(await (await note(reopened)).inputValue(),expected[0]);
    change('外部更新');
    await reopened.locator('.notes textarea').waitFor({state:'hidden'});
    const draft=await note(reopened);
    assert.equal(await draft.inputValue(),'外部更新');
    await draft.fill('尚未保存的笔记');
    const disk=change('另一次外部更新');
    await reopened.locator('[data-draft-conflict]').waitFor({state:'attached'});
    await reopened.keyboard.press('Control+s');
    assert.equal(await draft.inputValue(),'尚未保存的笔记');
    assert.equal(charts.read(file).revision,disk.revision);
    await reopened.getByRole('button',{name:'保留草稿并加载磁盘版'}).click();
    await reopened.getByRole('button',{name:'删除草稿'}).click();
    await reopened.getByRole('button',{name:'确认删除'}).click();
    await reopened.locator('[data-draft-recovery]').waitFor({state:'detached'});
    assert.equal(charts.read(file).revision,disk.revision);
    assert.deepEqual(pickers,[]);assert.deepEqual(downloads,[]);assert.deepEqual(errors,[]);
    console.log(channel,browser.version(),kind,expected.length+' nodes: file URL, click, Ctrl+S, same-name isolation, reopen, refresh, conflict OK');
  }finally{await context.close()}
}
try{
  const source=join(root,'maps','starter.html');
  const old=example&&await readFile(example);
  const previous=example&&join(work,'legacy.html');
  if(example)await copyFile(example,previous);
  if(!installed){
    await mkdir(home);
    const info=run('init','--prefix',prefix,'--skills-dir',join(home,'skills'),'--json');
    cli=info.cli.cli;
    registered=true;
    assert.ok(info.service.startup.startsWith(home));
  }
  const service=run('service','status');
  assert.ok(service.running&&service.autostart);
  for(const channel of chromiumPath?['chromium']:['chrome','msedge']){
    for(const kind of ['shared','standalone',...(old?['old']:[])])
      await verify(channel,kind==='old'?previous:source,kind);
  }
  if(example)assert.ok((await readFile(example)).equals(old),'source was modified');
}catch(error){
  console.error(error.name,error.message.split('\n')[0].replace(/https?:\S+|file:\S+|[a-f0-9]{64}/ig,'[private]'),
    error.stack?.split('\n').filter(s=>s.includes('direct-save.mjs:')).map(s=>s.split('direct-save.mjs:').at(-1)));
  process.exitCode=1;
}finally{
  if(registered)run('service','remove');
  await rm(work,{recursive:true,force:true});
}
