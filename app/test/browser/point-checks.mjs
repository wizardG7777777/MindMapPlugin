import assert from 'node:assert/strict';

const center=async element=>{
  const b=await element.boundingBox();
  return [b.x+b.width/2,b.y+b.height/2];
};
async function checkConnectors(page,chart,pie,next,undo,blank) {
  const port=id=>chart.locator('[data-key="connector-'+id+'"] .pt-connector');
  const dot=id=>chart.locator('[data-key="'+id+'"] .st-dot');
  const preview=chart.locator('.pt-wire');
  const legend=chart.getByRole('group',{name:'连线图例'});
  assert.equal(await legend.locator('[data-link-sample="directed"] path').count(),1);
  assert.equal(await legend.locator('[data-link-sample="undirected"] line[stroke-dasharray]').count(),1);
  assert.equal(await legend.locator('[data-link-sample="undirected"] path').count(),0);
  assert.deepEqual(await legend.locator('span').allTextContents(),['有向连线','无向连线']);
  const links=chart.locator('[data-link-id]');
  const state=async()=>[
    await chart.locator('.st-dot').evaluateAll(dots=>dots.map(d=>['cx','cy','r'].map(attr=>d.getAttribute(attr)))),
    await pie.locator('[data-mark="pie"]').evaluateAll(arcs=>arcs.map(a=>a.getAttribute('aria-label')))
  ];
  const move=async el=>page.mouse.move(...await center(el),{steps:5});
  const start=async()=>{
    await move(port('process'));await page.mouse.down();
    await move(dot('parts'));
    assert.equal(await preview.getAttribute('data-link-target'),'parts');
    assert.equal(await preview.locator('[marker-end]').count(),1);
    assert.match(await chart.locator('footer').innerText(),/添加有向连线/);
    assert.equal(await page.locator('.mm-inline').count(),0);
  };
  const up=async()=>{await page.mouse.up();await next();assert.equal(await preview.count(),0)};
  await blank();
  assert.equal(await chart.locator('.pt-connector').count(),6);
  const values=await state();
  for(const cancel of ['blank','self','return','escape','cancel']){
    if(cancel==='cancel')await chart.evaluate(el=>{
      el.addEventListener('pointerdown',e=>{el.dataset.testPointer=String(e.pointerId)},{capture:true,once:true});
    });
    await start();
    if(cancel==='blank')await page.mouse.move(...await center(chart.locator('h1')));
    if(cancel==='self')await move(dot('process'));
    if(cancel==='return')await move(port('process'));
    if(cancel==='escape')await page.keyboard.press('Escape');
    if(cancel==='cancel'){
      const captured=chart.locator('[data-key="connector-process"]');
      const pointerId=Number(await chart.getAttribute('data-test-pointer'));
      assert.ok(await captured.evaluate((el,id)=>el.hasPointerCapture(id),pointerId));
      await captured.dispatchEvent('pointercancel',{pointerId});
    }
    await up();
    assert.equal(await links.count(),9,cancel);
    assert.equal(await page.locator('.mm-insight').count(),0,cancel);
    assert.deepEqual(await state(),values);
  }
  for(const shift of [false,true]){
    await start();
    if(shift){
      await page.keyboard.down('Shift');await next();
      assert.equal(await preview.locator('[marker-end]').count(),0);
      assert.match(await chart.locator('footer').innerText(),/添加无向连线/);
      await move(port('parts'));
    }
    await up();
    if(shift)await page.keyboard.up('Shift');
    assert.deepEqual(await state(),values);
    assert.equal(await links.count(),10);
    const added=chart.locator('[data-link-id][data-selected]');
    assert.equal(await added.getAttribute('data-direction'),shift?'undirected':'directed');
    assert.deepEqual(await added.evaluate(el=>JSON.parse(el.closest('[data-source]').dataset.source)),['process','parts']);
    assert.equal(await chart.locator('[data-link-label][data-selected]').isVisible(),true);
    await undo();assert.equal(await links.count(),9);
  }
  // A first connection turns on the overlay without changing the coordinates or radii.
  const overlay=chart.getByRole('button',{name:'叠加关系'});
  await overlay.click();await next();
  assert.equal(await links.count(),0);
  assert.equal(await legend.count(),0);
  await start();await up();assert.equal(await links.count(),10);
  assert.deepEqual(await state(),values);
  await undo();assert.equal(await links.count(),0);
  await undo();assert.equal(await links.count(),9);
  await chart.locator('[data-key="connector-process"]').press('Enter');
  assert.match(await page.locator('.mm-insight').innerText(),/添加有向连线/);
  await dot('parts').click();await next();
  assert.equal(await links.count(),10);
  await undo();await blank();
}

