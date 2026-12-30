// Install, upgrade, uninstall and finally remove all external resources.
// All npm prefixes, documents, downloads and application data are disposable.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {cp,mkdir,mkdtemp,readFile,rename,rm,symlink,unlink,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchBrowser,useFirefox} from './browser/launch.mjs';
import {parseDocument} from '../src/document-codec.ts';
import {RELEASE} from '../src/model.ts';

const cliOnly=process.argv.includes('--cli-only');
const repo=fileURLToPath(new URL('../../',import.meta.url));
const work=await mkdtemp(join(tmpdir(),'mindmap upgrade-'));
const prefix=join(work,'install'),home=join(work,'用户资源'),docs=join(work,'我的文件 #1');
const manifest=JSON.parse(await readFile(join(repo,'package.json'),'utf8'));
const modules=join(prefix,...process.platform==='win32'?[]:['lib'],'node_modules');
const installed=join(modules,manifest.name);
const cli=join(installed,Object.values(manifest.bin)[0]);
const env={...process.env,MINDMAP_DATA_HOME:home};
const file=join(docs,'旧图 #1.html'), portable=join(docs,'离线.html'), exported=join(docs,'浏览器导出.html');
const previous=process.argv.find(s=>s.startsWith('--previous='))?.slice(11);
const run=(entry,args,cwd=work,expected=0)=>{
  const p=spawnSync(process.execPath,[entry,...args],{cwd,env,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:16*1024*1024});
  assert.equal(p.status,expected,p.stderr||p.error?.message||args[0]);
  return p.stdout.trim();
};
const npm=(args,cwd)=>run(process.env.npm_execpath,[...args,'--no-fund','--no-audit','--offline','--silent'],cwd);
const install=archive=>npm(['install','--global','--prefix',prefix,'--ignore-scripts',archive]);
const command=(...args)=>JSON.parse(run(cli,args));
const read=path=>readFile(path,'utf8');

// Build a test-only successor from source. Its CLI and runtime versions differ;
// no fixture is published or written to the project.
async function successor(){
  const src=join(work,'future'),app=join(src,'app');
  await mkdir(app,{recursive:true});
  for(const name of ['app/src','app/scripts','app/package.json','app/PACKAGE-README.md',
      'verification/undirected-edges/mixed.html','docs/design/file-interface.md','skills/mindmap-open','README.md'])
    await cp(join(repo,name),join(src,name),{recursive:true});
  const version='9.0.0-test.1',model=join(app,'src/model.ts');
  const code=await read(model);
  await writeFile(model,code.replace("RELEASE = '"+RELEASE+"'","RELEASE = '"+version+"'")
    .replace('DOCUMENT_RELEASES = [RELEASE,',"DOCUMENT_RELEASES = [RELEASE,'"+RELEASE+"',"));
  const pkg=JSON.parse(await read(join(repo,'package.json')));
  pkg.version='9.0.0-test.2';
  pkg.files=pkg.files.map(f=>f.replace(RELEASE,version));
  await writeFile(join(src,'package.json'),JSON.stringify(pkg));
  const modules=join(app,'node_modules');
  await symlink(join(repo,'app/node_modules'),modules,process.platform==='win32'?'junction':'dir');
  try{run(join(app,'scripts/build.ts'),[],src);}
  finally{await unlink(modules);}
  const name=npm(['pack','--ignore-scripts'],src);
  return join(src,name);
}

async function verifyFiles(path) {
  const source=await read(path);
  const refs=[...source.matchAll(/(?:src|href)="([^"]+\/app\.(?:css|js))"/g)].map(m=>m[1]);
  assert.equal(refs.length,2);
  for(const ref of refs){
    const bytes=ref.startsWith('data:')?Buffer.from(ref.split('#')[0].split(',')[1],'base64'):await readFile(fileURLToPath(new URL(ref,pathToFileURL(path))));
    assert.ok(bytes.length>1000);
  }
}
async function coldOpen(browser,path) {
  const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:980,height:720}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  await page.goto(pathToFileURL(path).href);
  await page.locator('article.node').first().waitFor();
  assert.equal(await page.locator('.mm-head').evaluate(el=>getComputedStyle(el).display),'flex');
  assert.deepEqual(errors,[]);
  return page;
}

async function download(page,action,path){
  const pending=page.waitForEvent('download');
  await action();
  const result=await pending;
  await result.saveAs(path);
  const source=await read(path);
  // This checkout must not claim to understand a later runtime. For the
  // successor only, inspect the saved JSON and verify in its own browser.
  if(source.includes('/runtime/9.0.0-test.1/'))return JSON.parse(source.split('id="mindmap-data">')[1].split('</script>')[0]);
  return parseDocument(source);
}

