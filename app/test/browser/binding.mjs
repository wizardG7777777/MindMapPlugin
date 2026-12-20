// This test exercises the UI under injected outages. For the independent Windows
// host reachability test, run the two-process handoff in skills/mindmap-open.
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import { launchBrowser } from './launch.mjs';
import {RELEASE,parseGraph} from '../../src/model.ts';
import {parseDocument,serializeDocument} from '../../src/document-codec.ts';
import {openEditable,checkBinding} from '../../scripts/open-editable.ts';

const root=fileURLToPath(new URL('../../../dist/html/',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'mm-session-'));
const browser=await launchBrowser();
async function testFile(base,mode) {
  const target=join(dir,'maps',base+'-'+mode+'.html');
  await cp(join(root,'maps',base+'.html'),target);
  const original=await readFile(target,'utf8');
  const {panel,close}=await openEditable(target);
  const page=await browser.newPage({viewport:{width:mode==='lost'?380:906,height:800}});
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  let outage=mode==='startup'||mode==='conflict'||mode==='expired';
  let writes=0, refused=false;
  const isV3=base==='studio';
  const button=name=>page.getByRole('button',{name,exact:true});
  const status=page.locator('.binding-problem');
  const retry=button('重试连接');
  const save=button('保存');
  const ready=async()=>{await (isV3?page.locator('.mm-title'):page.locator('article.node').first()).waitFor()};
  const pickCount=()=>page.evaluate(()=>window.pickCount);
  const label=isV3?page.locator('.mm-title'):page.locator('.node-heading .title').first();
  async function edit(value) {
    await label.click();
    const field=page.locator(isV3?'.mm-inline input':'.node-heading textarea').first();
    await field.fill(value);
    if(isV3)await field.press('Enter');
    else await page.mouse.click(112,96);
    assert.equal((await label.innerText()).trim(),value);
  }
  const saved=async (action)=>{
    const event=page.waitForEvent('console',{predicate:m=>m.text().includes('"reason":"saved"')});
    const start=writes;await action();await event;await ready();
    assert.equal(writes,start+1);
    assert.equal(await status.count(),0);
    const bytes=await readFile(target,'utf8');
    const written=isV3?parseDocument(bytes):parseGraph(bytes,false).graph;
    assert.equal(isV3?written.views.find(v=>v.id===written.active).name:written.nodes[0].title,'断线期间的草稿');
    assert.ok(!bytes.includes('mindmap-session'));
    assert.equal(await pickCount(),0);
  };
  try {
    const port=new URLSearchParams(new URL(panel.target.url).hash.slice(1)).get('port');
    await checkBinding(port);
    await page.addInitScript(()=>{
      window.pickCount=0;
      window.showSaveFilePicker=async()=>{window.pickCount++;throw new DOMException('cancel','AbortError')};
    });
    await page.route('http://127.0.0.1:*/document',async route=>{
      const req=route.request();
      if (req.method()==='PUT') {
        writes++;
        if (mode==='write'&&!refused) {refused=true;return route.abort('timedout')}
      }
      if(outage) {
        if(mode==='expired')return route.fulfill({status:403,headers:{'access-control-allow-origin':'null'}});
        return route.abort('timedout');
      }
      return route.continue();
    });
    await page.goto(panel.target.url);
    await ready();
    if (mode==='lost'||mode==='write') {
      assert.equal(await status.count(),0);
      if (isV3)assert.equal(await save.getAttribute('data-save-mode'),'bound');
      await edit('在线修改');
      if(mode==='lost')outage=true;
      else await save.click();
    }
    await status.waitFor();
    const expected=mode==='expired'?'expired':'offline';
    assert.equal(await status.getAttribute('data-binding'),expected);
    await edit('断线期间的草稿');
    assert.ok(await status.isVisible());
    const prev=writes;
    if(mode!=='write') {
      await page.keyboard.press('Control+s');
      await page.waitForFunction(()=>!document.querySelector('.binding-problem button:disabled:not([aria-label])'));
      assert.equal(await pickCount(),0);
      assert.equal(writes,prev);
      assert.equal(await readFile(target,'utf8'),original);
      assert.ok(await status.isVisible());
    }
    if(mode==='expired') {
      assert.ok(await save.isDisabled());assert.equal(await retry.count(),0);
      await button('保存副本…').click();
      assert.equal(await pickCount(),1);
      assert.ok(await status.isVisible());
      assert.equal(await label.innerText(),'断线期间的草稿');
    } else if(mode==='conflict') {
      const doc=parseDocument(original);
      doc.title='外部已修改';
      const external=serializeDocument(doc);
      await writeFile(target,external);
      outage=false;await retry.click();
      await page.locator('[data-binding="changed"]').waitFor();
      assert.ok(await save.isDisabled());
      await page.keyboard.press('Control+s');
      assert.equal(await readFile(target,'utf8'),external);assert.equal(writes,0);
      assert.equal(await label.innerText(),'断线期间的草稿');
    } else {
      outage=false;
      if(mode==='write')await saved(()=>page.keyboard.press('Control+s'));
      else {
        await retry.click();
        await status.waitFor({state:'hidden'});
        assert.equal(await label.innerText(),'断线期间的草稿');
        assert.equal(await readFile(target,'utf8'),original);
        await saved(()=>save.click());
      }
    }
    assert.deepEqual(errors,[]);
    console.log(base,mode,'OK');
  }finally{await page.close();close()}
}
try{
  await mkdir(join(dir,'maps'));
  await cp(join(root,'runtime',RELEASE),join(dir,'runtime',RELEASE),{recursive:true});
  for(const mode of ['startup','lost','write','expired','conflict'])await testFile('studio',mode);
  await testFile('minimal','startup');
}finally{await browser.close();await rm(dir,{recursive:true,force:true})}
