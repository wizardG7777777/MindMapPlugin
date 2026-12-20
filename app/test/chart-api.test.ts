import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {charts,type Change} from '../scripts/chart-api.ts';
import {reviewData} from '../scripts/review-data.ts';
import {serializeDocument} from '../src/document-codec.ts';
import {DOCUMENT_FORMAT} from '../src/document.ts';
import {preboundFile} from '../src/prebound-file.ts';
import {openEditable} from '../scripts/open-editable.ts';
import {bindFile} from '../scripts/bind-file.ts';
import {readSnapshot} from '../src/file-session.ts';

async function fixture(t:TestContext,source:string){
  const dir=await mkdtemp(join(tmpdir(),'chart-api-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'本地 图表 #1.html');
  await writeFile(file,source);
  return file;
}
test('watch confirmation requires an authenticated version check, not a launch or snapshot read',{timeout:5000},async t=>{
  const path=await fixture(t,serializeDocument(await reviewData()));
  const session=await bindFile(path);
  t.after(session.close);
  let watching=false;
  void session.watching.then(()=>{watching=true;});
  await charts.check(new URLSearchParams(new URL(session.url).hash.slice(1)).get('port')!);
  assert.equal(watching,false);
  const handle=preboundFile(session.url)!;
  await readSnapshot(handle);
  assert.equal(watching,false);
  await readSnapshot(handle);
  await session.watching;
  assert.equal(watching,true);
});

test('read, transactional update, full save and direct HTML share the same document',async t=>{
  const doc=await reviewData();
  const path=await fixture(t,serializeDocument(doc));
  const read=charts.read(path);
  assert.equal(read.format,DOCUMENT_FORMAT);
  const result=charts.update(path,{revision:read.revision,changes:[
    {op:'replace',path:'/title',value:'团队协作'},
    {op:'add',path:'/views/0/palette',value:'forest'},
    {op:'replace',path:'/datasets/0/rows/0/values/title',value:'测试组'},
    {op:'replace',path:'/relations/0/label',value:'测试关系'},
  ]});
  assert.notEqual(result.revision,read.revision);
  assert.throws(()=>charts.save(path,read),/文件已变化/);
  const changed=charts.read(path);
  assert.deepEqual(changed,result);
  if(changed.chart.format!==DOCUMENT_FORMAT)assert.fail();
  assert.equal(changed.chart.views[0].palette,'forest');
  assert.equal(changed.chart.datasets[0].rows[0].values.title,'测试组');
  assert.equal(changed.chart.relations[0].label,'测试关系');
  changed.chart.title='完整保存';
  charts.save(path,changed);
  assert.equal(charts.read(path).chart.title,'完整保存');
  assert.ok(charts.validate(path).valid);
  const view=await charts.open(path,true);
  assert.equal(new URL(view.url).protocol,'file:');
  assert.equal(new URL(view.url).hash,'');
  charts.close(view);
});

test('rejected edits leave no partial changes, even with a valid first operation',async t=>{
  const source=serializeDocument(await reviewData());
  const path=await fixture(t,source);
  const {revision}=charts.read(path);
  const bad:Change[]=[
    {op:'remove',path:'/active'}, {op:'replace',path:'/views/0/palette',value:'unknown'},
    {op:'add',path:'/views/0/__proto__/id',value:'x'}, {op:'add',path:'/views/0/constructor',value:{}},
    {op:'remove',path:'/views/999'}, {op:'remove',path:'/views/length'},
    {op:'replace',path:'/resources/scripts/0',value:'./runtime/bad/app.js'},
    {op:'replace',path:'/relations/0/source',value:'missing'}
  ];
  for(const change of bad){
    assert.throws(()=>charts.update(path,{revision,changes:[{op:'replace',path:'/title',value:'失效'},change]}));
    assert.equal(await readFile(path,'utf8'),source);
  }
  assert.throws(()=>charts.save(path,{revision:'',chart:charts.read(path).chart}),/文件已变化/);
  await writeFile(path,'invalid');
  assert.equal(charts.validate(path).valid,false);
  assert.throws(()=>charts.read(path));
});

test('legacy graphs retain their native format, positions, directions and runtime on write',async t=>{
  for(const name of ['context-menu-editing/shape-fixture','undirected-edges/mixed']){
    const source=await readFile(new URL('../../verification/'+name+'.html',import.meta.url),'utf8');
    const path=await fixture(t,source);
    const {chart,revision,format}=charts.read(path);
    if(chart.format===DOCUMENT_FORMAT)assert.fail();
    chart.nodes[0].title='新标题';
    const out=charts.update(path,{revision,changes:[{op:'replace',path:'/nodes/0/title',value:'新标题'}]});
    assert.equal(out.format,format);
    assert.deepEqual(out.chart,chart);
    assert.ok(charts.validate(path).valid);
  }
});

test('CLI and browser revisions interoperate, reject a concurrent writer and observe external edits',{timeout:8000},async t=>{
  const path=await fixture(t,serializeDocument(await reviewData()));
  const session=await openEditable(path);
  t.after(session.close);
  const handle=preboundFile(session.panel.target.url)!;
  const baseline=await readSnapshot(handle);
  const read=charts.read(path);
  assert.equal(baseline.revision,read.revision);
  const changed=charts.update(path,{revision:read.revision,changes:[{op:'replace',path:'/title',value:'命令行修改'}]});
  assert.equal(await handle.replaceIfCurrent(baseline,baseline.source),false);
  const fresh=await readSnapshot(handle);
  assert.equal(fresh.revision,changed.revision);
  assert.ok(await handle.replaceIfCurrent(fresh,baseline.source));
  assert.throws(()=>charts.save(path,changed),/文件已变化/);
  const external=await reviewData();
  external.title='外部编辑器';
  const seen=new Promise<void>(resolve=>{
    const stop=charts.watch(path,event=>{if('chart' in event&&event.chart.title===external.title)resolve()});
    t.after(stop);
  });
  await writeFile(path,serializeDocument(external));
  await seen;
});