async function exercise(browser,input,label,theme=false) {
  await verifyFiles(input);
  if(cliOnly)return;
  const page=await coldOpen(browser,input);
  const value='离线编辑 · '+label;
  const fileMenu=page.locator('.mm-file summary');
  if(label==='卸载后'){
    await page.setViewportSize({width:360,height:650});
    await fileMenu.click();
    assert.ok(await page.locator('.mm-file-panel strong').evaluate(el=>{
      const b=el.getBoundingClientRect();
      return document.elementFromPoint(b.x+8,b.y+b.height/2)===el;
    }),'navigation must not cover the file panel');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:980,height:720});
  }
  if(theme) {
    await page.getByRole('button',{name:'主题',exact:true}).click();
    await page.locator('[data-theme="violet@2.1.0"]').click();
    assert.equal(await page.locator('.mm-node-graph').evaluate(el=>getComputedStyle(el).getPropertyValue('--nt-cap')),'#8855aa');
  }
  await page.locator('.node-heading .title').first().click();
  const editor=page.locator('.node-heading textarea').first();
  await editor.fill(value);
  await editor.press('Tab');
  const resultPath=join(docs,label+'.html');
  const doc=await download(page,async()=>{
    if(useFirefox)await page.keyboard.press('Control+s');
    else{
      await fileMenu.click();
      await page.getByRole('button',{name:'下载副本',exact:true}).click();
    }
  },resultPath);
  assert.equal(doc.datasets[0].rows[0].values.title,value);
  if(theme)assert.equal(doc.datasetThemes[doc.views[0].dataset],'violet@2.1.0');
  if(label==='卸载后'){
    await fileMenu.click();
    await download(page,()=>page.getByRole('button',{name:'导出独立 HTML'}).click(),exported);
  }
  await page.close();
  const fresh=await coldOpen(browser,resultPath);
  await fresh.locator('.node-heading .title').first().getByText(value,{exact:true}).waitFor();
  if(theme)assert.equal(await fresh.locator('.mm-node-graph').evaluate(el=>getComputedStyle(el).getPropertyValue('--nt-cap')),'#8855aa');
  if(label==='独立版'){
    assert.ok(doc.resources.scripts[0].startsWith('data:'));
    await fresh.locator('img[alt="标记"]').first().waitFor({state:'attached'});
    assert.ok(await fresh.locator('img[alt="标记"]').first().evaluate(el=>el.naturalWidth>0));
  }
  await fresh.close();
  console.log(label,'offline: edit, save to disk and reopen OK');
}

// Keep the real file handle for read/permission failure/refresh. A test writer
// replaces Chrome's native consent dialog for one disposable file only.
async function linkedSave(browser,input,label) {
  const path=join(docs,label+'.html');
  await cp(input,path);
  const page=await coldOpen(browser,path);
  await page.exposeFunction('saveFixture',source=>writeFile(path,source));
  await page.evaluate(()=>{
    window.addEventListener('dragover',e=>e.preventDefault());
    window.addEventListener('drop',async e=>{
      e.preventDefault();window.fixture=await e.dataTransfer.items[0].getAsFileSystemHandle();
    });
    window.showOpenFilePicker=async()=>[window.fixture];
    FileSystemFileHandle.prototype.requestPermission=async()=> 'granted';
    FileSystemFileHandle.prototype.createWritable=async()=>{
      let data;
      return {write:async bytes=>{data=bytes},close:()=>window.saveFixture(data),abort:async()=>{}};
    };
  });
  const client=await page.context().newCDPSession(page);
  for(const type of ['dragEnter','dragOver','drop'])await client.send('Input.dispatchDragEvent',{
    type,x:250,y:220,data:{items:[],files:[path],dragOperationsMask:1}
  });
  await page.waitForFunction(()=>window.fixture);
  await page.getByRole('button',{name:'关联原文件'}).click();
  await page.locator('[data-save-mode=bound]').waitFor();
  await page.locator('.node-heading .title').first().click();
  const editor=page.locator('.node-heading textarea').first();
  await editor.fill(label);
  const saved=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
  await editor.press('Control+s');
  await saved;
  await page.close();
  const original=parseDocument(await read(input)),changed=parseDocument(await read(path));
  assert.equal(changed.datasets[0].rows[0].values.title,label);
  assert.deepEqual(changed.resources,original.resources);
  const fresh=await coldOpen(browser,path);
  await fresh.locator('.node-heading .title').first().getByText(label,{exact:true}).waitFor();
  await fresh.close();
  console.log(label,'Ctrl+S disk readback and new context OK (picker and writer simulated)');
}

