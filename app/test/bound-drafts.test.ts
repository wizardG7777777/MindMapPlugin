import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { bindFile, type BindingTransport } from '../scripts/bind-file.ts';
import { starterChart } from '../scripts/chart-file.ts';
import { draftStore } from '../scripts/draft-store.ts';
import { serializeDocument } from '../src/document-codec.ts';
import { RELEASE } from '../src/model.ts';
import { preboundFile } from '../src/prebound-file.ts';

async function fixture(t:TestContext) {
  const dir = await mkdtemp(join(tmpdir(),'mindmap-drafts-'));
  const home = join(dir,'home');
  const previous = process.env.MINDMAP_DATA_HOME;
  process.env.MINDMAP_DATA_HOME = home;
  t.after(async () => {
    if (previous === undefined) delete process.env.MINDMAP_DATA_HOME;
    else process.env.MINDMAP_DATA_HOME = previous;
    await rm(dir,{ recursive:true, force:true });
  });
  const source = serializeDocument(starterChart('草稿', {
    scripts:['runtime/'+RELEASE+'/app.js'], css:['runtime/'+RELEASE+'/app.css'],
  }));
  const path = join(dir,'笔记 #1.html');
  await writeFile(path,source);
  return {dir,home,path,source};
}

async function bind(t:TestContext,path:string,transport:BindingTransport = 'http') {
  const session = await bindFile(path,transport);
  t.after(session.close);
  const params = new URLSearchParams(new URL(session.url).hash.slice(1));
  const local = 'http://127.0.0.1:' + params.get('port');
  const secret = params.get('mindmap-session')!;
  const headers = {
    Origin:transport === 'file' ? 'null' : local,
    Authorization:'Bearer '+secret,
    'X-MindMap-File':encodeURIComponent(pathToFileURL(await realpath(path)).href),
    'Content-Type':'application/json',
  };
  const request = (method:string,body?:unknown,extra?:Record<string,string>) => fetch(local+'/drafts',{
    method, headers:{...headers,...extra}, body:JSON.stringify(body),
  });
  const list = async () => {
    const res = await request('GET');
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    return await res.json() as {id:string;base:string;data:string;updated:number}[];
  };
  return {request,list,secret,local,headers};
}

const draft = (text = '内容') => ({id:randomUUID(),base:'baseline',data:JSON.stringify({notes:text})});

test('bound drafts survive rebind and external edits, remain separate by path and tab, and never write HTML',async t=>{
  const {path,source,home,dir} = await fixture(t);
  const one = await bind(t,path);
  assert.deepEqual(await one.list(),[]);
  const a = draft('内容甲'), b = draft('内容乙');
  assert.equal((await one.request('PUT',a)).status,204);
  assert.equal(await readFile(path,'utf8'),source);
  assert.deepEqual((await readdir(dir)).sort(),['home','笔记 #1.html']);
  const changed = source.replace('草稿','外部修改');
  await writeFile(path,changed);
  const two = await bind(t,path,'file');
  assert.notEqual(one.local,two.local);
  const [saved] = await two.list();
  assert.ok(saved.updated > 0);
  assert.deepEqual(saved,{...a,updated:saved.updated});
  const edited = {...a,data:JSON.stringify({notes:'甲修改'})};
  const responses = await Promise.all([one.request('PUT',edited),two.request('PUT',b)]);
  assert.deepEqual(responses.map(r=>r.status),[204,204]);
  const all = await one.list();
  assert.equal(all.length,2);
  const latest = all.find(row=>row.id===a.id)!;
  assert.equal(latest.data,edited.data);
  assert.ok(latest.updated > saved.updated);
  assert.equal((await two.request('DELETE',{id:a.id,updated:saved.updated})).status,412);
  const other = join(dir,'other','笔记 #1.html');
  await mkdir(join(dir,'other'));
  await writeFile(other,source);
  const three = await bind(t,other);
  assert.deepEqual(await three.list(),[]);
  assert.equal((await three.request('DELETE',{id:a.id})).status,204);
  assert.equal((await two.list()).length,2);
  assert.equal((await one.request('DELETE',{id:a.id,updated:latest.updated})).status,204);
  assert.deepEqual((await two.list()).map(d=>d.id),[b.id]);
  assert.equal(await readFile(path,'utf8'),changed);
  const [bucket] = await readdir(join(home,'drafts'));
  assert.match(bucket,/^[a-f0-9]{64}$/);
  const remaining = all.find(row=>row.id===b.id)!;
  assert.deepEqual(await readdir(join(home,'drafts',bucket)),[b.id+'.'+remaining.updated+'.json']);
});

