import assert from 'node:assert/strict';

// Measure the actual SVG text separately from the legend and accessible names.
function measurePie(svg) {
  const frame=svg.getBoundingClientRect();
  const labels=[...svg.querySelectorAll('[data-mark="pie"] text')];
  const obstacles=[...svg.querySelectorAll('.st-handle'),...document.querySelectorAll('.mm-inline')];
  const shares={},legend={},issues=[];
  const source=el=>JSON.parse(el.closest('[data-source]').dataset.source)[0];
  for(const text of svg.querySelectorAll('[data-mark="legend"] .st-percent'))legend[source(text)]=text.textContent;
  labels.forEach((label,i)=>{
    const id=source(label), box=label.getBoundingClientRect();
    shares[id]=label.textContent;
    if(!label.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||!box.width||!box.height||
      box.left<frame.left-1||box.right>frame.right+1||box.top<frame.top-1||box.bottom>frame.bottom+1)
      issues.push(id+' hidden or clipped');
    for(const other of [...labels.slice(i+1),...obstacles]){
      const b=other.getBoundingClientRect();
      if(box.left<b.right&&box.right>b.left&&box.top<b.bottom&&box.bottom>b.top)
        issues.push(id+' intersects '+(other.getAttribute('class')||other.tagName));
    }
  });
  return {shares,legend,issues,count:labels.length};
}

export async function checkPieLabels(page) {
  const pie=page.locator('[data-figure="cards-pie"]'), editor=page.locator('.mm-inline input');
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const verify=async stage=>{
    await settle();
    const {shares,legend,issues,count}=await pie.locator('svg.st-plot').evaluate(measurePie);
    assert.equal(count,6,stage+' must show all six percentages on the chart');
    assert.deepEqual(shares,legend,stage+' percentages must track the plotted values');
    assert.deepEqual(issues,[],stage);
    return shares;
  };
  const edit=async id=>{
    await pie.locator('[data-mark="pie"][data-source*="'+id+'"] text.st-pie-share').click();
    await editor.waitFor();
    await verify('editing '+id);
  };
  const undo=()=>page.getByRole('button',{name:'撤销',exact:true}).click();

  // Match the reported comparison chart, including the last 24 / 274 sector.
  await page.setViewportSize({width:906,height:901});
  await page.locator('[data-point="process"][data-point-part="size"]').click();
  await editor.fill('45');await editor.press('Enter');
  await page.locator('.mm-compare').selectOption('cards-pie');
  const initial=await verify('paired pie');
  assert.deepEqual(initial,{design:'18.2%',process:'16.4%',dev:'29.2%',qa:'10.9%',parts:'16.4%',field:'8.8%'});

  const handle=pie.locator('[data-mark="boundary"] .st-handle').last();
  await handle.scrollIntoViewIfNeeded();
  const box=await handle.boundingBox(), x=box.x+box.width/2, y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+15,y-6,{steps:5});
  const preview=await verify('boundary drag');
  assert.ok(parseFloat(preview.field)<8.8);
  await page.mouse.up();
  assert.deepEqual(await verify('released'),preview);
  await undo();assert.deepEqual(await verify('undo drag'),initial);

  await edit('field');
  assert.equal(await editor.inputValue(),'24');
  await editor.fill('1');await editor.press('Enter');
  assert.equal((await verify('tiny sector')).field,'0.4%');
  await edit('parts');
  await editor.fill('1');await editor.press('Enter');
  const adjacent=await verify('adjacent tiny sectors');
  assert.equal(adjacent.parts,'0.4%');
  await page.setViewportSize({width:390,height:825});
  assert.deepEqual(await verify('narrow pie'),adjacent);
  await edit('field');
  await editor.fill('0');await editor.press('Enter');
  assert.equal((await verify('zero share')).field,'0%');
  await undo();assert.deepEqual(await verify('undo zero'),adjacent);
  await undo();await undo();
  assert.deepEqual(await verify('restored'),initial);
  console.log('Pie percentages visible during drag, inline editing, small and zero shares, narrow layout and undo.');
}
