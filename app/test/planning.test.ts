import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChartView, DataRow, Dataset, Relation } from '../src/document.ts';
import { dayNumber, isoDay, planTasks, precedence, type Task } from '../src/planning-schedule.ts';
import { layoutNetwork } from '../src/planning-layout.ts';
import { hierarchy, network, sankey, scheduleTasks, taskPlan, treemap } from '../src/planning.ts';

function chart(kind:ChartView['kind'],rest:Partial<ChartView>={}):ChartView {
  return {id:'v',name:'视图',kind,dataset:'work',editable:true,
    encoding:{start:'start',duration:'duration',label:'title',resource:'owner',value:'points'},...rest};
}
function link(source:string,target:string,semantic='dependency',direction:Relation['direction']='directed'):Relation {
  return {id:source+'-'+target+'-'+semantic,source,target,dataset:'work',direction,semantic,label:''};
}
function row(id:string,owner:string,points:number):DataRow {
  return {id,values:{title:id,start:'2028-02-28',duration:2,owner,points}};
}
const rows=[row('plan','A',4),row('design','B',6),row('test','B',2),row('ship','C',1)];
const dependencies=[link('plan','design'),link('plan','test'),link('design','ship'),link('test','ship')];
const data:Dataset={id:'work',name:'项目',fields:[{id:'start',name:'开始',type:'date'}],rows};

test('Gantt dates use calendar days across leap years; invalid and overflowing dates reject',()=>{
  assert.equal(isoDay(dayNumber('2028-02-28')+2),'2028-03-01');
  assert.ok(Number.isNaN(dayNumber('2026-02-29')));
  assert.ok(Number.isNaN(dayNumber('2026-01-03T09:00:00Z')));
  assert.throws(()=>isoDay(dayNumber('9999-12-31')+1),/日期/);
  assert.throws(()=>taskPlan([{id:'x',values:{start:'2026-02-01',duration:0}}],[],chart('gantt')),/工期/);
  assert.throws(()=>taskPlan([{id:'x',values:{start:'2026-02-29',duration:4}}],[],chart('gantt')),/日期/);
});

test('manual/check avoid writing dates, ignore incidental arrows and separate conflicts',()=>{
  const v=chart('gantt',{schedule:'check'});
  const relations=[...dependencies,link('ship','plan','handoff'),link('ship','design','dependency','undirected')];
  const result=taskPlan(rows,relations,v);
  assert.equal(result.links.length,4);
  assert.equal(result.conflicts.filter(c=>c.kind==='dependency').length,4);
  assert.equal(result.conflicts.filter(c=>c.kind==='resource').length,1);
  assert.deepEqual(scheduleTasks(data,relations,v),[]);
  assert.deepEqual(scheduleTasks(data,relations,{...v,schedule:'manual'}),[]);
  assert.equal(result.tasks.every(t=>t.start===dayNumber('2028-02-28')),true);
});

test('critical path respects release dates, unequal paths, and multiple predecessors',()=>{
  const tasks:Task[]=[2,4,3,1].map((days,i)=>({id:rows[i].id,start:0,days}));
  const links=dependencies.map(r=>({from:r.source,to:r.target}));
  const {tasks:planned,finish}=planTasks(tasks,links,true);
  assert.equal(finish,7);
  assert.deepEqual(planned.map(t=>[t.start,t.end,t.slack]),[[0,2,0],[2,6,0],[2,5,1],[6,7,0]]);
  tasks[2].start=5;
  const delayed=planTasks(tasks,links,true);
  assert.equal(delayed.finish,9);
  assert.deepEqual(delayed.tasks.map(t=>t.slack),[2,2,0,0]);
});

test('auto reconciles dependencies and exclusive resources in one idempotent patch',()=>{
  const v=chart('gantt',{schedule:'auto',exclude:['test']});
  const copy=structuredClone(data);
  const changes=scheduleTasks(copy,dependencies,v);
  assert.deepEqual(changes,[
    {id:'design',values:{start:'2028-03-01'}},
    {id:'test',values:{start:'2028-03-03'}},
    {id:'ship',values:{start:'2028-03-05'}},
  ]);
  assert.deepEqual(copy,data);
  for(const change of changes)Object.assign(copy.rows.find(r=>r.id===change.id)!.values,change.values);
  assert.deepEqual(scheduleTasks(copy,dependencies,v),[]);
  assert.deepEqual(taskPlan(copy.rows,dependencies,{...v,schedule:'check'}).conflicts,[]);
  assert.throws(()=>scheduleTasks(data,[...dependencies,link('ship','plan')],v),/回路/);
  assert.throws(()=>scheduleTasks(data,dependencies,{...v,editable:false}),/只读/);
  assert.throws(()=>precedence(['a'],[{from:'a',to:'z'}]),/不存在/);
});

test('exclusive resource leveling fills gaps and accepts adjacent day intervals',()=>{
  const jobs=[8,2,4,3].map((start,i)=>({id:String(i),resource:'one',start,days:2}));
  const result=planTasks(jobs,[],true,true);
  assert.deepEqual(result.tasks.map(t=>t.start),[8,2,4,6]);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual(result.tasks.map(t=>t.slack),[0,0,0,0]);
});

