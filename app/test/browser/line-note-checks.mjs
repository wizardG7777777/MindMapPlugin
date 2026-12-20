import assert from 'node:assert/strict';

const segmentText='出口变化\n核对年报';
const comparisonText='同年进出口对照';
const amounts={'2021-export':500,'2021-import':180,'2022-export':560,'2022-import':200,
  '2023-export':480,'2023-import':190,'2024-export':530,'2024-import':210};
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const chart=page=>page.locator('[data-figure="trade-line"]');
const point=(page,id)=>chart(page).locator('[data-mark="line"][data-source*="'+id+'"]');
const dot=(page,id)=>point(page,id).locator('circle').last();
const item=(page,name)=>page.getByRole('menuitem',{name,exact:true});
const preview=page=>chart(page).locator('.ln-preview');
const segments=page=>chart(page).locator('g[data-line-edge="segment"] path.edge-hit');
const comparisons=page=>chart(page).locator('g[data-line-edge="comparison"] path.edge-hit');
const editor=page=>chart(page).locator('.edge-label textarea');
const labels=page=>chart(page).locator('.edge-label-text');

async function checkValues(page,expected=amounts) {
  await settle(page);
  const values=await chart(page).locator('[data-mark="line"] text[data-st-value]').evaluateAll(texts=>{
    const result={};
    for(const el of texts){
      const [id]=JSON.parse(el.closest('[data-source]').dataset.source);
      const box=el.getBoundingClientRect(),plot=el.ownerSVGElement.getBoundingClientRect();
      const visible=el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&box.width>0&&box.height>0&&
        box.left>=plot.left-1&&box.right<=plot.right+1&&box.top>=plot.top-1&&box.bottom<=plot.bottom+1;
      result[id]=visible?Number(el.textContent):'hidden or clipped';
    }
    return result;
  });
  assert.deepEqual(values,expected,'every series needs its own visible numeric label');
}

async function checkNotes(page,expected){
  await settle(page);
  const notes=labels(page);
  assert.deepEqual((await notes.allTextContents()).sort(),[...expected].sort());
  for(const note of await notes.all())assert.ok(await note.isVisible());
}

// A sloped line's bounding center may hit a label or miss its stroke entirely.
async function hitLine(page,path,double=false){
  const [x,y]=await path.evaluate(el=>{
    const total=el.getTotalLength();
    for(const t of [.5,.38,.62,.25,.75,.16,.84]){
      const p=el.getPointAtLength(total*t).matrixTransform(el.getScreenCTM());
      if(document.elementFromPoint(p.x,p.y)===el)return [p.x,p.y];
    }
    throw Error('No exposed portion of the visible line');
  });
  if(double)await page.mouse.dblclick(x,y);
  else await page.mouse.click(x,y);
  await settle(page);
}

async function menu(page,from){
  await dot(page,from).click({button:'right'});
  assert.equal(await item(page,'连接本列全部数据点').count(),0);
  await item(page,'添加关系').click();
  await item(page,'连接本列全部数据点').waitFor();
}

async function start(page,from,undirected=false){
  await menu(page,from);
  await item(page,undirected?'添加无向连线':'添加有向连线').click();
  await settle(page);
  assert.equal(await chart(page).locator('[data-link-state="source"]').getAttribute('data-line-point'),from);
  assert.equal(await preview(page).getAttribute('stroke-dasharray'),undirected?'5 4':null);
  assert.equal(!!await preview(page).getAttribute('marker-end'),!undirected);
}

async function connect(page,from,to,undirected=false){
  await start(page,from,undirected);
  await dot(page,to).click();
  await settle(page);
  assert.equal(await preview(page).count(),0);
}

