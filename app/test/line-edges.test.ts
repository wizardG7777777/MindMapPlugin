import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewData, subset } from '../scripts/review-data.ts';
import type { ChartView, DataRow, LineEdge } from '../src/document.ts';
import { parseDocument, serializeDocument, syncNodeGraph, toGraph, validateDocument } from '../src/document-codec.ts';
import { activeView, DocumentHistory, removeRows, viewData } from '../src/document-engine.ts';
import { addComparison, comparisonTargets, connectLinePoints, linePairKey, linePointKey, writeSegmentNote } from '../src/line-edges.ts';
import { LIMITS } from '../src/model.ts';

const chart=():ChartView=>({id:'line',name:'趋势',kind:'line',dataset:'a',encoding:{x:'year',y:'amount',series:'category'}});
const row=(id:string,year:string,category:string,amount:number|null=1):DataRow=>({id,values:{year,category,amount}});

test('point and segment keys ignore order but keep aggregate membership and punctuation intact',()=>{
  const ids=['x,y','a'];
  assert.equal(linePointKey(ids),linePointKey(['a','x,y']));
  assert.notEqual(linePointKey(ids),linePointKey(['x','y','a']));
  assert.equal(linePairKey(ids,['z']),linePairKey(['z'],['a','x,y']));
  assert.notEqual(linePairKey(ids,['z']),linePairKey(['x,y'],['z','a']));
  assert.deepEqual(ids,['x,y','a']);
});

test('comparison lines require whole, visible points on separate series within one column',()=>{
  const view=chart(),rows=[row('a','一','A'),row('b','一','A'),row('c','一','B'),
    row('d','一','C'),row('e','二','A'),row('f','二','B'),row('g','一','D',null)];
  const add=(a:string[],b:string[],directed=false)=>addComparison(view,a,b,directed,rows);
  assert.throws(()=>add([],['c']));
  assert.throws(()=>add(['c'],['c']));
  assert.throws(()=>add(['a','b'],['e']));
  assert.throws(()=>add(['a','b'],['f']));
  assert.throws(()=>add(['c'],['g']));
  assert.throws(()=>add(['a'],['c']));
  assert.throws(()=>add(['a','b','b'],['c']));
  assert.equal(Object.hasOwn(view,'lineEdges'),false);
  const a=['b','a'],first=add(a,['c'],true);
  a.length=0;
  assert.deepEqual(first.source,['b','a']);
  assert.equal(first.direction,'directed');
  assert.equal(add(['c'],['d']).direction,'undirected');
  assert.throws(()=>add(['c'],['a','b']),/已有比较线/);
  assert.equal(view.lineEdges?.length,2);
});

test('the menu offers only fresh comparisons in the same column, including aggregates',()=>{
  const v=chart(),rows=[row('a','1','A'),row('b','1','A'),row('c','1','B'),row('d','1','C'),row('e','2','A')];
  assert.deepEqual(comparisonTargets(v,rows,'b'),new Set([linePointKey(['c']),linePointKey(['d'])]));
  connectLinePoints(v,rows,'c','a',true);
  assert.deepEqual(comparisonTargets(v,rows,'b'),new Set([linePointKey(['d'])]));
  assert.ok(comparisonTargets(v,rows,'d').has(linePointKey(['b','a'])));
  connectLinePoints(v,rows,'b','d');
  assert.equal(comparisonTargets(v,rows,'a').size,0);
  assert.equal(comparisonTargets(v,rows,'e').size,0);
});

test('segment notes follow adjacent rendered points, preserve newlines and clear independently',()=>{
  const rows=[row('b','10','A'),row('a','2','A'),row('c','11','A'),row('d','9','B')],v=chart();
  const note=(s:string,t:string,label:string)=>writeSegmentNote(v,[s],[t],label,rows);
  assert.throws(()=>note('a','c','跳过一个点'));
  assert.throws(()=>note('a','d','混合系列'));
  note('a','b','第一行\r\n第二行');
  const first=v.lineEdges![0];
  assert.equal(first.label,'第一行\n第二行');
  assert.equal(first.direction,'undirected');
  const limit='🟢'.repeat(LIMITS.label);
  note('b','a',limit);
  assert.equal(v.lineEdges![0].id,first.id);
  assert.throws(()=>note('a','b',limit+'!'));
  assert.equal(v.lineEdges![0].label,limit);
  note('a','b','');
  assert.equal(v.lineEdges,undefined);
});

