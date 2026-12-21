import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {selectedTheme,setDatasetTheme,bundledThemes,retainUsedThemes} from '../src/theme-pack.ts';
import {DocumentHistory} from '../src/document-engine.ts';
import {alternativeView,duplicateView,removeView} from '../src/visual-actions.ts';
import { checkSource } from '../src/check-source.ts';
import { reviewData, subset } from '../scripts/review-data.ts';
import { parseGraph, RELEASE, serializeGraph } from '../src/model.ts';
import { DOCUMENT_FORMAT, viewKinds, type DocumentModel } from '../src/document.ts';
import { fromGraph, isDocumentSource, parseDocument, serializeDocument, syncFreeGraph, toGraph, validateDocument } from '../src/document-codec.ts';
import { openEditable } from '../scripts/open-editable.ts';
import { readSnapshot } from '../src/file-session.ts';
import { preboundFile } from '../src/prebound-file.ts';

const resources = () => ({ css: ['./runtime/' + RELEASE + '/app.css'], scripts: ['./runtime/' + RELEASE + '/app.js'] });
const sample = (name = 'undirected-edges/mixed') => parseGraph(readFileSync(new URL('../../verification/' + name + '.html', import.meta.url), 'utf8'), false).graph!;
function housing(): DocumentModel {
  return {
    format: DOCUMENT_FORMAT, title: '住宅 & 价格', lang: 'zh-CN', classes: ['map','default'], resources: resources(),
    datasets: [{
      id: 'sales', name: '成交记录',
      fields: [{id:'distance',name:'到广场距离',type:'number',unit:'km',required:true,min:0},
        {id:'price',name:'单价',type:'number'}, {id:'note',name:'说明',type:'text'}],
      rows: [{id:'a',values:{distance:1.2,price:100,note:'</script><i>测试</i> & "冒号": {} 😀'}},
        {id:'b',values:{distance:1.2,price:100}}],
    }],
    relations: [], views:[{id:'s',kind:'scatter',dataset:'sales',name:'住宅单价',encoding:{x:'distance',y:'price'}}],active:'s',
  };
}

test('strict v3 accepts independent observations at coincident positions, no card graph, Unicode and inert markup', () => {
  const model = housing();
  const html = serializeDocument(model);
  assert.ok(isDocumentSource(html));
  assert.doesNotMatch(html, /<i>|<article|<svg/);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2);
  assert.deepEqual(parseDocument(html), model);
  assert.equal(serializeDocument(parseDocument(html)),html);
  assert.deepEqual(checkSource(html), {valid:true,format:DOCUMENT_FORMAT,nodes:0,records:2,datasets:1,views:1,relations:0,fields:[],diagnostics:[]});
  assert.equal(parseGraph(html).graph,null);
  const downgraded = html.replace('mindmap/3','mindmap/2');
  assert.equal(parseGraph(downgraded).graph,null);
  assert.equal(checkSource(downgraded).valid,false);
  assert.throws(()=>toGraph(model), /节点关系图/);
});

test('legacy palettes round trip untouched and upgrades consolidate them by dataset', async () => {
  const doc=await reviewData();
  for(const palette of ['sky','ocean','forest','warm'] as const){
    for(const v of doc.views)v.palette=palette;
    assert.deepEqual(parseDocument(serializeDocument(doc)),doc);
    const copy=parseDocument(serializeDocument(doc),{upgrade:true});
    assert.ok(copy.views.every(v=>selectedTheme(copy,v).id===palette&&!v.palette));
  }
  for(const v of doc.views)v.palette='ocean';
  const html=serializeDocument(doc).replaceAll('runtime/'+RELEASE+'/', 'runtime/1.0.0-alpha.64/');
  assert.equal(serializeDocument(parseDocument(html)),html);
  const upgraded=parseDocument(html,{upgrade:true});
  assert.ok(upgraded.views.some(v=>v.kind==='nodeGraph'));
  for(const v of upgraded.views)assert.equal(selectedTheme(upgraded,v).id,v.dataset==='cards'?'sky':'ocean');
});

