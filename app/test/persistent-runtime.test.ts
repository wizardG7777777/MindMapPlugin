import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {RELEASE} from '../src/model.ts';
import {parseDocument,serializeDocument} from '../src/document-codec.ts';
import {starterChart} from '../scripts/chart-file.ts';
import {migrate,inspect} from '../scripts/document-resources.ts';
import {dataHome,installRuntime,installTheme,listThemes,manageTheme,references,verifyShared} from '../scripts/resource-store.ts';
import {checkTheme,setDatasetTheme,selectedTheme,type ThemePack} from '../src/theme-pack.ts';
import {embedImages,embeddedResources,imageSources} from '../src/portable.ts';
import {prepareCopy} from '../src/browser-files.ts';
import {DocumentHistory} from '../src/document-engine.ts';

const fixture=()=>starterChart('独立文档',references(join(tmpdir(),'runtime',RELEASE)));
const theme:ThemePack={id:'plum',base:'sky',version:'2.1.0',name:'梅',
  colors:['#882266','#112233','#112233','#112233','#112233','#112233','#112233','#112233']};

test('independent user storage on each platform, including the XDG fallback',()=>{
  assert.equal(dataHome('win32',{LOCALAPPDATA:tmpdir()}),join(tmpdir(),'MindMap'));
  assert.equal(dataHome('darwin',{},tmpdir()),join(tmpdir(),'Library','Application Support','MindMap'));
  assert.equal(dataHome('linux',{XDG_DATA_HOME:tmpdir()}),join(tmpdir(),'mindmap'));
  assert.equal(dataHome('linux',{XDG_DATA_HOME:'relative'},tmpdir()),join(tmpdir(),'.local/share/mindmap'));
  assert.throws(()=>dataHome('linux',{MINDMAP_DATA_HOME:'./temp'}));
});
test('third-party themes are bounded data and cannot supply executable or arbitrary style content',()=>{
  for(const change of [{id:'../up'},{id:'con'},{version:'..'},{base:'bad'},{colors:['#fff']},
    {tokens:{'nt-cap':'url(bad)'}},{tokens:{position:'#445566'}},{script:'x'}]){
    assert.throws(()=>checkTheme({...theme,...change} as ThemePack));
  }
});
test('a pinned theme survives removal and coexists with a later version',t=>{
  const work=mkdtempSync(join(tmpdir(),'theme-'));
  const prev=process.env.MINDMAP_DATA_HOME;
  process.env.MINDMAP_DATA_HOME=work;
  t.after(()=>{if(prev)process.env.MINDMAP_DATA_HOME=prev;else delete process.env.MINDMAP_DATA_HOME;rmSync(work,{recursive:true});});
  installTheme(theme);
  assert.throws(()=>installTheme({...theme,name:'不同内容'}));
  installTheme({...theme,version:'3.0.0'});
  const doc=fixture();
  doc.themes=listThemes();
  setDatasetTheme(doc,doc.views[0].dataset,theme);
  const source=serializeDocument(doc);
  manageTheme('remove','plum@2.1.0');
  assert.equal(listThemes().length,1);
  const reopened=parseDocument(source);
  assert.deepEqual(selectedTheme(reopened,reopened.views[0]),theme);
  assert.throws(()=>parseDocument(source.replace('plum@2.1.0','plum@4.0.0')));
});
test('portable URLs survive editing and copy without leaking a temporary address or accepting a mismatched pair',()=>{
  const doc=fixture();
  doc.resources=embeddedResources('YQ==','Yg==');
  const history=new DocumentHistory(doc);
  history.apply(d=>{d.title='修改'});
  assert.equal(doc.title,'独立文档');
  prepareCopy(history.current,'file:///tmp/shared.html','http://127.0.0.1:1/test');
  const saved=serializeDocument(history.current);
  assert.ok(!saved.includes('127.0.0.1'));
  assert.deepEqual(parseDocument(saved).resources,doc.resources);
  history.undo();
  assert.equal(history.current.title,'独立文档');
  assert.throws(()=>parseDocument(saved.replace('data:text/css','data:text/html')));
  assert.throws(()=>parseDocument(saved.replace('YQ==','!')));
});
test('portable Markdown retains reference images in hidden notes, ignores code, and drops the local base',async()=>{
  const doc=fixture();
  doc.assetBase='file:///private/';
  doc.datasets[0].rows[0].values.notes='![a][id]\n\n[id]: img.png\n\n`![skip](skip.png)`';
  assert.deepEqual(imageSources(doc),['img.png']);
  await embedImages(doc,async()=> 'data:image/png;base64,YQ==');
  assert.equal(doc.assetBase,undefined);
  assert.deepEqual(parseDocument(serializeDocument(doc)).images,doc.images);
});
test('migration preserves a trusted old runtime, verifies copies and refuses collisions and overwrites',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mindmap-versions-'));
  const prev=process.env.MINDMAP_DATA_HOME;
  process.env.MINDMAP_DATA_HOME=join(dir,'shared');
  t.after(()=>{if(prev)process.env.MINDMAP_DATA_HOME=prev;else delete process.env.MINDMAP_DATA_HOME;rmSync(dir,{recursive:true});});
  const version='1.0.0-alpha.67';
  const old=join(dir,'runtime',version);
  mkdirSync(old,{recursive:true});
  const seed=(value:string)=>{
    const files=Object.fromEntries(['app.js','app.css'].map(f=>{
      writeFileSync(join(old,f),value);
      return [f,{bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')}];
    }));
    writeFileSync(join(old,'manifest.json'),JSON.stringify({release:version,files}));
  };
  seed('original');
  const doc=fixture();
  doc.resources=references(old);
  const input=join(dir,'老文档 #1.html'),copy=join(dir,'保留版.html');
  const source=serializeDocument(doc);
  writeFileSync(input,source);
  assert.throws(()=>migrate(input,copy),/runtime-dir/);
  migrate(input,copy,old);
  assert.equal(inspect(copy).mode,'shared');
  assert.throws(()=>migrate(input,copy));
  seed('conflict');
  assert.throws(()=>installRuntime(version,old),/同版本/);
  assert.equal(readFileSync(join(verifyShared(version),'app.js'),'utf8'),'original');
  assert.equal(readFileSync(input,'utf8'),source);
  rmSync(old,{recursive:true});
  assert.equal(inspect(copy).valid,true);
  assert.equal(inspect(input).valid,false);
  writeFileSync(input+'.bak','existing backup');
  assert.throws(()=>migrate(input,{inPlace:true}),/EEXIST/);
  assert.equal(readFileSync(input,'utf8'),source);
  assert.equal(readFileSync(input+'.bak','utf8'),'existing backup');
});
