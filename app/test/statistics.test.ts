import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChartView, DataRow, Field } from '../src/document.ts';
import { adjustBalance, balances, distribute, groupValues, histogram, movePoints, pieBoundary, snap, sourceIDs, stack } from '../src/statistics-data.ts';
import { boxSummary, linear, sectorPath, TAU } from '../src/statistics-geometry.ts';
import { pieLabels, shareGutter, shareStep } from '../src/pie-labels.ts';

test('annular sectors preserve the open center and percentages clear both rims',()=>{
  assert.equal(sectorPath(0,0,100,0,0,47),'');
  const disk=sectorPath(0,0,100,0,TAU,47);
  assert.equal(disk.match(/ A 47 47 0 0 0 /g)?.length,2);
  assert.equal(disk.match(/ A 100 100 0 0 1 /g)?.length,2);
  assert.match(sectorPath(0,0,100,0,TAU*.7,47),/ A 47 47 0 1 0 /);
  for(const r of [65,108,191]){
    const inner=r*.47;
    const labels=pieLabels([0,1,13,34,52],100,220,210,r,inner);
    assert.ok(labels[0].leader && labels[1].leader);
    for(const p of labels.filter(l=>!l.leader)){
      const x=Math.abs(p.x-220),y=Math.abs(p.y-210),w=p.share.length*4+2;
      assert.ok(Math.hypot(Math.max(0,x-w),Math.max(0,y-10))>=inner);
      assert.ok(Math.hypot(x+w,y+10)<=r-11);
    }
  }
});

test('a small pie share fits inside when there is room and remains labeled when it shrinks',()=>{
  const amounts=[50,45,80,30,45,24];
  const layout=(values:number[])=>pieLabels(values,274,255.6,133.5,118.815);
  const sector=layout(amounts)[5];
  assert.equal(sector.share,'8.8%');
  assert.equal(sector.anchor,'middle');
  for(const [n,text] of [[1,'0.4%'],[.01,'<0.1%'],[0,'0%']] as const){
    const tiny=layout([50,45,80,30,69-n,n])[5];
    assert.equal(tiny.share,text);
    assert.ok(tiny.leader);
    assert.equal(tiny.anchor,'end');
  }
});

test('clustered pie labels stay ordered and separated on both sides at minimum width',()=>{
  const amounts=[0,.01,.01,0,99.96,.01,.01,0,0];
  const cx=140,cy=(amounts.length*shareStep+4)/2;
  const labels=pieLabels(amounts,100,cx,cy,cx-shareGutter);
  for(const side of ['start','end']){
    const column=labels.filter(s=>s.anchor===side);
    assert.equal(column.length,4);
    column.forEach(({x,y,leader},i)=>{
      assert.ok(leader&&!/NaN|Infinity/.test(leader));
      assert.ok(x>=40&&x<=2*cx-40&&y>=12&&y<=cy*2-12);
      if(i)assert.ok((y-column[i-1].y)*(side==='start'?1:-1)>=shareStep);
    });
  }
});

const samples=(values:(number|null)[])=>values.map((v,i)=>({id:String(i),values:{v}}));
const amount:Field={id:'v',type:'number',name:'金额',min:0};

test('moving selected points applies one range-limited delta without rounding individual observations',()=>{
  const field={...amount,min:1.2,max:8.9,step:1};
  const move=(delta:number)=>movePoints(samples([2,6]),[{field,delta,step:.1}]);
  assert.deepEqual(move(-100),[]);
  assert.deepEqual(move(5).map(c=>c.values.v),[4,8]);
  assert.deepEqual(move(1.7).map(c=>c.values.v),[4,8]);
  assert.deepEqual(movePoints(samples([.1,.2]),[{field:{...amount,max:.3,step:.1},delta:.25,step:.01}]).map(c=>c.values.v),[.2,.3]);
  assert.deepEqual(movePoints(samples([.02,.46]),[{field:amount,delta:.19,step:.1}]).map(c=>c.values.v),[.22,.66]);
  assert.deepEqual(movePoints(samples([1,2]),[{field:{...field,readonly:true},delta:1,step:1}]),[]);
  assert.deepEqual(movePoints(samples([1,null]),[{field,delta:1,step:1}]),[]);
});
const flow=(id:string,x:string,series:string,v:number|null):DataRow=>({id,values:{x,series,v}});
const rows=[flow('a','2023','out',480),flow('b','2023','in',190),
  flow('c','2024','out',530),flow('d','2024','in',210)];
const view:ChartView={id:'balance',name:'差额',dataset:'trade',kind:'balance',positive:'out',negative:'in',
  encoding:{x:'x',series:'series',y:'v'}};

test('four flows produce separate trade bars, but shared sources for the two balances',()=>{
  const direct=groupValues(rows,'x','series','v');
  assert.deepEqual(direct.map(g=>g.value),[480,190,530,210]);
  const result=balances(rows,view).result;
  assert.deepEqual(result.map(g=>[g.value,...sourceIDs(g.rows)]),[[290,'a','b'],[320,'c','d']]);
  const group=result[1];
  assert.deepEqual(adjustBalance(group,amount,370,'positive'),[{id:'c',values:{v:580}}]);
  assert.deepEqual(adjustBalance(group,amount,370,'negative'),[{id:'d',values:{v:160}}]);
  assert.deepEqual(adjustBalance(group,amount,370,'direct'),[]);
  assert.deepEqual(adjustBalance(group,{...amount,readonly:true},370,'positive'),[]);
  assert.equal(group.positive[0].values.v,530);
});

