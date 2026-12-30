// Run via npm run test:package [-- path/to/previously-packed.tgz].
// Only the npm executable and Node built-ins are required to test an existing tarball.
import {RELEASE} from '../src/model.ts';
import {parsePackResult} from '../scripts/npm-pack.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, readdir, rm, writeFile, chmod, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const [name]=Object.keys(manifest.bin);
const work=await realpath(await mkdtemp(join(tmpdir(),'mindmap npm-')));
process.env.MINDMAP_DATA_HOME=join(work,'shared data');
const win=process.platform==='win32';
const prefix=join(work,'global');
const filename='图表 #1.html';
const file=join(work,filename);
const npm=(args,cwd=work)=>{
  const child=spawnSync(process.execPath,[process.env.npm_execpath,...args],{
    cwd,encoding:'utf8',windowsHide:true,timeout:120000,
  });
  assert.equal(child.status,0,child.stderr||child.error?.message);
  return child.stdout;
};
const bin=global=>global?(win?prefix:join(prefix,'bin')):join(work,'node_modules','.bin');
function command(global,args) {
  // Use npm's real .cmd shim on Windows. Only fixed test strings go through cmd.
  if (win) return [process.env.ComSpec||'cmd.exe',['/d','/s','/c',name+'.cmd',...args]];
  return [join(bin(global),name),args];
}
function options(global){
  return {cwd:work,windowsHide:true,env:{...process.env,PATH:bin(global)+delimiter+process.env.PATH}};
}
function run(global,args,body,expected=0){
  const child=spawnSync(...command(global,args),{...options(global),timeout:15000,encoding:'utf8',
    input:body?JSON.stringify(body):undefined});
  assert.equal(child.status,expected,child.stderr||child.error?.message);
  return child.stdout.trim();
}
const call=(args,body)=>JSON.parse(run(true,args,body));
async function checkSession(){
  const child=spawn(...command(true,['open',filename,'--url','--stdio']),options(true));
  const lines=createInterface({input:child.stdout});
  const done=once(child,'exit');
  const timeout=setTimeout(()=>child.kill(),20000);
  try{
    const {value}=await lines[Symbol.asyncIterator]().next();
    const {url,mode}=JSON.parse(value);
    assert.equal(mode,'edit');
    const target=new URL(url);
    assert.equal(target.hostname,'127.0.0.1');
    assert.equal(run(true,['check',target.port]),'MindMap host preflight OK');
    const page=await fetch(target);
    assert.equal(page.status,200);
    const html=await page.text();
    for(const name of ['app.js','app.css']){
      const ref=html.match(new RegExp('(?:src|href)="([^"]+/editor/'+name+')"'))?.[1];
      assert.ok(ref);
      const response=await fetch(new URL(ref,target));
      assert.equal(response.status,200);
      assert.ok((await response.text()).length>1000);
    }
    const key=new URLSearchParams(target.hash.slice(1)).get('mindmap-session');
    const headers={Authorization:'Bearer '+key,'X-MindMap-File':encodeURIComponent(pathToFileURL(file).href)};
    const endpoint=new URL('/document',target);
    const get=await fetch(endpoint,{headers});
    assert.equal(get.status,200);
    const {revision,source}=await get.json();
    const body=source.replace('<title>本地修改</title>','<title>写回成功</title>');
    assert.notEqual(body,source);
    const put=()=>fetch(endpoint,{method:'PUT',body,headers:{...headers,'If-Match':revision,'Content-Type':'text/html'}});
    assert.equal((await put()).status,204);
    assert.equal((await put()).status,412);
    assert.equal(await readFile(file,'utf8'),body);
  }finally{
    lines.close();
    child.stdin.end('close\n');
    const [code]=await done;
    clearTimeout(timeout);
    assert.equal(code,0);
  }
}

