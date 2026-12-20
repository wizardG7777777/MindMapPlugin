import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewData,subset} from '../scripts/review-data.ts';
import {DocumentHistory,activeView,removeRows,removeRelation,transact,viewData} from '../src/document-engine.ts';
import {parseDocument,serializeDocument,syncNodeGraph,toGraph,validateDocument} from '../src/document-codec.ts';
import {addLink,chartTools,changeRelation,duplicateObjects,insertPage,insertObject,styleObjects,uniqueBand,validateLinks} from '../src/visual-actions.ts';
import {balances} from '../src/statistics-data.ts';
import {objectShortcut} from '../src/object-commands.ts';

test('the graph and chart shortcut contract leaves text backspace and shifted commands alone',()=>{
  const key={key:'d',ctrlKey:true,metaKey:false,altKey:false,shiftKey:false};
  assert.equal(objectShortcut(key),'copy');
  assert.equal(objectShortcut({...key,ctrlKey:false,metaKey:true}),'copy');
  assert.equal(objectShortcut({...key,shiftKey:true}),undefined);
  assert.equal(objectShortcut({...key,key:'Delete'}),'delete');
  assert.equal(objectShortcut({...key,key:'Backspace'}),undefined);
});

test('duplicate a point selection with incident links once, retaining measurements and styles',async()=>{
  const source=await reviewData();
  const v=activeView(source);
  styleObjects(v,['dev'],'color','#426bb1');
  v.lineKinds={joint:'straight'};
  const book=new DocumentHistory(source);
  let copies:string[]=[];
  book.apply(d=>{copies=duplicateObjects(d,activeView(d),['qa','dev'])});
  const {dataset,relations}=viewData(book.current);
  const [dev,qa]=copies;
  assert.equal(dataset.rows.length,8);
  assert.deepEqual(dataset.rows.at(-2)?.values,{...dataset.rows.find(r=>r.id==='dev')!.values,title:'研发组 副本'});
  const copied=relations.filter(r=>copies.includes(r.source)||copies.includes(r.target));
  assert.equal(copied.length,source.relations.filter(r=>['dev','qa'].includes(r.source)||['dev','qa'].includes(r.target)).length);
  const internal=copied.filter(r=>copies.includes(r.source)&&copies.includes(r.target));
  assert.equal(internal.length,3);
  const joint=internal.find(r=>r.direction==='undirected')!;
  assert.deepEqual([joint.source,joint.target],[dev,qa]);
  assert.equal(activeView(book.current).lineKinds?.[joint.id],'straight');
  assert.equal(activeView(book.current).colors?.[dev],'#426bb1');
  assert.deepEqual(parseDocument(serializeDocument(book.current)),book.current);
  assert.ok(book.undo());
  assert.deepEqual(book.current,source);
  const pie=transact(source,d=>{duplicateObjects(d,d.views.find(v=>v.id==='cards-pie')!,['dev'])});
  assert.deepEqual(pie.relations,source.relations);
});

test('bar widths are view-local, undoable, independently copied and removed with their rows',async()=>{
  const doc=subset(await reviewData(),'trade'),book=new DocumentHistory(doc);
  book.apply(d=>{activeView(d).barBounds={'2024-export':[.1,.75]}});
  assert.deepEqual(book.current.datasets,doc.datasets);
  assert.ok(book.current.views.slice(1).every(v=>!v.barBounds));
  let copy='';
  book.apply(d=>{[copy]=duplicateObjects(d,activeView(d),['2024-export'])});
  const bounds=activeView(book.current).barBounds!;
  assert.deepEqual(bounds[copy],[.1,.75]);
  assert.notEqual(bounds[copy],bounds['2024-export']);
  book.apply(d=>removeRows(d,'trade',new Set([copy,'2024-export'])));
  assert.equal(activeView(book.current).barBounds,undefined);
  assert.ok(book.undo());
  assert.deepEqual(activeView(book.current).barBounds,bounds);
  assert.ok(book.undo());
  assert.deepEqual(activeView(book.current).barBounds,{'2024-export':[.1,.75]});
  assert.ok(book.undo());
  assert.deepEqual(book.current,doc);
});

test('node graph copies and deletes keep shared bar references valid',async()=>{
  const doc=subset(await reviewData(),'cards'),graph=activeView(doc);
  const bar=doc.views.find(v=>v.kind==='bar')!;
  bar.barBounds={dev:[.3,.9]};
  const snapshot=toGraph(doc),dev=snapshot.nodes.find(n=>n.id==='dev')!;
  snapshot.nodes.push({...dev,id:'copy',edges:[]});
  syncNodeGraph(doc,graph,snapshot,new Map([['copy','dev']]));
  assert.deepEqual(bar.barBounds.copy,[.3,.9]);
  assert.notEqual(bar.barBounds.copy,bar.barBounds.dev);
  snapshot.nodes.pop();
  syncNodeGraph(doc,graph,snapshot);
  assert.deepEqual(bar.barBounds,{dev:[.3,.9]});
  validateDocument(doc);
});

