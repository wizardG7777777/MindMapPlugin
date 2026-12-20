import assert from 'node:assert/strict';

/** Use a disposable document. Test the first Delete while the editor still owns
 * the caret as well as the menu target, which may differ from the selection. */
export async function checkDelete(page,save) {
  const go=id=>page.locator('[aria-label="全部视图"]').selectOption(id);
  const press=key=>page.keyboard.press(key);
  const undo=()=>press('Control+z');
  const item=name=>page.getByRole('menuitem',{name,exact:true});
  const input=page.locator('.mm-inline input');
  const node=page.locator('article.node[data-node-id="process"]');
  const dot=page.locator('[data-key="process"] .st-dot');
  const edge=page.locator('[data-link-label="drawing"]');
  const arc=page.locator('[data-key="arc-工艺设计"] .st-reverse');
  const menu=page.locator('.mm-context-menu');
  const right=async el=>{await el.click({button:'right'});await menu.waitFor()};
  const counts=async (dots,lines,slices)=>{
    assert.deepEqual(await page.evaluate(()=>['.st-dot','[data-link-id]','[data-mark="pie"]']
      .map(s=>document.querySelectorAll(s).length)),[dots,lines,slices]);
  };
  const restored=async()=>{await undo();await counts(6,9,6)};
  await page.setViewportSize({width:906,height:901});
  await go('free');
  await node.click();await node.locator('textarea').first().press('Delete');
  assert.equal(await node.count(),0);
  assert.equal(await page.locator('g.edge').count(),7);
  await undo();
  await right(page.locator('[data-edge-id="drawing"] .edge-label-text'));
  await item('删除连线').click();
  assert.equal(await page.locator('article.node').count(),6);
  assert.equal(await page.locator('g.edge').count(),8);
  await undo();
  await go('cards-bubble');
  await page.locator('.mm-compare').selectOption('cards-pie');
  await counts(6,9,6);
  for(const el of [dot,arc,page.locator('[data-key="legend-工艺设计"] [data-st-value] text')]){
    await el.click();await input.waitFor();
    await input.press('Delete');
    await counts(5,7,5);
    assert.equal(await input.count(),0);
    await restored();
  }
  await edge.click();assert.equal(await input.count(),0);
  await press('Delete');await counts(6,8,6);
  assert.equal(await edge.count(),0);await restored();
  await right(edge);await item('删除连线').click();await counts(6,8,6);await restored();
  await arc.click();await input.press('Backspace');
  assert.equal(await input.inputValue(),'');await counts(6,9,6);
  await right(input);await press('Escape');
  assert.equal(await input.inputValue(),'');
  await input.press('Escape');
  await right(arc);await item('仅在此图隐藏').click();
  await counts(6,9,5);await restored();
  await dot.click();await input.fill('未提交草稿');
  await right(page.locator('[data-key="arc-研发组"] .st-reverse'));
  await press('Delete');await counts(6,9,6);
  await item('删除扇区').click();await counts(5,4,5);
  assert.equal(await input.inputValue(),'未提交草稿');
  assert.equal(await dot.count(),1);
  await input.press('Escape');await restored();
  await page.getByRole('button',{name:'阅读模式'}).click();
  await arc.click();await press('Delete');await counts(6,9,6);
  await arc.click({button:'right'});assert.equal(await menu.count(),0);
  await page.getByRole('button',{name:'返回编辑'}).click();
  await go('homes-histogram');
  const bin=page.locator('[data-mark="histogram"]').first();
  const sources=await bin.getAttribute('data-source');
  assert.ok(JSON.parse(sources).length>1);
  await bin.locator('rect').first().click();
  await input.press('Delete');await input.press('Escape');await press('Delete');
  assert.equal(await bin.getAttribute('data-source'),sources);
  await go('cards-bubble');
  await right(arc);await item('删除扇区').click();await counts(5,7,5);
  await go('free');assert.equal(await node.count(),0);
  const saved=await save(page,true);
  assert.equal(saved.datasets.find(d=>d.id==='cards').rows.length,5);
  assert.equal(saved.relations.filter(r=>r.dataset==='cards').length,7);
  assert.equal(saved.relations.some(r=>r.source==='process'||r.target==='process'),false);
  assert.equal(saved.views.find(v=>v.id==='free').layout.cards.process,undefined);
  console.log('Delete, Backspace, context targets, drafts, read-only views, aggregates, undo and cross-view persistence passed.');
}
