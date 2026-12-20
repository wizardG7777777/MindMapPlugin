import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BoundFileHandle, FileSession, readSnapshot } from '../src/file-session.ts';
import { BindingConflict, bindingReason, recoverBinding, sameEntry } from '../src/binding-recovery.ts';
import { preboundFile, BindingError } from '../src/prebound-file.ts';
import { checkBinding, openEditable } from '../scripts/open-editable.ts';
import { reviewData } from '../scripts/review-data.ts';
import { serializeDocument } from '../src/document-codec.ts';

const source='<!doctype html>\n<html lang="zh-CN"><head><script defer src="app.js"></script></head><body>原图</body></html>\n';
function bridge():BoundFileHandle {
  return {name:'原图.html', queryPermission:async()=>'granted',requestPermission:async()=>'granted',
    getFile:async()=>({text:async()=>source,lastModified:1,size:source.length,revision:'r1'}),
    replaceIfCurrent:async()=>true};
}
test('startup recovery compares the original DOM, including relative resources and unseen text',async()=>{
  const handle=bridge();
  const entry=source.replace('defer ','defer="" ').replace('</body></html>\n','\n</body></html>');
  assert.ok(sameEntry(entry,source));
  assert.equal((await recoverBinding({handle,entry,reason:'offline'})).snapshot.revision,'r1');
  for(const changed of [entry.replace('原图','旧图'),entry.replace('app.js','new.js')])
    await assert.rejects(recoverBinding({handle,entry:changed,reason:'offline'}),BindingConflict);
});
test('restore a live binding only if its exact original revision still exists',async()=>{
  const handle=bridge();
  const baseline=await readSnapshot(handle);
  assert.equal((await recoverBinding({handle,baseline,reason:'offline'})).handle,handle);
  await assert.rejects(recoverBinding({handle,baseline:{...baseline,revision:'older'},reason:'offline'}),BindingConflict);
  handle.getFile=async()=>{throw new BindingError(true)};
  await assert.rejects(recoverBinding({handle,baseline,reason:'offline'}),e=>bindingReason(e)==='expired');
});
test('a lost acknowledgement does not cause implicit refresh or a second blind write',async()=>{
  const handle=bridge(),baseline=await readSnapshot(handle);
  let writes=0,failures=0;
  handle.replaceIfCurrent=async()=>{
    writes++;
    handle.getFile=async()=>({text:async()=>'new',lastModified:2,size:3,revision:'r2'});
    throw new BindingError();
  };
  const session=new FileSession(handle,baseline,()=>assert.fail('refreshed'),e=>{assert.equal(bindingReason(e),'offline');failures++});
  assert.equal(await session.save('new',Promise.resolve('granted')),false);
  assert.deepEqual([writes,failures],[1,1]);
  await assert.rejects(recoverBinding({handle,baseline,reason:'offline'}),BindingConflict);
});
test('host preflight checks both verbs without authorizing data reads or allowing arbitrary destinations',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mindmap-probe-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'本机.html');
  await writeFile(path,serializeDocument(await reviewData()));
  const service=await openEditable(path);
  t.after(service.close);
  const port=new URLSearchParams(new URL(service.panel.target.url).hash.slice(1)).get('port')!;
  await checkBinding(port);
  const response=await fetch('http://127.0.0.1:'+port+'/document',{headers:{Origin:'null'}});
  assert.equal(response.status,403);
  for(const p of ['0','080','65536','abc','1/path','1@localhost'])await assert.rejects(checkBinding(p),/绑定端口/);
  assert.ok(preboundFile(service.panel.target.url));
});
