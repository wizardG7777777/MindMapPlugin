// Exercise the same file and JSON interface a local Agent uses. The second
// node graph deliberately shares its dataset and has its own color overrides.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { charts } from '../../scripts/chart-api.ts';
import { chartPalettes } from '../../src/chart-palettes.ts';
import { launchBrowser } from './launch.mjs';

const work=await mkdtemp(join(tmpdir(),'mindmap-node-theme-'));
process.env.MINDMAP_DATA_HOME=join(work,'assets');
const file=join(work,'主题.html');
const cli=fileURLToPath(new URL('../../../dist/html/mindmap.mjs',import.meta.url));
function run(command,data){
  const result=spawnSync(process.execPath,[cli,command,file],{encoding:'utf8',windowsHide:true,
    input:data&&JSON.stringify(data),timeout:15000});
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout);
}

let browser,session;
try {
  const first=run('create'),doc=first.chart,view=doc.views[0],set=doc.datasets[0];
  assert.deepEqual(view.themeSlots,{});
  assert.equal(view.colors,undefined);
  const [root]=set.rows;
  for(const [id,shape,x,y,parent] of [
    ['a','rect',360,-170,root.id],['b','circle',360,160,root.id],
    ['c','diamond',710,-170,'a'],['d','parallelogram',710,160,'b'],
  ]){
    set.rows.push({id,values:{title:id,card:'',notes:''}});
    view.layout.cards[id]={x,y,shape,classes:['basic']};
    doc.relations.push({dataset:set.id,id:'edge-'+id,source:parent,target:id,direction:'directed',label:''});
  }
  const other={...structuredClone(view),id:'detail',name:'同数据集',colors:{a:'#a3421b'},themeSlots:{a:1}};
  doc.views.push(other);
  const saved=run('save',first);
  browser=await launchBrowser();
  const errors=[];
  async function open(){
    session=await charts.open(file);
    const page=await browser.newPage({viewport:{width:1300,height:780}});
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(session.url);
    await page.locator('.mm-head [data-save-mode="bound"]').waitFor();
    await page.locator('article.node').first().waitFor();
    return page;
  }
  let page=await open();
  const node=id=>page.locator('article[data-node-id="'+id+'"]');
  const theme=()=>page.getByRole('button',{name:'主题',exact:true});
  const reset=()=>page.getByRole('menuitem',{name:'恢复主题配色',exact:true});
  async function choose(id){
    await theme().click();
    await page.locator('[data-theme="'+id+'@1.0.0"]').click();
    await page.locator('.mm-node-graph[data-palette="'+id+'"]').waitFor({state:'attached'});
  }
  async function color(id,label){
    await node(id).click({button:'right'});
    await page.getByRole('menuitem',{name:'修改颜色',exact:true}).click();
    await page.getByRole('menuitemradio',{name:label,exact:true}).click();
  }
  async function save(){
    const written=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
    await page.locator('.mm-head [data-save-mode="bound"]').click();
    await written;
    return run('read').chart;
  }
  const slots=()=>page.locator('article.node').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.themeSlot)));
  assert.deepEqual(await slots(),[0,1,2,3,4]);
  run('update',{revision:saved.revision,changes:[{op:'add',path:'/views/0/themeSlots/a',value:7}]});
  await page.locator('[data-node-id=a][data-theme-slot="7"]').waitFor();
  const grouped=[0,7,2,2,4];
  for(const [id,palette] of Object.entries(chartPalettes)){
    await choose(id);
    assert.deepEqual(await slots(),grouped);
    const paints=await page.locator('article.node').evaluateAll(nodes=>nodes.map(n=>{
      const title=n.querySelector('.node-title-cap')??n.querySelector('.node-heading .field.title');
      const css=getComputedStyle(title);
      // Firefox can return an empty shorthand for layered backgrounds.
      const paint=title instanceof SVGElement?css.fill:css.backgroundColor+' '+css.backgroundImage;
      return {color:n.style.getPropertyValue('--node-theme-color'),paint};
    }));
    assert.deepEqual(paints.map(p=>p.color),grouped.map(i=>palette.colors[i]));
    for(const [parent,child] of [[0,1],[0,2],[1,3],[2,4]]){
      assert.notEqual(paints[parent].color,paints[child].color,id);
      assert.notEqual(paints[parent].paint,paints[child].paint,id+' '+parent+' → '+child);
    }
  }
  await color('a','紫色');
  await choose('miami-day');
  assert.equal(await node('a').getAttribute('data-custom-color'),'#8a5aa0');
  assert.equal(await node('a').getAttribute('data-theme-slot'),null);
  assert.equal(await node('c').getAttribute('data-theme-slot'),'2');
  await color('a','恢复默认颜色');
  assert.equal(await node('a').getAttribute('data-theme-slot'),'7');
  await color('a','紫色');await color('b','绿色');
  const marked=await save();
  assert.deepEqual(marked.views[0].colors,{a:'#8a5aa0',b:'#377954'});
  await page.close();charts.close(session);
  page=await open();
  for(const id of ['miami-night','pets','miami-day']){
    await choose(id);
    assert.equal(await node('b').locator('.node-contour').evaluate(el=>getComputedStyle(el).stroke),'rgb(55, 121, 84)');
    assert.equal(await node('a').evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(138, 90, 160)');
  }
  await theme().click();
  assert.match(await reset().innerText(),/2 个节点/);
  await reset().click();
  assert.deepEqual(await slots(),grouped);
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  assert.equal(await page.locator('article[data-custom-color]').count(),2);
  await theme().click();await reset().click();
  await theme().click();assert.ok(await reset().isDisabled());await page.keyboard.press('Escape');
  const restored=await save();
  assert.equal(restored.views[0].colors,undefined);
  assert.deepEqual(restored.views[0].themeSlots,{a:7});
  assert.deepEqual(restored.views[1],other);
  assert.deepEqual(restored.datasets,doc.datasets);
  assert.deepEqual(restored.relations,doc.relations);
  assert.equal(run('validate').valid,true);
  assert.deepEqual(errors,[]);
  console.log('Agent defaults, live update, seven themes, five shapes, fixed colors, reset scope, undo and disk roundtrip passed.');
} finally {
  await browser?.close();
  if(session)charts.close(session);
  await rm(work,{recursive:true,force:true});
}
