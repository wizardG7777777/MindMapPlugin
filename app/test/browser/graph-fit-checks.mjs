import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fromGraph, parseDocument } from '../../src/document-codec.ts';
import { RELEASE } from '../../src/model.ts';

// Match the reported free layout: a center, six branches, 18 leaves and
// an extra node to the far right, viewed at a saved 72% on another screen.
export function makeGraphDoc() {
  const nodes=[];
  function add(title,x,y,parent) {
    const id='item-'+nodes.length;
    const node={id,x,y,title,card:'现代网页的组成部分',notes:'',shape:'round-rect',classes:['basic'],edges:[]};
    if(parent)parent.edges.push({id:'to-'+id,target:id,kind:'bezier',label:''});
    nodes.push(node);
    return node;
  }
  const root=add('现代网页应用架构',0,0);
  for (const [i,title] of ['客户端与前端层','网络与边缘层','安全与身份认证','应用与服务层','数据与存储层','工程化与可观测性'].entries()) {
    const side=i<3?-1:1,y=(i%3-1)*460;
    const branch=add(title,side*340,y,root);
    for (const j of [-1,0,1]) add(title+' · '+(j+2),side*700,y+j*140,branch);
  }
  add('能看到吗？',1380,320,nodes.at(-3));
  const doc=fromGraph({lang:'zh-CN',classes:['map','default'],nodes,title:root.title,zoom:.72,
    resources:{scripts:['runtime/'+RELEASE+'/app.js'],css:['runtime/'+RELEASE+'/app.css']}});
  doc.datasetThemes={cards:'sky@1.0.0'};
  const view=doc.views[0];
  view.editable=true;
  view.name=root.title;
  doc.views.push({...structuredClone(view),id:'detail',name:'仅根节点',exclude:nodes.slice(1).map(n=>n.id)});
  return doc;
}

export async function checkGraphFit(page) {
  const go=id=>page.locator('select[aria-label="全部视图"]').selectOption(id);
  const zoom=page.locator('input[aria-label="画布缩放"]');
  async function checkSavedZoom(expected) {
    await page.locator('summary[aria-label="文件"]').click();
    const copy=page.waitForEvent('download');
    await page.locator('.mm-file-panel button').filter({hasText:'下载副本'}).click();
    const saved=parseDocument(await readFile(await (await copy).path(),'utf8'));
    assert.equal(saved.views.find(v=>v.id==='free').layout.zoom,expected);
  }
  const resize=async (width,height)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
  };
  async function checkBounds(count) {
    const bounds=await page.evaluate(()=>{
      const boxes=Array.from(document.querySelectorAll('article.node'),el=>el.getBoundingClientRect());
      const right=document.querySelector('.toolbar').getBoundingClientRect().right;
      const bottom=document.querySelector('.viewport-tools').getBoundingClientRect().bottom;
      return {count:boxes.length,
        left:Math.min(...boxes.map(b=>b.left))-right,top:Math.min(...boxes.map(b=>b.top))-bottom,
        right:innerWidth-Math.max(...boxes.map(b=>b.right)),bottom:innerHeight-Math.max(...boxes.map(b=>b.bottom))};
    });
    assert.equal(bounds.count,count);
    assert.ok(Math.min(bounds.left,bounds.right,bounds.top,bounds.bottom)>10,JSON.stringify(bounds));
    assert.ok(Math.abs(bounds.left-bounds.right)<6&&Math.abs(bounds.top-bounds.bottom)<6,JSON.stringify(bounds));
  }
  await checkBounds(26);
  const initial=Number(await zoom.inputValue());
  assert.ok(initial>0&&initial<72);
  await checkSavedZoom(.72);
  await go('detail');await checkBounds(1);
  assert.equal(Number(await zoom.inputValue()),72);
  await go('free');await checkBounds(26);
  await resize(2100,1400);await checkBounds(26);
  assert.equal(Number(await zoom.inputValue()),72,'a narrow pane must not overwrite the saved preference');
  await resize(912,550);await checkBounds(26);
  await zoom.fill('97');
  await resize(912,996);
  assert.equal(Number(await zoom.inputValue()),97);
  await checkSavedZoom(.97);
  await go('detail');await go('free');
  assert.equal(Number(await zoom.inputValue()),97,'returning to a view retains manual zoom in this session');
  await page.reload();
  await page.locator('article.node').first().waitFor();
  await checkBounds(26);
}
