// All edits run against an isolated copy of the built assets, never the review handoff.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './launch.mjs';
import { RELEASE } from '../../src/model.ts';
import { parseDocument, serializeDocument } from '../../src/document-codec.ts';
import { viewKinds } from '../../src/document.ts';
import { openEditable } from '../../scripts/open-editable.ts';
import { checkPoints } from './point-checks.mjs';
import { checkPointGroups } from './point-group-checks.mjs';
import { checkBubbleRouting } from './bubble-routing-checks.mjs';
import { checkPieLabels } from './pie-label-checks.mjs';
import { checkBarResize } from './bar-resize-checks.mjs';
import { checkLineNotes, checkLineNotesReload, checkThreeSeries, threeSeries } from './line-note-checks.mjs';
import { checkDelete } from './delete-checks.mjs';
import { checkStatistics } from './statistics-checks.mjs';
import { checkPlanning } from './planning-checks.mjs';
import { checkExtension } from './extension-checks.mjs';
import { checkDetails } from './detail-checks.mjs';
import { checkSelection, checkNavigation } from './selection-checks.mjs';
import { checkRelationGestures } from './relation-gesture-checks.mjs';
import { checkCommands, checkCommandsReload, openBlankMenu } from './command-checks.mjs';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const work=await mkdtemp(join(tmpdir(),'mindmap-workspace-'));
const html=join(work,'maps','数据与视图.html');
const read=async()=>parseDocument(await readFile(html,'utf8'));
const errors=[];
let browser, binding, profile=0;
async function open() {
  // These scenarios intentionally abandon edits on the same sample path.
  // Exercise each against a fresh profile, including its local draft store.
  process.env.MINDMAP_DATA_HOME=join(work,'profiles',String(++profile));
  binding=await openEditable(html);
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:860,height:720}});
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().split('file:')[0])});
  await page.goto(binding.panel.target.url);
  await page.locator('.mm-head').waitFor();
  return page;
}
async function end(){
  await browser?.close(); binding?.close();
  browser=binding=undefined;
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const go=(page,id)=>page.locator('[aria-label="全部视图"]').selectOption(id);
async function save(page,shortcut) {
  const written=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
  if(shortcut)await page.keyboard.press('Control+s');else await button(page,'保存').click();
  await written;
  await page.locator('.mm-head').waitFor();
  const source=await readFile(html,'utf8');
  const doc=parseDocument(source);
  assert.equal(serializeDocument(doc),source);
  assert.ok(!source.includes('mindmap-session'));
  return doc;
}

async function checkWorkspace(page) {
  const edit=page.locator('.mm-inline input');
  const amountLabel=page.locator('[data-point="dev"][data-point-part="size"]');
  await amountLabel.click();await edit.fill('27');
  await page.locator('.st-plot').click({position:{x:5,y:5}});
  await amountLabel.click();assert.equal(await edit.inputValue(),'27');
  await edit.fill('-5');await edit.press('Enter');
  await page.locator('.mm-message.is-error').waitFor();
  await edit.press('Escape');
  await go(page,'per-head');
  const perHead=page.locator('[data-mark="bar"]').filter({hasText:'2.25'});
  assert.equal(await perHead.count(),1);
  await page.keyboard.press('Control+z');
  assert.equal(await perHead.count(),0);

  await go(page,'free');
  const nodes=page.locator('article.node');
  assert.equal(await nodes.count(),6);
  const format=page.locator('select[aria-label="格式"]');
  assert.equal(await page.locator('.mm-command option:is([value=""],:disabled)').count(),0);
  const graphTab=page.locator('[data-view="free"]');
  assert.equal(await graphTab.innerText(),'节点关系图');
  assert.equal(await graphTab.getAttribute('title'),'节点关系图');
  assert.equal(await page.locator('[aria-label="全部视图"] option:checked').innerText(),'节点关系图');
  assert.equal(await page.locator('[aria-label="插入"] option[value="chart:nodeGraph"]').innerText(),'节点关系图');
  assert.deepEqual(await format.locator('optgroup[label="排版方式"] option').allTextContents(),
    ['自由布局','网格布局','力导向布局','按直属关系分层']);
  assert.equal(await format.inputValue(),'arrange:free');
  const coords=()=>nodes.evaluateAll(items=>items.map(el=>[el.dataset.nodeId,el.style.left,el.style.top]));
  const original=await coords();
  await format.selectOption('arrange:network');
  assert.notDeepEqual(await coords(),original);
  const arranged=await coords();
  await format.selectOption('arrange:free');
  assert.equal(await format.inputValue(),'arrange:free');
  assert.deepEqual(await coords(),arranged);
  await page.keyboard.press('Control+z');
  assert.equal(await format.inputValue(),'arrange:network');
  assert.deepEqual(await coords(),arranged);
  assert.equal(await page.locator('g.edge').count(),9);
  await page.keyboard.press('Control+z');
  assert.equal(await format.inputValue(),'arrange:free');
  assert.deepEqual(await coords(),original);
  await openBlankMenu(page);
  await page.getByRole('menuitem',{name:'新建节点'}).hover();
  await page.getByRole('menuitem',{name:'圆角矩形',exact:true}).click();
  await page.locator('article.node textarea').first().waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await nodes.count(),8);
  await go(page,'cards-bubble');await page.keyboard.press('Control+z');
  await go(page,'free');assert.equal(await nodes.count(),7);
  await page.keyboard.press('Control+z');
  await go(page,'free');assert.deepEqual(await coords(),original);
  await format.selectOption('arrange:grid');
  const grid=await coords();
  await go(page,'cards-bubble');
  assert.equal(await format.locator('option[value="arrange:free"]').count(),0);
  assert.equal(await format.evaluate(el=>el.selectedIndex),-1);
  await go(page,'free');
  assert.equal(await format.inputValue(),'arrange:grid');
  const dev=page.locator('article.node[data-node-id="dev"]');
  const b=await dev.boundingBox();
  await page.mouse.move(b.x+25,b.y+25);
  await page.mouse.down();
  await page.locator('.canvas[data-node-dragging]').waitFor();
  await page.mouse.move(b.x+75,b.y+38,{steps:5});
  await page.mouse.up();await page.mouse.click(120,170);
  const moved=await coords();assert.notDeepEqual(moved,grid);
  assert.equal(await format.inputValue(),'arrange:free');
  await go(page,'cards-bubble');
  assert.equal(await page.locator('[data-link-id]').count(),9);
  await page.locator('[aria-label="对照视图"]').selectOption('cards-pie');
  assert.equal(await page.locator('.mm-stage').count(),2);
  const sector=page.locator('[data-key="arc-研发组"]');
  assert.match(await sector.getAttribute('aria-label'),/80/);
  await amountLabel.click();await edit.fill('96');await edit.press('Enter');
  assert.match(await sector.getAttribute('aria-label'),/96/);
  await go(page,'cards-pie');
  assert.match(await page.locator('[data-key="arc-研发组"]').getAttribute('aria-label'),/96/);
  await go(page,'free');assert.deepEqual(await coords(),moved);
  assert.equal(await format.inputValue(),'arrange:free');
  await go(page,'cards-bubble');
  const point=id=>page.locator('[data-key="'+id+'"] .st-dot');
  const port=page.locator('[data-key="connector-process"] .pt-connector');
  await port.dragTo(point('parts'));
  const newLabel=page.locator('[data-link-label][data-selected]');
  await newLabel.dblclick();
  await edit.fill('物料核对');await edit.press('Enter');
  await point('dev').click();
  const corner=await page.locator('.pt-resize').boundingBox();
  const x=corner.x+corner.width/2,y=corner.y+corner.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x-3,y-3,{steps:3});await page.mouse.up();
  const resized=Number(await amountLabel.locator('text').textContent());
  assert.ok(resized<96&&resized>0);
  await go(page,'free');
  assert.equal(await page.locator('g.edge').count(),10);
  const doc=await save(page,false);
  assert.equal(doc.datasets[0].rows.find(r=>r.id==='dev').values.budget,resized);
  assert.equal(doc.views.find(v=>v.id==='cards-bubble').sizeReference,96);
  assert.equal(doc.relations.filter(r=>r.dataset==='cards').length,10);
  const {source,target,direction}=doc.relations.find(r=>r.label==='物料核对');
  assert.deepEqual([source,target,direction],['process','parts','directed']);
  assert.deepEqual(await coords(),moved);
  await go(page,'trade-bar');
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const column=page.locator('[data-mark="bar"][data-source*="2024-export"] .st-bar-body');
  const rect=await column.boundingBox();
  await page.mouse.move(rect.x+1,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x+13,rect.y+rect.height/2+25,{steps:4});
  await page.mouse.up();
  assert.ok(Math.abs((await column.boundingBox()).width-rect.width+12)<1);
  await page.locator('[data-mark="bar"][data-source*="2024-export"] [data-st-value]').click();
  await edit.fill('610');
  const again=await save(page,true);
  assert.equal(again.datasets.find(s=>s.id==='trade').rows.find(r=>r.id==='2024-export').values.amount,610);
  assert.equal(again.active,'trade-bar');
  assert.deepEqual(Object.keys(again.views.find(v=>v.id==='trade-bar').barBounds),['2024-export']);
  assert.ok(again.views.every(v=>v.id==='trade-bar'||!v.barBounds));
  const expectedWidth=(await column.boundingBox()).width;
  assert.ok(Math.abs(expectedWidth-rect.width+12)<1,'editing the value must preserve the width');
  console.log('Bound edits, field constraints, cross-view undo, projection/geometry, button & keyboard disk writes passed.');
  return {viewport:page.viewportSize(),width:expectedWidth};
}

