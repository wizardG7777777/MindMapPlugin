import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewData, subset } from '../scripts/review-data.ts';
import { parseDocument, serializeDocument, syncNodeGraph, toGraph, validateDocument } from '../src/document-codec.ts';
import { activeView, DocumentHistory, removeRows, transact } from '../src/document-engine.ts';
import { bundledThemes, setDatasetTheme } from '../src/theme-pack.ts';
import { duplicateObjects, duplicateView, styleObjects } from '../src/visual-actions.ts';
import { nodeThemeSlots, projectedStyles } from '../src/node-theme.ts';
import { starterChart } from '../scripts/chart-file.ts';
import { RELEASE } from '../src/model.ts';

const cards=async()=>subset(await reviewData(),'cards');

function mindMap(){
  const doc=starterChart('配色',{scripts:['runtime/'+RELEASE+'/app.js'],css:['runtime/'+RELEASE+'/app.css']});
  const graph=toGraph(doc);
  const root=graph.nodes[0];
  root.id='root';
  for(const id of ['left','right','leaf','tip'])graph.nodes.push({...root,id,edges:[]});
  for(const [source,target] of [['root','left'],['root','right'],['left','leaf'],['leaf','tip']])
    graph.nodes.find(n=>n.id===source)!.edges.push({id:'to-'+target,kind:'bezier',label:'',direction:'directed',target});
  return {view:activeView(doc),graph};
}

test('new Agent maps derive branches without persisting transient colors, even if the root moves',()=>{
  const {graph,view}=mindMap();
  assert.deepEqual(view.themeSlots,{});
  assert.equal(view.colors,undefined);
  graph.nodes.reverse();
  graph.nodes[0].x=-400;
  assert.deepEqual(nodeThemeSlots(graph,view),{root:0,left:1,right:2,leaf:3,tip:5});
  assert.deepEqual(view.themeSlots,{});
  view.themeSlots={root:6,left:0,leaf:5};
  view.colors={left:'#abcdef'};
  const slots=nodeThemeSlots(graph,view);
  assert.deepEqual([slots.root,slots.left,slots.right,slots.leaf],[6,0,7,5]);
  assert.notEqual(slots.tip,slots.leaf);
  assert.equal(projectedStyles(view.themeSlots,new Map([['other','left']]))?.other,0);
  assert.equal(projectedStyles(view.colors,new Map([['other','left']]))?.other,'#abcdef');
  assert.deepEqual(view.themeSlots,{root:6,left:0,leaf:5});
});

test('large branches rotate a small palette across siblings and down long chains',()=>{
  const {graph,view}=mindMap();
  const [,left,right,leaf,tip]=graph.nodes;
  function add(parent:typeof left,id:string){
    const child={...parent,id,edges:[]};
    graph.nodes.push(child);
    parent.edges.push({...left.edges[0],id:'to-'+id,target:id});
    return child;
  }
  const group=add(left,'group');
  add(left,'other');
  for(let i=0;i<12;i++)add(group,'item-'+i);
  let tail=tip;
  for(let i=0;i<50;i++)tail=add(tail,'next-'+i);
  const slots=nodeThemeSlots(graph,view);
  const branch=new Set(graph.nodes.filter(n=>n.id!=='root'&&n!==right).map(n=>slots[n.id]));
  assert.equal(branch.size,4);
  assert.ok(!branch.has(slots.root));
  for(const parent of graph.nodes){
    const children=parent.edges.map(e=>slots[e.target]);
    assert.ok(!children.includes(slots[parent.id]));
    for(let i=0;i<children.length;i++){
      const window=children.slice(i,i+3);
      assert.equal(new Set(window).size,window.length);
    }
  }
  assert.equal(new Set([slots[left.id],slots[leaf.id],slots[tip.id],slots['next-0']]).size,4);
  add(right,'unrelated');
  const extended=nodeThemeSlots(graph,view);
  for(const [id,slot] of Object.entries(slots))assert.equal(extended[id],slot);
  assert.deepEqual(view.themeSlots,{});
});

test('automatic siblings respect reserved slots, including intentional repeats and zero',()=>{
  const {graph,view}=mindMap();
  const [,left]=graph.nodes;
  for(const id of ['pinned','repeat','free','zero','last','following']){
    graph.nodes.push({...left,id,edges:[]});
    left.edges.push({...left.edges[0],id:'to-'+id,target:id});
  }
  view.themeSlots={pinned:3,repeat:3,zero:0,following:7};
  view.colors={tip:'#112233'};
  const slots=nodeThemeSlots(graph,view);
  assert.deepEqual([slots.pinned,slots.repeat,slots.zero],[3,3,0]);
  assert.equal(new Set([slots.left,slots.leaf,slots.following,slots.pinned]).size,4);
  assert.notEqual(slots.free,slots.repeat);
  assert.notEqual(slots.last,slots.zero);
  assert.notEqual(slots.last,slots.following);
  assert.deepEqual(view.colors,{tip:'#112233'});
});

test('cyclic, multi-parent and undirected networks retain explicit groups without inventing parents',()=>{
  const {graph,view}=mindMap();
  view.themeSlots={tip:0};
  const [root,left,right,leaf,tip]=graph.nodes;
  root.edges[0].direction='undirected';
  assert.deepEqual(nodeThemeSlots(graph,view),{tip:0});
  root.edges[0].direction='directed';
  right.edges.push({...left.edges[0],id:'other-parent'});
  assert.deepEqual(nodeThemeSlots(graph,view),{tip:0});
  right.edges=[];left.edges=[];
  assert.deepEqual(nodeThemeSlots(graph,view),{tip:0});
  tip.edges.push({...leaf.edges[0],id:'back',target:'leaf'});
  assert.deepEqual(nodeThemeSlots(graph,view),{tip:0});
});

