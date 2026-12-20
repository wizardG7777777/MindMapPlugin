import assert from 'node:assert/strict';

/** Exercise edits in situ on the same labels users see. Every mutation is undone before returning. */
export async function checkStatistics(page) {
  const picker=page.locator('[aria-label="全部视图"]');
  const undo=page.locator('.mm-head [aria-label="撤销"]');
  const initial=await picker.inputValue(), viewport=page.viewportSize(), hadUndo=await undo.isEnabled();
  const chart=page.locator('.mm-statistics').first();
  const editor=page.locator('.mm-inline input');
  const noPanel=async()=>assert.equal(await page.locator('.mm-sheet,.mm-panel,dialog[open],[role="dialog"]').count(),0);
  const settled=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  async function change(id) {
    await picker.selectOption(id);
    await page.locator('[data-view="'+id+'"][aria-current="page"]').waitFor();
    await settled();
  }
  async function reverse() {
    assert.ok(await undo.isEnabled(),'the edit must be undoable');
    await undo.click();await settled();
    await noPanel();
  }
  const mark=(kind,source)=>chart.locator('[data-mark="'+kind+'"]'+(source?'[data-source*="'+source+'"]':'')).first();
  const value=async target=>await target.getAttribute('aria-label');
  async function begin(clickTarget,anchor=clickTarget) {
    await clickTarget.click();await editor.waitFor();
    await noPanel();
    assert.equal(await editor.evaluate(el=>el===document.activeElement),true);
    const box=await anchor.boundingBox(), input=await editor.boundingBox();
    assert.ok(box && input,'input and edited mark must be visible');
    const x=input.x+input.width/2, y=input.y+input.height/2;
    if(await anchor.evaluate(el=>el.matches('text.st-pie-share'))){
      const distance=Math.hypot(Math.max(0,box.x-x,x-box.x-box.width),Math.max(0,box.y-y,y-box.y-box.height));
      assert.ok(distance<=32,'editor must stay next to the selected percentage');
      assert.ok(input.x>=box.x+box.width||input.x+input.width<=box.x||
        input.y>=box.y+box.height||input.y+input.height<=box.y,'editor must leave the percentage visible');
    } else {
      assert.ok(x>=box.x-15&&x<=box.x+box.width+15&&y>=box.y-15&&y<=box.y+box.height+15,
        'editor must cover the selected label or mark');
    }
    return await editor.inputValue();
  }
  async function commit(n) {
    await editor.fill(String(n)); await editor.press('Enter');
    await editor.waitFor({state:'hidden'});await settled();
    assert.equal(await page.locator('.mm-message.is-error').count(),0);
  }
  async function drag(target,dx,dy) {
    await target.scrollIntoViewIfNeeded();
    const box=await target.boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});await page.mouse.up();await settled();
    assert.equal(await editor.count(),0,'a drag must not start a second inline edit');
    assert.equal(await page.locator('.mm-message.is-error').count(),0);
  }
  try {
    await page.setViewportSize({width:900,height:690});
    await change('trade-bar');
    assert.equal(await chart.locator('[data-mark="bar"]').count(),8);
    const bar=mark('bar','2024-export'), amount=bar.locator('[data-st-value]');
    assert.equal(await begin(amount),'530');
    await editor.fill('501'); await editor.press('Escape');
    assert.match(await value(bar),/530/);
    assert.equal(await begin(bar.locator('rect').first(),amount),'530');
    await commit(620);
    await change('trade-line');
    const point=mark('line','2024-export');
    assert.match(await value(point),/620/);
    await reverse();
    assert.match(await value(point),/530/);
    assert.equal(await begin(point.locator('circle').last(),point.locator('text[data-st-value]')),'530');
    await commit(615);assert.match(await value(point),/615/);
    await reverse();
    await change('trade-heatmap');
    const cell=mark('heatmap','2024-import');
    assert.equal(await begin(cell.locator('text')),'210');
    await commit(260);assert.match(await value(cell),/260/);
    await reverse();
    const year=chart.locator('[data-axis="year"]').filter({hasText:'2024'}).locator('text');
    await year.click();
    const choice=page.locator('.mm-inline select');
    assert.equal(await choice.inputValue(),'2024');
    const axisRect=await year.boundingBox(), choiceRect=await choice.boundingBox();
    assert.ok(Math.abs(choiceRect.y+choiceRect.height/2-axisRect.y-axisRect.height/2)<2,'category editor must anchor to the correct axis');
    await choice.press('Escape');
    await change('trade-stacked');
    const stacked=mark('stacked','2024-import');
    assert.equal(await begin(stacked.locator('text')),'210');
    await commit(280);assert.match(await value(stacked),/280/);
    await reverse();
    await change('trade-balance');
    const balance=mark('balance','2024-export');
    assert.equal(await chart.locator('[data-mark="balance"]').count(),4);
    assert.equal(await begin(balance.locator('text')),'320');
    await commit(370);
    await change('trade-bar');
    assert.match(await value(bar),/580/);
    assert.match(await value(mark('bar','2024-import')),/210/);
    await reverse();
    assert.match(await value(bar),/530/);
    await drag(bar.locator('rect').first(),0,-31);
    assert.doesNotMatch(await value(bar),/530/);
    await reverse();
    await change('trade-pie');
    const sector=mark('pie','2024-export');
    assert.equal(await begin(sector.locator('text')),'530');
    await commit(600);
    assert.match(await value(mark('pie','2024-import')),/140/);
    await reverse();
    await drag(mark('boundary').locator('circle'),24,38);
    assert.doesNotMatch(await value(sector),/530/);
    await reverse();

    await change('cards-pie');
    const label=chart.locator('[data-mark="category"]').filter({hasText:'研发组'}).locator('text');
    assert.equal(await begin(label),'研发组');
    await commit('联合开发');
    assert.equal(await chart.locator('[data-key="arc-联合开发"]').count(),1);
    await reverse();
    const number=chart.locator('[data-key="legend-研发组"] [data-st-value] text');
    assert.equal(await begin(number),'80');
    await commit(72);assert.equal(await number.evaluate(t=>t.firstChild.nodeValue),'72');
    assert.ok((await chart.locator('figcaption').innerText()).includes('289'));
    await reverse();
    await change('cards-radar');
    const vertex=chart.locator('[data-mark="radar"][aria-label*="供应组"][aria-label*="人数"]');
    assert.equal(await begin(vertex.locator('circle')),'15');
    await commit(14);assert.match(await value(vertex),/14/);
    await reverse();
    await change('per-head');
    await mark('bar','dev').locator('rect').first().click();
    assert.equal(await editor.count(),0,'computed values cannot be altered');
    await noPanel();

    await change('homes-histogram');
    const column=mark('histogram');
    const rows=JSON.parse(await column.getAttribute('data-source'));
    assert.ok(rows.length>1);
    await begin(column.locator('rect'));
    assert.equal(await editor.getAttribute('data-row'),rows[0]);
    await chart.getByRole('button',{name:'下一项'}).click();
    await page.locator('.mm-inline [data-row="'+rows[1]+'"]').waitFor();
    const sample=await editor.getAttribute('data-row');
    await editor.fill('33000');await editor.press('Tab');await settled();
    assert.ok(!JSON.parse(await column.getAttribute('data-source')).includes(sample));
    await editor.press('Shift+Tab');
    assert.equal(await editor.getAttribute('data-row'),sample);
    assert.equal(await editor.inputValue(),'33000');
    await editor.press('Escape');
    await reverse();
    const bins=chart.locator('figcaption input');
    const before=await bins.inputValue();
    await drag(mark('bin-width').locator('circle'),55,0);
    assert.notEqual(await bins.inputValue(),before);
    await reverse();assert.equal(await bins.inputValue(),before);
    await change('homes-box');
    const box=mark('box');
    await begin(box.locator('rect').first());
    assert.equal(await editor.getAttribute('data-field'),'price');
    await editor.press('Escape');
    assert.equal(await undo.isEnabled(),hadUndo);

    for(const width of [370,900]) {
      await page.setViewportSize({width,height:690});
      for(const id of ['cards-pie','cards-radar','homes-histogram','homes-box',
        'trade-bar','trade-line','trade-stacked','trade-balance','trade-pie','trade-heatmap']) {
        await change(id);
        const problems=await chart.locator('svg.st-plot').evaluate(svg=>{
          const rect=svg.getBoundingClientRect(), labels=Array.from(svg.querySelectorAll('text'));
          return labels.filter(item=>{
            const r=item.getBoundingClientRect();
            return r.left<rect.left-1||r.right>rect.right+1||r.top<rect.top-1||r.bottom>rect.bottom+1;
          }).map(el=>el.textContent);
        });
        assert.deepEqual(problems,[],id+' at '+width+'px has clipped labels');
      }
    }
    console.log('Statistics: direct editing on SVG marks, shared values, inverse edits, aggregate samples, drags and undo passed.');
  } finally {
    if (viewport) await page.setViewportSize(viewport);
    await change(initial);
  }
}
