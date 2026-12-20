import assert from 'node:assert/strict';
import {bubbleRoutes} from '../../src/bubble-routing.ts';

// Use Chrome's independent path measurement to catch collisions introduced by
// the final port distribution, including multi-bend detours and long spans.
export async function verifyClearance(page,count=25){
  let seed=123;
  const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const fixtures=Array.from({length:count},()=>{
    const dots=[];
    while(dots.length<7){
      const d={x:90+random()*670,y:56+random()*156,radius:10+random()*12,ports:[],row:{id:String(dots.length)}};
      if(dots.every(m=>Math.hypot(m.x-d.x,m.y-d.y)>=m.radius+d.radius+28))dots.push(d);
    }
    const links=Array.from({length:10},(_,j)=>({id:String(j),source:String(j%7),direction:'directed',
      target:String((j+1+Math.floor(random()*6))%7),label:'',dataset:'fixture'}));
    const paths=bubbleRoutes(dots,links,{}, {left:60,top:32,right:804,bottom:239});
    return {dots,paths:[...paths.values()]};
  });
  const failures=await page.evaluate(cases=>{
    const line=document.createElementNS('http://www.w3.org/2000/svg','path');
    const failures=[];
    cases.forEach(({dots,paths},i)=>paths.forEach((d,j)=>{
      line.setAttribute('d',d);
      const length=line.getTotalLength();
      for(let s=0;s<=length;s+=2){
        const {x,y}=line.getPointAtLength(s);
        if(x<60||x>804||y<32||y>239||dots.some(n=>Math.hypot(x-n.x,y-n.y)<n.radius-.01)){
          failures.push({i,j,x,y});break;
        }
      }
    }));
    return failures;
  },fixtures);
  assert.deepEqual(failures,[]);
  console.log(count*10+' generated paths cleared all bubble interiors and stayed within the plot.');
}

// This check intentionally does not import the application router or color allocator.
// Probe the visible stroke, CSS colors and marker passed to Chrome's SVG renderer.
function routingMetrics(chart) {
  const all=selector=>Array.from(chart.querySelectorAll(selector));
  const at=(path,d)=>{const {x,y}=path.getPointAtLength(d);return {x,y}};
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const dots=Object.fromEntries(all('.st-dot').map(circle=>{
    const owner=circle.closest('[data-key]');
    return [owner.dataset.key,{x:circle.cx.baseVal.value,y:circle.cy.baseVal.value,r:circle.r.baseVal.value}];
  }));
  const values=Object.fromEntries(all('[data-mark="bubble"]').map(mark=>[mark.dataset.key,mark.getAttribute('aria-label')]));
  const links=all('[data-link-id]').map(group=>{
    const owner=group.closest('[data-source]');
    const path=group.querySelector('path:last-child'), hit=group.querySelector('path[stroke="transparent"]');
    const style=getComputedStyle(path), marker=path.getAttribute('marker-end')?.match(/#([^)]*)/);
    const tip=marker&&document.getElementById(marker[1])?.querySelector('path,polygon');
    const length=path.getTotalLength(),samples=Math.ceil(length/2);
    const trace=Array.from({length:samples+1},(_,i)=>at(path,i*length/samples));
    const [source,target]=JSON.parse(owner.dataset.source);
    return {id:group.dataset.linkId,source,target,direction:group.dataset.direction,kind:group.dataset.edgeKind,
      d:path.getAttribute('d'),length,trace,stroke:style.stroke,
      hit:!!hit&&hit.getAttribute('d')===path.getAttribute('d')&&parseFloat(getComputedStyle(hit).strokeWidth)>=8,
      dash:style.strokeDasharray,marker:marker?.[1],arrow:tip?getComputedStyle(tip).fill:null};
  });
  const ports=[];
  for(const edge of links){
    for(const [id,points] of [[edge.source,edge.trace],[edge.target,[...edge.trace].reverse()]]){
      const p=points[0],q=points[1],dot=dots[id];
      const radius=Math.max(...Object.values(dots).filter(d=>distance(d,dot)<.01).map(d=>d.r));
      const cosine=((p.x-dot.x)*(q.x-p.x)+(p.y-dot.y)*(q.y-p.y))/(distance(p,dot)*distance(p,q));
      ports.push({id,link:edge.id,p,cosine,radius,gap:distance(p,dot)-radius});
    }
  }
  const gaps=[];
  ports.forEach((a,i)=>ports.slice(i+1).forEach(b=>{
    if(distance(dots[a.id],dots[b.id])<.01)gaps.push({id:a.id,radius:a.radius,pair:[a.link,b.link],width:distance(a.p,b.p)});
  }));
  gaps.sort((a,b)=>a.width-b.width);
  // Independently sample the browser paths. A shared endpoint alone is not a crossing.
  const side=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
  function crosses(a,b) {
    for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){
      const p=a[i-1],q=a[i],u=b[j-1],v=b[j];
      if(Math.max(p.x,q.x)<Math.min(u.x,v.x)||Math.min(p.x,q.x)>Math.max(u.x,v.x)
         ||Math.max(p.y,q.y)<Math.min(u.y,v.y)||Math.min(p.y,q.y)>Math.max(u.y,v.y))continue;
      if(side(p,q,u)*side(p,q,v)<0&&side(u,v,p)*side(u,v,q)<0)return true;
    }
    return false;
  }
  const crossings=[];
  links.forEach((a,i)=>links.slice(i+1).forEach(b=>{
    if(crosses(a.trace,b.trace))crossings.push({pair:[a.id,b.id],same:a.stroke===b.stroke});
  }));
  let clearance=Infinity,closest='';
  for(const edge of links)for(const [id,dot] of Object.entries(dots)){
    if(!distance(dot,dots[edge.source])||!distance(dot,dots[edge.target]))continue;
    for(const p of edge.trace){
      const gap=distance(p,dot)-dot.r;
      if(gap<clearance){clearance=gap;closest=edge.id+' / '+id}
    }
  }
  const labels=all('[data-link-label]').filter(g=>getComputedStyle(g).visibility==='visible')
    .map(g=>({id:g.dataset.linkLabel,box:g.querySelector('.pt-hit').getBBox()}));
  const collisions=[];
  for(const {id,box:a} of labels){
    for(const [key,dot] of Object.entries(dots)){
      const dx=Math.max(a.x-dot.x,0,dot.x-a.x-a.width),dy=Math.max(a.y-dot.y,0,dot.y-a.y-a.height);
      if(Math.hypot(dx,dy)<dot.r-.01)collisions.push([id,key]);
    }
    for(const {id:other,box:b} of labels)if(id<other&&a.x<b.x+b.width&&b.x<a.x+a.width&&
      a.y<b.y+b.height&&b.y<a.y+a.height)collisions.push([id,other]);
  }
  return {dots,values,clearance,closest,labels:labels.length,collisions,
    links:links.map(({trace,...edge})=>edge),ports,gaps,crossings};
}

