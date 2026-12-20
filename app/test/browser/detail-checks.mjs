import assert from 'node:assert/strict';

// Find a painted point inside an actual chart object. A bounding-box center can
// fall on a different sector, a relationship crossing or an empty radar cell.
async function paintedMark(page){
  const all=page.locator('.mm-chart [data-source]');
  const hit=await all.evaluateAll(marks=>{
    const hits=[];
    marks.forEach((mark,index)=>{
      // A shared coordinate first reveals the individual names. Their context
      // menus are exercised separately in point-group-checks.mjs.
      if(mark.closest('[data-ambiguous]')||mark.matches('[data-series],[data-plan-link],[data-mark="link"],[data-mark="boundary"],[data-mark="bin-width"],'+
        '[data-mark="connector"],[data-mark="area"],[data-mark="category"],[data-mark="legend"]'))return;
      const rect=mark.getBoundingClientRect();
      for(const [rx,ry] of [[.5,.5],[.25,.25],[.75,.75],[.5,.25],[.25,.5]]){
        const x=rect.left+rect.width*rx,y=rect.top+rect.height*ry;
        if(document.elementFromPoint(x,y)?.closest('[data-source]')!==mark)continue;
        hits.push({index,x,y,dist:Math.hypot(x-innerWidth/2,y-innerHeight/2)});
        break;
      }
    });
    return hits.sort((a,b)=>a.dist-b.dist)[0];
  });
  assert.ok(hit,'no painted chart object');
  const mark=all.nth(hit.index);
  const ids=JSON.parse(await mark.getAttribute('data-source'));
  const right=async()=>{
    await page.mouse.click(hit.x,hit.y,{button:'right'});
    await page.locator('.mm-context-menu').waitFor();
  };
  const paint=()=>mark.evaluate(el=>[el,...el.querySelectorAll('*')].map(item=>
    [item.getAttribute('fill'),item.getAttribute('stroke'),item.getAttribute('style')].join('|')).join(';'));
  return {mark,ids,right,paint};
}

