import assert from 'node:assert/strict';

/** Shared edge gestures on real chart surfaces. Every mutation is undone. */
export async function checkRelationGestures(page) {
  const picker=page.locator('[aria-label="全部视图"]');
  const initial=await picker.inputValue(),viewport=page.viewportSize();
  const undoButton=page.locator('.mm-head [aria-label="撤销"]');
  const hadUndo=await undoButton.isEnabled();
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const choose=async id=>{await picker.selectOption(id);await settle()};
  const control=id=>page.locator('[data-chart-connector="'+id+'"]');
  const dot=id=>page.locator('[data-key="'+id+'"] .st-dot');
  const vertex=id=>page.locator('[data-participant="'+id+'"] circle');
  const handle=end=>page.locator('.edge-endpoint[data-end="'+end+'"]');
  const wire=id=>page.locator('[data-plan-link="'+id+'"]');
  const line=id=>page.locator('[data-link-id="'+id+'"]');
  const input=page.locator('.mm-inline input');
  const undo=async()=>{await undoButton.click();await settle()};
  const center=async el=>{
    const b=await el.boundingBox();
    assert.ok(b,'target visible');
    return [b.x+b.width/2,b.y+b.height/2];
  };
  const drag=async(from,to,id,cancel)=>{
    await from.scrollIntoViewIfNeeded();
    await page.mouse.move(...await center(from));
    await page.mouse.down();
    await page.mouse.move(...await center(to),{steps:7});
    const preview=page.locator('.chart-wire-preview');
    await settle();
    assert.equal(await preview.getAttribute('data-link-target'),id);
    if(cancel)await page.keyboard.press(cancel);
    await page.mouse.up();
    await settle();
    assert.equal(await preview.count(),0);
    assert.equal(await page.locator('.mm-message.is-error,.mm-inline').count(),0);
  };
  const changeStyle=async (target,edge,label,kind)=>{
    const path=edge.locator('path').first();
    const before=await path.getAttribute('d');
    await target.click({button:'right'});
    await page.getByRole('menuitem',{name:'修改连线线型'}).hover();
    await page.getByRole('menuitemradio',{name:label,exact:true}).click();
    await settle();
    assert.equal(await edge.getAttribute('data-edge-kind'),kind);
    assert.notEqual(await path.getAttribute('d'),before);
    await undo();
    assert.equal(await path.getAttribute('d'),before);
  };
  const selected=async (target,id)=>{
    await target.click();await settle();
    assert.equal(await input.count(),0,'single click selects instead of editing');
    assert.equal(await page.locator('[data-reconnect="'+id+'"] .edge-endpoint').count(),2);
    await page.keyboard.press('F2');
    assert.equal(await input.getAttribute('data-relation'),id);
    assert.equal(await input.getAttribute('data-field'),'label');
    await input.press('Escape');
  };
  const editFromMenu=async (target,id,wirePath=false)=>{
    if(wirePath){
      const p=await target.evaluate(path=>{
        const point=path.getPointAtLength(path.getTotalLength()-10).matrixTransform(path.getScreenCTM());
        return [point.x,point.y];
      });
      await page.mouse.click(...p,{button:'right'});
    }else await target.click({button:'right'});
    await page.getByRole('menuitem',{name:'编辑连线说明'}).click();
    assert.equal(await input.getAttribute('data-relation'),id);
    assert.equal(await input.getAttribute('data-field'),'label');
    await input.press('Escape');
  };
  await page.setViewportSize({width:1050,height:835});
  await choose('cards-bubble');
  const drawing=page.locator('[data-link-label="drawing"]');
  await editFromMenu(drawing,'drawing');
  await editFromMenu(line('drawing').locator('path').first(),'drawing',true);
  await selected(drawing,'drawing');
  const endpoints=async id=>JSON.parse(await line(id).evaluate(el=>el.closest('[data-source]').dataset.source));
  for(const cancel of ['Escape','Control+z']){
    await drag(handle('end'),dot('parts'),'parts',cancel);
    assert.deepEqual(await endpoints('drawing'),['design','dev']);
  }
  await drag(handle('end'),dot('parts'),'parts');
  assert.deepEqual(await endpoints('drawing'),['design','parts']);
  assert.equal(await page.locator('[data-link-id]').count(),9);
  await undo();
  assert.deepEqual(await endpoints('drawing'),['design','dev']);
  await changeStyle(drawing,line('drawing'),'折线','orthogonal');
  await changeStyle(drawing,line('drawing'),'直线','straight');
  // Reconnection resolves client-space hit tests against the transformed SVG.
  const [x,y]=await center(page.locator('.mm-chart'));
  await page.mouse.move(x,y);await page.keyboard.down('Control');
  try {await page.mouse.wheel(0,120)} finally {await page.keyboard.up('Control')}
  await page.locator('.mm-chart[data-transformed]').waitFor();
  await page.mouse.down({button:'middle'});await page.mouse.move(x-35,y-19,{steps:4});await page.mouse.up({button:'middle'});
  await drawing.click();await drag(handle('end'),dot('parts'),'parts');
  assert.deepEqual(await endpoints('drawing'),['design','parts']);
  await undo();await undo();await undo();
  assert.equal(await page.locator('.mm-chart[data-transformed]').count(),0);
  await page.getByRole('button',{name:'阅读模式'}).click();
  await drawing.dblclick();
  assert.equal(await page.locator('.edge-endpoint,.pt-connector,.mm-inline').count(),0);
  await page.getByRole('button',{name:'返回编辑'}).click();

  await choose('homes-scatter');
  await dot('H02').click();await input.press('Enter');
  await page.locator('[data-key="connector-H02"] .pt-connector').dragTo(dot('H03'));
  await settle();
  const first=page.locator('[data-link-id]');
  const scatterId=await first.getAttribute('data-link-id');
  await page.locator('[data-link-label]').first().click();
  await drag(handle('start'),dot('H01'),'H01');
  assert.deepEqual(await endpoints(scatterId),['H01','H03']);
  await undo();await undo();
  assert.equal(await first.count(),0);

  await choose('tasks-gantt');
  const task=page.locator('[data-task="t5"]');
  const dependency=wire('dep12').locator('.plan-wire-hit');
  const old=await dependency.getAttribute('d');
  await editFromMenu(dependency,'dep12',true);
  await wire('dep12').press('Enter');
  await drag(handle('end'),task,'t5');
  assert.notEqual(await dependency.getAttribute('d'),old);
  await undo();
  assert.equal(await dependency.getAttribute('d'),old);
  await drag(control('t2'),task,'t5');
  assert.equal(await page.locator('[data-plan-link]').count(),6);
  await undo();

  await choose('org-hierarchy');
  const parent=wire('parent3').locator('.plan-wire-hit');
  const before=await parent.getAttribute('d');
  await editFromMenu(parent,'parent3',true);
  await wire('parent3').press('Enter');
  await drag(handle('start'),page.locator('[data-plan-row="g2"]'),'g2');
  assert.notEqual(await parent.getAttribute('d'),before);
  await undo();assert.equal(await parent.getAttribute('d'),before);

  await choose('org-network');
  const label=wire('handover').locator('[data-plan-part="label"]');
  await editFromMenu(label,'handover');
  await selected(label,'handover');
  await drag(handle('end'),vertex('g1'),'g1');
  assert.deepEqual(JSON.parse(await wire('handover').getAttribute('data-source')),['g4','g1']);
  await undo();
  await changeStyle(label,wire('handover'),'直线','straight');
  await page.keyboard.down('Shift');
  try {await drag(control('g3'),vertex('g6'),'g6')} finally {await page.keyboard.up('Shift')}
  assert.equal(await page.locator('[data-mark="network"]').count(),8);
  assert.equal(await page.locator('[data-mark="network"] path[stroke-dasharray]').count(),1);
  await undo();

  for(const id of ['trade-sankey','trade-network']){
    await choose(id);
    assert.equal(await page.locator('[data-plan-link],.chart-connector,.edge-endpoint').count(),0);
  }
  await page.locator('select[aria-label="插入"]').selectOption('chart:sankey');
  await settle();
  const band=page.locator('[data-plan-link][data-mark="sankey"]').first();
  const id=await band.getAttribute('data-plan-link');
  const originalTarget=JSON.parse(await band.getAttribute('data-source'))[1];
  await editFromMenu(band.locator('path'),id);
  await band.press('Enter');
  await page.keyboard.press('F2');
  assert.equal(await input.getAttribute('data-field'),'label');
  await input.press('Tab');
  assert.equal(await input.getAttribute('data-field'),'weight');
  await input.press('Escape');
  const sink=page.locator('[data-mark="participant"][data-chart-node]').last();
  const to=await sink.getAttribute('data-chart-node');
  await drag(handle('start'),sink,to);
  assert.deepEqual(JSON.parse(await wire(id).getAttribute('data-source')),[to,originalTarget]);
  await undo();
  // The other end now overlaps the existing A → C flow. The merged band has
  // two source relations and must no longer expose a single draggable edge.
  await band.press('Enter');
  await drag(handle('end'),sink,to);
  assert.equal(await page.locator('[data-mark="sankey"]').count(),1);
  assert.equal(await page.locator('[data-plan-link],.edge-endpoint').count(),0);
  await undo();await undo();
  await choose(initial);
  if(viewport)await page.setViewportSize(viewport);
  assert.equal(await undoButton.isEnabled(),hadUndo);
  console.log('Shared relations: selection, F2 and double click, drag creation and reconnection, cancellation, styles, read-only and derived flows passed.');
}