export async function checkLineNotes(page,save){
  await page.locator('[aria-label="全部视图"]').selectOption('trade-line');
  await chart(page).locator('svg.st-plot').waitFor();
  for(const width of [390,1100]){
    await page.setViewportSize({width,height:820});
    await checkValues(page);
  }
  const input=editor(page),edges=comparisons(page);
  assert.equal(await segments(page).count(),6);
  assert.equal(await edges.count(),0);
  await point(page,'2024-export').locator('text[data-st-value]').click();
  const numeric=page.locator('.mm-inline input');
  assert.equal(await numeric.inputValue(),'530');
  await numeric.press('Escape');

  await hitLine(page,segments(page).first(),true);
  await input.pressSequentially('AB');
  await input.press('Control+z');await settle(page);
  assert.equal(await input.inputValue(),'A','undo must keep the note editor open');
  await input.fill('出口变化');
  await input.press('Enter');
  await page.keyboard.insertText('核对年报');
  assert.equal(await input.inputValue(),segmentText);
  await input.press('Escape');
  await checkNotes(page,[segmentText]);

  assert.equal(await chart(page).locator('[data-line-port],.ln-port,.ln-halo').count(),0);
  await start(page,'2024-export');
  assert.equal(await chart(page).locator('[data-link-state="target"]').getAttribute('data-line-point'),'2024-import');
  assert.equal(await chart(page).locator('[data-link-state="muted"]').count(),6);
  const plot=await chart(page).locator('svg.st-plot').boundingBox();
  const blank=[plot.x+110,plot.y+plot.height*.48];
  await page.mouse.move(...blank);await settle(page);
  const path=await preview(page).getAttribute('d');
  assert.ok(path,'preview follows the cursor over blank space');
  await dot(page,'2023-import').click();await settle(page);
  assert.equal(await edges.count(),0,'a cross-year click must not create a comparison');
  assert.equal(await preview(page).count(),1,'an ineligible point keeps the pending operation');
  await page.keyboard.press('Escape');await settle(page);
  assert.equal(await chart(page).locator('.ln-preview,.ln-halo').count(),0);
  await start(page,'2024-export');
  await page.mouse.click(...blank);await settle(page);
  assert.equal(await preview(page).count(),0,'clicking whitespace cancels');
  assert.equal(await edges.count(),0);
  await start(page,'2024-export');
  await dot(page,'2024-import').hover();await settle(page);
  const snapped=await preview(page).getAttribute('d');
  assert.ok(snapped&&snapped!==path);
  await dot(page,'2024-import').click();await settle(page);
  assert.equal(await edges.first().getAttribute('d'),snapped,'preview matches the saved comparison');
  await point(page,'2024-import').locator('text[data-st-value]').click({button:'right'});
  await item(page,'添加关系').click();
  await item(page,'添加无向连线').click();await settle(page);
  assert.equal(await preview(page).count(),0,'fully connected column does not enter targeting mode');
  assert.match(await page.locator('.mm-message.is-error').innerText(),/同列没有可连接/);
  assert.equal(await edges.count(),1);
  await page.keyboard.press('Escape');
  await hitLine(page,edges.first());
  assert.equal(await input.count(),0);
  await page.keyboard.press('F2');
  await input.fill(comparisonText);
  await input.press('Escape');
  await checkNotes(page,[segmentText,comparisonText]);

  const target=dot(page,'2024-export'),before=await target.boundingBox();
  const x=before.x+before.width/2,y=before.y+before.height/2;
  const originalPath=await edges.first().getAttribute('d');
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x,y+32,{steps:6});await page.mouse.up();
  await checkNotes(page,[segmentText,comparisonText]);
  assert.ok((await target.boundingBox()).y>before.y);
  assert.notEqual(await edges.first().getAttribute('d'),originalPath,'comparison follows a dragged endpoint');
  await page.keyboard.press('Control+z');await checkValues(page);

  await labels(page).filter({hasText:comparisonText}).click();
  await page.keyboard.press('Delete');await settle(page);
  assert.equal(await edges.count(),0);
  assert.equal(await segments(page).count(),6);
  await checkValues(page);
  await checkNotes(page,[segmentText]);
  await page.keyboard.press('Control+z');
  await checkNotes(page,[segmentText,comparisonText]);
  await connect(page,'2022-export','2022-import',true);
  assert.equal(await edges.count(),2);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'阅读模式'}).click();
  await checkNotes(page,[segmentText,comparisonText]);
  await labels(page).filter({hasText:comparisonText}).dblclick();
  assert.equal(await input.count(),0);
  assert.equal(await chart(page).locator('[data-line-port]').count(),0);
  await page.getByRole('button',{name:'返回编辑'}).click();
  await labels(page).filter({hasText:comparisonText}).dblclick();
  assert.equal(await input.inputValue(),comparisonText);
  const saved=await save(page,true);
  assert.equal(saved.active,'trade-line');
  const notes=saved.views.find(v=>v.id==='trade-line').lineEdges;
  assert.equal(notes.length,3);
  assert.equal(notes.find(e=>e.kind==='segment').label,segmentText);
  const pair=notes.find(e=>e.kind==='comparison'&&e.label===comparisonText);
  assert.deepEqual([pair.source,pair.target,pair.direction],[['2024-export'],['2024-import'],'directed']);
  assert.ok(notes.some(e=>e.kind==='comparison'&&e.direction==='undirected'&&e.source.includes('2022-export')));
  assert.ok(saved.views.every(v=>v.id==='trade-line'||!v.lineEdges));
  assert.equal(saved.relations.filter(e=>e.dataset==='trade').length,0);
  console.log('Line values, same-column restrictions, multiline notes, movement, delete/undo, reading mode and bound save passed.');
}

