import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineValues } from '../src/line-values.ts';
import { box, textWidth, type Bounds } from '../src/point-layout.ts';

const sample=(x:number,y:number,series:string,text='100')=>({x,y,series,text});
const area={left:0,right:800,top:0,bottom:280};

function inspect(points:ReturnType<typeof sample>[],bounds:Bounds){
  const original=structuredClone(points);
  const labels=lineValues(points,bounds);
  assert.deepEqual(points,original);
  assert.deepEqual(lineValues(points,bounds),labels);
  assert.equal(labels.length,points.length);
  const rectangles=labels.map(label=>box(label,label.width,label.height));
  for(const [i,r] of rectangles.entries()){
    assert.ok(labels[i].width>=textWidth(points[i].text));
    assert.ok(r.left>=bounds.left&&r.right<=bounds.right&&r.top>=bounds.top&&r.bottom<=bounds.bottom);
    for(const other of rectangles.slice(i+1)){
      assert.ok(r.right<=other.left||r.left>=other.right||r.bottom<=other.top||r.top>=other.bottom);
    }
    for(const p of points){
      const dx=Math.max(r.left-p.x,0,p.x-r.right),dy=Math.max(r.top-p.y,0,p.y-r.bottom);
      assert.ok(Math.hypot(dx,dy)>=11,'an editable number covered a data point');
    }
  }
  return labels;
}

test('all values remain directly visible and leave same-category comparison lines clear',()=>{
  const points=[70,50,80,65].flatMap((y,i)=>[
    sample(100+200*i,205+i*5,'进口','210'),sample(100+200*i,y,'出口','530'),
  ]);
  const labels=inspect(points,area);
  for(const [i,p] of points.entries()){
    assert.equal(labels[i].x,p.x);
    assert.ok(p.series==='出口'?labels[i].y<p.y:labels[i].y>p.y);
  }
});

test('coincident observations still have independent hit areas in a narrow category',()=>{
  const points=Array.from({length:6},(_,i)=>sample(30,108,String(i)));
  const labels=inspect(points,{left:0,right:60,top:0,bottom:216});
  assert.ok(labels.every((p,i)=>!i||p.y>labels[i-1].y));
});

test('prefer a clear side of a steep line or a series skipping one category',()=>{
  const valley=inspect([sample(50,40,'a'),sample(150,180,'a'),sample(250,40,'a')],{...area,right:300});
  assert.ok(valley[0].y<40&&valley[1].y>180&&valley[2].y<40);
  const sparse=inspect([sample(40,100,'a'),sample(120,123,'b'),sample(200,100,'a')],{...area,right:240});
  assert.ok(sparse[1].y>123);
});

test('close values at the chart edges remain complete even when their labels must shift',()=>{
  const points=[sample(8,1,'a','-123.456'),sample(8,4,'b','0'),
    sample(204,125,'a','1.23e+12'),sample(204,123,'b','-0.005')];
  inspect(points,{left:0,right:212,top:0,bottom:126});
  assert.deepEqual(lineValues([],area),[]);
});