test('join column fills only the missing gaps in value order and retains prior notes',()=>{
  const v=chart(), rows=[row('a','1','A',300),row('b','1','B',80),row('c','1','C',200),
    row('d','1','B',20),row('e','2','A',150)];
  connectLinePoints(v,rows,'b','c',true)!.label='保留方向';
  connectLinePoints(v,rows,'a');
  assert.deepEqual(v.lineEdges!.map(e=>[e.source,e.target,e.direction,e.label]),[
    [['b','d'],['c'],'directed','保留方向'],[['a'],['c'],'undirected','']
  ]);
  assert.equal(connectLinePoints(v,rows,'c'),undefined);
  assert.throws(()=>connectLinePoints(v,rows,'b','e'),/同一列/);
  assert.equal(v.lineEdges!.length,2);
});

test('line annotations serialize safely, remain dormant when filtered, and do not become dataset relations',async()=>{
  const original=subset(await reviewData(),'trade');
  original.active='trade-line';
  const book=new DocumentHistory(original);
  book.apply(doc=>{
    const v=activeView(doc),{rows}=viewData(doc);
    addComparison(v,['2024-export'],['2024-import'],false,rows).label='</script>\n注释';
    writeSegmentNote(v,['2023-export'],['2024-export'],'同比',rows);
  });
  const html=serializeDocument(book.current);
  assert.ok(html.includes('\\u003c/script\\u003e'));
  assert.deepEqual(parseDocument(html),book.current);
  assert.deepEqual(book.current.relations,original.relations);
  assert.deepEqual(book.current.datasets,original.datasets);
  const saved=activeView(book.current).lineEdges;
  book.apply(doc=>{
    activeView(doc).exclude=['2023-export'];
    doc.datasets[0].rows.find(r=>r.id==='2024-import')!.values.year='2023';
  });
  assert.deepEqual(activeView(parseDocument(serializeDocument(book.current))).lineEdges,saved);
  book.apply(doc=>removeRows(doc,'trade',new Set(['2024-export'])));
  assert.equal(activeView(book.current).lineEdges,undefined);
  assert.ok(book.undo());
  assert.deepEqual(activeView(book.current).lineEdges,saved);
  assert.ok(book.undo());
  assert.equal(serializeDocument(book.current),html);
  assert.ok(book.undo());
  assert.deepEqual(book.current,original);
});

test('syncing the node graph preserves hidden sources and cleans up deleted line endpoints',async()=>{
  const doc=subset(await reviewData(),'cards'),graph=activeView(doc);
  const v:ChartView={...chart(),dataset:'cards',encoding:{x:'title',y:'budget'}};
  doc.views.push(v);
  writeSegmentNote(v,['dev'],['qa'],'联调');
  graph.exclude=['dev'];
  const projection=toGraph(doc);
  syncNodeGraph(doc,graph,projection);
  assert.equal(v.lineEdges?.length,1);
  projection.nodes=projection.nodes.filter(n=>n.id!=='qa');
  for(const n of projection.nodes)n.edges=n.edges.filter(e=>e.target!=='qa');
  syncNodeGraph(doc,graph,projection);
  assert.equal(v.lineEdges,undefined);
  validateDocument(doc);
});

test('invalid endpoint lists, duplicate pairs or IDs, invalid directions and long notes are rejected',async()=>{
  const doc=subset(await reviewData(),'trade');
  const v=doc.views.find(v=>v.kind==='line')!;
  const edge:LineEdge={id:'e',kind:'comparison',direction:'undirected',label:'',source:['2024-export'],target:['2024-import']};
  for(const invalid of [null,{},[null],[{...edge,source:[]}],[{...edge,target:'2024-import'}],
    [{...edge,source:['dev']}],[{...edge,target:['2024-export']}],[{...edge,source:['2024-export','2024-export']}],
    [edge,{...edge,id:'b',source:edge.target,target:edge.source}],[edge,{...edge,target:['2023-export']}],
    [{...edge,direction:'unknown'}],[{...edge,direction:'directed',kind:'segment'}],[{...edge,kind:'any'}],
    [{...edge,label:'x'.repeat(LIMITS.label+1)}],[{...edge,label:false}]]){
    Object.assign(v,{lineEdges:invalid});
    assert.throws(()=>validateDocument(doc));
  }
  delete v.lineEdges;
  activeView(doc).lineEdges=[edge];
  assert.throws(()=>validateDocument(doc),/仅折线图/);
});
