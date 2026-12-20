import assert from 'node:assert/strict';

// All input is on the visible chart. No fixture edits, hidden APIs or intermediate saves.
export async function checkPlanning(page) {
  const picker=page.locator('[aria-label="全部视图"]');
  const original=await picker.inputValue(), viewport=page.viewportSize();
  const undo=page.locator('[aria-label="撤销"]').first();
  const hadUndo=await undo.isEnabled();
  const idle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const choose=async id=>{
    await picker.selectOption(id);
    await page.locator('[data-chart="'+id.split('-')[1]+'"]').waitFor();
    await idle();
    assert.equal(await page.locator('.mm-message.is-error, .plan-placeholder').count(),0,id);
  };
  const direct=async(target,field,value,expectValue)=>{
    if(field.includes('data-relation'))await target.dblclick();
    else await target.click();
    const input=page.locator('input'+field);
    await input.waitFor();
    assert.equal(await page.locator('.mm-sheet, .mm-panel, dialog[open]').count(),0);
    if(expectValue!==undefined) assert.equal(await input.inputValue(),expectValue);
    const before=await target.boundingBox(), editor=await input.boundingBox();
    assert.ok(editor.x<=before.x+before.width+4 && editor.x+editor.width>=before.x-4 &&
      editor.y<=before.y+before.height+4 && editor.y+editor.height>=before.y-4, 'editor anchored to '+field);
    await input.fill(value);
    await input.press('Enter');
    await input.waitFor({state:'hidden'});
    await idle();
    assert.equal(await page.locator('.mm-message.is-error').count(),0);
  };
  const edit=(target,row,key,value,expected)=>direct(target,
    '[data-row="'+row+'"][data-field="'+key+'"]',value,expected);
  const part=(kind,row,key)=>page.locator('[data-chart="'+kind+'"] [data-plan-row="'+row+'"] [data-plan-field="'+key+'"]');
  const task=key=>part('gantt','t2',key);
  const checkWire=async(id,initial)=>{
    const wire=page.locator('[data-plan-link="'+id+'"]');
    const point=await wire.locator('.plan-wire-hit').evaluate(path=>{
      const p=path.getPointAtLength(path.getTotalLength()-8).matrixTransform(path.getScreenCTM());
      return {x:p.x,y:p.y};
    });
    await page.mouse.dblclick(point.x,point.y);
    const input=page.locator('input[data-relation="'+id+'"]');
    await input.waitFor();
    assert.equal(await input.inputValue(),initial);
    const bounds=await input.boundingBox();
    assert.ok(point.x>=bounds.x && point.y>=bounds.y &&
      point.x<=bounds.x+bounds.width && point.y<=bounds.y+bounds.height,'caret at wire hit point');
    await input.fill('直接改线'); await input.press('Enter');
    assert.equal(await wire.getAttribute('aria-label'),'直接改线');
    await undo.click();
    assert.equal(await wire.getAttribute('aria-label'),initial);
  };
  const readTasks=()=>page.locator('.plan-rail [data-plan-row]').evaluateAll(buttons=>Object.fromEntries(
    buttons.map(button=>[button.dataset.planRow,Object.fromEntries(
      [...button.querySelectorAll('[data-plan-field]')].map(part=>[part.dataset.planField,part.textContent]))])));
  const editTask=async(handle,delta)=>{
    const bar=page.locator('[data-task="t2"]');
    const grip=bar.locator('[data-handle="'+handle+'"]');
    await grip.scrollIntoViewIfNeeded();
    const width=(await bar.boundingBox()).width;
    const box=await grip.boundingBox();
    const x=box.x+box.width/2, y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+delta*width,y,{steps:8});
    await page.locator('.plan-drag-tag').waitFor();
    await page.mouse.up();
    await page.locator('.plan-drag-tag').waitFor({state:'hidden'});
    assert.equal(await page.locator('.mm-inline').count(),0,'drag must not also open an editor');
  };

  await page.setViewportSize({width:1050,height:720});
  await choose('tasks-gantt');
  assert.equal(await page.locator('[data-task]').count(),5);
  assert.equal(await page.locator('[data-schedule="auto"]').getAttribute('aria-pressed'),'true');
  const before=await readTasks();
  assert.deepEqual([before.t2.duration,before.t4.start,before.t5.start],['5天','12/09','12/12']);
  assert.match(await page.locator('.plan-key').innerText(),/4/);
  await checkWire('dep12','完成后开始');
  await editTask('end',2/5);
  const extended=await readTasks();
  assert.deepEqual([extended.t2.duration,extended.t4.start,extended.t5.start],['7天','12/11','12/14']);
  assert.deepEqual(extended.t3,before.t3);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await readTasks(),before,'one undo restores both successors');
  await editTask('progress',.15);
  assert.equal((await readTasks()).t2.progress,'75%');
  await undo.click();

  await task('label').click();
  const nameInput=page.locator('input[data-row="t2"][data-field="label"]');
  await nameInput.fill('取消修改');
  await nameInput.press('Escape');
  assert.equal(await task('label').innerText(),'样机研发');
  await task('label').click();
  await nameInput.press('Tab');
  await page.locator('input[data-row=t2][data-field=start]').press('Escape');
  assert.deepEqual(await readTasks(),before);
  await edit(task('start'),'t2','start','2026-12-05','2026-12-04');
  assert.equal((await readTasks()).t5.start,'12/13');
  await undo.click();
  await edit(task('duration'),'t2','duration','7','5');
  assert.deepEqual(await readTasks(),extended);
  await undo.click();
  await edit(task('progress'),'t2','progress','80','60');
  assert.equal((await readTasks()).t2.progress,'80%');
  await undo.click();
  await edit(task('resource'),'t2','resource','研发一组','研发组');
  assert.equal((await readTasks()).t2.resource,'研发一组');
  await undo.click();
  assert.deepEqual(await readTasks(),before);

  await page.locator('[data-schedule="check"]').click();
  await editTask('move',1/5);
  await page.locator('.plan-warning').waitFor();
  const manual=await readTasks();
  assert.equal(manual.t2.start,'12/05');
  assert.deepEqual(manual.t4,before.t4);
  await undo.click();
  assert.equal(await page.locator('.plan-warning').count(),0);
  await undo.click();
  assert.equal(await page.locator('[data-schedule="auto"]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await readTasks(),before);

  const compare=page.locator('[aria-label="对照视图"]');
  await compare.selectOption('tasks-kanban');
  await page.locator('[data-chart=kanban]').waitFor();
  await edit(task('label'),'t2','label','联调样机','样机研发');
  assert.equal(await part('kanban','t2','label').innerText(),'联调样机');
  assert.equal(await page.locator('.mm-stage').count(),2);
  await undo.click();
  await edit(part('kanban','t2','label'),'t2','label','看板修改','样机研发');
  assert.equal(await task('label').innerText(),'看板修改');
  await undo.click();
  await undo.click();
  assert.equal(await page.locator('.mm-stage').count(),1);

  await choose('tasks-kanban');
  const card=page.locator('[data-mark=kanban][data-plan-row=t4]');
  const column=()=>card.evaluate(el=>el.closest('[data-status]').dataset.status);
  await card.dragTo(page.locator('[data-status="已完成"]'));
  assert.equal(await column(),'已完成');
  await undo.click();
  await card.press('ArrowRight');
  assert.equal(await column(),'进行中');
  await undo.click();
  assert.equal(await column(),'未开始');

  await choose('org-hierarchy');
  assert.equal(await page.locator('[data-mark=hierarchy]').count(),7);
  assert.equal(await page.locator('.plan-tree .plan-wire-visible').count(),6,'exclude working handoff');
  await checkWire('parent1','直属');
  await edit(part('hierarchy','g1','label'),'g1','label','项目部','工程部');
  assert.equal(await part('hierarchy','g1','label').innerText(),'项目部');
  await undo.click();
  await edit(part('hierarchy','g3','value'),'g3','value','24','14');
  await choose('org-treemap');
  const total=page.locator('[data-plan-row=g1] [data-plan-total]');
  assert.match(await total.innerText(),/41/);
  await undo.click();
  assert.match(await total.innerText(),/31/);
  await total.click();
  assert.equal(await page.locator('.mm-inline, .mm-sheet, .mm-panel').count(),0,'group totals cannot overwrite raw values');
  assert.equal(await page.locator('[data-plan-row=g3]').getAttribute('aria-pressed'),'true');
  await edit(part('treemap','g4','value'),'g4','value','19','17');
  assert.match(await total.innerText(),/33/);
  await undo.click();

  await choose('org-network');
  assert.equal(await page.locator('[data-mark=network]').count(),7);
  const relation=page.locator('[data-flow=handover] [data-plan-part=label]');
  await direct(relation,'[data-relation="handover"]','项目交接','上线交接');
  assert.equal(await relation.textContent(),'项目交接');
  await undo.click();
  await relation.dblclick();
  await page.locator('input[data-relation=handover][data-field=label]').press('Tab');
  const weight=page.locator('input[data-relation=handover][data-field=weight]');
  await weight.fill('4'); await weight.press('Enter');
  const weightText=page.locator('[data-flow=handover] [data-plan-part=weight]');
  assert.match(await weightText.textContent(),/4/);
  await direct(weightText,'[data-relation=handover][data-field=weight]','6','4');
  assert.match(await weightText.textContent(),/6/);
  await undo.click();
  await undo.click();
  assert.equal(await weightText.count(),0);
  await edit(page.locator('[data-participant=g4] .plan-token'),'g4','label','接口组','后端组');
  assert.match(await page.locator('[data-participant=g4]').textContent(),/接口组/);
  await undo.click();
  await choose('trade-network');
  const trade=page.locator('[data-flow="2024-import"]');
  assert.match(await trade.getAttribute('aria-label'),/美国 → 中国/);
  await edit(trade.locator('[data-plan-part=weight]'),'2024-import','amount','320','210');
  await choose('trade-sankey');
  const flow=page.locator('[data-mark=sankey]').last();
  assert.match(await flow.getAttribute('aria-label'),/320/);
  await undo.click();
  await edit(flow,'2024-import','amount','270','210');
  assert.match(await flow.getAttribute('aria-label'),/270/);
  await undo.click();
  assert.match(await flow.getAttribute('aria-label'),/210/);
  assert.equal(await page.locator('.mm-message.is-error').count(),0);
  await picker.selectOption(original);
  if (viewport) await page.setViewportSize(viewport);
  assert.equal(await undo.isEnabled(),hadUndo);
  console.log('Planning: in-place edits on all six diagrams, paired chart updates, aggregate protection, drag, cascades and undo passed');
}
