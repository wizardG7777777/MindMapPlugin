// After npm run build: node app/test/browser/host-preview.mjs [--edge|--firefox]
// A browser analogue of a decorated preview, not a test of a particular host's file grants.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {charts} from '../../scripts/chart-api.ts';
import {standalone} from '../../scripts/document-resources.ts';
import {parseDocument,serializeDocument} from '../../src/document-codec.ts';
import {duplicateView} from '../../src/visual-actions.ts';
import {RELEASE} from '../../src/model.ts';
import {launchBrowser} from './launch.mjs';

const work=await mkdtemp(join(tmpdir(),'mindmap-host-'));
process.env.MINDMAP_DATA_HOME=join(work,'assets');
const source=join(work,'source.html'),file=join(work,'独立图 #1.html');
const errors=[],requests=[];
let browser;

// Decorate the live tree while the parser is still running. Do not edit
// the file being loaded, or accidentally exercise only post-mount changes.
function decorate({extras,blockStorage}){
  if(blockStorage)for(const name of ['sessionStorage','localStorage']){
    Object.defineProperty(window,name,{get(){throw new DOMException('storage disabled','SecurityError')}});
  }
  const observer=new MutationObserver(()=>{
    if(!document.getElementById('mindmap-data'))return;
    observer.disconnect();
    window.decoratedBeforeBoot=!document.getElementById('mindmap-editor');
    for(const element of [document.documentElement,document.body]){
      element.dataset.previewHost='preview-only';
      element.style.setProperty('--preview-only','1');
    }
    if(!extras)return;
    const meta=document.createElement('meta');
    meta.name='preview-only';meta.content='host';
    const style=document.createElement('style');
    style.textContent='.preview-only { pointer-events:none }';
    const link=document.createElement('link');
    link.rel='stylesheet';link.href='data:text/css,.preview-only%7Bdisplay:none%7D';
    const script=document.createElement('script');
    script.textContent='/* preview-only */';
    document.head.prepend(meta,style,link,script);
    const overlay=document.createElement('aside');
    overlay.className='preview-only';overlay.textContent='preview-only';
    document.body.prepend(overlay);
  });
  observer.observe(document,{childList:true,subtree:true});
}

try {
  const initial=charts.create(source,'预览 & 验证'),doc=initial.chart;
  const [dataset]=doc.datasets,[root]=dataset.rows;
  root.values={title:'根节点',card:'正文',notes:'根节点的笔记'};
  dataset.rows.push({id:'child',values:{title:'子节点',card:'说明',notes:'原始笔记'}});
  doc.views[0].layout.cards.child={x:390,y:120,shape:'round-rect',classes:['basic']};
  doc.relations.push({id:'edge',source:root.id,target:'child',dataset:dataset.id,direction:'directed',label:'分支'});
  duplicateView(doc);
  charts.save(source,initial);
  await standalone(source,file);
  const original=await readFile(file,'utf8'),expected=parseDocument(original);
  assert.throws(()=>parseDocument(original.replace('<html ','<html data-preview-host="preview-only" ')),/html 包含不支持的属性/);
  assert.throws(()=>parseDocument(original.replace('</head>','<style>/* preview-only */</style></head>')),/文档结构/);
  browser=await launchBrowser();
  async function open(path,options){
    const page=await browser.newPage({acceptDownloads:true,viewport:{width:1430,height:920}});
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.method())});
    await page.addInitScript(decorate,options);
    await page.goto(pathToFileURL(path).href);
    assert.equal(await page.evaluate(()=>window.decoratedBeforeBoot),true);
    await page.locator('.mm-head,.warnings').first().waitFor();
    return page;
  }
  for(const options of [{extras:false},{extras:true},{extras:true,blockStorage:true}]){
    const page=await open(file,options);
    assert.deepEqual(await page.locator('.warnings').allTextContents(),[]);
    assert.equal(await page.locator('article.node').count(),2);
    await page.locator('g.edge[data-edge-id=edge] .edge-visible').waitFor();
    const child=page.locator('article[data-node-id=child]');
    await child.locator('button.expand').click();
    const notes=child.locator('.notes textarea');
    assert.equal(await notes.inputValue(),'原始笔记');
    const edited='新笔记\n保留 <HTML> & 文字';
    await notes.fill(edited);
    for(const action of ['下载副本','导出独立 HTML']){
      await page.locator('summary[aria-label="文件"]').click();
      const pending=page.waitForEvent('download');
      await page.getByRole('button',{name:action,exact:true}).click();
      const html=await readFile(await (await pending).path(),'utf8');
      assert.ok(!html.includes('preview-only'),action);
      const saved=parseDocument(html);
      assert.ok(serializeDocument(saved)===html,action+' must be canonical');
      assert.equal(saved.title,expected.title);
      assert.equal(saved.lang,expected.lang);
      assert.deepEqual(saved.classes,expected.classes);
      assert.deepEqual(saved.relations,expected.relations);
      assert.deepEqual(saved.views.map(v=>v.id),expected.views.map(v=>v.id));
      assert.equal(saved.active,expected.active);
      const datasets=structuredClone(expected.datasets);
      datasets[0].rows[1].values.notes=edited;
      assert.deepEqual(saved.datasets,datasets);
      assert.ok(saved.resources.css[0]===expected.resources.css[0],'host stylesheet leaked into export');
      assert.ok(saved.resources.scripts[0].endsWith('/runtime/'+RELEASE+'/app.js'));
    }
    await page.close();
  }
  // Keep the raw JSON intact during DOM extraction. Re-encoding a parsed
  // object would hide a duplicate key and silently accept ambiguous content.
  const invalid=join(work,'重复字段.html');
  const duplicate=original.replace('"active":','"active":"ambiguous","active":');
  assert.throws(()=>parseDocument(duplicate),/JSON 字段重复/);
  await writeFile(invalid,duplicate);
  const rejected=await open(invalid,{extras:true});
  assert.match(await rejected.locator('.warnings').innerText(),/JSON 字段重复/);
  assert.equal(await rejected.locator('article.node').count(),0);
  await rejected.close();
  assert.ok(await readFile(file,'utf8')===original);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Host-decorated file preview, blocked storage, notes, multiple views, links, clean downloads and strict disk parsing passed.');
} finally {
  await browser?.close();
  await rm(work,{recursive:true,force:true});
}
