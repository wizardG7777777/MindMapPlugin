import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewData, subset } from '../scripts/review-data.ts';
import { DocumentHistory, activeView, applyRows, arrangeFree, materialize, removeRelation, removeRow, sourceData, transact, viewData } from '../src/document-engine.ts';
import { newRow,parseCell } from '../src/document-defaults.ts';
import { parseDocument, serializeDocument, syncFreeGraph, toGraph } from '../src/document-codec.ts';
import { viewKinds, type Values } from '../src/document.ts';

test('one document covers all view kinds, a stand-alone observation document has zero relations or card coordinates',async()=>{
  const model=await reviewData();
  assert.deepEqual(new Set(model.views.map(v=>v.kind)),new Set(viewKinds));
  const homes=parseDocument(serializeDocument(subset(model,'homes')));
  assert.deepEqual(homes.relations,[]);
  assert.ok(homes.views.every(v=>!v.layout));
  assert.equal(homes.datasets[0].rows.length,15);
  assert.ok(!('total' in sourceData(homes).rows[0].values));
  assert.equal(viewData(homes).rows[0].values.total,120*35000);
});

test('edits to referenced records update all shared views, leave manual layout intact and undo as one transaction',async()=>{
  const doc=await reviewData(), book=new DocumentHistory(doc);
  const team=(id:string)=>materialize(book.current,'cards').rows.find(r=>r.id===id)!.values;
  assert.equal(team('dev').links,5);
  book.apply(d=>{
    applyRows(d,'cards',[{id:'dev',values:{budget:96}},{id:'qa',values:{budget:14}}]);
    removeRelation(d,'joint');
  });
  assert.equal(team('dev').perPerson,8);
  assert.equal(team('dev').links,4);
  assert.equal(team('qa').links,4);
  assert.deepEqual(book.current.views[0].layout?.cards,doc.views[0].layout?.cards);
  book.apply(d=>{d.active='cards-pie'},false);
  book.undo();
  assert.equal(team('dev').budget,80);
  assert.equal(team('dev').links,5);
  assert.equal(book.current.active,'cards-pie');
  assert.equal(book.canUndo,false);
});

test('read-only outputs, invalid step, dependencies and bounds refuse the whole draft',async()=>{
  const book=new DocumentHistory(await reviewData());
  const before=serializeDocument(book.current);
  const invalid:Values[]=[{links:10},{members:2.5},{budget:-10}];
  for(const values of invalid){
    assert.throws(()=>book.apply(d=>applyRows(d,'cards',[{id:'qa',values:{budget:25}},{id:'dev',values}])));
  }
  assert.throws(()=>book.apply(d=>{d.relations.push({dataset:'tasks',id:'reverse',source:'t5',target:'t1',direction:'directed',label:'',semantic:'dependency'})}));
  assert.equal(book.canUndo,false);
  assert.equal(serializeDocument(book.current),before);
});

test('scheduling uses all tasks even if hidden or filtered out. Calendar and resource effects undo together',async()=>{
  const book=new DocumentHistory(subset(await reviewData(),'tasks'));
  book.apply(d=>{
    activeView(d).exclude=['t5'];
    activeView(d).filter={field:'label',equals:'样机研发'};
    applyRows(d,'tasks',[{id:'t2',values:{duration:7}}]);
  });
  assert.equal(viewData(book.current).rows.length,1);
  assert.equal(sourceData(book.current).rows[4].values.start,'2026-12-14');
  book.undo();
  assert.equal(sourceData(book.current).rows[4].values.start,'2026-12-12');
  assert.equal(viewData(book.current).rows.length,5);
});
test('multiple free-view checkpoints survive switches; a rejected batch leaves history and data intact',async()=>{
  const doc=subset(await reviewData(),'cards'),book=new DocumentHistory(doc);
  const edit=(title:string)=> (draft:typeof doc)=>{
    const graph=toGraph(draft);
    graph.nodes[0].title=title;
    syncFreeGraph(draft,draft.active,graph);
  };
  assert.throws(()=>book.flush([edit('')],edit('second'),true));
  assert.equal(book.canUndo,false);
  book.flush([edit('first')],edit('second'),true);
  book.apply(d=>{d.active='cards-bubble'},false);
  assert.equal(viewData(book.current).rows[0].values.title,'second');
  book.undo();assert.equal(viewData(book.current).rows[0].values.title,'first');
  book.undo();assert.equal(viewData(book.current).rows[0].values.title,'产品设计');
});
test('hiding a mark is view local, deleting a row clears all owned layout entries but respects references',async()=>{
  const doc=await reviewData();
  const hidden=transact(doc,d=>{activeView(d).exclude=['dev']});
  assert.equal(viewData(hidden).rows.length,5);
  assert.equal(toGraph(hidden,'free').nodes.length,6);
  const withRef=transact(hidden,d=>{
    const obs=sourceData(d,'homes');
    obs.fields.push({id:'ref',name:'负责团队',type:'reference',ref:'cards'});
    obs.rows[0].values.ref='dev';
  });
  assert.throws(()=>transact(withRef,d=>removeRow(d,'cards','dev')),/引用/);
  const removed=transact(hidden,d=>removeRow(d,'cards','dev'));
  assert.equal(toGraph(removed,'free').nodes.length,5);
  assert.equal(viewData(removed).relations.length,4);
  assert.deepEqual(activeView(removed).exclude,[]);
});
test('formula order, no divide-by-zero corruption, no partial overwrite of raw inputs',async()=>{
  const doc=await reviewData();
  const calculated=transact(doc,d=>{
    sourceData(d).fields.push({id:'double',name:'两倍人均',type:'number'});
    d.calculations!.unshift({dataset:'cards',field:'double',op:'+',left:'perPerson',right:'perPerson'});
    applyRows(d,'cards',[{id:'design',values:{members:0}}]);
  });
  const result=viewData(calculated).rows;
  assert.equal(result[0].values.double,null);
  assert.equal(result[1].values.double,12);
  assert.equal(sourceData(calculated).rows[1].values.double,undefined);
  assert.throws(()=>transact(calculated,d=>{d.calculations![0].right='double'}));
});
test('field defaults respect a non-aligned minimum, false and 0 are distinct from missing cells',async()=>{
  const d=await reviewData();
  const data=sourceData(d);
  data.fields.push({id:'limit',name:'限额',type:'number',min:1,step:2});
  assert.equal(newRow(d,data).values.limit,2);
  assert.equal(parseCell(data.fields.at(-1)!,'0'),0);
  assert.equal(parseCell(data.fields.at(-1)!,''),null);
  assert.equal(parseCell({id:'ok',name:'通过',type:'boolean'},'false'),false);
});

