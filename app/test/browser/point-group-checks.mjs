import assert from 'node:assert/strict';

/** Disposable, unsaved studio. Check the actual hit target at a shared coordinate
 * instead of forcing a click on one of the mutually occluding SVG circles. */
export async function checkPointGroups(page) {
  const loc=s=>page.locator(s);
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const view=async kind=>{
    await loc('[aria-label="全部视图"]').selectOption('homes-'+kind);
    await loc('[data-chart="'+kind+'"] .st-plot').waitFor();
    await settle();
  };
  const group=kind=>loc('[data-point-group="'+kind+'"]');
  const folder=loc('g.pt-folder'),icon=loc('g.pt-folder-icon');
  const member=id=>folder.locator('[data-member="'+id+'"] .pt-member-icon');
  const close=folder.locator('[aria-label="收起合集"]');
  const name=id=>loc('[data-point="'+id+'"][data-point-part="name"]');
  const dot=id=>loc('[data-key="'+id+'"] .st-dot');
  const editor=loc('.mm-inline input');
  const blank=async()=>{await loc('.st-plot').click({position:{x:3,y:3}});await settle()};
  const undo=async()=>{await page.keyboard.press('Control+z');await settle()};
  const geometry=()=>loc('.st-dot').evaluateAll(list=>Object.fromEntries(list.map(d=>[
    d.closest('[data-key]').dataset.key,[d.cx.baseVal.value,d.cy.baseVal.value,d.r.baseVal.value]
  ])));
  const center=async id=>{
    const r=await dot(id).boundingBox();
    return [r.x+r.width/2,r.y+r.height/2];
  };
  const labels=async()=>{
    await settle();
    await folder.waitFor();
    // An opening animation can still clip the drop target even if its box is final.
    await folder.evaluate(el=>Promise.allSettled(el.getAnimations({subtree:true})
      .filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished)));
    const frame=await loc('.st-plot').boundingBox(),panel=await folder.boundingBox();
    assert.ok(panel.x>=frame.x-1&&panel.y>=frame.y-1&&panel.x+panel.width<=frame.x+frame.width+1&&
      panel.y+panel.height<=frame.y+frame.height+1,'the whole folder must fit inside the plot');
    const [a,b]=await Promise.all(['H04','H12'].map(id=>name(id).boundingBox()));
    assert.ok(a&&b,'both member names must be on the chart');
    assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,
      'each expanded name needs a separate click target');
    assert.equal(await editor.count(),0,'expanding is not an edit');
  };
  const routes=()=>loc('[data-link-id]').evaluateAll(list=>Object.fromEntries(list.map(el=>{
    const pair=JSON.parse(el.closest('[data-source]').dataset.source).join('→');
    const path=el.querySelector('path:last-child');
    return [pair,{id:el.dataset.linkId,d:path.getAttribute('d'),length:path.getTotalLength(),
      arrow:path.getAttribute('marker-end'),description:el.closest('[data-source]').getAttribute('aria-label')}];
  })));
  const related=()=>loc('[data-link-id][data-related="true"]').evaluateAll(list=>
    list.map(el=>JSON.parse(el.closest('[data-source]').dataset.source).join('→')).sort());
  const collapsed=async kind=>{
    await settle();
    const badge=group(kind);
    assert.ok(await badge.isVisible(),kind+' badge missing');
    assert.match(await badge.textContent(),kind==='exact'?/2\s*点重合/:/2\s*点相邻/);
    assert.equal(await badge.getAttribute('aria-expanded'),'false');
    assert.equal(await editor.count(),0);
    return badge;
  };
  await page.setViewportSize({width:906,height:901});
  for(const kind of ['scatter','bubble']){
    await view(kind);
    const initial=await geometry();
    assert.deepEqual(initial.H04.slice(0,2),initial.H12.slice(0,2));
    if(kind==='bubble')assert.ok(Math.abs((initial.H04[2]/initial.H12[2])**2-95/77)<.001,
      'concentric bubbles must retain their area ratio');
    await (await collapsed('exact')).click();await labels();
    assert.deepEqual(await geometry(),initial);
    await page.keyboard.press('Escape');await collapsed('exact');
    assert.ok(await icon.isVisible(),'overlapping markers should preview one folder at the real coordinate');
    await icon.click();await labels();
    await close.click();await collapsed('exact');
    assert.deepEqual(await geometry(),initial);
    await page.mouse.click(...await center('H04'));await labels();
    await blank();await collapsed('exact');

    // The context menu belongs to the requested member only.
    await page.mouse.click(...await center('H04'),{button:'right'});await labels();
    assert.equal(await loc('.mm-context-menu').count(),0);
    await name('H12').click({button:'right'});
    await page.getByRole('menuitem',{name:'仅在此图隐藏',exact:true}).click();await settle();
    assert.equal(await dot('H04').count(),1);
    assert.equal(await dot('H12').count(),0);
    assert.equal(await group('exact').count(),0);
    await undo();await blank();
    assert.deepEqual(await geometry(),initial);

    await (await collapsed('exact')).press('Enter');await labels();
    await name('H12').click();await editor.waitFor();
    assert.equal(await editor.getAttribute('data-row'),'H12');
    assert.equal(await editor.inputValue(),'H12');
    await editor.press('Enter');await settle();
    const port=loc('[data-key="connector-H12"] .pt-connector');
    assert.equal(await loc('[data-key="connector-H04"]').count(),0);
    assert.ok(await port.isVisible());
    assert.deepEqual(await geometry(),initial);
    if(kind==='bubble'){
      const grip=loc('[data-key="area-H12"] .pt-resize');
      const b=await grip.boundingBox();
      assert.ok(b);
      const x=b.x+b.width/2,y=b.y+b.height/2;
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x+5,y+5,{steps:4});await page.mouse.up();await settle();
      const changed=await geometry();
      assert.ok(changed.H12[2]>initial.H12[2]);
      assert.deepEqual(changed.H04,initial.H04);
    }else{
      await port.dragTo(dot('H03'));await settle();
      const link=loc('[data-link-id]');
      assert.deepEqual(await link.evaluate(el=>JSON.parse(el.closest('[data-source]').dataset.source)),['H12','H03']);
    }
    await undo();await blank();assert.deepEqual(await geometry(),initial);

    // A line dropped on an ambiguous center cannot choose a row on the user's behalf.
    await dot('H07').click();await editor.press('Enter');await settle();
    const source=await loc('[data-key="connector-H07"] .pt-connector').boundingBox();
    const approach=async()=>{
      await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
      await page.mouse.down();
      await page.mouse.move(...await center('H04'),{steps:8});
      await labels();
    };
    await approach();await page.mouse.up();await settle();
    assert.equal(await loc('[data-link-id]').count(),0);
    await approach();
    const to=await name('H12').boundingBox();
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:4});
    assert.equal(await loc('.pt-wire').getAttribute('data-link-target'),'H12');
    await page.mouse.up();await settle();
    assert.deepEqual(await loc('[data-link-id]').evaluate(el=>JSON.parse(el.closest('[data-source]').dataset.source)),['H07','H12']);

    // Two links enter one displayed position from the same source. A third connects
    // the members to each other. No edge can silently migrate to the folder itself.
    await blank();await dot('H07').click();await editor.press('Enter');await settle();
    const start=await loc('[data-key="connector-H07"] .pt-connector').boundingBox();
    await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();
    await page.mouse.move(...await center('H04'),{steps:8});await labels();
    const dest=await name('H04').boundingBox();
    await page.mouse.move(dest.x+dest.width/2,dest.y+dest.height/2,{steps:4});
    await page.mouse.up();await settle();await blank();
    await icon.click();await labels();await member('H04').click();await settle();
    assert.equal(await editor.count(),0,'the member icon selects without typing');
    assert.deepEqual(await related(),['H07→H04']);
    await loc('[data-key="connector-H04"] .pt-connector').dragTo(name('H12'));
    await settle();await blank();
    const closed=await routes();
    assert.deepEqual(Object.keys(closed).sort(),['H04→H12','H07→H04','H07→H12']);
    assert.equal(new Set(Object.values(closed).map(e=>e.d)).size,3,'distinct edges need distinct routes');
    assert.match(closed['H04→H12'].description,/H04.*H12/);
    // The midpoint of an internal loop may miss a neighbor while its shoulder enters it.
    const gap=await loc('svg.st-plot').evaluate(svg=>{
      const edge=[...svg.querySelectorAll('[data-link-id]')].find(g=>
        JSON.parse(g.closest('[data-source]').dataset.source).join('→')==='H04→H12');
      const path=edge.querySelector('path:last-child'),circle=svg.querySelector('[data-key="H07"] .st-dot');
      let minimum=Infinity;
      for(let s=0;s<=path.getTotalLength();s++){
        const p=path.getPointAtLength(s);
        minimum=Math.min(minimum,Math.hypot(p.x-circle.cx.baseVal.value,p.y-circle.cy.baseVal.value)-circle.r.baseVal.value);
      }
      return minimum;
    });
    assert.ok(gap>=0,'a folder loop crossed H07 by '+(-gap)+'px');
    for(const edge of Object.values(closed))assert.ok(edge.length>0&&edge.arrow,'directed path needs visible length and arrow');
    await icon.click();await labels();
    assert.deepEqual(await routes(),closed,'opening a folder must not reroute links to its tiles');
    await member('H12').click();await settle();
    assert.deepEqual(await related(),['H04→H12','H07→H12']);
    const preview=()=>loc('[data-link-id][data-preview="true"]').getAttribute('data-link-id');
    const first=await preview();
    await loc('[aria-label="下一条连线"]').click();await settle();
    assert.notEqual(await preview(),first);
    assert.deepEqual(await routes(),closed);
    await loc('[aria-label="上一条连线"]').click();await settle();
    assert.equal(await preview(),first);
    await member('H04').click();await settle();
    assert.deepEqual(await related(),['H04→H12','H07→H04']);
    await close.click();await collapsed('exact');
    assert.deepEqual(await routes(),closed);
    assert.deepEqual(await related(),[]);
    assert.deepEqual(await geometry(),initial);
    await undo();await undo();await undo();await blank();
    assert.equal(await loc('[data-link-id]').count(),0);
    assert.deepEqual(await geometry(),initial);

    // Selecting a name puts that member on top, even when the other dot is larger.
    await (await collapsed('exact')).click();await name('H12').click();
    await editor.press('Enter');await settle();
    const [x,y]=await center('H12');
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+52,y,{steps:6});await page.mouse.up();await settle();
    const moved=await geometry();
    assert.deepEqual(moved.H04,initial.H04);
    assert.ok(moved.H12[0]>initial.H12[0]);
    assert.equal(await group('exact').count(),0);
    await undo();await blank();assert.deepEqual(await geometry(),initial);

    await page.setViewportSize({width:390,height:825});await settle();
    await page.getByRole('button',{name:'阅读模式'}).click();await settle();
    await (await collapsed('exact')).click();await labels();
    await name('H12').click();await settle();
    assert.equal(await loc('.pt-connector,.pt-resize,.mm-inline').count(),0);
    assert.equal(await loc('[data-point="H12"][data-point-part=x] text').textContent(),'5.8');
    await blank();await page.getByRole('button',{name:'返回编辑'}).click();
    await page.setViewportSize({width:906,height:901});await settle();
  }

  // Move one member by a few pixels. Both views should recognize proximity,
  // and re-evaluate it when the real chart navigation transform changes.
  await view('scatter');
  await (await collapsed('exact')).click();await name('H12').click();
  await editor.press('Tab');
  assert.equal(await editor.getAttribute('data-field'),'distance');
  await editor.fill('5.88');await editor.press('Enter');await blank();
  for(const kind of ['scatter','bubble']){
    await view(kind);
    assert.equal(await group('exact').count(),0);
    const near=await collapsed('near');
    const base=await geometry();
    assert.ok(base.H04[0]<base.H12[0]);
    assert.equal(base.H04[1],base.H12[1]);
    await near.click();await labels();
    assert.deepEqual(await geometry(),base);
    await blank();
    await page.mouse.move(...await center('H04'));
    await page.keyboard.down('Control');
    try{
      for(let i=0;i<2;i++){await page.mouse.wheel(0,-500);await settle()}
    }finally{await page.keyboard.up('Control')}
    await near.waitFor({state:'detached'});
    assert.ok((await center('H12'))[0]-(await center('H04'))[0]>16);
    assert.ok(await name('H04').isVisible()&&await name('H12').isVisible());
    await loc('.chart-home').click();await collapsed('near');
    assert.deepEqual(await geometry(),base);
  }
  assert.equal(await loc('.mm-message.is-error').count(),0);
  console.log('Exact and neighboring points verified on scatter and bubble charts, including menus, resize, links, reading mode and zoom.');
}
