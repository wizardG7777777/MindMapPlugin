import assert from 'node:assert/strict';

// Fit depends on font metrics, viewport and visible nodes. Hit actual blank
// canvas so a small shift cannot silently turn this into a node-menu test.
export async function openBlankMenu(page) {
  const canvas=page.locator('.canvas');
  const position=await canvas.evaluate(el=>{
    const {left,top,width,height}=el.getBoundingClientRect();
    for(let y=120;y<height;y+=24)for(let x=140;x<width;x+=24)
      if(document.elementFromPoint(left+x,top+y)===el)return {x,y};
  });
  assert.ok(position,'expected a free spot on the graph canvas');
  await canvas.click({button:'right',position});
}

/** A shared menu targets the object under the pointer, even in a comparison pane. */
export async function checkCommands(page,save){
  const l=s=>page.locator(s),key=k=>page.keyboard.press(k);
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const select=(label,value)=>l('select[aria-label="'+label+'"]').selectOption(value);
  const go=async id=>{await select('全部视图',id);await settle()};
  const undo=async()=>{await key('Control+z');await settle()};
  const input=l('.mm-inline :is(input,textarea,select)');
  const menu=l('.mm-context-menu:not(.mm-context-submenu)');
  const action=name=>page.getByRole('menuitem',{name,exact:true});
  const radio=name=>page.getByRole('menuitemradio',{name,exact:true});
  const right=async el=>{await el.click({button:'right'});await menu.waitFor()};
  const bubble=id=>l('[data-key="'+id+'"] .st-dot');
  const sector=l('[data-key="arc-工艺设计"] .st-reverse');
  const node=id=>l('article.node[data-node-id="'+id+'"]');
  const joint=l('[data-link-label="joint"]');
  await page.setViewportSize({width:1090,height:845});

  // Exercise blank-space creation in each dataset, including never-editable
  // calculated views, without relying on the toolbar's current selection.
  const views=await l('[aria-label="全部视图"] option').evaluateAll(els=>els.map(e=>e.value));
  const active=await l('[aria-label="全部视图"]').inputValue();
  const seen=new Set();
  for(const id of views){
    if(id==='free')continue;
    await go(id);
    const chart=l('.mm-chart').first();
    await chart.click({position:{x:1,y:1},button:'right'});
    await menu.waitFor();
    const add=menu.locator('button').filter({hasText:'新建'});
    if(['cards-bar','per-head'].includes(id)){
      assert.equal(await add.count(),0);await key('Escape');continue;
    }
    seen.add(await chart.locator('[data-chart]').first().getAttribute('data-chart'));
    await add.click();await settle();
    assert.equal(await l('.mm-message.is-error,.st-empty,.plan-empty').count(),0,id);
    assert.ok(await input.count()||await l('.mm-chart-details').count(),id+' did not focus the created item');
    await key('Escape');
    await undo();
    assert.equal(await l('.mm-chart-details,.mm-inline').count(),0,id);
  }
  assert.equal(seen.size,17);
  await go(active);
  await select('对照视图','cards-pie');await settle();
  const pieCount=()=>l('[data-mark=pie]').count();
  const links=()=>l('[data-link-id]').count();
  await bubble('dev').click();
  await right(sector);await action('复制扇区').click();await settle();
  assert.equal(await pieCount(),7);
  assert.equal(await l('[data-key="arc-工艺设计 副本"]').count(),1);
  assert.equal(await links(),9);
  await undo();assert.equal(await pieCount(),6);
  await sector.click();await input.press('Control+d');await settle();
  assert.equal(await pieCount(),7);await undo();
  await bubble('process').click();await input.press('Control+d');await settle();
  assert.equal(await l('.st-dot').count(),7);
  assert.equal(await links(),11);
  await undo();assert.equal(await links(),9);
  await right(sector);await action('数值调整方式').click();await radio('直接调整').click();
  await sector.click();await input.fill('75');await input.press('Enter');
  assert.match(await l('[data-chart=pie] figcaption').innerText(),/304/);
  await undo();await undo();

  await right(bubble('process'));await action('添加关系').click();
  assert.equal(await action('添加有向连线').locator('svg path').count(),1);
  assert.equal(await action('添加无向连线').locator('svg line[stroke-dasharray]').count(),1);
  await action('添加无向连线').click();
  assert.match(await l('.mm-insight').innerText(),/添加无向连线/);
  await bubble('parts').click();await settle();assert.equal(await links(),10);
  assert.equal(await l('[data-link-id][data-selected]').getAttribute('data-direction'),'undirected');
  assert.deepEqual(await l('[aria-label="格式"] option[value^="flip:"]').allTextContents(),
    ['改为有向连线','改为无向连线','反向']);
  await undo();
  await bubble('process').click();await input.press('Enter');
  assert.deepEqual(await l('[aria-label="插入"] option[value^="link:"]').allTextContents(),['添加有向连线','添加无向连线']);
  await select('插入','link:directed');
  assert.match(await l('.mm-insight').innerText(),/添加有向连线/);
  await bubble('parts').click();await settle();
  assert.equal(await l('[data-link-id][data-selected]').getAttribute('data-direction'),'directed');
  await undo();
  await right(joint);
  assert.equal(await radio('改为无向连线').getAttribute('aria-checked'),'true');
  assert.equal(await radio('测试组 → 研发组').count(),1);
  assert.match(await radio('改为有向连线').innerText(),/研发组 → 测试组/);
  await radio('改为有向连线').click();
  assert.equal(await l('[data-link-id=joint]').getAttribute('data-direction'),'directed');
  await undo();
  await right(joint);await action('改接终点').click();await bubble('parts').click();await settle();
  assert.deepEqual(JSON.parse(await l('[data-key="link-joint"]').getAttribute('data-source')),['dev','parts']);
  await undo();

  // Invalid edits must not leave a cycle or a second parent in another view.
  await go('org-hierarchy');
  await right(l('[data-plan-row=g1]'));await action('添加关系').click();await action('连接直属下级').click();
  await l('[data-plan-row=g0]').click();await l('.mm-message.is-error').waitFor();
  assert.equal(await l('[data-plan-link]').count(),6);
  await key('Escape');
  await go('tasks-gantt');
  await right(l('[data-plan-row=t1]'));await action('新建后续任务').click();await settle();
  assert.equal(await l('[data-task]').count(),6);
  assert.equal(await l('[data-plan-link]').count(),6);
  await key('Escape');await undo();
  await go('free');
  await right(node('process'));await action('添加关系').click();await action('添加无向连线').click();
  await node('parts').click();await settle();
  assert.equal(await l('g.edge').count(),10);
  assert.equal(await l('g.edge.selected[data-direction="undirected"]').count(),1);
  await undo();assert.equal(await l('g.edge').count(),9);
  await node('qa').click();await key('Control+d');await settle();
  assert.equal(await l('article.node').count(),7);await undo();
  assert.equal(await l('article.node').count(),6);
  await right(node('dev'));await action('修改颜色').click();await radio('橙色').click();
  assert.equal(await node('dev').getAttribute('data-custom-color'),'#d47536');
  await right(node('process'));await action('仅在此图隐藏').click();
  assert.equal(await l('article.node').count(),5);
  await go('cards-bubble');assert.equal(await links(),9);
  await right(joint);await action('修改连线线型').click();await radio('折线').click();
  await right(bubble('dev'));await action('修改颜色').click();await radio('紫色').click();
  await go('free');const saved=await save(page,true);
  const graph=saved.views.find(v=>v.kind==='nodeGraph'),points=saved.views.find(v=>v.id==='cards-bubble');
  assert.deepEqual(graph.exclude,['process']);
  assert.equal(graph.colors.dev,'#d47536');assert.equal(points.colors.dev,'#8a5aa0');
  assert.equal(points.lineKinds.joint,'orthogonal');
  assert.equal(saved.datasets[0].rows.length,6);
  assert.equal(saved.relations.filter(r=>r.dataset==='cards').length,9);
  console.log('All 17 kinds verified creation, paired menus, shortcut copies, editing policies, links, cycle protection and style persistence.');
}
export async function checkCommandsReload(page){
  const l=s=>page.locator(s);
  await l('article.node').first().waitFor();
  assert.equal(await l('article.node').count(),5);
  assert.equal(await l('[data-node-id=dev]').first().getAttribute('data-custom-color'),'#d47536');
  await openBlankMenu(page);
  await page.getByRole('menuitem',{name:'显示隐藏对象'}).click();
  assert.equal(await l('article.node').count(),6);
  assert.equal(await l('g.edge').count(),9);
  await l('[aria-label="全部视图"]').selectOption('cards-bubble');
  assert.equal(await l('[data-key="dev"] .st-dot').getAttribute('fill'),'#8a5aa0');
  assert.equal(await l('[data-link-id="joint"]').getAttribute('data-edge-kind'),'orthogonal');
  console.log('Reopened the bound document with independent colors, line styles and intact hidden nodes/links.');
}