/** The review starts with the unchanged studio. No save; undo all mutations including the comparison setting. */
export async function checkPoints(page) {
  const viewport=page.viewportSize();
  const next=async()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const selectView=page.locator('select[aria-label="全部视图"]');
  const initial=await selectView.inputValue();
  await selectView.selectOption('cards-bubble');
  const compare=page.locator('.mm-compare');
  const pair=await compare.inputValue();
  await page.setViewportSize({width:906,height:901});
  await compare.selectOption('cards-pie'); await next();
  const chart=page.locator('[data-figure="cards-bubble"]');
  const pie=page.locator('[data-figure="cards-pie"]');
  const qa=chart.locator('[data-key="qa"] .st-dot');
  const handle=chart.locator('.pt-resize');
  const tag=(id,part)=>page.locator('[data-point="'+id+'"][data-point-part="'+part+'"]');
  const editor=page.locator('.mm-inline input');
  const undo=async()=>{await page.keyboard.press('Control+z');await next()};
  const blank=async()=>chart.locator('.st-plot').click({position:{x:2,y:2}});
  const before=await qa.getAttribute('cx');
  const area=await qa.getAttribute('r');
  async function field(key,value) {
    await editor.waitFor();
    assert.equal(await editor.getAttribute('data-field'),key);
    assert.equal(await editor.inputValue(),value);
    assert.equal(await page.locator('.mm-panel,.mm-sheet').count(),0);
    const box=await editor.boundingBox(), frame=await chart.boundingBox(), neighbor=await pie.boundingBox();
    assert.ok(box.x>=frame.x && box.y>=frame.y && box.x+box.width<=frame.x+frame.width+1 && box.y+box.height<=frame.y+frame.height+1);
    assert.ok(box.y+box.height<=neighbor.y || box.x+box.width<=neighbor.x);
  }
  await qa.click(); await field('title','测试组');
  assert.deepEqual(await editor.evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,3]);
  for (const [part,text] of [['x','8'],['y','42'],['size','30']]) {
    assert.equal(await tag('qa',part).locator('text').textContent(),text);
  }
  await editor.fill('联调组');
  await editor.press('Tab');await field('members','8');
  await editor.press('Tab');await field('tasks','42');
  await editor.press('Tab');await field('budget','30');
  await editor.press('Shift+Tab');await field('tasks','42');
  await editor.press('Escape');
  assert.equal(await tag('qa','name').locator('text').textContent(),'联调组');
  assert.equal(await pie.locator('[data-key="arc-联调组"]').count(),1);
  await undo();
  await tag('qa','size').click();await field('budget','30');
  await editor.fill('55');await blank();
  assert.match(await pie.locator('[data-key="arc-测试组"]').getAttribute('aria-label'),/55/);
  await undo();
  await qa.click();await tag('qa','x').click();await field('members','8');
  await editor.fill('9');await editor.press('Enter');
  assert.notEqual(await qa.getAttribute('cx'),before);
  await undo();
  const drag=async(el,dx,dy)=>{
    const b=await el.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6}); await page.mouse.up();
    await next();
  };
  await drag(qa,64,0);
  assert.notEqual(await qa.getAttribute('cx'),before);
  assert.equal(await editor.count(),0);
  await undo();assert.equal(await qa.getAttribute('cx'),before);
  await blank();
  assert.equal(await handle.count(),0);
  await qa.click();
  assert.equal(await handle.count(),1);
  await drag(handle,4,4);
  assert.ok(Number(await qa.getAttribute('r'))>Number(area));
  const budget=await tag('qa','size').locator('text').textContent();
  assert.ok(Number(budget)>30);
  assert.ok((await pie.locator('[data-key="arc-测试组"]').getAttribute('aria-label')).includes(' · '+budget+' · '));
  assert.equal(await editor.count(),0);
  assert.equal(await chart.locator('[data-link-id]').count(),9);
  assert.equal(await qa.getAttribute('cx'),before);
  await undo();assert.equal(await qa.getAttribute('r'),area);
  const dev=chart.locator('[data-key="dev"] .st-dot');
  const largest=Number(await dev.getAttribute('r'));
  await dev.click();await drag(handle,-4,-4);
  assert.ok(Number(await dev.getAttribute('r'))<largest);
  assert.equal(await qa.getAttribute('r'),area);
  await undo();
  await checkConnectors(page,chart,pie,next,undo,blank);
  const joint=chart.locator('[data-link-label="joint"]');
  await joint.click();assert.equal(await editor.count(),0);
  await joint.press('F2');await field('label','联合排查');
  assert.equal(await editor.getAttribute('data-relation'),'joint');
  await editor.fill('共同测试');await editor.press('Enter');
  assert.equal(await joint.locator('text').textContent(),'共同测试');
  await undo();assert.equal(await joint.locator('text').textContent(),'联合排查');
  for (const width of [390,1280]) {
    await page.setViewportSize({width,height:825});await next();
    assert.ok(await chart.locator('.mm-link-legend').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await qa.click();await field('title','测试组');
    await editor.press('Tab');await field('members','8');await blank();
  }
  await page.setViewportSize({width:906,height:901});await next();
  await page.getByRole('button',{name:'阅读模式'}).click();await qa.click();
  assert.equal(await chart.locator('.pt-resize,.pt-connector').count(),0);
  assert.equal(await editor.count(),0);assert.equal(await tag('qa','x').locator('text').textContent(),'8');
  await page.getByRole('button',{name:'返回编辑'}).click();
  if(pair!=='cards-pie')await undo();
  assert.equal(await compare.inputValue(),pair);
  await selectView.selectOption('homes-scatter');await next();
  const coords=id=>page.locator('[data-key="'+id+'"] .st-dot').evaluate(el=>[el.getAttribute('cx'),el.getAttribute('cy')]);
  const start=await coords('H04');
  assert.deepEqual(start,await coords('H12'));
  const [cx,cy]=await center(page.locator('[data-key="H04"] .st-dot'));
  await page.mouse.click(cx,cy);await next();
  assert.equal(await editor.count(),0,'opening a shared coordinate must not edit an arbitrary member');
  await tag('H04','name').click();
  assert.equal(await editor.inputValue(),'H04');
  await tag('H12','name').click();
  assert.equal(await editor.inputValue(),'H12');
  assert.equal(await page.locator('[data-key="connector-H12"]').count(),1);
  assert.equal(await page.locator('[data-key="connector-H04"],.pt-resize').count(),0);
  await editor.press('Tab');assert.equal(await editor.inputValue(),'5.8');
  await editor.fill('6.2');await editor.press('Enter');
  assert.deepEqual(await coords('H04'),start);
  assert.notDeepEqual(await coords('H12'),start);
  await undo(); assert.deepEqual(await coords('H12'),start);
  await selectView.selectOption(initial);
  if(viewport)await page.setViewportSize(viewport);
  await next();
  console.log('Points verified inline names and coordinates, drag gestures, relationship labels, coincident rows, reading mode and paired charts.');
}