const studio={
  design:[6,20,50],process:[10,28,60],dev:[12,35,80],qa:[8,42,30],parts:[15,24,45],field:[5,31,24]
};
const teams={...studio,process:[10,28,45],dev:[14,37,80]};
const edge=(m,id)=>m.links.find(l=>l.id===id);

// Coordinates must retain their quantitative meaning even if axis limits change.
// Derive both scales and the area ratio from three unaffected observations.
function measurements(m,expected) {
  const {dots,values}=m,{design,field,parts}=dots;
  assert.deepEqual(Object.keys(dots).sort(),Object.keys(expected).sort());
  const dx=(parts.x-field.x)/10,dy=(field.y-design.y)/11;
  assert.ok(dx>0&&dy<0);
  for(const [id,[x,y,size]] of Object.entries(expected)){
    assert.ok(values[id].endsWith('人数 '+x+'人 · 完成任务 '+y+'项 · 经费 '+size+'万元'),values[id]);
    const d=dots[id];
    assert.ok(Math.abs(d.x-field.x-(x-5)*dx)<.01,id+' x moved off its scale');
    assert.ok(Math.abs(d.y-design.y-(y-20)*dy)<.01,id+' y moved off its scale');
    assert.ok(Math.abs(50*(d.r/design.r)**2-size)<.01,id+' area moved off its scale');
  }
}

