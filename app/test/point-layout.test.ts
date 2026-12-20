import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointLabels, box } from '../src/point-layout.ts';

test('point labels avoid occupied dots including coincidences without mutating positions',()=>{
  const area={left:60,right:820,top:32,bottom:240};
  const dots=[{x:325,y:86,radius:11},{x:325,y:86,radius:8},{x:565,y:120,radius:19}];
  const before=structuredClone(dots);
  const grid=pointLabels(area,dots,[{x:325,y:57}]);
  const at=grid.point(dots[0],95)!;
  const bounds=box(at,95,22);
  assert.ok(bounds.left>=area.left&&bounds.right<=area.right&&bounds.top>=area.top&&bounds.bottom<=area.bottom);
  assert.ok(bounds.left>325||bounds.right<325||bounds.bottom<57||bounds.top>57);
  assert.equal(grid.reserve([at],50,18),undefined);
  assert.deepEqual(dots,before);
});

test('a selected point always retains a local editable anchor even in a dense chart',()=>{
  const area={left:60,right:260,top:30,bottom:180};
  const dots=Array.from({length:180},(_,i)=>({x:60+10*(i%20),y:40+15*Math.floor(i/20),radius:20}));
  const grid=pointLabels(area,dots);
  assert.equal(grid.point(dots[0],95),undefined);
  const at=grid.point(dots[0],95,true)!;
  const bounds=box(at,95,22);
  assert.ok(bounds.left>=area.left&&bounds.right<=area.right&&bounds.top>=area.top&&bounds.bottom<=area.bottom);
});

test('relationship text follows arc length and skips a crossing between sparse samples',()=>{
  const area={left:0,top:0,right:320,bottom:180};
  const at=(t:number)=>({x:20+280*t,y:90});
  const trace=[{...at(0),id:'a'},{...at(1),id:'a'}];
  const size={width:56,height:18};
  const plain=pointLabels(area,[],trace).relation('a',at,[size])!;
  assert.equal(plain.x,160);
  assert.equal(plain.y,90);
  const crossing=[...trace,{x:160,y:10,id:'b'},{x:160,y:170,id:'b'}];
  const layout=pointLabels(area,[],crossing);
  const first=layout.relation('a',at,[size])!;
  assert.ok(Math.abs(first.x-160)>size.width/2);
  assert.equal(first.y,90);
  const next=layout.relation('a',at,[size])!;
  assert.ok(Math.abs(first.x-next.x)>size.width);
  assert.equal(next.y,90);
});

test('compact relationship labels can wrap or sit beside a short route without covering a handle',()=>{
  const area={left:0,top:0,right:160,bottom:126};
  const at=(t:number)=>({x:20+t*120,y:64});
  const dots=[{...at(0),radius:16},{...at(1),radius:16}];
  const sizes=[{width:126,height:18},{width:64,height:32}];
  const compact=pointLabels(area,dots).relation('a',at,sizes)!;
  assert.equal(compact.variant,1);
  assert.equal(compact.x,80);
  assert.equal(compact.anchor,undefined);
  const strip=[{id:'a',...at(0)},{id:'a',...at(1)}];
  const label=pointLabels(area,dots,strip,[box({x:80,y:64},16,16)])
    .relation('a',at,[{width:44,height:18}])!;
  assert.ok(label.anchor);
  assert.equal(label.anchor.y,64);
  assert.ok(Math.abs(label.y-64)>17);
});

test('an unobtainable compact label remains editable on selection and within the chart',()=>{
  const area={left:5,top:5,right:160,bottom:120};
  const at=()=>({x:400,y:180});
  const layout=pointLabels(area,[]);
  const sizes=[{width:56,height:18}];
  assert.equal(layout.relation('a',at,sizes),undefined);
  const required=layout.relation('a',at,sizes,true)!;
  assert.ok(required.x<=132&&required.y<=111);
});
