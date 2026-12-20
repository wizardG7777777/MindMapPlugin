import assert from 'node:assert/strict';

/** Disposable studio session, no writes. Marquee bounds use real element positions. */
export async function checkSelection(page) {
  const loc=s=>page.locator(s);
  const key=k=>page.keyboard.press(k);
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const go=async id=>{await loc('[aria-label="全部视图"]').selectOption(id);await settle()};
  const plot=id=>loc('[data-figure="'+id+'"] .st-plot');
  const dot=id=>loc('[data-key="'+id+'"] .st-dot');
  const selected=async kind=>loc('[data-mark="'+kind+'"][aria-pressed=true]')
    .evaluateAll(els=>els.flatMap(el=>JSON.parse(el.dataset.source)).sort());
  const expect=async (...ids)=>{
    await settle();
    assert.deepEqual(await selected('bubble'),ids.sort());
    assert.equal(await loc('.mm-inline').count(),0);
    assert.equal(await loc('[data-mark="link"][aria-pressed=true]').count(),0);
  };
  const sweep=async (start,end,abort)=>{
    await page.mouse.move(...start);await page.mouse.down();await page.mouse.move(...end,{steps:6});
    assert.equal(await loc('.node-marquee').count(),1);
    if(abort)await key(abort);
    await page.mouse.up();await settle();
    assert.equal(await loc('.node-marquee').count(),0);
  };
  const control={modifiers:['Control']};
  await page.setViewportSize({width:1024,height:868});
  await go('free');
  const cards=loc('article.node');
  await cards.first().click(control);
  await cards.last().click({modifiers:['Meta']});
  assert.equal(await loc('article.node[data-selected]').count(),2);
  await key('Control+z');
  assert.equal(await loc('article.node[data-selected]').count(),1);
  await key('Control+z');
  assert.equal(await loc('article.node[data-selected]').count(),0);

  await go('cards-bubble');
  await dot('qa').click(control);
  await dot('dev').click({modifiers:['Meta']});
  await expect('qa','dev');
  await dot('qa').click({modifiers:['Shift']});
  await expect('dev');
  await key('Control+z');await expect('qa','dev');
  const b=await plot('cards-bubble').boundingBox();
  const start=[b.x+3,b.y+3],end=[b.x+b.width-4,b.y+b.height-4];
  await sweep(start,end,'Escape');await expect('qa','dev');
  await sweep(start,end,'Control+z');await expect('qa','dev');
  await sweep(start,end);await expect('design','dev','field','parts','process','qa');
  await key('Control+z');await expect('qa','dev');
  const centers=()=>loc('.st-dot').evaluateAll(dots=>Object.fromEntries(dots.map(d=>[
    d.closest('[data-key]').dataset.key,[Number(d.getAttribute('cx')),Number(d.getAttribute('cy')),Number(d.getAttribute('r'))]
  ])));
  const before=await centers();
  for(const cancel of ['Escape','Control+z',null]){
    const bounds=await dot('qa').boundingBox();
    const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+73,y,{steps:5});await settle();
    const preview=await centers();
    const dx=preview.qa[0]-before.qa[0];
    assert.ok(dx>1&&Math.abs(preview.dev[0]-before.dev[0]-dx)<.001);
    assert.deepEqual(preview.parts,before.parts);
    if(cancel)await key(cancel);
    await page.mouse.up();await expect('qa','dev');
    if(!cancel){
      assert.deepEqual(await centers(),preview);
      await key('Control+z');await expect('qa','dev');
    }
    assert.deepEqual(await centers(),before);
  }
  await key('Delete');await settle();
  assert.equal(await loc('.st-dot').count(),4);
  await key('Control+z');await expect('qa','dev');
  await key('Control+d');await settle();
  assert.equal(await loc('.st-dot').count(),8);
  await key('Control+z');await expect('qa','dev');
  await page.mouse.click(...start);await expect();
  await dot('qa').click();await loc('.mm-inline input').fill('选框测试');
  await page.mouse.click(...start);await expect();
  assert.equal(await loc('[data-point="qa"][data-point-part=name] text').textContent(),'选框测试');
  await key('Control+z');await settle();

  await loc('.mm-compare').selectOption('cards-pie');await settle();
  await dot('process').click(control);await expect('process');
  assert.deepEqual(await selected('pie'),['process']);
  const paired=await plot('cards-bubble').boundingBox();
  const peer=await plot('cards-pie').boundingBox();
  await sweep([paired.x+3,paired.y+3],[peer.x+peer.width-3,peer.y+peer.height-3]);
  await expect('design','dev','field','parts','process','qa');
  await loc('.mm-compare').selectOption('');
  await go('cards-pie');
  // The right-hand corner of the first slice's bounding rectangle is blank.
  const first=await loc('[data-key="arc-产品设计"] > path').boundingBox();
  await sweep([first.x+first.width-3,first.y+2],[first.x+first.width-15,first.y+15]);
  assert.deepEqual(await selected('pie'),[]);
  await sweep([first.x+first.width-3,first.y+2],[first.x+first.width*.5,first.y+first.height*.4]);
  assert.deepEqual(await selected('pie'),['design']);

  await go('homes-histogram');
  const bin=loc('[data-mark="histogram"]').first();
  assert.ok(JSON.parse(await bin.getAttribute('data-source')).length>1);
  await bin.locator(':scope > rect').click(control);
  assert.equal(await loc('.mm-inline,.mm-workspace[data-batch]').count(),0);
  await go('tasks-gantt');
  await loc('[data-plan-row="t1"]').click(control);
  await loc('[data-plan-row="t2"]').click(control);
  assert.equal(await loc('[data-task][data-active=true]').count(),2);
  await go('org-network');
  await loc('[data-participant="g0"] circle').click(control);
  await loc('[data-participant="g1"] circle').click(control);
  assert.deepEqual(await selected('participant'),['g0','g1']);

  await page.setViewportSize({width:390,height:800});
  await go('homes-scatter');
  const compact=await plot('homes-scatter').boundingBox();
  await sweep([compact.x+3,compact.y+3],[compact.x+compact.width-3,compact.y+compact.height-3]);
  const visible=await selected('scatter');
  assert.ok(visible.includes('H04')&&!visible.includes('H12'));
  assert.equal(await loc('.mm-inline,.mm-message.is-error').count(),0);
  console.log('Shared selection verified Ctrl/Meta/Shift, exact SVG marquee, cancellation, paired views, selection undo and safe batch operations.');
}