test('hidden node projection preserves positions, styles, order and surviving relations during visible edits',async()=>{
  const doc=subset(await reviewData(),'cards');
  const graph=activeView(doc),bubble=doc.views.find(v=>v.kind==='bubble')!;
  styleObjects(graph,['dev'],'hide');
  styleObjects(bubble,['dev','qa'],'color','#177a76');
  bubble.lineKinds={joint:'straight',supply:'orthogonal'};
  const original=structuredClone(doc);
  const snapshot=toGraph(doc);
  assert.equal(snapshot.nodes.length,5);
  syncNodeGraph(doc,graph,snapshot);
  assert.deepEqual(doc.datasets,original.datasets);
  assert.deepEqual(doc.relations,original.relations);
  assert.deepEqual(graph.layout,activeView(original).layout);
  snapshot.nodes=snapshot.nodes.filter(n=>n.id!=='qa');
  for(const node of snapshot.nodes)node.edges=node.edges.filter(e=>e.target!=='qa');
  syncNodeGraph(doc,graph,snapshot);
  validateDocument(doc);
  assert.deepEqual(bubble.colors,{dev:'#177a76'});
  assert.deepEqual(bubble.lineKinds,{supply:'orthogonal'});
  assert.ok(doc.relations.some(r=>r.id==='supply'));
  assert.ok(!doc.relations.some(r=>r.id==='joint'));
  delete graph.exclude;
  assert.ok(toGraph(doc).nodes.some(n=>n.id==='dev'));
  removeRelation(doc,'supply');assert.deepEqual(bubble.lineKinds,{});
  validateDocument(doc);
});

test('validate view-local overrides and reject references to other datasets or unsupported styles',async()=>{
  const doc=await reviewData();
  for(const patch of [{colors:{dev:'url(external)'}},{colors:{g0:'#177a76'}},{lineKinds:{joint:'invalid'}},{lineKinds:{parent1:'bezier'}}]){
    assert.throws(()=>transact(doc,d=>Object.assign(activeView(d),patch)));
  }
});

test('batch delete checks outside references but permits removing both ends together',async()=>{
  const doc=subset(await reviewData(),'cards');
  const data=doc.datasets[0];
  data.fields.push({id:'lead',name:'负责人',type:'reference',ref:'cards'});
  data.rows.find(r=>r.id==='qa')!.values.lead='dev';
  assert.throws(()=>transact(doc,d=>removeRows(d,'cards',new Set(['dev']))),/引用/);
  const removed=transact(doc,d=>removeRows(d,'cards',new Set(['dev','qa'])));
  assert.equal(removed.datasets[0].rows.length,4);
  assert.ok(removed.relations.every(r=>!['dev','qa'].includes(r.source)&&!['dev','qa'].includes(r.target)));
});

test('a copied branch keeps a unique parent, derived flows cannot create edges, merged bands are protected',async()=>{
  const doc=await reviewData();
  const tree=doc.views.find(v=>v.id==='org-hierarchy')!;
  duplicateObjects(doc,tree,['g1','g3']);
  validateLinks(doc,tree);
  const net=doc.views.find(v=>v.id==='org-network')!;
  assert.throws(()=>transact(doc,d=>changeRelation(d,net,'parent1',{end:'source',to:'g3'})),/回路/);
  for(const v of doc.views.filter(v=>v.dataset==='trade'))assert.equal(chartTools(v).link,undefined);
  insertPage(doc,'sankey');
  const flow=activeView(doc),edge=viewData(doc).relations[0];
  assert.ok(uniqueBand(doc,flow,edge.id));
  addLink(doc,flow,edge.source,edge.target,true);
  assert.ok(!uniqueBand(doc,flow,edge.id));
});

test('creating a balance has two visible terms and one undo step',async()=>{
  const doc=await reviewData();
  insertPage(doc,'balance');
  const book=new DocumentHistory(doc);
  const count=()=>balances(viewData(book.current).rows,activeView(book.current)).result.length;
  assert.equal(count(),3);
  book.apply(d=>insertObject(d,activeView(d),'delta'));
  assert.equal(count(),4);
  assert.ok(book.undo());
  assert.equal(count(),3);
});
