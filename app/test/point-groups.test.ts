import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupPoints, scatterRadius } from '../src/point-groups.ts';

const dot=(id:string,x:number,y=0,radius=6,raw:[number,number]=[x,y])=>({x,y,radius,row:{id},raw});
type Dot=ReturnType<typeof dot>;
const raw=(d:Dot)=>d.raw;
const ids=(dots:Dot[])=>dots.map(d=>d.row.id);

test('source coordinates distinguish same, neighboring and mixed points even after pixel rounding',()=>{
  const a=dot('H04',100,120,6,[5.8,21000]);
  const b=dot('H12',100,120,6,[5.8,21000]);
  const c=dot('C',100,120,6,[5.800000001,21000]);
  assert.equal(groupPoints([a,b],raw,4,false)[0].kind,'exact');
  assert.equal(groupPoints([a,c],raw,1,false)[0].kind,'near');
  const dots=[b,dot('far',200),c,a];
  const before=structuredClone(dots);
  const [mixed,single]=groupPoints(dots,raw,1,false);
  assert.equal(mixed.kind,'mixed');
  assert.deepEqual(mixed.exact.map(ids),[['H12','H04'],['C']]);
  assert.deepEqual(ids(mixed.dots),['H12','C','H04']);
  assert.equal(single.kind,'single');
  assert.deepEqual(single.exact.map(ids),[['far']]);
  assert.equal(groupPoints([a,b,c],raw,1,false)[0].key,mixed.key);
  assert.deepEqual(dots,before);
});

test('scatter overlap uses circular screen distance across cells and separates on zoom',()=>{
  assert.equal(scatterRadius(.5),6);
  assert.equal(scatterRadius(4),1.5);
  const make=(zoom:number)=>[dot('a',11,11,scatterRadius(zoom)),dot('b',17,17,scatterRadius(zoom))];
  assert.equal(groupPoints(make(1),raw,1,false)[0].kind,'near');
  assert.equal(groupPoints(make(2),raw,2,false).length,2);
  assert.equal(groupPoints([dot('a',1),dot('b',9,8)],raw,1,false).length,2);
});

test('bubbles use their rendered extent and separate once both centers are accessible',()=>{
  const dots=[dot('a',100,100,2),dot('b',112,100,3),dot('c',100,100,30)];
  assert.equal(groupPoints(dots.slice(0,2),raw,1,true).length,2);
  assert.equal(groupPoints(dots,raw,1,true)[0].kind,'mixed');
  const zoomed=groupPoints(dots,raw,2,true);
  assert.deepEqual(zoomed.map(g=>g.kind),['exact','single']);
  assert.deepEqual(ids(zoomed[0].dots),['a','c']);
  assert.equal(groupPoints([dot('a',1,0,0),dot('b',5,0,0)],raw,1,true)[0].kind,'near');
});

test('a chain of touching marks does not become a single distant cluster',()=>{
  const dots=['A','B','C','D'].map((id,i)=>dot(id,8*i));
  const clusters=groupPoints(dots,raw,1,false);
  assert.deepEqual(clusters.map(g=>ids(g.dots)),[['A','B'],['C','D']]);
  assert.deepEqual(groupPoints([...dots].reverse(),raw,1,false).map(g=>g.key).reverse(),clusters.map(g=>g.key));
});

test('dense distinct measurements preserve every selectable member',()=>{
  const dots=Array.from({length:10000},(_,i)=>dot(String(i),100+i/10000,200));
  const groups=groupPoints(dots,raw,1,false);
  assert.equal(groups.length,1);
  assert.equal(groups[0].kind,'near');
  assert.equal(groups[0].exact.length,dots.length);
  assert.deepEqual(ids(groups[0].dots),ids(dots));
});