export async function checkLineNotesReload(page){
  await chart(page).locator('svg.st-plot').waitFor();
  await checkValues(page);
  await checkNotes(page,[segmentText,comparisonText]);
  assert.equal(await segments(page).count(),6);
  assert.equal(await comparisons(page).count(),2);
  console.log('Reopened line chart with both segment and comparison notes intact.');
}

// Exercise a third series in its own copy of the studio, not the user's example.
export function threeSeries(source){
  const doc=structuredClone(source);
  doc.active='trade-line';
  const trade=doc.datasets.find(ds=>ds.id==='trade');
  trade.fields.find(f=>f.id==='flow').options.push('转口');
  for(const year of ['2021','2022','2023','2024']){
    const {values}=trade.rows.find(r=>r.id===year+'-export');
    trade.rows.push({id:year+'-transit',values:{...values,flow:'转口',amount:350}});
  }
  return doc;
}

export async function checkThreeSeries(page,save){
  await page.setViewportSize({width:1100,height:850});
  await chart(page).locator('svg.st-plot').waitFor();
  const values={...amounts,'2021-transit':350,'2022-transit':350,'2023-transit':350,'2024-transit':350};
  await checkValues(page,values);
  assert.equal(await segments(page).count(),9);
  const edges=comparisons(page);
  await menu(page,'2023-export');
  await page.getByRole('menuitem',{name:'连接本列全部数据点',exact:true}).click();await settle(page);
  assert.equal(await edges.count(),2);
  await page.keyboard.press('Control+z');await settle(page);
  assert.equal(await edges.count(),0,'joining a column is one undo step');
  for(const [from,to,text] of [['2024-export','2024-transit','上段'],['2024-transit','2024-import','下段']]){
    const count=await edges.count();
    await connect(page,from,to);
    assert.equal(await edges.count(),count+1);
    await page.keyboard.press('Escape');await settle(page);
    // Identify the new edge by its geometry independently of SVG z-order.
    const middle=await dot(page,'2024-transit').boundingBox();
    const which=await edges.evaluateAll((paths,{y,upper})=>paths.findIndex(path=>{
      const p=path.getPointAtLength(path.getTotalLength()/2).matrixTransform(path.getScreenCTM());
      return (p.y<y)===upper;
    }),{y:middle.y+middle.height/2,upper:from==='2024-export'});
    assert.ok(which>=0,'each part of the same column needs a separate target');
    await hitLine(page,edges.nth(which),true);
    await editor(page).fill(text);await editor(page).press('Escape');
  }
  await checkNotes(page,['上段','下段']);
  await checkValues(page,values);
  const doc=await save(page,false);
  const links=doc.views.find(v=>v.id==='trade-line').lineEdges;
  assert.deepEqual(links.map(e=>[e.source[0],e.target[0],e.label]).sort(),[
    ['2024-export','2024-transit','上段'],['2024-transit','2024-import','下段']
  ]);
  console.log('Three series in one column kept separate notes on both comparisons.');
}