test('missing observations, multiple inputs and identical flow categories never imply a made-up value',()=>{
  const result=balances([...rows, flow('e','2024','in',30),flow('f','2025','in',null)],view);
  assert.deepEqual(result.missing,['2025']);
  assert.equal(result.result[1].value,290);
  assert.deepEqual(adjustBalance(result.result[1],amount,370,'negative'),[]);
  assert.throws(()=>balances(rows,{...view,negative:view.positive}));
});

test('grouping, counts and numeric reductions preserve the contributing rows',()=>{
  const data=[...rows,flow('e','2024','in',null)];
  assert.deepEqual(groupValues(data,'x',undefined,'v','count').map(g=>g.value),[2,3]);
  assert.deepEqual(groupValues(data,'x',undefined,'v','mean').map(g=>g.value),[335,370]);
  assert.deepEqual(groupValues(data,'x',undefined,'v','min').map(g=>g.value),[190,210]);
  assert.deepEqual(groupValues(data,'x',undefined,'v','max').map(g=>g.value),[480,530]);
  assert.deepEqual(groupValues(data,'x',undefined,'v','sum').map(g=>sourceIDs(g.rows)),[['a','b'],['c','d']]);
});

test('stacked series have separate positive and negative baselines per category',()=>{
  const data=[flow('1','x','a',5),flow('2','x','b',-2),flow('3','x','c',3),flow('4','x','d',-4),flow('5','y','a',1)];
  const stacked=stack(groupValues(data,'x','series','v'));
  assert.deepEqual(stacked.map(d=>[d.start,d.end]),[[0,5],[0,-2],[5,8],[-2,-6],[0,1]]);
});

test('pie boundary inverses update distinct records under different constraints, preserving the total only if requested',()=>{
  const groups=groupValues(samples([40,30,20,10]),undefined,undefined,'v');
  const changes=(policy:ChartView['editPolicy'])=>pieBoundary(groups,0,amount,.5,policy);
  assert.deepEqual(changes('direct'),[{id:'0',values:{v:60}}]);
  assert.deepEqual(changes('adjacent'),[{id:'0',values:{v:50}},{id:'1',values:{v:20}}]);
  const shared=changes('proportional');
  assert.deepEqual(shared.map(c=>c.id),['0','1','2','3']);
  assert.ok(Math.abs(shared.reduce((n,c)=>n+Number(c.values.v),0)-100)<1e-10);
  assert.equal(shared[0].values.v,50);
  assert.equal(shared[1].values.v,25);
  assert.deepEqual(pieBoundary(groups,1,amount,.75,'direct'),[{id:'1',values:{v:50}}]);
  const mid=pieBoundary(groups,1,amount,.85,'proportional');
  const values=new Map(mid.map(c=>[c.id,Number(c.values.v)]));
  assert.ok(Math.abs(values.get('0')!+values.get('1')!-85)<.05);
  assert.deepEqual(groups.map(g=>g.value),[40,30,20,10]);
  assert.deepEqual(distribute(groupValues(rows,'x',undefined,'v'),0,amount,21,'adjacent'),[]);
});

test('histograms include maximum once, bin boundary values consistently and count coincident samples separately',()=>{
  const observations=samples([0,.1,.2,.3,.3,.4,.5,.6,null]);
  assert.deepEqual(histogram(observations,'v',6).map(b=>sourceIDs(b.rows)),
    [['0'],['1'],['2'],['3','4'],['5'],['6','7']]);
  assert.deepEqual(histogram(observations,'v',3).map(b=>b.rows.length),[2,3,3]);
  assert.deepEqual(histogram(samples([7,7,7]),'v',6).map(b=>b.rows.length),[3]);
  assert.throws(()=>histogram(observations,'v',0));
});

test('whole headcounts and currency steps survive inverse edits and common-total distribution',()=>{
  const headcount={...amount,step:1};
  assert.equal(snap(11.4,headcount,.01),11);
  assert.equal(snap(102.124,{...amount,step:.01},10),102.12);
  const groups=groupValues(samples([40,30,20,10]),undefined,undefined,'v');
  const changes=pieBoundary(groups,0,headcount,.5,'proportional');
  assert.deepEqual(changes.map(c=>c.values.v),[50,25,17,8]);
  assert.equal(changes.reduce((n,c)=>n+Number(c.values.v),0),100);
});

test('derived series fail explicitly rather than feeding infinite coordinates to SVG',()=>{
  const flows=[flow('1','x','out',1e308),flow('2','x','in',1e308)];
  assert.throws(()=>stack(groupValues(flows,'x','series','v')),/超出数值范围/);
  assert.throws(()=>groupValues(flows,'x',undefined,'v','sum'),/超出数值范围/);
  flows[1].values.v=-1e308;
  assert.throws(()=>balances(flows,view),/超出数值范围/);
  assert.throws(()=>linear([1,1+Number.EPSILON],0,200,false),/精度/);
});

test('box whiskers exclude outliers, and scales handle descending pixels and flat samples',()=>{
  assert.deepEqual(boxSummary([5,6,7,8,100]),{q1:6,median:7,q3:8,lo:5,hi:8});
  assert.deepEqual(boxSummary([3]),{q1:3,median:3,q3:3,lo:3,hi:3});
  for (const sample of [[0],[4],[-12,3],[-.0032,-.003],[5.8,5.8]]) {
    const scale=linear(sample,400,40,false);
    for (const value of sample) assert.equal(scale.invert(scale.map(value)),value);
  }
  assert.equal(sectorPath(0,0,12,0,0),'');
  assert.equal(sectorPath(0,0,12,0,TAU).match(/ A /g)?.length,2);
});