test('draft requests require the same authorization, document and allowed origin, and reject session URLs',async t=>{
  const {path} = await fixture(t);
  const {request,secret,list} = await bind(t,path);
  const options = await request('OPTIONS');
  assert.equal(options.status,204);
  assert.match(options.headers.get('access-control-allow-methods')!,/DELETE/);
  const refused:Record<string,string>[] = [{Authorization:''},{'X-MindMap-File':'different'},{Origin:'https://example.org'}];
  for (const headers of refused) {
    assert.equal((await request('GET',undefined,headers)).status,403);
    assert.equal((await request('PUT',draft(),headers)).status,403);
    assert.equal((await request('DELETE',{id:randomUUID()},headers)).status,403);
  }
  const good = draft();
  assert.equal((await request('PUT',good)).status,204);
  for (const change of [{data:'bad JSON'},{base:''},{id:'../file'},{data:JSON.stringify(secret)},
    {data:JSON.stringify('file:///note.html#mindmap-session='+'a'.repeat(64))}]){
    assert.equal((await request('PUT',{...good,...change})).status,422);
  }
  assert.equal((await request('DELETE',{id:'../file'})).status,422);
  assert.deepEqual((await list()).map(d=>d.data),[good.data]);
});

test('a full draft directory rejects new tabs without evicting existing work and still allows updates',async t=>{
  const {path} = await fixture(t);
  const store = draftStore(path,'test-capability');
  const drafts = Array.from({length:32},()=>draft());
  for (const item of drafts) assert.equal(store.update('PUT',JSON.stringify(item)),204);
  const extra = draft();
  assert.equal(store.update('PUT',JSON.stringify(extra)),507);
  assert.equal(store.update('PUT',JSON.stringify({...drafts[0],data:'{}'})),204);
  assert.equal(store.list().length,32);
  assert.equal(store.update('DELETE',JSON.stringify({id:drafts[0].id})),204);
  assert.equal(store.update('PUT',JSON.stringify(extra)),204);
});

test('a fresh editor can restore a draft after service restart and interrupted cleanup',async t=>{
  const {path,home} = await fixture(t);
  const first = await bindFile(path,'http');
  const item = {...draft(),updated:0};
  try {
    await preboundFile(first.url)!.drafts!.put(item);
  } finally { first.close(); }
  const [bucket] = await readdir(join(home,'drafts'));
  const dir = join(home,'drafts',bucket);
  // A crash between publication and cleanup can leave an older version,
  // or a partial temporary write from a different tab.
  await writeFile(join(dir,item.id+'.1.json'),JSON.stringify({...item,updated:1,data:'{}'}));
  await writeFile(join(dir,randomUUID()+'.tmp'),'{');
  await writeFile(join(dir,randomUUID()+'.2.json'),'{');
  const next = await bindFile(path,'http');
  t.after(next.close);
  const client = preboundFile(next.url)!.drafts!;
  const rows = await client.list();
  assert.equal(rows.length,1);
  assert.ok(rows[0].updated > 1);
  assert.equal(rows[0].data,item.data);
  await client.remove(item.id,rows[0].updated);
  assert.deepEqual(await client.list(),[]);
});

test('unavailable draft storage does not interrupt bound document reads',async t=>{
  const {path,home,source} = await fixture(t);
  await writeFile(home,'not a directory');
  const {request,local,headers} = await bind(t,path);
  assert.equal((await request('PUT',draft())).status,503);
  const response = await fetch(local+'/document',{headers});
  assert.equal(response.status,200);
  assert.equal((await response.json() as {source:string}).source,source);
});
