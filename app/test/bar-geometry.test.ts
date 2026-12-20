import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {ChartView} from '../src/document.ts';
import {barFrame,resizeBar} from '../src/bar-geometry.ts';

const view:ChartView={id:'v',name:'年度进出口',dataset:'d',kind:'bar',encoding:{}};
const rows=[{id:'amount',values:{}}];
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);

test('a bar can shrink to its minimum and expand to the full slot without crossing another series',()=>{
  for(const stride of [58,98,196,460]){
    const a=barFrame(view,rows,200,stride,2,0);
    const b=barFrame(view,rows,200,stride,2,1);
    const tiny=resizeBar(a,'left',stride);
    close(tiny.width,a.minWidth);
    const restore=barFrame({...view,barBounds:{amount:tiny.bounds}},rows,200,stride,2,0);
    close(restore.right,a.right);
    assert.equal(resizeBar(restore,'left',10).changed,false);
    const wide=resizeBar(a,'right',stride);
    assert.equal(wide.bounds[1],1);
    assert.ok(a.origin+a.available<b.origin);
    assert.equal(resizeBar(a,'right',0).changed,false);
  }
});

test('stored edge fractions are local to the slot and narrow screens keep the bar usable',()=>{
  const a=barFrame(view,rows,160,196,2,0);
  const {bounds}=resizeBar(a,'right',-10);
  const b=barFrame({...view,barBounds:{amount:bounds}},rows,110,130,2,0);
  close((b.right-b.left)/b.available,bounds[1]-bounds[0]);
  const narrow=barFrame({...view,barBounds:{amount:[.99,1]}},rows,80,58,2,0);
  close(narrow.right-narrow.left,narrow.minWidth);
  close(narrow.right,narrow.origin+narrow.available);
});