test('automatic empty title deletion stays removed across old data undo snapshots',async()=>{
  const doc=subset(await reviewData(),'cards'), book=new DocumentHistory(doc);
  book.apply(d=>applyRows(d,'cards',[{id:'qa',values:{budget:25}}]));
  book.flush([],d=>removeRow(d,'cards','dev'),true,new Set(['dev','joint']));
  while (book.undo()) {
    assert.equal(sourceData(book.current).rows.some(r=>r.id==='dev'),false);
    assert.equal(book.current.relations.some(r=>r.id==='joint'),false);
  }
  assert.equal(sourceData(book.current).rows.find(r=>r.id==='qa')!.values.budget,30);
});

test('paired views share input, allow different filters and reject links to different datasets',async()=>{
  const doc=await reviewData();
  const paired=transact(doc,d=>{activeView(d).compare='cards-pie';});
  assert.equal(activeView(parseDocument(serializeDocument(paired))).compare,'cards-pie');
  assert.throws(()=>transact(doc,d=>{activeView(d).compare='homes-scatter'}));
  assert.throws(()=>transact(doc,d=>{activeView(d).compare=d.active}));
});

test('free positioning retains the arranged coordinates, port settings and zoom in the same node graph',async()=>{
  const doc=subset(await reviewData(),'cards');
  const book=new DocumentHistory(doc);
  const view=()=>activeView(book.current);
  book.apply(d=>arrangeFree(d,activeView(d),'grid'));
  assert.equal(view().layout?.mode,'grid');
  book.apply(d=>{activeView(d).layout!.zoom=.73});
  const arranged=toGraph(book.current);
  book.apply(d=>arrangeFree(d,activeView(d),'free'));
  assert.equal(view().kind,'nodeGraph');
  assert.equal(view().layout?.mode,'free');
  assert.deepEqual(toGraph(book.current),arranged);
  assert.equal(activeView(parseDocument(serializeDocument(book.current))).layout?.mode,'free');
  book.undo();
  assert.equal(view().layout?.mode,'grid');
  assert.deepEqual(toGraph(book.current),arranged);
  assert.throws(()=>book.apply(d=>arrangeFree(d,activeView(d),'invalid')),/排版方式/);
  assert.equal(view().layout?.mode,'grid');
});

test('explicit grid and force layout preserve endpoints and source data, tree uses only declared parent links',async()=>{
  const doc=subset(await reviewData(),'cards');
  const book=new DocumentHistory(doc);
  for(const mode of ['grid','network']) {
    book.apply(d=>arrangeFree(d,activeView(d),mode));
    assert.deepEqual(book.current.relations,doc.relations);
    assert.deepEqual(book.current.datasets,doc.datasets);
    assert.notDeepEqual(book.current.views[0].layout!.cards,doc.views[0].layout!.cards);
    book.undo();
    assert.deepEqual(book.current.views,doc.views);
  }
  assert.throws(()=>book.apply(d=>arrangeFree(d,activeView(d),'hierarchy')),/parent/);
  book.apply(d=>{
    d.relations.find(r=>r.id==='submit')!.semantic='parent';
    arrangeFree(d,activeView(d),'hierarchy');
  });
  const cards=activeView(book.current).layout!.cards;
  assert.ok(cards.qa.x>cards.dev.x);
  assert.equal(book.current.relations.length,9);
});