async function checkReopen(page,expected) {
  assert.equal(await page.locator('[aria-label="全部视图"]').inputValue(),'trade-bar');
  // Compare pixel widths at the same viewport after the plot's ResizeObserver has run.
  await page.setViewportSize(expected.viewport);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const width=(await page.locator('[data-mark="bar"][data-source*="2024-export"] .st-bar-body').boundingBox()).width;
  assert.ok(Math.abs(width-expected.width)<.1,'reopened column width '+width+' vs '+expected.width);
  await go(page,'trade-balance');
  assert.match(await page.locator('[data-mark="balance"]').last().getAttribute('aria-label'),/400/);
  await go(page,'trade-network');
  assert.match(await page.locator('[data-chart="network"]').innerText(),/610/);
  await go(page,'free');
  const disk=await read();
  const actual=await page.locator('article.node[data-node-id="dev"]').evaluate(el=>[parseFloat(el.style.left),parseFloat(el.style.top)]);
  const layout=disk.views.find(v=>v.id==='free').layout.cards.dev;
  assert.equal(disk.views.find(v=>v.id==='free').kind,'nodeGraph');
  assert.equal(disk.views.find(v=>v.id==='free').layout.mode,'free');
  assert.equal(await page.locator('[data-view="free"]').innerText(),'节点关系图');
  assert.ok(Math.hypot(actual[0]-layout.x,actual[1]-layout.y)<.01);
  await go(page,'cards-pie');
  const savedBudget=disk.datasets[0].rows.find(r=>r.id==='dev').values.budget;
  assert.ok((await page.locator('[data-key="arc-研发组"]').getAttribute('aria-label')).includes(' · '+savedBudget+' · '));
  await go(page,'cards-bubble');
  assert.equal(await page.locator('[data-link-id]').count(),10);
  assert.equal(await page.locator('[data-link-label] text').filter({hasText:'物料核对'}).count(),1);
  assert.equal(await page.locator('[data-point="dev"][data-point-part="size"] text').textContent(),String(savedBudget));
  assert.equal(await page.locator('.mm-stage').count(),2);
  assert.equal(await page.locator('[aria-label="对照视图"]').inputValue(),'cards-pie');
  // A changed disk revision must reload the complete new document without a stale save.
  const changed=structuredClone(disk);
  changed.active='homes-scatter';
  const refresh=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"disk-change"')});
  await writeFile(html,serializeDocument(changed));
  await refresh;await page.locator('[data-chart="scatter"]').waitFor();
  assert.ok(await button(page,'撤销').isDisabled());
  console.log('Fresh browser session and fresh binding restored both datasets and geometry; external refresh passed.');
}
async function checkAuthoring(page) {
  const insert=page.locator('select[aria-label="插入"]');
  await insert.selectOption('chart:bar');
  const title=page.locator('button.mm-title');
  const edit=page.locator('.mm-inline input');
  await title.click();await edit.fill('工作量');await edit.press('Enter');
  await page.locator('[data-mark="bar"][aria-label^="项目甲"] [data-st-value]').click();
  assert.equal(await edit.inputValue(),'32');
  await edit.fill('77');await edit.press('Enter');
  await insert.selectOption('another:line');
  await page.locator('[data-mark="line"]').first().waitFor();
  const doc=await save(page,false);
  assert.equal(doc.views.at(-2).name,'工作量');
  assert.equal(doc.views.at(-1).kind,'line');
  assert.equal(doc.datasets.at(-1).rows[0].values.value,77);
  assert.equal(doc.views.at(-1).dataset,doc.views.at(-2).dataset);
  console.log('Inserted graphic, renamed its heading and edited a bar; linked line and persistence passed.');
}
try{
  await mkdir(join(work,'maps'));
  await cp(join(root,'runtime',RELEASE),join(work,'runtime',RELEASE),{recursive:true});
  await cp(join(root,'maps','studio.html'),html);
  const original=await read();
  const miami=await open();
  const themes=button(miami,'主题');
  const choose=async id=>{
    await themes.click();
    await miami.locator('[data-theme="'+id+'@1.0.0"]').click();
  };
  assert.equal(await miami.locator('[aria-label="格式"] option[value^="palette:"],[aria-label="格式"] option[value="import-theme"]').count(),0);
  await go(miami,'free');
  assert.equal(await miami.locator('.mm-node-graph').getAttribute('data-palette'),'ocean');
  await choose('forest');
  await go(miami,'cards-bubble');
  assert.equal(await miami.locator('.mm-stage').first().getAttribute('data-palette'),'forest');
  await button(miami,'撤销').click();
  assert.equal(await miami.locator('.mm-stage').first().getAttribute('data-palette'),'ocean');
  await themes.click();
  assert.deepEqual(await miami.getByRole('menuitemradio').allTextContents(),
    ['晴空','碧湖','林间','暖阳','迈阿密 · 白天','迈阿密 · 黑夜','猫狗小窝']);
  assert.equal(await miami.getByRole('menuitemradio',{checked:true}).innerText(),'碧湖');
  await miami.keyboard.press('Escape');
  await miami.locator('.mm-compare').selectOption('cards-pie');
  await themes.click();
  const panel=miami.getByRole('menu',{name:'选择数据集主题'});
  assert.equal(await panel.locator('button').count(),7);
  assert.equal(await panel.locator('i,[style*="background-color"],input[type="file"],[role="menuitem"]').count(),0);
  assert.equal(await panel.getByText('导入主题',{exact:false}).count(),0);
  await panel.getByRole('menuitemradio',{name:'晴空',exact:true}).click();
  await miami.locator('.mm-stage[data-palette=sky]').nth(1).waitFor();
  const solid=await miami.locator('.mm-stage[data-palette=sky]').evaluateAll(panes=>panes.map(pane=>{
    // The background track behind the share uses a CSS variable, not a series color.
    const marks=pane.querySelectorAll('.st-dot,[data-mark="pie"] > path,[data-mark="legend"] > rect[width="11"],[data-mark="legend"] g > rect[height="4"]');
    return {
      kind:pane.querySelector('[data-chart]').dataset.chart,
      flat:marks.length>0&&[...marks].every(el=>/^#[\da-f]{6}$/i.test(el.getAttribute('fill'))&&
        getComputedStyle(el).filter==='none'&&getComputedStyle(el).fillOpacity==='1')
    };
  }));
  assert.deepEqual(solid,[{kind:'bubble',flat:true},{kind:'pie',flat:true}]);
  await go(miami,'free');
  assert.equal(await miami.locator('.mm-node-graph').getAttribute('data-palette'),'sky');
  await go(miami,'homes-scatter');
  assert.equal(await miami.locator('.mm-stage').first().getAttribute('data-palette'),'ocean');
  await go(miami,'cards-bubble');
  await button(miami,'撤销').click();
  await miami.locator('.mm-stage[data-palette=ocean]').nth(1).waitFor();
  await miami.locator('.mm-compare').selectOption('');
  const samples=new Map(original.views.map(v=>[v.kind,v.id]));
  assert.deepEqual(new Set(samples.keys()),new Set(viewKinds));
  for(const [kind,id] of samples){
    await go(miami,id);
    await choose('pets');
    const pane=miami.locator((kind==='nodeGraph'?'.mm-node-graph':'.mm-stage')+'[data-palette="pets"]').first();
    await pane.locator('.pet-room').waitFor();
    // Exclude the room and heading. A theme with only decorative chrome fails.
    const marks=pane.locator(kind==='nodeGraph'?'.node [data-pet]':'.mm-chart [data-pet]');
    await marks.first().waitFor();
    const animals=await marks.evaluateAll(elements=>elements.map(el=>{
      const rect=el.getBoundingClientRect();
      return rect.width>0&&rect.height>0&&getComputedStyle(el).pointerEvents==='none'?el.dataset.pet:null;
    }));
    assert.deepEqual(new Set(animals),new Set(['cat','dog']),kind+' pet marks');
    assert.equal(await pane.locator('.node img[data-pet],.mm-chart :is(img,image)[data-pet]').count(),0,kind+' uses drawn shapes');
    assert.ok(await pane.locator('[data-anatomy]').count(),kind+' animal silhouette or features');
    if(kind==='bubble'){
      // Compare each filled outline with its nominal data area, in plot units.
      const ratios=await pane.locator('[data-mark="bubble"] .pet-outline').evaluateAll(paths=>paths.map(path=>{
        const radius=path.closest('[data-mark]').querySelector('.st-dot').r.baseVal.value;
        const length=path.getTotalLength();
        let area=0, prev=path.getPointAtLength(0);
        for(let i=1;i<=256;i++){
          const p=path.getPointAtLength(i*length/256);
          area+=prev.x*p.y-p.x*prev.y;
          prev=p;
        }
        const {a,d}=path.closest('[data-mark]').getCTM().inverse().multiply(path.getCTM());
        return Math.abs(area*a*d)/(2*Math.PI*radius*radius);
      }));
      assert.ok(ratios.length&&ratios.every(r=>Math.abs(r-1)<.002),'area-preserving bubble silhouettes');
    }
  }
  await go(miami,'cards-bubble');
  await choose('pets');
  await go(miami,'cards-pie');
  await choose('pets');
  await miami.locator('.mm-compare').selectOption('cards-bubble');
  await miami.locator('.mm-stage:nth-child(2) [data-chart="bubble"] [data-pet]').first().waitFor();
  await choose('ocean');
  assert.deepEqual(await miami.locator('.mm-stage').evaluateAll(panes=>panes.map(el=>!!el.querySelector('[data-pet]'))),[false,false]);
  await go(miami,'homes-scatter');
  assert.equal(await miami.locator('.mm-stage').first().getAttribute('data-palette'),'pets');
  await go(miami,'cards-pie');
  await miami.locator('.mm-compare').selectOption('');
  const pets=await save(miami,false);
  assert.deepEqual(pets.datasets,original.datasets);
  assert.equal(pets.datasetThemes.cards,'ocean@1.0.0');
  assert.equal(pets.datasetThemes.homes,'pets@1.0.0');
  console.log('Pet marks present inside all views, synchronized in comparisons and preserved on save.');
  const landscapes=['sky','ocean','forest','warm'];
  const nodeCaps=new Set(),taskPaints=new Set(),manualPaints=new Set();
  for(const palette of [...landscapes,'miami-day','miami-night'])for(const [kind,id] of samples){
    const flat=['sky','ocean','warm'].includes(palette);
    await go(miami,id);
    await choose(palette);
    const pane=miami.locator((kind==='nodeGraph'?'.mm-node-graph':'.mm-stage')+'[data-palette="'+palette+'"]').first();
    await pane.locator(kind==='nodeGraph'?'.node':'.st-plot,.plan-scroll').first().waitFor();
    assert.equal(await pane.locator('.st-empty,.plan-placeholder').count(),0,kind);
    assert.ok(await pane.locator('[data-mark],.node').count(),kind);
    if(landscapes.includes(palette)){
      const terrain=kind==='nodeGraph'?pane.locator('.canvas'):pane;
      assert.ok(await terrain.evaluate(el=>getComputedStyle(el,'::before').backgroundImage.includes('data:image/svg+xml')));
      assert.equal(await pane.evaluate(el=>el.hasAttribute('data-flat')),flat,palette+' '+kind);
      if(kind==='nodeGraph'){
        const title=pane.locator('.node:not(.shaped) .node-heading .field.title').first();
        const cap=await title.evaluate(el=>getComputedStyle(el).backgroundColor);
        if(flat)assert.equal(await title.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
        if(palette==='sky')assert.equal(cap,'rgb(180, 209, 251)');
        nodeCaps.add(cap);
      }
      if(kind==='gantt'){
        const normal=pane.locator('.plan-task[data-critical=false] [data-handle=move]').first();
        const taskPaint=async locator=>{
          const paints=await locator.evaluateAll(bars=>bars.map(el=>{
            const {backgroundColor,backgroundImage}=getComputedStyle(el);
            return {color:backgroundColor,image:backgroundImage};
          }));
          assert.ok(paints.length);
          for(const paint of paints){
            assert.deepEqual(paint,paints[0]);
            if(flat)assert.equal(paint.image,'none');else assert.match(paint.image,/linear-gradient/);
          }
          return flat?paints[0].color:paints[0].image;
        };
        taskPaints.add(await taskPaint(normal));
        await pane.locator('[data-schedule=manual]').click();
        manualPaints.add(await taskPaint(pane.locator('.plan-task [data-handle=move]')));
        await pane.locator('[data-schedule=auto]').click();
      }
      if(kind==='hierarchy'||kind==='kanban'){
        const card=pane.locator(kind==='kanban'?'.plan-board section':'.plan-tree button[data-root=true]').first();
        const bg=await card.evaluate(el=>getComputedStyle(el).backgroundImage);
        if(flat)assert.equal(bg,'none');else assert.match(bg,/gradient/);
      }
    }
    assert.ok(await pane.locator('[fill^="url(#"],[stroke^="url(#"]').evaluateAll(items=>items.every(el=>{
      const ref=el.getAttribute('fill')?.startsWith('url(#')?el.getAttribute('fill'):el.getAttribute('stroke');
      return el.closest('svg').querySelector(ref.slice(4,-1));
    })),kind);
    if(flat){
      assert.equal(await pane.locator('svg radialGradient,svg linearGradient').count(),0,palette+' '+kind+' flat marks');
      if(kind==='pie'||kind==='bubble'){
        const marks=pane.locator(kind==='pie'?'[data-mark=pie] > path':'.st-dot');
        assert.ok(await marks.evaluateAll(nodes=>nodes.length>0&&nodes.every(el=>
          /^#[\da-f]{6}$/i.test(el.getAttribute('fill'))&&getComputedStyle(el).filter==='none'&&getComputedStyle(el).fillOpacity==='1')),
          palette+' '+kind+' solid colors');
      }
    }
    const usesGradient=!flat&&['bar','balance','stacked','histogram','bubble','network','scatter','box','pie','line','radar','sankey']
      .includes(kind);
    const gradients=await pane.locator('[data-sky]').evaluateAll(nodes=>
      nodes.map(node=>Array.from(node.querySelectorAll('stop'),s=>s.offset.baseVal)));
    assert.equal(gradients.length>0,usesGradient,palette+' '+kind+' gradients');
    for(const offsets of gradients){
      assert.equal(offsets.length,5);
      assert.equal(offsets[0],0);
      assert.equal(offsets[4],1);
      assert.ok(offsets.every((x,i)=>!i||x>offsets[i-1]));
    }
    if(kind==='pie'&&!flat){
      assert.ok(await pane.locator('radialGradient[data-sky][gradientUnits="userSpaceOnUse"]').count());
    }
    if(kind==='line'){
      const refs=await pane.locator('[data-line-edge="segment"] .edge-visible').evaluateAll(paths=>paths.map(p=>p.getAttribute('stroke')));
      assert.ok(refs.length&&refs.every(s=>flat?/^#[\da-f]{6}$/i.test(s):s.startsWith('url(#')));
      assert.ok(new Set(refs).size<refs.length,'segments share a series color or gradient');
    }
    if(kind==='nodeGraph'&&palette==='miami-night'){
      const bg=await pane.locator('.node:not(.shaped)').first().evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(bg,'rgb(30, 24, 44)');
    }
    if(kind==='treemap'){
      const tile=pane.locator('.plan-tiles button[data-group=false]').first();
      assert.equal(await tile.evaluate(el=>{
        const style=getComputedStyle(el);
        return style.backgroundImage==='none'?'solid':
          style.getPropertyValue('--tile-sky') && style.backgroundImage.split('linear-gradient(').length===3?'gradient':'unexpected';
      }),flat?'solid':'gradient','leaf paint on '+palette);
    }
    if(kind==='heatmap'){
      const contrast=await pane.locator('[data-mark="heatmap"]').evaluateAll(cells=>{
        const luminance=el=>getComputedStyle(el).fill.match(/\d+/g).slice(0,3).reduce((total,value,i)=>{
          const c=Number(value)/255;
          return total+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
        },0);
        return cells.map(cell=>{
          const a=luminance(cell.querySelector('rect')),b=luminance(cell.querySelector('text'));
          return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        });
      });
      assert.ok(contrast.length&&Math.min(...contrast)>=4.5,palette+' heatmap label contrast');
    }
  }
  assert.equal(nodeCaps.size,4);
  assert.equal(taskPaints.size,4);
  assert.equal(manualPaints.size,4);
  await go(miami,'cards-bubble');
  await choose('miami-night');
  await go(miami,'cards-pie');
  await choose('miami-day');
  await miami.locator('.mi-pie-center').waitFor();
  await miami.locator('.mm-compare').selectOption('cards-bubble');
  assert.deepEqual(await miami.locator('.mm-stage').evaluateAll(panes=>panes.map(el=>
    getComputedStyle(el).getPropertyValue('--mm-ink').trim())),['#103e4b','#103e4b']);
  await choose('ocean');
  assert.equal(await miami.locator('.mi-pie-center').count(),0);
  const themed=await save(miami,false);
  assert.deepEqual(themed.datasets,original.datasets);
  assert.equal(themed.datasetThemes.cards,'ocean@1.0.0');
  assert.equal(themed.datasetThemes.homes,'miami-night@1.0.0');
  await end();
  const reopenedThemes=await open();
  await go(reopenedThemes,'free');
  assert.equal(await reopenedThemes.locator('.mm-node-graph').getAttribute('data-palette'),'ocean');
  await go(reopenedThemes,'homes-scatter');
  assert.equal(await reopenedThemes.locator('.mm-stage').first().getAttribute('data-palette'),'miami-night');
  await end();
  await cp(join(root,'maps','studio.html'),html);
  console.log('Four landscape themes and Miami day and night rendered all chart kinds and preserved the data.');
  await checkCommands(await open(),save);
  await end();
  await checkCommandsReload(await open());
  await end();
  await cp(join(root,'maps','studio.html'),html);
  await checkLineNotes(await open(),save);
  await end();
  await checkLineNotesReload(await open());
  await end();
  await writeFile(html,serializeDocument(threeSeries(original)));
  await checkThreeSeries(await open(),save);
  await end();
  await cp(join(root,'maps','studio.html'),html);
  for(const verify of [checkBubbleRouting,checkPointGroups,checkPieLabels,checkBarResize,checkSelection,checkNavigation,checkRelationGestures,checkDetails]){
    await verify(await open());
    await end();
  }
  await checkDelete(await open(),save);
  await end();
  const deleted=await open();
  assert.equal(await deleted.locator('article.node').count(),5);
  await go(deleted,'cards-bubble');
  assert.equal(await deleted.locator('[data-link-id]').count(),7);
  assert.equal(await deleted.locator('[data-mark="pie"]').count(),5);
  await end();
  await cp(join(root,'maps','studio.html'),html);
  const extra=await open();
  await checkExtension(extra);
  await end();
  const page=await open();
  for(const width of [380,850]){
    await page.setViewportSize({width,height:720});
    for(const v of original.views){
      await go(page,v.id);
      if(v.kind==='nodeGraph')await page.locator('article.node').first().waitFor();
      else await page.locator('[data-chart="'+v.kind+'"] [data-mark]').first().waitFor();
      const fits=await page.evaluate(()=>{
        const right=document.querySelector('.mm-head [aria-label="保存"]').getBoundingClientRect().right;
        const nav=document.querySelector('.mm-tabs');
        return right<=innerWidth && [...nav.children].every(el=>el.clientWidth>=el.scrollWidth-1);
      });
      assert.ok(fits,'clipping at '+v.id+' '+width);
      assert.equal(await page.locator('.mm-message.is-error').count(),0,v.id);
    }
  }
  console.log(original.views.length+' views passed at narrow and desktop widths');
  await go(page,original.active);
  await checkPoints(page);
  await checkStatistics(page);
  await checkPlanning(page);
  const resizedBar=await checkWorkspace(page);
  await end();
  const reopened=await open();
  await checkReopen(reopened,resizedBar);
  await checkAuthoring(reopened);
  assert.deepEqual(errors,[]);
} finally {
  await end();
  await rm(work,{recursive:true,force:true});
}