test('one dataset theme covers comparisons, new views and undo without editing source data', async()=>{
  const doc=await reviewData();
  const group=doc.views.filter(v=>v.dataset==='cards');
  group[1].compare=group[2].id;
  group[2].colors={design:'#010203'};
  assert.deepEqual(new Set(group.map(v=>selectedTheme(doc,v).id)),new Set(['ocean']));
  const history=new DocumentHistory(doc);
  const pack=bundledThemes.find(t=>t.id==='forest')!;
  history.apply(d=>setDatasetTheme(d,'cards',pack));
  const themed=history.current;
  assert.deepEqual(themed.datasetThemes,{cards:'forest@1.0.0'});
  assert.deepEqual(themed.datasets,doc.datasets);
  assert.deepEqual(themed.views,doc.views);
  assert.deepEqual(themed.relations,doc.relations);
  for(const v of themed.views)assert.equal(selectedTheme(themed,v).id,v.dataset==='cards'?'forest':'ocean');
  assert.ok(history.undo());
  assert.deepEqual(history.current,doc);
  const copy=parseDocument(serializeDocument(themed));
  duplicateView(copy);
  alternativeView(copy,'pie');
  removeView(copy);
  assert.ok(copy.views.filter(v=>v.dataset==='cards').every(v=>selectedTheme(copy,v).id==='forest'));
  assert.deepEqual(subset(copy,'homes').datasetThemes,{});
  const invalidKeys:Record<string,string>[]=[{bad:'forest@1.0.0'},{cards:'absent@1.0.0'}];
  for(const datasetThemes of invalidKeys)assert.throws(()=>validateDocument({...doc,datasetThemes}),/主题/);
});

test('legacy conflicts resolve once in document order and keep versioned imported themes when exported',()=>{
  const doc=housing();
  const custom={...bundledThemes[0],id:'spring',name:'春日',version:'2.3.1'};
  doc.themes=[custom];
  doc.views.push({...doc.views[0],id:'first',theme:'spring@2.3.1',palette:'sky'},
    {...doc.views[0],id:'second',palette:'miami-night'});
  doc.active='second';
  const source=serializeDocument(doc);
  assert.deepEqual(parseDocument(source),doc);
  const copy=parseDocument(source,{upgrade:true});
  assert.deepEqual(copy.datasetThemes,{sales:'spring@2.3.1'});
  assert.ok(copy.views.every(v=>!v.theme&&!v.palette&&selectedTheme(copy,v).id==='spring'));
  retainUsedThemes(copy);
  assert.deepEqual(parseDocument(serializeDocument(copy)).themes,[custom]);
});

test('legacy Miami and pet metadata round-trip independently and keep object-specific colors', () => {
  const model=housing();
  model.views.push({...model.views[0],id:'day',palette:'miami-day',colors:{a:'#a34587'}});
  model.views.push({...model.views[0],id:'night',palette:'miami-night',colors:{b:'#d28b45'}});
  model.views.push({...model.views[0],id:'pets',palette:'pets',colors:{a:'#00738e'}});
  const html=serializeDocument(model);
  assert.deepEqual(parseDocument(html),model);
  for(const invalid of ['unknown','constructor','__proto__']){
    assert.throws(()=>parseDocument(html.replace('"miami-day"',JSON.stringify(invalid))));
  }
});

test('document parsing rejects duplicate JSON keys, mixed structures, unsafe resources, invalid formats and fields', () => {
  const html = serializeDocument(housing());
  for(const input of [html.replace('"distance": 1.2','"distance": 1, "distance": 1.2'),
    html.replace('"distance": 1.2','"distance": 1e500'),
    html.replace('</section>','<article></article></section>'),
    html.replace('<section ', '<section data-direction="directed" '),
    html.replace('src="./runtime','src="javascript:bad//runtime'),
    html.replace('app.css','wrong.css'),html.replace('mindmap/3','mindmap/4'),
    html.replace('id="mindmap-data"','id="wrong"'),html.replace('"price": 100','"unknown": 100')]){
    assert.notEqual(input,html);
    assert.throws(()=>parseDocument(input));
    assert.equal(checkSource(input).valid,false);
  }
});