try {
  const input=process.argv.slice(2).find(arg=>!arg.startsWith('--'));
  if(!input)npm(['run','build'],root);
  const archive=input?resolve(input):join(work,parsePackResult(npm(['pack','--ignore-scripts','--json','--pack-destination',work],root),manifest).filename);
  for(const global of [false,true]){
    npm(['install','--offline','--ignore-scripts','--no-audit','--no-fund','--engine-strict',
      ...(global?['--global','--prefix',prefix]:[]),archive]);
    assert.equal(run(global,['--version']),manifest.version);
    assert.ok(run(global,['--help']).includes(name+' open'));
  }
  const installed=join(work,'node_modules',manifest.name);
  const pkg=JSON.parse(await readFile(join(installed,'package.json'),'utf8'));
  assert.equal(pkg.engines.node,'>=22.18.0');
  assert.equal(pkg.bin[name],'dist/html/mindmap.mjs');
  const files=(await readdir(installed,{recursive:true,withFileTypes:true})).filter(e=>e.isFile())
    .map(e=>join(e.parentPath,e.name).slice(installed.length+1).replaceAll('\\','/'));
  assert.deepEqual(files.sort(),[...manifest.files,'package.json','README.md'].sort());
  const runtime=join(installed,'dist','html','runtime',RELEASE);
  const assets=JSON.parse(await readFile(join(runtime,'manifest.json'),'utf8'));
  for (const name of ['app.js','app.css']){
    const bytes=await readFile(join(runtime,name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),assets.files[name].sha256);
  }
  console.log(process.platform,process.arch,process.version,'offline local and global install, bin and assets OK');
  const initial=call(['doctor']);
  assert.equal(initial.state,'uninitialized');
  assert.deepEqual(initial.problems,[]);
  await assert.rejects(stat(initial.home),{code:'ENOENT'});
  const first=call(['create',filename,'项目管理']);
  assert.equal(call(['doctor']).state,'ready');
  // The input and installed package are readable, but the shared user store is not.
  const portable=join(work,'portable.html');
  const sandbox=join(work,'sandbox');
  const restricted=(args,status=0,home=process.env.MINDMAP_DATA_HOME)=>{
    const child=spawnSync(process.execPath,['--permission','--allow-fs-read='+installed,
      '--allow-fs-read='+file,'--allow-fs-read='+portable,'--allow-fs-write='+portable,
      '--allow-fs-read='+sandbox+'*','--allow-fs-write='+sandbox+'*',
      join(installed,pkg.bin[name]),...args],{cwd:work,windowsHide:true,encoding:'utf8',
        env:{...process.env,MINDMAP_DATA_HOME:home}});
    assert.equal(child.status,status,child.stderr||child.error?.message);
    return JSON.parse(status?child.stderr:child.stdout);
  };
  const denied=restricted(['create','blocked.html'],2);
  assert.equal(denied.stage,'runtime deploy');
  assert.match(denied.hint,/MINDMAP_DATA_HOME/);
  const report=restricted(['inspect',file]);
  assert.equal(report.valid,false);
  assert.match(report.hint,/MINDMAP_DATA_HOME/);
  assert.equal(restricted(['standalone',file,portable]).mode,'standalone');
  assert.equal(restricted(['inspect',portable]).valid,true);
  const home=join(sandbox,'assets'),local=join(sandbox,'new.html');
  restricted(['create',local],0,home);
  assert.equal(restricted(['inspect',local],0,home).valid,true);
  assert.equal(restricted(['doctor'],0,home).state,'ready');
  console.log('Restricted runtime store: actionable diagnostics and self-contained export OK');
  assert.equal(first.chart.title,'项目管理');
  assert.equal(JSON.parse(run(false,['read',filename])).revision,first.revision);
  const changed=call(['update',filename],{revision:first.revision,changes:[{op:'replace',path:'/title',value:'修改'}]});
  run(true,['save',filename],first,2);
  changed.chart.title='本地修改';
  const saved=call(['save',filename],changed);
  assert.equal(saved.chart.title,'本地修改');
  assert.ok(call(['validate',filename]).valid);
  const plain=call(['open',filename,'--view','--url']);
  assert.equal(plain.mode,'view');
  assert.equal(plain.url,pathToFileURL(file).href);
  for(const ref of [...saved.chart.resources.scripts,...saved.chart.resources.css])
    assert.ok((await readFile(new URL(ref,plain.url))).length>1000);
  await checkSession();
  assert.equal(call(['read',filename]).chart.title,'写回成功');
  if(!win){
    // Exercise both native Unix launchers without opening a GUI in CI.
    const tool=join(bin(true),process.platform==='darwin'?'open':'xdg-open');
    await writeFile(tool,'#!/bin/sh\nprintf "%s" "$1" > opened.txt\n');
    await chmod(tool,0o755);
    run(true,['open',filename,'--view']);
    assert.equal(await readFile(join(work,'opened.txt'),'utf8'),plain.url);
  }
  console.log('Installed commands: UTF-8 paths, direct HTML, editing, server write, stale write and close OK');
  if(process.argv.includes('--browser')){
    console.log('Testing installed CLI in '+(process.argv.includes('--firefox')?'Firefox':'Chrome'));
    const browser=spawnSync(process.execPath,[join(root,'app/test/browser/file-interface.mjs'),
      ...(process.argv.includes('--firefox')?['--firefox']:[])],{
      cwd:work,stdio:'inherit',timeout:120000,env:{...process.env,MINDMAP_TEST_CLI:join(installed,pkg.bin[name])},
    });
    assert.equal(browser.status,0);
  }
}finally{
  await rm(work,{recursive:true,force:true});
}
