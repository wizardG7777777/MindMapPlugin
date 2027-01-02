// Chrome automates file drops but not its native Open dialog. Give the picker
// real disk-backed FileSystemFileHandles, leaving the app's read/observer/IDB paths intact.
import assert from 'node:assert/strict';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {charts} from '../../scripts/chart-api.ts';
import {standalone} from '../../scripts/document-resources.ts';
import {RELEASE} from '../../src/model.ts';

const dist=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const folder=await mkdtemp(join(tmpdir(),'mindmap-native-'));
const browser=await chromium.launch({channel:process.argv.includes('--edge')?'msedge':'chrome'});
async function check(name, polling,preview=false) {
  const page=await browser.newPage({offline:true, viewport:{width:820,height:720}});
  page.setDefaultTimeout(6500);
  const network=[], errors=[];
  page.on('request',r=>{ if(/^https?:/.test(r.url())) network.push(r.method()) });
  page.on('pageerror',e=>errors.push(e.message));
  const docName=name+(preview?' 预览':'')+' #本地.html';
  const file=join(folder,'maps',docName);
  const sample=join(dist,'maps',name+'.html');
  if(preview){
    await standalone(sample,file);
    await page.addInitScript(()=>{
      const observer=new MutationObserver(()=>{
        if(!document.getElementById('mindmap-data'))return;
        observer.disconnect();
        document.documentElement.dataset.preview='host';
        document.body.style.margin='0';
        document.head.prepend(document.createElement('style'));
      });
      observer.observe(document,{childList:true,subtree:true});
    });
  }else await cp(sample,file);
  const source=await readFile(file,'utf8');
  const wrong=join(folder,'maps','不同文件名.html');
  const changed=join(folder,'other',docName);
  await writeFile(wrong,source);
  await writeFile(changed,source.replace('<title>','<title>外部修改'));
  await page.addInitScript(disableObserver=>{
    if(disableObserver)window.FileSystemObserver=undefined;
    window.handles=[];
    window.destinations=0;
    window.showSaveFilePicker=()=>{window.destinations++;throw Error('unexpected Save As')};
    window.addEventListener('dragover',e=>e.preventDefault());
    window.addEventListener('drop',async e=>{
      e.preventDefault();
      window.handles=await Promise.all([...e.dataTransfer.items].map(i=>i.getAsFileSystemHandle()));
    });
    window.showOpenFilePicker=async()=>{
      if(!window.handles.length)throw new DOMException('cancel','AbortError');
      return [window.handles.shift()];
    };
  },polling);
  await page.goto(pathToFileURL(file).href);
  const link=page.getByRole('button',{name:'关联原文件'});
  const multi=name==='studio';
  const heading=page.locator(multi?'.mm-title':'.node-heading .title').first();
  await link.waitFor();
  if(multi){
    await page.setViewportSize({width:360,height:720});
    await link.click({trial:true});
    await page.setViewportSize({width:820,height:720});
  }
  await heading.click();
  const edit=page.locator(multi?'.mm-inline input':'.node-heading textarea').first();
  await edit.fill('未保存的本地草稿');
  if(multi)await edit.press('Enter');
  const draft=()=>heading.evaluate(el=>el.querySelector('textarea')?.value??el.innerText);
  await link.click(); // cancelled
  const client=await page.context().newCDPSession(page);
  // Chromium uniquifies same-named files in a single drop. Select each separately.
  async function select(path) {
    for(const type of ['dragEnter','dragOver','drop'])await client.send('Input.dispatchDragEvent',{
      type,x:250,y:220,data:{items:[],files:[path],dragOperationsMask:1},
    });
    await page.waitForFunction(()=>window.handles.length===1);
    await link.click();
  }
  for(const [path,error] of [[wrong,'同名 HTML'],[changed,'与打开时的内容不同']]){
    await select(path);
    await page.getByText(error,{exact:false}).first().waitFor();
    assert.equal(await draft(),'未保存的本地草稿');
  }
  await page.evaluate(()=>{
    FileSystemFileHandle.prototype.requestPermission=async()=> 'denied';
  });
  await page.getByRole('button',{name:'保存',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'允许写回原文件'});
  await dialog.waitFor();
  assert.ok((await dialog.locator('input').inputValue()).endsWith(docName));
  if(preview){
    await dialog.getByRole('button',{name:'选择原文件并保存'}).click();
    await dialog.waitFor({state:'hidden'});
    await link.waitFor();
    await select(file);
    await link.waitFor({state:'hidden'});
    await page.keyboard.press('Control+s');
  }else{
    const box=await dialog.boundingBox();
    for(const type of ['dragEnter','dragOver','drop'])await client.send('Input.dispatchDragEvent',{
      type,x:box.x+box.width/2,y:box.y+box.height/2,data:{items:[],files:[file],dragOperationsMask:1},
    });
  }
  await link.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.destinations),0);
  await page.getByText('未获得文件写入授权',{exact:false}).first().waitFor();
  assert.equal(await draft(),'未保存的本地草稿');
  assert.equal(await readFile(file,'utf8'),source);
  assert.equal(await readFile(wrong,'utf8'),source);
  for(const value of ['外部更新一','外部更新二']){
    if(value==='外部更新二'){
      await page.reload();
      await heading.filter({hasText:'外部更新一'}).waitFor();
      assert.equal(await link.count(),0);
    }
    const data=charts.read(file);
    if(multi)data.chart.views.find(v=>v.id===data.chart.active).name=value;
    else data.chart.nodes[0].title=value;
    charts.save(file,data);
    if(value==='外部更新一'){
      await page.locator('[data-draft-conflict]').waitFor();
      assert.equal(await draft(),'未保存的本地草稿');
      await page.keyboard.press('Control+s');
      assert.deepEqual(charts.read(file).chart,data.chart);
      await page.getByRole('button',{name:'保留草稿并加载磁盘版'}).click();
      await page.locator('[data-draft-recovery]').waitFor();
    }
    await heading.filter({hasText:value}).waitFor();
    assert.equal(await link.count(),0);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(network,[]);
  await page.close();
  console.log(name,preview?'decorated standalone':'ordinary','offline handle, cancel, mismatch, denied write, two external refreshes across reload OK');
}
try{
  await cp(join(dist,'runtime',RELEASE),join(folder,'runtime',RELEASE),{recursive:true});
  for(const dir of ['maps','other'])await mkdir(join(folder,dir));
  await check('studio',false);
  await check('minimal',true);
  await check('studio',true,true);
}finally{
  await browser.close();
  await rm(folder,{recursive:true,force:true});
}