let browser;
try{
  await mkdir(docs);
  const archive=process.argv.find(s=>s.startsWith('--package='))?.slice(10);
  const pkg=archive?resolve(archive):join(work,npm(['pack','--pack-destination',work],repo).split('\n').at(-1));
  const old=join(docs,'original.html'),migrated=join(docs,'migrated.html'),backup=join(work,'legacy');
  if(previous){
    install(resolve(previous));
    const oldCli=existsSync(cli)?cli:join(modules,'mindmap/dist/html/mindmap.mjs');
    const {chart}=JSON.parse(run(oldCli,['create',old]));
    await cp(dirname(fileURLToPath(new URL(chart.resources.scripts[0],pathToFileURL(old)))),backup,{recursive:true});
    // The renamed CLI can coexist with the original package. Simulate the old
    // installation being removed so a legacy document really loses its assets.
    if(oldCli!==cli)npm(['uninstall','--global','--prefix',prefix,'--ignore-scripts','mindmap']);
  }
  install(pkg);
  assert.equal(run(cli,['--version']),JSON.parse(await read(join(repo,'package.json'))).version);
  if(previous){
    const source=await read(old);
    const originalState=command('inspect',old);
    const wasShared=originalState.mode==='shared';
    assert.equal(originalState.valid,wasShared);
    assert.ok(command('migrate',old,migrated,'--runtime-dir',backup).valid);
    assert.equal(await read(old),source);
    assert.deepEqual(parseDocument(source).datasets,parseDocument(await read(migrated)).datasets);
    const relocated=command('migrate',old,'--in-place');
    assert.equal(relocated.changed,!wasShared);
    assert.ok(relocated.valid);
    if(wasShared)assert.equal(await read(old),source);
    else assert.equal(await read(relocated.backup),source);
    assert.deepEqual(parseDocument(await read(old)).datasets,parseDocument(source).datasets);
    assert.equal(command('migrate',old,'--in-place').changed,false);
    await rm(backup,{recursive:true});
    console.log('Previous package upgraded; old resources migrated with no source overwrite');
  }
  const theme=join(work,'violet.json');
  await writeFile(theme,JSON.stringify({id:'violet',name:'紫藤',version:'2.1.0',base:'sky',tokens:{'nt-cap':'#8855aa'},
    colors:['#884499','#337799','#119933','#112233','#558811','#773311','#443377','#663388']}));
  command('theme','install',theme);
  const created=command('create',file);
  assert.equal(command('inspect',file).mode,'shared');
  assert.ok(created.chart.resources.scripts[0].startsWith(pathToFileURL(home).href+'/'));
  command('theme','remove','violet@2.1.0');
  assert.equal(command('theme','list').length,7);
  const original=await read(file);
  const image=join(docs,'pic.png');
  await writeFile(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  const illustrated=join(docs,'illustrated.html');
  await writeFile(illustrated,original.replace('"card": ""','"card": "![标记](pic.png)"'));
  assert.equal(command('standalone',illustrated,portable).mode,'standalone');
  await unlink(image);
  assert.equal(command('doctor').valid,true);
  const firstRuntime=fileURLToPath(created.chart.resources.scripts[0]),js=await readFile(firstRuntime);
  await writeFile(firstRuntime,'damaged');
  run(cli,['doctor'],work,1);
  assert.equal(command('repair').valid,true);
  assert.ok(js.equals(await readFile(firstRuntime)));
  install(await successor());
  assert.equal(run(cli,['--version']),'9.0.0-test.2');
  const future=join(docs,'新图.html');
  command('create',future);
  assert.equal(command('inspect',future).version,'9.0.0-test.1');
  assert.equal(command('inspect',file).version,RELEASE);
  assert.ok(command('runtime','list').length>=2);
  assert.ok(js.equals(await readFile(firstRuntime)));
  assert.equal(await read(file),original);
  if(!cliOnly)browser=await launchBrowser();
  await exercise(browser,file,'升级后',true);
  if(!cliOnly&&!useFirefox)await linkedSave(browser,file,'升级后原地保存');
  await browser?.close();
  npm(['uninstall','--global','--prefix',prefix,'--ignore-scripts',manifest.name]);
  assert.ok(!existsSync(installed)&&!existsSync(cli));
  assert.equal(await read(file),original);
  if(!cliOnly)browser=await launchBrowser();
  await exercise(browser,file,'卸载后',true);
  if(!cliOnly&&!useFirefox)await linkedSave(browser,file,'卸载后原地保存');
  await exercise(browser,future,'新版文档');
  if(previous){
    await verifyFiles(old);
    if(useFirefox)await exercise(browser,old,'迁移旧图');
    else if(!cliOnly)await linkedSave(browser,old,'迁移旧图原地保存');
    else await verifyFiles(migrated);
  }
  await browser?.close();
  await rename(home,join(work,'unavailable'));
  if(!cliOnly)browser=await launchBrowser();
  await exercise(browser,portable,'独立版');
  if(!cliOnly&&!useFirefox)await linkedSave(browser,portable,'独立版原地保存');
  if(!cliOnly)await exercise(browser,exported,'浏览器独立版',true);
  console.log('PASS',process.platform,cliOnly?'CLI upgrade, uninstall, offline resource files':browser.browserType().name()+' '+browser.version());
}finally{
  await browser?.close();
  await rm(work,{recursive:true,force:true});
}
