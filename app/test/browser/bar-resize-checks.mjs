import assert from 'node:assert/strict';

// Exercise the visible edges at their real screen coordinates, without forcing
// clicks on the handles. Run in a disposable studio session.
export async function checkBarResize(page) {
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const go=async id=>{
    await page.locator('[aria-label="全部视图"]').selectOption(id);
    await page.locator('[data-figure="'+id+'"] .st-plot').waitFor();
    await settle();
  };
  const bars=page.locator('[data-mark="bar"],[data-mark="balance"],[data-mark="stacked"]');
  const edit=page.locator('.mm-inline input');
  const undo=async()=>{await page.keyboard.press('Control+z');await settle()};
  const snapshot=()=>bars.evaluateAll(items=>Object.fromEntries(items.map(el=>{
    const {left,right,top,bottom}=el.querySelector('rect').getBoundingClientRect();
    return [JSON.parse(el.dataset.source)[0],{left,right,top,bottom,value:el.getAttribute('aria-label')}];
  })));
  const drag=async(box,edge,dx,dy,{cancel=false,locked=false}={})=>{
    const side=edge==='left'||edge==='right';
    const x=side?box[edge]+(edge==='left'?1:-1):(box.left+box.right)/2;
    const y=side?(box.top+box.bottom)/2:box[edge]+(edge==='top'?1:-1);
    await page.mouse.move(x,y);await settle();
    const cursor=await page.evaluate(([x,y])=>getComputedStyle(document.elementFromPoint(x,y)).cursor,[x,y]);
    if(locked)assert.doesNotMatch(cursor,/resize/);
    else assert.equal(cursor,side?'ew-resize':'ns-resize',edge+' edge cursor');
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:5});await settle();
    const preview=await snapshot();
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();await settle();
    assert.equal(await edit.count(),0,'a drag must not open the text editor');
    assert.equal(await page.locator('.mm-message.is-error').count(),0);
    return preview;
  };
  const resize=async(id,edge,dx,stacked=false)=>{
    const before=await snapshot();
    const preview=await drag(before[id],edge,dx,23);
    const after=await snapshot();
    assert.deepEqual(after,preview,'the released bar must match the preview');
    for(const [key,prior] of Object.entries(before)){
      if(key===id||stacked&&key==='2024-import'){
        const now=after[key];
        assert.ok(Math.abs(now[edge]-prior[edge]-dx)<1.1,'the grabbed edge follows the pointer');
        assert.ok(now.right>now.left);
        const fixed=edge==='left'?'right':'left';
        assert.ok(Math.abs(now[fixed]-prior[fixed])<.1,'the opposite edge must remain fixed');
        assert.deepEqual([now.value,now.top,now.bottom],[prior.value,prior.top,prior.bottom]);
      }else assert.deepEqual(after[key],prior,'unexpected change to '+key);
    }
    await undo();
    assert.deepEqual(await snapshot(),before,'a single undo restores the complete column');
  };
  await page.setViewportSize({width:906,height:901});
  await go('trade-bar');
  const initial=await snapshot();
  assert.equal(Object.keys(initial).length,8);
  const id='2024-export',box=initial[id];
  await page.mouse.click((box.left+box.right)/2,(box.top+box.bottom)/2);
  assert.equal(await edit.inputValue(),'530');
  await edit.press('Enter');await settle();
  await resize(id,'left',12);
  await resize(id,'right',-12);
  await resize('2021-export','left',-5);

  const draft=await drag(box,'left',10,-12,{cancel:true});
  assert.ok(draft[id].left>box.left);
  assert.deepEqual(await snapshot(),initial);
  // The top follows the vertical component only, even on a diagonal drag.
  const higher=await drag(box,'top',16,-12);
  assert.ok(higher[id].top<box.top);
  assert.notEqual(higher[id].value,box.value);
  assert.equal(higher[id].left,box.left);
  assert.equal(higher[id].right,box.right);
  // Gecko rounds the top and height to layout units (1/60 CSS px) independently.
  assert.ok(Math.abs(higher[id].bottom-box.bottom)<.02,'the zero axis must remain fixed');
  await undo();assert.deepEqual(await snapshot(),initial);

  await page.getByRole('button',{name:'阅读模式'}).click();await settle();
  const reading=await snapshot();
  for(const edge of ['left','right','top']){
    assert.deepEqual(await drag(reading[id],edge,12,-18,{locked:true}),reading);
    assert.deepEqual(await snapshot(),reading);
  }
  await page.getByRole('button',{name:'返回编辑'}).click();
  await page.setViewportSize({width:390,height:825});await settle();
  await resize('2022-import','left',5);
  await page.setViewportSize({width:906,height:901});
  await go('tasks-bar');await resize('t2','right',-10);
  await go('trade-stacked');await resize(id,'left',11,true);
  await go('trade-balance');await resize(id,'right',-11);

  // A negative balance has its value edge below the zero axis.
  await go('trade-bar');
  await bars.filter({hasText:'530'}).locator('[data-st-value]').click();
  await edit.fill('130');await edit.press('Enter');
  await go('trade-balance');
  const negative=(await snapshot())[id];
  assert.match(negative.value,/-80/);
  const raised=await drag(negative,'bottom',14,-16);
  assert.ok(raised[id].bottom<negative.bottom);
  assert.notEqual(raised[id].value,negative.value);
  assert.equal(raised[id].right,negative.right);
  assert.equal(raised[id].left,negative.left);
  await undo();await undo();await go('trade-bar');
  assert.deepEqual(await snapshot(),initial);
  console.log('Bar side and value edges verified across grouped, single, stacked and negative bars, including preview, undo, cancel, narrow and read-only views.');
}