test('validator checks duplicate IDs, data constraints, row and view references and formula cycles', () => {
  const invalid: ((m:DocumentModel)=>unknown)[] = [
    m=>m.datasets[0].rows.push(m.datasets[0].rows[0]), m=>m.datasets.push(m.datasets[0]),
    m=>m.datasets[0].fields.push(m.datasets[0].fields[0]), m=>m.views.push(m.views[0]), m=>m.views=[],
    m=>m.active='missing',m=>m.views[0].encoding.x='missing',m=>m.views[0].dataset='missing',
    m=>m.views[0].filter={field:'outside',equals:1},m=>m.views[0].exclude=['outside'],
    m=>m.datasets[0].rows[0].values.distance=-1,m=>delete m.datasets[0].rows[0].values.distance,
    m=>m.datasets[0].rows[0].values.price='100',m=>m.datasets[0].rows[0].values.price=NaN,
    m=>m.datasets[0].rows[0].id='constructor',m=>m.datasets[0].fields[0].id='__proto__',
    m=>m.calculations=[{dataset:'sales',field:'price',left:'distance',right:'distance',op:'*'}],
    m=>m.calculations=[{dataset:'sales',field:'price',left:'price',right:'distance',op:'*'}],
    m=>m.datasets[0].fields[2]={id:'note',name:'住宅',type:'reference',ref:'sales'},
    m=>m.relations=[{id:'broken',dataset:'sales',source:'a',target:'missing',direction:'undirected',label:''}],
  ];
  for (const mutate of invalid) {
    const model=housing(); mutate(model);
    assert.throws(()=>validateDocument(model), String(mutate));
    assert.throws(()=>serializeDocument(model), String(mutate));
  }
});

test('bar edge overrides round-trip only on bar views and refer to ordered fractions of a row slot',async()=>{
  const doc=await reviewData(),bar=doc.views.find(v=>v.id==='trade-bar')!;
  const original=serializeDocument(doc);
  assert.ok(!original.includes('"barBounds"'));
  assert.deepEqual(parseDocument(original),doc);
  for(const kind of ['bar','balance','stacked'] as const){
    const view=doc.views.find(v=>v.kind===kind&&v.dataset==='trade')!;
    view.barBounds={'2024-export':[0,1],'2024-import':[.2,.75]};
  }
  assert.deepEqual(parseDocument(serializeDocument(doc)),doc);
  for(const invalid of [null,[],{dev:[0,1]},{'2024-import':null},
    ...[[.5],[0,1,2],[.5,.5],[.8,.2],[-.1,.5],[.5,1.1],[NaN,1],[0,Infinity],['0',1]]
      .map(b=>({'2024-import':b}))]){
    Object.assign(bar,{barBounds:invalid});
    assert.throws(()=>serializeDocument(doc),/柱形左右边界/);
  }
  delete bar.barBounds;
  doc.views.find(v=>v.id==='trade-line')!.barBounds={'2024-export':[.1,.9]};
  assert.throws(()=>validateDocument(doc),/柱形左右边界/);
});

test('only bubble views persist a positive finite size reference after manual resize',async()=>{
  const model=await reviewData();
  const v=model.views.find(v=>v.kind==='bubble')!;
  for(const bad of [-1,0,NaN,Infinity]){
    v.sizeReference=bad;
    assert.throws(()=>validateDocument(model));
  }
  v.sizeReference=80;
  assert.equal(parseDocument(serializeDocument(model)).views.find(a=>a.id===v.id)!.sizeReference,80);
  v.kind='scatter';
  assert.throws(()=>validateDocument(model));
});

test('typed step constraints use zero as base and tolerate arithmetic roundoff', () => {
  const doc=housing(), set=doc.datasets[0];
  const price=set.fields[1];
  price.step=0.1;
  price.min=-1.01;
  set.rows[0].values.price=-3*0.1;
  validateDocument(doc);
  set.rows[0].values.price=-0.31;
  assert.throws(()=>serializeDocument(doc),/整数倍/);
  for(const invalid of [0,-1,Infinity,NaN]) {
    price.step=invalid;
    assert.throws(()=>validateDocument(doc),/步长/);
  }
});