async function checkEveryChart(page,go,wait,panel){
  await page.setViewportSize({width:1280,height:820});
  const views=await page.locator('select[aria-label="全部视图"] option').evaluateAll(list=>list.map(el=>el.value));
  const kinds=new Set();
  const tint=page.locator('[data-branch="color"]');
  let readOnly=0,edited=0;
  for(const id of views){
    await go(id);
    const chart=page.locator('.mm-chart [data-chart]').first();
    if(!await chart.count())continue;
    kinds.add(await chart.getAttribute('data-chart'));
    const {ids,right,paint}=await paintedMark(page);
    await right();
    const locked=id==='cards-bar'||id==='per-head';
    assert.equal(await tint.count(),locked?0:1,id);
    const open=page.getByRole('menuitem',{name:/展开详情|查看来源/});
    assert.equal(await open.count(),1,id);
    if(ids.length>1){
      assert.match(await open.innerText(),/查看来源/,id);
      assert.equal(await page.getByRole('menuitem',{name:/删除/}).count(),0,id);
    }
    await open.click();await panel.waitFor();
    assert.ok(ids.includes(await panel.getAttribute('data-detail-row')),id);
    assert.equal(Number(await panel.getAttribute('data-detail-count')),new Set(ids).size,id);
    if(locked){
      assert.equal(await panel.locator('[data-detail-field][role="button"]').count(),0,id);
      readOnly++;
    }
    await panel.getByRole('button',{name:'收起详情'}).click();
    if(locked)continue;
    const before=await paint();
    await right();await tint.click();
    await page.getByRole('menuitemradio',{name:'绿色',exact:true}).click();await wait();
    const after=await paint();
    assert.notEqual(after,before,id+' did not repaint the selected mark');
    assert.match(after,/#377954|55, 121, 84/i,id);
    await page.keyboard.press('Control+z');await wait();
    assert.equal(await paint(),before,id+' did not restore original colors');
    edited++;
  }
  assert.equal(kinds.size,17);
  assert.equal(readOnly,2);
  assert.equal(edited,21);
  console.log('All 17 other chart kinds opened the correct detail. 21 editable views recolored and restored, 2 stayed read-only.');
}

/** Use an isolated studio page. The floating reader, its edits and its visual
 * overrides all operate on the same chart objects as the drawing. */
export async function checkDetails(page) {
  const wait=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const view=page.locator('select[aria-label="全部视图"]');
  const go=async id=>{await view.selectOption(id);await wait()};
  const panel=page.locator('.mm-chart-details');
  const field=id=>panel.locator('[data-detail-field="'+id+'"]');
  const item=name=>page.getByRole('menuitem',{name,exact:true});
  const editor=page.locator('.mm-inline input');
  const orange='#d47536';
  const undo=async()=>{await page.keyboard.press('Control+z');await wait()};
  const open=async(el,group=false)=>{
    await el.click({button:'right'});
    if(group){
      assert.equal(await page.getByRole('menuitem',{name:/删除/}).count(),0);
      await page.getByRole('menuitem',{name:/查看来源/}).click();
    }else await item('展开详情').click();
    await panel.waitFor();await wait();
    assert.equal(await panel.locator('table,form,.mm-panel,.mm-sheet').count(),0);
    const chart=await panel.locator('xpath=ancestor::*[contains(@class,"mm-chart")][1]').boundingBox();
    const b=await panel.boundingBox();
    assert.ok(b.x>=chart.x&&b.y>=chart.y&&b.x+b.width<=chart.x+chart.width+1&&b.y+b.height<=chart.y+chart.height+1);
  };
  const close=async()=>{
    await panel.getByRole('button',{name:'收起详情'}).click();
    await panel.waitFor({state:'detached'});
  };
  const tint=async(el,name)=>{
    await el.click({button:'right'});
    await page.locator('[data-branch="color"]').click();
    await page.getByRole('menuitemradio',{name,exact:true}).click();
    await wait();
  };
  const size=page.viewportSize();
  const initial=await view.inputValue();
  await checkEveryChart(page,go,wait,panel);
  await page.setViewportSize({width:906,height:901});
  await go('cards-bubble');
  const dev=page.locator('[data-key="dev"] .st-dot');
  await open(dev);
  assert.equal(await field('title').innerText(),'研发组');
  assert.equal(await field('members').innerText(),'12');
  assert.equal(await field('perPerson').getAttribute('role'),null);
  assert.equal(await panel.getAttribute('data-detail-row'),'dev');
  const start=await panel.boundingBox(),dot=await dev.boundingBox();
  await page.mouse.move(start.x+50,start.y+22);
  await page.mouse.down();
  await page.locator('.mm-chart-details[data-node-dragging]').waitFor();
  await page.mouse.move(start.x+90,start.y+42,{steps:5});
  await page.mouse.up();await wait();
  assert.ok((await panel.boundingBox()).x>start.x+30);
  assert.deepEqual(await dev.boundingBox(),dot);
  assert.equal(await editor.count(),0);
  await field('members').click();await editor.fill('13');await editor.press('Enter');
  assert.equal(await field('members').innerText(),'13');
  assert.match(await page.locator('[data-key="dev"]').getAttribute('aria-label'),/人数 13/);
  await close();await undo();
  await open(dev);
  await field('notes').click();
  const notes=page.locator('.mm-inline textarea');
  await notes.fill('**下一步**');await notes.press('Shift+Enter');await notes.press('Shift+Enter');
  await notes.press('Control+End');await page.keyboard.insertText('核对尺寸');await notes.press('Enter');
  assert.equal(await field('notes').locator('strong').innerText(),'下一步');
  await close();await go('free');
  const card=page.locator('article.node[data-node-id="dev"]');
  await card.getByRole('button',{name:'展开节点'}).click();
  assert.equal(await card.locator('.field.notes textarea').inputValue(),'**下一步**\n\n核对尺寸');
  await go('cards-pie');await undo();
  const slice=page.locator('[data-key="arc-研发组"] .st-reverse');
  const path=page.locator('[data-key="arc-研发组"] path');
  const legend=page.locator('[data-key="legend-研发组"] rect').last();
  const old=await path.getAttribute('fill');
  await tint(slice,'橙色');
  assert.equal(await path.getAttribute('fill'),orange);
  assert.equal(await legend.getAttribute('fill'),orange);
  await tint(slice,'恢复默认颜色');assert.equal(await path.getAttribute('fill'),old);
  await undo();assert.equal(await path.getAttribute('fill'),orange);
  await undo();assert.equal(await path.getAttribute('fill'),old);
  await open(slice);await field('budget').click();
  await editor.fill('33');await editor.press('Tab');await wait();
  await page.keyboard.press('Shift+Tab');await wait();
  assert.equal(await editor.inputValue(),'33');
  await editor.press('Enter');
  assert.equal(await field('budget').innerText(),'33');
  assert.match(await page.locator('[data-chart="pie"] figcaption').innerText(),/总计 289/);
  await close();await undo();
  await page.setViewportSize({width:390,height:680});
  await go('homes-histogram');
  const bin=page.locator('[data-mark="histogram"]').first();
  const ids=JSON.parse(await bin.getAttribute('data-source'));
  assert.ok(ids.length>1);
  await open(bin.locator('rect'),true);
  assert.equal(await panel.getAttribute('data-detail-row'),ids[0]);
  await panel.getByRole('button',{name:'下一条来源'}).click();
  assert.equal(await panel.getAttribute('data-detail-row'),ids[1]);
  await field('price').click();await editor.fill('33000');await editor.press('Enter');await wait();
  assert.equal(await field('price').innerText(),'33000');
  assert.ok(!JSON.parse(await bin.getAttribute('data-source')).includes(ids[1]));
  await close();await undo();
  await go('per-head');
  await open(page.locator('[data-mark="bar"][data-source*="dev"] rect').first());
  assert.equal(await panel.locator('[data-detail-field][role="button"]').count(),0);
  await close();
  await go('trade-line');
  const series=page.locator('[data-series="出口"]');
  await open(series,true);
  assert.equal(await panel.getAttribute('data-detail-count'),'4');
  await close();
  await tint(series,'绿色');
  assert.equal(await page.locator('[data-mark="line"] circle[fill="#377954"]').count(),4);
  // The series now has three independently annotated segments between four points.
  const greenSegments=page.locator('[data-line-edge="segment"] .edge-visible[stroke="#377954"]');
  assert.equal(await greenSegments.count(),3);
  assert.match(await series.locator('i').getAttribute('style'),/55, 121, 84/);
  await undo();
  assert.equal(await page.locator('[data-mark="line"] circle[fill="#377954"]').count(),0);
  assert.equal(await greenSegments.count(),0);
  await series.click({button:'right'});
  await item('仅在此图隐藏').click();
  assert.equal(await page.locator('[data-mark="line"]').count(),4);
  await undo();
  assert.equal(await page.locator('[data-mark="line"]').count(),8);
  await go(initial);
  if(size)await page.setViewportSize(size);
  console.log('Chart details, shared Markdown, reader dragging, aggregate browsing, constrained pie edits and color removal passed.');
}