test('node theme slots and fixed overrides round-trip independently through theme changes and undo',async()=>{
  const doc=await cards();
  const book=new DocumentHistory(doc);
  const slots={dev:0,qa:7,design:7};
  book.apply(d=>{activeView(d).themeSlots={...slots}});
  book.apply(d=>styleObjects(activeView(d),['dev'],'color','#112233'));
  book.apply(d=>setDatasetTheme(d,'cards',bundledThemes.find(t=>t.id==='forest')!));
  const saved=parseDocument(serializeDocument(book.current));
  assert.deepEqual(saved,book.current);
  assert.deepEqual(activeView(saved).colors,{dev:'#112233'});
  assert.deepEqual(activeView(saved).themeSlots,slots);
  book.apply(d=>styleObjects(activeView(d),['dev'],'color'));
  assert.equal(activeView(book.current).colors,undefined);
  assert.deepEqual(activeView(book.current).themeSlots,slots);
  assert.deepEqual(book.current.datasets,doc.datasets);
  assert.deepEqual(book.current.relations,doc.relations);
  assert.ok(book.undo());
  assert.deepEqual(book.current,saved);
});

test('graph copies inherit each view’s own slot and fixed color, including slot zero and hidden nodes',async()=>{
  const doc=await cards(),first=activeView(doc);
  first.themeSlots={dev:0,qa:7};
  first.colors={dev:'#123456'};
  duplicateView(doc);
  const second=activeView(doc);
  second.themeSlots!.dev=4;
  assert.equal(first.themeSlots.dev,0);
  styleObjects(second,['qa'],'hide');
  const graph=toGraph(doc);
  assert.ok(!graph.nodes.some(n=>n.id==='qa'));
  graph.nodes.push({...graph.nodes.find(n=>n.id==='dev')!,id:'copy',edges:[]});
  const copies=new Map([['copy','dev']]);
  syncNodeGraph(doc,second,graph,copies);
  assert.deepEqual(first.themeSlots,{dev:0,qa:7,copy:0});
  assert.deepEqual(second.themeSlots,{dev:4,qa:7,copy:4});
  assert.equal(second.colors?.copy,'#123456');
  second.themeSlots!.copy=3;
  syncNodeGraph(doc,second,graph,copies);
  assert.equal(second.themeSlots!.copy,3);
  assert.deepEqual(parseDocument(serializeDocument(doc)),doc);
  graph.nodes.pop();
  syncNodeGraph(doc,second,graph);
  assert.deepEqual(first.themeSlots,{dev:0,qa:7});
  assert.deepEqual(second.themeSlots,{dev:4,qa:7});
  delete second.exclude;
  assert.ok(toGraph(doc).nodes.some(n=>n.id==='qa'));
  assert.equal(second.themeSlots!.qa,7);
  validateDocument(doc);
});

test('object duplication keeps a zero slot and deleting the last assigned rows cleans up every view',async()=>{
  const doc=await cards();
  activeView(doc).themeSlots={dev:0};
  duplicateView(doc);
  const book=new DocumentHistory(doc);
  let copy='';
  book.apply(d=>{[copy]=duplicateObjects(d,activeView(d),['dev'])});
  assert.deepEqual(activeView(book.current).themeSlots,{dev:0,[copy]:0});
  book.apply(d=>removeRows(d,'cards',new Set(['dev',copy])));
  assert.ok(book.current.views.every(v=>v.themeSlots===undefined));
  assert.ok(book.undo());
  assert.equal(activeView(book.current).themeSlots?.[copy],0);
  assert.ok(book.undo());
  assert.deepEqual(book.current,doc);
});

test('slots require node graph row IDs and integer indices from 0 through 7',async()=>{
  const doc=await reviewData();
  doc.active='free';
  const book=new DocumentHistory(doc);
  for(const slots of [null,[],1,new Map(),{dev:-1},{dev:8},{dev:0.5},{dev:NaN},{dev:Infinity},
    {dev:true},{dev:'0'},{dev:null},{joint:0},{g0:1},{unknown:1},{constructor:3},{['__proto__']:1}]) {
    assert.throws(()=>book.apply(d=>Object.assign(activeView(d),{themeSlots:slots})),/主题色分组/);
  }
  for(const view of doc.views.filter(v=>v.kind!=='nodeGraph')){
    assert.throws(()=>book.apply(d=>{d.views.find(v=>v.id===view.id)!.themeSlots={}}),/主题色分组/);
  }
  assert.equal(book.canUndo,false);
  assert.deepEqual(book.current,doc);
  const valid=transact(doc,d=>{activeView(d).themeSlots={}});
  assert.deepEqual(parseDocument(serializeDocument(valid)),valid);
  syncNodeGraph(valid,valid.active,toGraph(valid));
  assert.deepEqual(activeView(valid).themeSlots,{});
  assert.throws(()=>parseDocument(serializeDocument(valid).replace('"themeSlots": {}','"themeSlots": {"dev": 8}')),/主题色分组/);
});

test('older documents keep literal node colors without inferring a theme slot',async()=>{
  const doc=await cards();
  const fixed={dev:bundledThemes[0].colors[0]};
  activeView(doc).colors=fixed;
  doc.resources={scripts:['../runtime/1.0.1/app.js'],css:['../runtime/1.0.1/app.css']};
  const html=serializeDocument(doc);
  assert.ok(!html.includes('"themeSlots"'));
  assert.equal(serializeDocument(parseDocument(html)),html);
  const upgraded=activeView(parseDocument(html,{upgrade:true}));
  assert.deepEqual(upgraded.colors,fixed);
  assert.ok(!Object.hasOwn(upgraded,'themeSlots'));
});
