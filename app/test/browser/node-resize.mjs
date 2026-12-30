import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { charts } from '../../scripts/chart-api.ts';
import { launchBrowser } from './launch.mjs';

const work=await mkdtemp(join(tmpdir(),'mindmap-node-resize-'));
process.env.MINDMAP_DATA_HOME=join(work,'assets');
const file=join(work,'项目树.html');
let browser,session,page;
try {
  const initial=charts.create(file),doc=initial.chart,view=doc.views[0],set=doc.datasets[0];
  const [root]=set.rows,scale=.8;
  view.layout.zoom=scale;
  root.values={title:'项目树',card:'初始项目',notes:''};
  for(const [shape,x,y] of [['rect',360,0],['diamond',0,640],['circle',420,640],['parallelogram',840,640]]){
    set.rows.push({id:shape,values:{title:shape,card:'',notes:''}});
    view.layout.cards[shape]={x,y,shape,classes:['basic']};
  }
  doc.relations.push({dataset:set.id,id:'next',source:root.id,target:'rect',direction:'directed',label:''});
  charts.save(file,initial);
  browser=await launchBrowser();
  const errors=[];
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const node=id=>page.locator('article[data-node-id="'+id+'"]');
  const box=id=>node(id).boundingBox();
  const action=name=>page.getByRole('menuitem',{name,exact:true});
  const choose=async(id,label,option)=>{
    await node(id).click({button:'right'});
    await action(label).click();
    if(option)await page.locator('.mm-context-submenu').getByText(option,{exact:true}).click();
    await settle();
  };
  const undo=async()=>{await page.keyboard.press('Control+z');await settle()};
  const closeTo=(value,expected,tolerance=.1)=>assert.ok(Math.abs(value-expected)<tolerance,value+' vs '+expected);
  async function open(){
    session=await charts.open(file);
    page=await browser.newPage({viewport:{width:1440,height:1160}});
    page.setDefaultTimeout(6500);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(session.url);
    await page.locator('.mm-head [data-save-mode="bound"]').waitFor();
    await node(root.id).waitFor();await settle();
  }
  async function drag(id,edge,dx,dy,{cancel=false,inspect}={}){
    await node(id).hover();
    const handle=node(id).locator('[data-resize-handle="'+edge+'"]');
    await handle.hover();
    const b=await handle.boundingBox();
    await page.mouse.down();
    await page.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy,{steps:6});
    await settle();
    const preview=await box(id);
    await inspect?.(preview);
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();await settle();
    if(!cancel)assert.deepEqual(await box(id),preview,'release must preserve the preview');
    return preview;
  }
  await open();
  const id=root.id,start=await box(id),neighbor=await box('rect');
  const path=()=>page.locator('.edge-visible').getAttribute('d');
  const initialPath=await path();
  const card=node(id).locator('.node-body textarea');
  const long='按项目分类检查各个节点中的说明文字。'.repeat(20);
  await node(id).locator('.node-body').click();
  await card.fill(long);await settle();
  assert.deepEqual(await box(id),start,'auto sizing waits for editing to finish');
  assert.deepEqual(await box('rect'),neighbor);
  await page.mouse.click(180,180);await settle();
  assert.ok((await box(id)).height>start.height);
  await undo();
  assert.deepEqual(await box(id),start);
  assert.deepEqual(await box('rect'),neighbor);

  const cancelled=await drag(id,'se',42,38,{cancel:true});
  assert.ok(cancelled.width>start.width);
  assert.deepEqual(await box(id),start);
  assert.equal(await path(),initialPath);
  await drag(id,'e',180,0,{inspect:async preview=>{
    assert.ok(preview.x+preview.width>neighbor.x);
    assert.deepEqual(await box('rect'),neighbor,'a resize preview must not displace the neighbor');
  }});
  assert.notDeepEqual(await box('rect'),neighbor,'resolve the collision on release');
  await undo();
  assert.deepEqual(await box(id),start);
  assert.deepEqual(await box('rect'),neighbor);
  const wider=await drag(id,'e',40,24);
  closeTo(wider.width,start.width+40,1.1);
  closeTo(wider.height,start.height);
  assert.notEqual(await path(),initialPath);
  const taller=await drag(id,'n',21,-24);
  closeTo(taller.width,wider.width);
  closeTo(taller.height,wider.height+24,1.1);
  closeTo(taller.y+taller.height,wider.y+wider.height);
  await undo();
  assert.deepEqual(await box(id),wider);
  await choose(id,'锁定比例','自动适应内容');
  assert.deepEqual(await box(id),start);
  await undo();
  assert.deepEqual(await box(id),wider);

  for(const ratio of ['4:3','16:9','1:1','3:4','9:16']){
    await choose(id,'锁定比例',ratio);
    const [w,h]=ratio.split(':').map(Number),before=await box(id);
    closeTo(before.width,before.height*w/h);
    const after=await drag(id,'se',33,21);
    assert.ok(after.width>before.width);
    closeTo(after.width,after.height*w/h);
    await undo();await undo();
    assert.deepEqual(await box(id),wider);
  }
  for(const shape of ['diamond','circle','parallelogram']){
    const before=await box(shape),free=await drag(shape,'se',36,-16);
    closeTo(free.width,before.width+36,1.1);
    closeTo(free.height,before.height-16,1.1);
    await choose(shape,'锁定比例','16:9');
    const after=await drag(shape,'e',20,0);
    closeTo(after.width,after.height*16/9);
    const outline=await node(shape).locator('.node-contour').boundingBox();
    closeTo(outline.width,outline.height*16/9);
  }
  await choose('circle','锁定比例','自由拖拽');
  const circle=await box('circle');
  closeTo((await drag('circle','s',0,20)).width,circle.width);

  await node(id).locator('.node-body').click();
  await card.fill(long);await settle();
  assert.deepEqual(await box(id),wider);
  assert.deepEqual(await box('rect'),neighbor);
  await card.press('Control+End');
  await page.keyboard.insertText('连续输入，检查光标是否留在当前卡片内。'.repeat(3));await settle();
  assert.ok(await card.evaluate(el=>{
    const region=el.closest('.node-body'),bounds=region.getBoundingClientRect();
    const caret=region.querySelector('.text-caret').getBoundingClientRect();
    return region.scrollTop>0 && caret.top>=bounds.top-1 && caret.bottom<=bounds.bottom+1;
  }),'long text must keep the insertion point in view');
  await card.fill(long);await settle();
  await page.mouse.click(180,180);await settle();
  assert.deepEqual(await box(id),wider);
  assert.deepEqual(await box('rect'),neighbor);
  assert.ok(await node(id).locator('.node-body').evaluate(el=>el.scrollHeight>el.clientHeight));
  await choose(id,'锁定大小');
  await node(id).hover();
  assert.equal(await node(id).locator('[data-resize-handle]:visible').count(),0);
  await choose(id,'解锁大小');
  assert.deepEqual(await box(id),wider);
  await choose('rect','锁定大小');
  assert.deepEqual(await box('rect'),neighbor);
  await node('rect').click({button:'right'});
  assert.ok(await action('锁定比例').isDisabled());
  await page.keyboard.press('Escape');
  await node('rect').locator('.expand').click();await settle();
  assert.ok((await box('rect')).width>neighbor.width);
  await choose('rect','解锁大小');
  await choose('rect','锁定大小');
  await node('rect').locator('.expand').click();await settle();
  assert.deepEqual(await box('rect'),neighbor,'locking in the reader must use the collapsed footprint');
  await page.getByRole('button',{name:'阅读模式',exact:true}).click();await settle();
  assert.equal(await page.locator('[data-resize-handle]').count(),0);
  await page.getByRole('button',{name:'返回编辑',exact:true}).click();await settle();
  const written=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
  await page.locator('.mm-head [data-save-mode="bound"]').click();
  await written;
  assert.ok(charts.validate(file).valid);
  const saved=charts.read(file).chart,cards=saved.views[0].layout.cards;
  closeTo(cards[id].size.width,wider.width/scale);
  closeTo(cards[id].size.height,wider.height/scale);
  assert.equal(cards[id].size.locked,undefined);
  assert.equal(cards.rect.size.locked,true);
  assert.equal(cards.diamond.size.ratio,'16:9');
  assert.equal(cards.circle.size.ratio,undefined);
  assert.equal(saved.datasets[0].rows[0].values.card,long);
  await page.close();charts.close(session);
  await open();
  closeTo((await box(id)).width,wider.width);
  await node('rect').click({button:'right'});
  await action('解锁大小').waitFor();
  await page.keyboard.press('Escape');
  const diamond=await drag('diamond','se',24,14);
  closeTo(diamond.width,diamond.height*16/9);
  assert.deepEqual(errors,[]);
  console.log('Node resize verified at 80% zoom: free axes, five ratios, shape outlines, cancellation, undo, lock, overflow, save and reopen.');
} finally {
  await browser?.close();
  if(session)charts.close(session);
  await rm(work,{recursive:true,force:true});
}