test('all v1/v2 fixtures preserve the loaded graph and its canonical output, including repaired fixtures', () => {
  let clean = 0, generatedCoordinates = 0, repaired = 0;
  for (const dir of ['verification','docs/design/examples']) {
    const base = join(import.meta.dirname, '../..', dir);
    for (const path of readdirSync(base,{recursive:true, encoding:'utf8'})) {
      if (!path.endsWith('.html') || path === join('shape-layout','outlines.html')) continue;
      const html = readFileSync(join(base,path),'utf8');
      if (isDocumentSource(html)) continue;
      const {graph,diagnostics}=parseGraph(html,false);
      assert.ok(graph,path);
      if (!diagnostics.length) clean++;
      else if (diagnostics.every(d=>d.field==='position')) generatedCoordinates++;
      else {
        assert.ok(['repair-before.html','warnings-before.html'].includes(path),path);
        repaired++;
      }
      verify(graph);
    }
  }
  assert.ok(clean>=16);
  assert.equal(generatedCoordinates,4);
  assert.equal(repaired,2);
  function verify(graph:ReturnType<typeof sample>) {
    const doc=fromGraph(graph);
    validateDocument(doc);
    const projected=toGraph(doc, 'free', !graph.format);
    assert.deepEqual(projected,graph);
    assert.equal(serializeGraph(projected),serializeGraph(graph));
    doc.resources=resources();
    const upgraded=parseDocument(serializeDocument(doc));
    const current=toGraph(upgraded,'free',!graph.format);
    assert.deepEqual(current,{...graph,resources:resources()});
    if (graph.nodes.length) {
      const original=structuredClone(upgraded);
      current.nodes[0].x++;
      current.nodes[0].classes.push('temporary');
      assert.deepEqual(upgraded,original,'projection must be detached');
    }
  }
  assert.throws(()=>toGraph(fromGraph(sample()),'free',true),/旧版/);
});