function geometry(m,stage) {
  assert.equal(m.links.length,9,stage);
  assert.equal(m.links.filter(l=>l.direction==='directed').length,6,stage);
  for(const [id,source,target,direction] of [
    ['submit','dev','qa','directed'],['return','qa','dev','directed'],['joint','dev','qa','undirected']
  ]) {
    const l=edge(m,id);
    assert.deepEqual([l.source,l.target,l.direction],[source,target,direction],stage+' '+id);
  }
  assert.equal(new Set(['submit','return','joint'].map(id=>edge(m,id).d)).size,3,stage+' parallel paths');
  assert.equal(new Set(['submit','return','joint'].map(id=>edge(m,id).stroke)).size,3,stage+' parallel colors');
  for(const l of m.links){
    const tag=stage+' '+l.id;
    assert.ok(l.hit&&l.length>0&&Number.isFinite(l.length),tag+' hit area');
    assert.equal(l.dash==='none',l.direction==='directed',tag+' dash');
    assert.equal(!!l.marker,l.direction==='directed',tag+' marker');
    if(l.marker)assert.ok(l.arrow===l.stroke||l.arrow==='context-stroke',tag+' arrow '+l.arrow+' stroke '+l.stroke);
  }
  for(const {pair,same} of m.crossings)assert.ok(!same,stage+' same-color crossing '+pair.join(' / '));
  for(const port of m.ports){
    const tag=stage+' '+port.link+' at '+port.id;
    assert.ok(port.gap>=-.5&&port.gap<=5.01,tag+' contour gap '+port.gap);
    assert.ok(port.cosine>0,tag+' path turns inside the bubble');
  }
  for(const gap of m.gaps)assert.ok(gap.width+.05>=Math.min(8,.65*Math.max(gap.radius,1)),
    stage+' crowded '+gap.id+' ports '+gap.pair.join(' / ')+' at '+gap.width.toFixed(2)+'px');
}

function verify(m,expected,stage) {
  measurements(m,expected);
  geometry(m,stage);
  // Deliberately straight/orthogonal styles can cross a third point. Automatic
  // routes in these fixtures have enough room to clear all unrelated circles.
  assert.ok(m.clearance>=-.25,stage+' '+m.closest+' enters an unrelated bubble by '+(-m.clearance).toFixed(2)+'px');
}