/** Run in a fresh studio to keep all navigation checkpoints independent. */
export async function checkNavigation(page) {
  const loc=s=>page.locator(s), key=k=>page.keyboard.press(k);
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const go=async id=>{await loc('[aria-label="全部视图"]').selectOption(id);await settle()};
  const chart=loc('[data-figure="cards-bubble"] .mm-chart');
  const button=loc('[data-figure="cards-bubble"] .chart-home');
  const box=()=>chart.locator('.mm-statistics').boundingBox();
  const input=loc('[role="search"] input[type="text"]');
  const origin=async()=>assert.equal(await chart.getAttribute('data-transformed'),null);
  const pan=async (middle=false)=>{
    const which={button:middle?'middle':'left'};
    const {x,y}=await chart.boundingBox();
    await page.mouse.move(x+52,y+98);
    if(!middle)await page.keyboard.down('Space');
    await page.mouse.down(which);
    await page.mouse.move(x+91,y+126,{steps:5});
    await page.mouse.up(which);
    if(!middle)await page.keyboard.up('Space');
    await settle();
    assert.equal(await loc('.node-marquee,.mm-inline').count(),0);
  };
  await page.setViewportSize({width:996,height:820});
  await go('cards-bubble');
  await loc('.st-plot').click({position:{x:3,y:3}});
  const initial=await box();
  await pan();assert.ok(Math.abs((await box()).x-initial.x-39)<1);
  await key('Control+z');await origin();
  await pan(true);assert.ok(Math.abs((await box()).y-initial.y-28)<1);
  await button.click();await origin();
  await page.mouse.move(initial.x+initial.width/2,initial.y+initial.height/2);
  await page.keyboard.down('Control');await page.mouse.wheel(0,-120);
  await page.keyboard.up('Control');await settle();
  assert.ok((await box()).width>initial.width);
  await key('Control+z');await origin();
  await key('Control+f');await input.fill('研发组');await settle();
  await loc('.graph-search label').first().click();await input.press('Enter');await settle();
  assert.equal(await chart.locator('[data-located][data-key="dev"]').count(),1);
  await key('Delete');
  assert.equal(await chart.locator('.st-dot').count(),6);
  await input.press('Escape');await button.click();await origin();
  await loc('.chart-search').click();await input.fill('联合排查');await settle();
  await loc('.graph-search label').last().click();await input.press('Enter');
  assert.equal(await chart.locator('[data-located][data-link-label="joint"],[data-located][data-link-id="joint"]').count(),1);
  await input.press('Escape');
  assert.equal(await chart.locator('[data-located]').count(),0);

  await loc('.mm-compare').selectOption('cards-pie');await settle();
  const peer=loc('[data-figure="cards-pie"]');
  await peer.locator('.chart-search').click();await input.fill('工艺设计');await settle();
  await input.press('Enter');await settle();
  assert.equal(await peer.locator('[data-located][data-key="arc-工艺设计"]').count(),1);
  await origin();
  await input.press('Escape');await peer.locator('.chart-home').click();
  await go('tasks-gantt');await page.setViewportSize({width:375,height:740});
  await loc('.chart-search').click();await input.fill('产品设计');await settle();
  await key('Enter');await settle();
  const search=await loc('.graph-search').boundingBox();
  assert.ok(search.x>=0&&search.x+search.width<=375);
  assert.equal(await loc('.mm-chart [data-located]').count(),1);
  await input.press('Escape');
  await go('free');await key('Control+f');
  await input.fill('研发组');await input.press('Enter');
  assert.equal(await loc('article[data-node-id="dev"][data-located]').count(),1);
  await key('Escape');
  assert.equal(await loc('.mm-message.is-error').count(),0);
  console.log('Shared graph and chart navigation passed Space/middle drag, Ctrl+wheel, undo, search, locate, comparison and home.');
}
