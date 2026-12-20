import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderLayout } from '../src/point-folder-layout.ts';
import type { Bounds } from '../src/point-layout.ts';

const area={left:56,top:3,right:840,bottom:598};
const anchor={x:465,y:320,radius:6};
const bounds=(f:ReturnType<typeof folderLayout>)=>({
  left:f.x,top:f.y,right:f.x+f.width*f.scale,bottom:f.y+f.height*f.scale,
});
function check(frame:Bounds,dot:typeof anchor,f:ReturnType<typeof folderLayout>,count:number) {
  const {left,top,right,bottom}=bounds(f);
  assert.ok(left>=frame.left-1e-8&&right<=frame.right+1e-8&&top>=frame.top-1e-8&&bottom<=frame.bottom+1e-8);
  assert.ok(left>dot.x+dot.radius||right<dot.x-dot.radius||top>dot.y+dot.radius||bottom<dot.y-dot.radius);
  const rows=Math.ceil(f.pageSize/f.cols);
  assert.ok(f.cols>0&&f.cols<=3&&rows>0&&rows<=2&&f.pageSize<=count);
  assert.ok((f.width-16)/f.cols>=50);
  assert.ok((f.height-42-f.linkHeight-(count>f.pageSize?26:0))/rows>=50);
}

test('a pair opens at its source with no paging, with an optional relation strip',()=>{
  const fit=(links:boolean)=>folderLayout(area,anchor,2,[anchor],[],[],1,links);
  const pair=fit(false);
  assert.deepEqual(pair,{x:anchor.x-98,y:anchor.y+18,scale:1,width:196,height:126,cols:2,pageSize:2,linkHeight:0});
  const linked=fit(true);
  assert.equal(linked.height,158);
  assert.equal(linked.linkHeight,32);
  check(area,anchor,linked,2);
});

test('member grid pages six at a time and keeps screen dimensions when zoomed',()=>{
  const f=folderLayout(area,anchor,13,[anchor],[],[],4,true);
  check(area,anchor,f,13);
  assert.equal(f.scale,.25);
  assert.equal(f.cols,3);
  assert.equal(f.pageSize,6);
  assert.equal(f.width,286);
  assert.equal(f.height,268);
  assert.equal(f.linkHeight,32);
});

test('a sparse route passing between its samples clears the folder without changing the plotted geometry',()=>{
  const line=[{x:50,y:382,id:'one'},{x:825,y:382,id:'one'}];
  const points=[anchor,{x:anchor.x,y:anchor.y,radius:4}];
  const before=structuredClone({line,points});
  const f=folderLayout(area,anchor,2,points,line,[],1);
  assert.ok(bounds(f).bottom<382);
  assert.deepEqual({line,points},before);
  const unrelated=[{...line[0]},{...line[1],id:'two'}];
  assert.deepEqual(folderLayout(area,anchor,2,points,unrelated,[],1),folderLayout(area,anchor,2,points,[],[],1));
});

test('the folder avoids nearby handles and bubble disks on opposite sides',()=>{
  const control={left:350,right:580,top:338,bottom:392};
  const other={x:anchor.x,y:235,radius:55};
  const f=folderLayout(area,anchor,2,[anchor,other],[],[control],1);
  check(area,anchor,f,2);
  const r=bounds(f);
  assert.ok(r.left>=control.right||r.right<=control.left||r.bottom<=control.top||r.top>=control.bottom);
  assert.ok(Math.hypot(Math.max(0,r.left-other.x,other.x-r.right),Math.max(0,r.top-other.y,other.y-r.bottom))>=other.radius);
});

test('cramped and crowded panes keep a usable chooser within the plot even at its edges',()=>{
  const frame={left:56,top:3,right:276,bottom:161};
  const dots=Array.from({length:90},(_,i)=>({x:76+i%10*20,y:15+Math.floor(i/10)*16,radius:20}));
  for(const x of [76,166,256])for(const y of [23,82,141])for(const count of [2,3,6,13])for(const zoom of [.5,1,1.65,4]){
    const dot={x,y,radius:20/Math.max(1,zoom)};
    const f=folderLayout(frame,dot,count,dots,[],[frame],zoom,true);
    check(frame,dot,f,count);
    assert.equal(f.scale,1/Math.max(1,zoom));
  }
  const tiny=folderLayout(frame,{x:166,y:82,radius:20},2,[],[],[],1,true);
  assert.equal(tiny.linkHeight,0);
  assert.equal(tiny.pageSize,2);
});