export async function checkBubbleRouting(page) {
  await verifyClearance(page);
  const pick=page.locator('select[aria-label="全部视图"]');
  const bubble=page.locator('[data-figure="cards-bubble"]');
  const pie=page.locator('[data-figure="cards-pie"]');
  const compare=page.locator('.mm-compare');
  const input=page.locator('.mm-inline input');
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const undo=async()=>{await page.getByRole('button',{name:'撤销',exact:true}).click();await settle()};
  const dot=id=>bubble.locator('[data-key="'+id+'"] .st-dot');
  const blank=async()=>{await bubble.locator('svg.st-plot').click({position:{x:3,y:3}});await settle()};
  const center=async el=>{const b=await el.boundingBox();return [b.x+b.width/2,b.y+b.height/2]};
  const drag=async(el,dx,dy)=>{
    const [x,y]=await center(el);
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});await settle();
    const during=await measure();
    await page.mouse.up();await settle();
    return during;
  };
  const measure=async()=>bubble.evaluate(routingMetrics);
  const change=async (id,values)=>{
    await dot(id).click();
    for(const field of ['members','tasks','budget']){
      await input.press('Tab');
      assert.equal(await input.getAttribute('data-field'),field);
      if(field in values)await input.fill(String(values[field]));
    }
    await input.press('Enter');await blank();
  };
  const initial=await pick.inputValue(),viewport=page.viewportSize();
  await page.setViewportSize({width:906,height:901});
  await pick.selectOption('cards-bubble');await settle();
  const pair=await compare.inputValue();
  await compare.selectOption('cards-pie');await settle();
  const original=await measure();
  verify(original,studio,'studio');
  const legend=await bubble.locator('figcaption').innerText();
  assert.match(legend,/有向连线/);assert.match(legend,/无向连线/);

  // Reproduce the review viewport and values through the public editor.
  await change('dev',{members:14,tasks:37});await change('process',{budget:45});
  const baseline=await measure();
  verify(baseline,teams,'906 paired');
  assert.equal(baseline.labels,9,'All nine labels fit in the review viewport');
  assert.deepEqual(baseline.collisions,[]);
  assert.match(await pie.locator('figcaption').innerText(),/总计 274/);
  await bubble.locator('[data-key="link-drawing"]').press('Enter');await settle();
  assert.equal(await bubble.locator('[data-reconnect="drawing"] .edge-endpoint').count(),2);
  const selected=await measure();
  verify(selected,teams,'selected');
  assert.deepEqual(selected.dots,baseline.dots);
  await blank();
  const overlay=bubble.getByRole('button',{name:'叠加关系'});
  await overlay.click();await settle();
  const plain=await measure();
  assert.equal(plain.links.length,0);
  assert.deepEqual(plain.dots,baseline.dots);
  assert.deepEqual(plain.values,baseline.values);
  await undo();assert.deepEqual((await measure()).dots,baseline.dots);

  await page.getByRole('button',{name:'阅读模式'}).click();await settle();
  verify(await measure(),teams,'reading');
  assert.equal(await bubble.locator('.pt-connector,.edge-endpoint').count(),0);
  await page.getByRole('button',{name:'返回编辑'}).click();await settle();
  assert.deepEqual((await measure()).dots,baseline.dots);

  const unit=(baseline.dots.qa.x-baseline.dots.design.x)/2;
  const moving=await drag(dot('qa'),unit,0);
  const moved=await measure();
  for(const state of [moving,moved]){
    verify(state,{...teams,qa:[9,42,30]},'move');
    assert.notEqual(edge(state,'submit').d,edge(baseline,'submit').d);
  }
  assert.match(await pie.locator('figcaption').innerText(),/总计 274/);
  await undo();assert.deepEqual((await measure()).dots,baseline.dots);

  await dot('qa').click();
  const sizing=await drag(bubble.locator('.pt-resize'),4,4);
  const resized=await measure();
  const amount=Number(resized.values.qa.match(/经费 ([\d.]+)万元/)[1]);
  assert.ok(amount>30);
  for(const state of [sizing,resized]){
    verify(state,{...teams,qa:[8,42,amount]},'resize');
    assert.notEqual(edge(state,'return').d,edge(baseline,'return').d);
  }
  assert.ok((await pie.locator('[data-key="arc-测试组"]').getAttribute('aria-label')).includes(' · '+amount+' · '));
  await undo();assert.deepEqual((await measure()).dots,baseline.dots);

  const style=async(id,label,kind)=>{
    const path=bubble.locator('[data-link-id="'+id+'"] path:last-child');
    const p=await path.evaluate(el=>{
      for(const t of [.17,.83,.25,.75,.35,.65,.5]){
        const point=el.getPointAtLength(el.getTotalLength()*t).matrixTransform(el.getScreenCTM());
        if(el.parentElement.contains(document.elementFromPoint(point.x,point.y)))return [point.x,point.y];
      }
      throw Error('No exposed interactive segment for '+el.parentElement.dataset.linkId);
    });
    await page.mouse.click(...p,{button:'right'});
    await page.getByRole('menuitem',{name:'修改连线线型'}).hover();
    await page.getByRole('menuitemradio',{name:label,exact:true}).click();
    await settle();
    const state=await measure();
    assert.equal(edge(state,id).kind,kind);
    assert.deepEqual(state.dots,baseline.dots);
    geometry(state,label);
    return state;
  };
  await style('drawing','折线','orthogonal');
  await undo();
  await style('drawing','直线','straight');
  const forced=await style('logistics','直线','straight');
  assert.ok(forced.crossings.some(c=>c.pair.includes('drawing')&&c.pair.includes('logistics')),
    'fixture must exercise a real crossing');
  await undo();await undo();

  await change('qa',{budget:0});
  verify(await measure(),{...teams,qa:[8,42,0]},'zero radius');
  await undo();
  await change('qa',{budget:1});
  verify(await measure(),{...teams,qa:[8,42,1]},'small radius');
  await change('qa',{members:14,tasks:37});
  const overlap=await measure();
  verify(overlap,{...teams,qa:[14,37,1]},'coincident');
  assert.deepEqual([overlap.dots.qa.x,overlap.dots.qa.y],[overlap.dots.dev.x,overlap.dots.dev.y]);
  const shared=bubble.locator('[data-point-group="exact"]');
  assert.ok(await shared.isVisible());
  assert.match(await shared.textContent(),/2\s*点重合/);
  await undo();await undo();await undo();
  assert.deepEqual((await measure()).dots,baseline.dots);

  for(const width of [390,520,1280]){
    await page.setViewportSize({width,height:825});await settle();
    const state=await measure();
    verify(state,teams,width+'px');
    assert.ok(state.labels>0);
    assert.deepEqual(state.collisions,[],width+'px overlapping label hitboxes');
  }
  await page.setViewportSize({width:906,height:901});await settle();
  await undo();await undo();await undo();
  verify(await measure(),studio,'restored');
  if(pair!=='cards-pie')await undo();
  assert.equal(await compare.inputValue(),pair);
  await pick.selectOption(initial);
  if(viewport)await page.setViewportSize(viewport);
  await settle();
  console.log('Bubble routing verified from rendered SVG: reciprocal links, crossing colors, ports, positions, budgets, resize, undo, coincident and narrow layouts.');
}