test('hierarchy interprets only direct parent links and rejects two parents and cycles',()=>{
  const edges=[link('plan','test','parent'),link('plan','ship','parent'),link('ship','test','handoff')];
  const v=chart('hierarchy');
  const tree=hierarchy(rows,edges,v);
  assert.deepEqual(tree.roots,['plan','design']);
  assert.equal(tree.slots.get('plan'),.5);
  assert.equal(tree.depth.get('test'),1);
  assert.throws(()=>hierarchy(rows,[...edges,link('ship','test','parent')],v),/多个/);
  assert.throws(()=>hierarchy(rows,[...edges,link('test','plan','parent')],v),/回路/);
  const referenced=structuredClone(rows);
  referenced[1].values.parent='plan';
  assert.equal(hierarchy(referenced,[],{...v,encoding:{parent:'parent'}}).depth.get('design'),1);
  assert.deepEqual(hierarchy(referenced.slice(1),[],{...v,encoding:{parent:'parent'}}).roots,['design','test','ship']);
});

test('treemap area is proportional to leaves, excluding duplicate ancestor totals',()=>{
  const box={x:0,y:0,width:500,height:300}, v=chart('treemap');
  const tiles=treemap(rows,[],v,box);
  for(const t of tiles)assert.ok(Math.abs(t.width*t.height/150000-t.value/13)<1e-10);
  const nested=treemap(rows,rows.slice(1).map(r=>link('plan',r.id,'parent')),v,box);
  assert.equal(nested[0].value,9);
  assert.deepEqual(nested[0].sourceIds,['design','test','ship']);
  for(const t of nested.slice(1))assert.ok(Math.abs(t.width*t.height/(500*275)-t.value/9)<1e-10);
  assert.throws(()=>treemap([row('debt','A',-1)],[],v,box),/非负/);
});

test('network allows undirected, reciprocal and self links; Sankey ignores neutral edges and preserves record references',()=>{
  const flows=[link('design','test'),link('test','design'),link('test','design','joint','undirected'),link('plan','plan')];
  const result=network(rows,flows,chart('network'));
  assert.equal(result.vertices.size,4);
  assert.deepEqual(result.flows.map(f=>f.directed),[true,true,false,true]);
  assert.deepEqual(result.flows[3].ids,['plan']);
  assert.equal(sankey(result.flows,300).total,3);
});

test('trade flows reverse imports and combine duplicate endpoint pairs without mutating observations',()=>{
  const observations:DataRow[]=[['export',530],['import',210],['export',12]].map(([series,value],i)=>({
    id:String(i),values:{reporter:'CN',partner:'US',series,value}
  }));
  const source=network(observations,[],chart('sankey',{encoding:{source:'reporter',target:'partner',value:'value',series:'series'},negative:'import'}));
  assert.deepEqual(source.flows.map(f=>[f.from,f.to]),[['CN','US'],['US','CN'],['CN','US']]);
  const result=sankey(source.flows,300);
  assert.equal(result.bands.length,2);
  assert.equal(result.bands[0].weight,542);
  assert.equal(result.bands[0].binding,undefined,'cannot assign an aggregate to the first record');
  assert.equal(source.vertices.get('CN')!.binding,undefined,'a repeated endpoint must not silently modify one name');
  assert.deepEqual(result.bands[1].binding,{row:'1',from:'partner',to:'reporter'});
  assert.deepEqual(result.bands[0].ids,['0','2']);
  assert.equal(result.right.get('US')!.value,542);
  assert.equal(result.total,752);
  assert.equal(source.flows[0].weight,530);
  assert.equal(result.bands[0].height,result.left.get('CN')!.height);
});

test('direct edit targets distinguish an explicit relation from a total between the same two endpoints',()=>{
  const relation=link('plan','design');
  const direct=network(rows,[relation],chart('network'));
  assert.deepEqual(direct.flows[0].binding,{relation:relation.id});
  assert.deepEqual(direct.vertices.get('plan')!.binding,{row:'plan',field:'title'});
  const parallel=network(rows,[relation,{...relation,id:'other'}],chart('sankey'));
  const band=sankey(parallel.flows,240).bands[0];
  assert.deepEqual(band.ids,['plan','design']);
  assert.equal(band.binding,undefined);
});

test('network layout is deterministic, bounded and independent from free coordinates',()=>{
  for (const n of [1,2,7,24,181]) {
    const ids=Array.from({length:n},(_,i)=>String(i));
    const links=ids.map((id,i)=>({from:id,to:ids[(i+1)%n]}));
    const layout=layoutNetwork(ids,links,340,410);
    assert.deepEqual(layout,layoutNetwork(ids,links,340,410));
    const points=[...layout.points.values()];
    assert.equal(points.length,n);
    for (const [i,a] of points.entries()) {
      assert.ok(a.x>30 && a.y>30 && a.x<layout.w-30 && a.y<layout.h-30);
      for (const b of points.slice(i+1)) assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>85.9);
    }
  }
});