test('the full multi-view review document and its standalone subsets survive disk round trips', async t => {
  const dir=await mkdtemp(join(tmpdir(),'mindmap-review-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const doc=await reviewData();
  assert.deepEqual(new Set(doc.views.map(v=>v.kind)),new Set(viewKinds));
  const cards=doc.datasets.find(d=>d.id==='cards')!;
  cards.fields.push({id:'active',name:'启用',type:'boolean'}, {id:'reference',name:'任务',type:'reference',ref:'cards'},
    {id:'icon',name:'图片',type:'resource'});
  Object.assign(cards.rows[0].values,{active:true,reference:cards.rows[1].id,icon:'./资源/图标 01.png'});
  doc.relations[0].values={weight:10,checked:true};
  for (const model of [doc, ...doc.datasets.map(d=>subset(doc,d.id))]) {
    const path=join(dir,model.active+'.html');
    const html=serializeDocument(model);
    await writeFile(path,html);
    const source=await readFile(path,'utf8');
    assert.deepEqual(checkSource(source).diagnostics,[]);
    assert.deepEqual(parseDocument(source),model);
    assert.equal(serializeDocument(parseDocument(source)),source);
  }
});

test('legacy node graph IDs and personalized names survive migration while old bindings round-trip byte for byte',()=>{
  const original=fromGraph(sample());
  const view=original.views[0];
  assert.equal(view.name,'节点关系图');
  assert.equal(view.kind,'nodeGraph');
  assert.equal(view.layout?.mode,'free');
  original.resources=resources();
  view.name='自由布局';
  delete view.layout!.mode;
  original.views.push({...structuredClone(view),id:'details',name:'自由布局设计讨论'});
  original.views.push({...structuredClone(view),id:'copy',name:'自由关系图'});
  original.active='details';
  const old=serializeDocument(original).replaceAll('runtime/'+RELEASE+'/','runtime/1.0.0-alpha.53/')
    .replaceAll('"kind": "nodeGraph"','"kind": "free"');
  assert.equal(serializeDocument(parseDocument(old)),old);
  const upgraded=parseDocument(old,{upgrade:true});
  upgraded.resources=resources();
  assert.deepEqual(upgraded.views.map(v=>v.name),['节点关系图','自由布局设计讨论','节点关系图']);
  assert.deepEqual(upgraded.views.map(v=>v.id),original.views.map(v=>v.id));
  assert.equal(upgraded.active,'details');
  assert.deepEqual(upgraded.relations,original.relations);
  assert.deepEqual(upgraded.datasets,original.datasets);
  assert.deepEqual(toGraph(upgraded),toGraph(original));
  assert.deepEqual(parseDocument(serializeDocument(upgraded)),upgraded);
  const invalid=serializeDocument(upgraded).replace('"mode": "free"','"mode": "unknown"');
  assert.throws(()=>parseDocument(invalid),/排版方式/);
});

test('node graph synchronizes edits without discarding other views, relations, custom values or pinned handles', () => {
  const graph=sample();
  const line=graph.nodes[2].edges[1];
  line.start=[1,.25]; line.fixedStart=true;line.end=[0,.75];
  const doc=fromGraph(graph);
  doc.resources=resources();
  const set=doc.datasets[0];
  set.fields.push({id:'size',type:'number',name:'工作量',min:2,required:true});
  set.rows.forEach((row,i)=>row.values.size=i+2);
  const link=doc.relations.find(r=>r.id===line.id)!;
  link.semantic='协作'; link.values={weight:15};
  doc.views.push({...structuredClone(doc.views[0]),id:'second'});
  doc.views.push({id:'points',name:'统计',kind:'bar',dataset:set.id,encoding:{x:'title',value:'size'},exclude:[graph.nodes[1].id]});
  const original=structuredClone(doc);
  const first=toGraph(doc);
  first.nodes[2].x=-520;
  first.nodes[2].title='名称变化';
  const duplicate=structuredClone(first.nodes[2]);
  duplicate.id='copy';duplicate.edges=[{...duplicate.edges[1],id:'copy-link'}];
  first.nodes.push(duplicate,{...duplicate,id:'new-card',edges:[]});
  syncFreeGraph(doc,'free',first,new Map([['copy','dev'],['copy-link','joint']]));
  validateDocument(doc);
  assert.deepEqual(doc.views[1],original.views[1]);
  assert.equal(toGraph(doc,'second').nodes[2].x,graph.nodes[2].x);
  assert.equal(toGraph(doc,'second').nodes[2].title,'名称变化');
  assert.equal(set.rows.at(-2)?.values.size,4);
  assert.equal(set.rows.at(-1)?.values.size,2);
  assert.deepEqual(doc.relations.find(r=>r.id==='copy-link')?.values,{weight:15});
  assert.equal(doc.relations.find(r=>r.id==='copy-link')?.semantic,'协作');
  assert.deepEqual(toGraph(parseDocument(serializeDocument(doc))),first);
  const reduced=toGraph(doc);
  reduced.nodes = reduced.nodes.filter(n=>n.id!=='process');
  for(const n of reduced.nodes)n.edges=n.edges.filter(e=>e.target!=='process');
  syncFreeGraph(doc,doc.views[0],reduced);
  validateDocument(doc);
  assert.deepEqual(doc.views[2].exclude,[]);
  assert.ok(!doc.views[1].layout?.cards.process);
});

test('new v3 prebound sessions save real files and reject malformed, stale, resource-switched or downgraded writes',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'mindmap-document-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'住宅.html'), model=housing();
  await writeFile(path,serializeDocument(model));
  const binding=await openEditable(path);
  t.after(binding.close);
  const native=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(url:URL,init:RequestInit)=>{
    const headers=new Headers(init.headers);headers.set('Origin','null');
    return native(url,{...init,headers});
  });
  const handle=preboundFile(binding.panel.target.url)!;
  const snapshot=await readSnapshot(handle);
  const bad=serializeDocument(model).replace('"distance": 1.2','"distance": -1');
  const moved=serializeDocument({...model,resources:{...resources(),scripts:['../runtime/'+RELEASE+'/app.js']}});
  for(const source of [bad,moved,serializeGraph(sample())]) await assert.rejects(handle.replaceIfCurrent(snapshot,source));
  assert.equal(await readFile(path,'utf8'),snapshot.source);
  model.datasets[0].rows[0].values.price=200;
  assert.ok(await handle.replaceIfCurrent(snapshot,serializeDocument(model)));
  assert.equal(await handle.replaceIfCurrent(snapshot,snapshot.source),false);
  assert.deepEqual(parseDocument(await readFile(path,'utf8')),model);
});

test('old alpha.48.mixed.2 runtime can still bind its original file version',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'mindmap-oldversion-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'混合图.html');
  const model=sample();
  model.resources={css:['./runtime/1.0.0-alpha.48.mixed.2/app.css'],scripts:['./runtime/1.0.0-alpha.48.mixed.2/app.js']};
  await writeFile(path,serializeGraph(model));
  const binding=await openEditable(path);
  binding.close();
});
