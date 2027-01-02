import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { chartFile,decode,encode,requireHTML,type Chart } from './chart-file.ts';
import { bundledRuntime,dataHint,deploy,installRuntime,listThemes,references,releaseOf,sharedDirectory,updateIndex,verifyShared } from './resource-store.ts';
import { accessDenied, failureDetails } from './cli-errors.ts';
import {prepareRegistration,registerFile} from './service-files.ts';
import { RELEASE } from '../src/model.ts';
import { DOCUMENT_FORMAT } from '../src/document.ts';
import { parseDocument,fromGraph } from '../src/document-codec.ts';
import { embedded, embeddedResources,embedImages,imageType } from '../src/portable.ts';
import { includeThemes,selectedTheme,themeKey,retainUsedThemes } from '../src/theme-pack.ts';

const local=(ref:string,path:string)=>{
  const url=new URL(ref,pathToFileURL(path));
  if(url.protocol!=='file:'||url.host)return;
  return fileURLToPath(url);
};
export function inspect(input:string) {
  const file=chartFile(input);
  const {chart,format}=file.read();
  const version=releaseOf(chart.resources);
  const portable=embedded(chart.resources);
  let failure;
  const refs=portable?[]:[...chart.resources.scripts,...chart.resources.css].map(ref=>{
    const path=local(ref,file.path);
    let exists=false;
    try { exists=!!path&&existsSync(path); }
    catch(error) {
      if(!accessDenied(error))throw error;
      failure=failureDetails(error,'inspect resources');
    }
    return {path:path??ref,exists};
  });
  const shared=!portable&&isDeepStrictEqual(chart.resources,references(sharedDirectory(version)));
  if(shared)try{verifyShared(version);}catch(e){
    failure={...failureDetails(e,'runtime inspect'),hint:accessDenied(e)?dataHint:undefined};
  }
  const themes=chart.format===DOCUMENT_FORMAT?[...new Set(chart.views.map(v=>themeKey(selectedTheme(chart,v))))]:[];
  return {file:file.path,format,version,mode:portable?'standalone':shared?'shared':'external',
    themes,resources:refs,valid:!failure&&refs.every(r=>r.exists),...failure};
}
function writeCopy(output:string,chart:Chart){
  requireHTML(output);
  prepareRegistration(chart);
  const source=encode(chart);
  if(!isDeepStrictEqual(decode(source),chart))throw Error('文档无法无损往返，未写入副本。');
  writeFileSync(output,source,{flag:'wx'});
  registerFile(output,chart);
  return inspect(output);
}

// Never import executable code from an arbitrary path supplied by an HTML.
// Accept an explicitly selected trusted runtime directory, or an installed copy.
export function migrate(input:string,output:string|{inPlace:true},originalRuntime?:string,repair=false) {
  const file=chartFile(input,typeof output!=='string');
  const snapshot=file.snapshot();
  const chart=decode(snapshot.source);
  if(embedded(chart.resources))throw Error('独立 HTML 已包含运行资源。');
  const version=releaseOf(chart.resources);
  let dir:string;
  if(version===RELEASE)dir=deploy(repair);
  else if(originalRuntime) {
    dir=installRuntime(version,resolve(originalRuntime),repair);
    updateIndex();
  } else {
    try{dir=verifyShared(version);}
    catch{throw Error('缺少 '+version+'。请用 --runtime-dir 指定可信的原运行目录，或用 upgrade 创建新版副本。');}
  }
  const resources=references(dir);
  if(typeof output!=='string'){
    if(isDeepStrictEqual(chart.resources,resources))return {...inspect(input),changed:false};
    // Migration is the only operation that may relocate the pinned assets.
    // Do not add themes, change chart data or advance the runtime here.
    const relocated={...chart,resources};
    const html=encode(relocated);
    if(!isDeepStrictEqual(decode(html),relocated))throw Error('迁移不能无损往返，原文件未修改。');
    const backup=file.path+'.bak';
    writeFileSync(backup,snapshot.source,{flag:'wx',mode:0o600,flush:true});
    if(!file.replace(html,snapshot.revision,relocated))throw Error('迁移期间文件已变化，未覆盖原文件。');
    return {...inspect(input),changed:true,backup};
  }
  chart.resources=resources;
  if(dirname(file.path)!==dirname(resolve(output)))chart.assetBase??=pathToFileURL(dirname(file.path)+sep).href;
  if(chart.format===DOCUMENT_FORMAT&&version===RELEASE)includeThemes(chart,listThemes());
  return writeCopy(output,chart);
}

export async function standalone(input:string,output:string) {
  const file=chartFile(input);
  const {source}=file.snapshot();
  const chart=decode(source);
  const doc=chart.format===DOCUMENT_FORMAT?parseDocument(source,{upgrade:true}):fromGraph(chart);
  // A self-contained export needs only the verified bytes shipped with the
  // CLI. It must also work without permission to create or read a user store.
  const dir=bundledRuntime();
  retainUsedThemes(doc);
  const js=readFileSync(join(dir,'app.js'),'utf8');
  const end=js.lastIndexOf('/*mindmap-css*/');
  if(end<0)throw Error('运行包缺少独立导出支持。');
  doc.resources=embeddedResources(Buffer.from(js.slice(0,end)+'();\n').toString('base64'),
    readFileSync(join(dir,'app.css')).toString('base64'));
  const root=dirname(file.path);
  await embedImages(doc,async url=>{
    const base=doc.assetBase??pathToFileURL(file.path).href;
    const target=new URL(url,base);
    if(target.protocol!=='file:'||target.host)throw Error('请先将外部图片放到文档目录。');
    const path=realpathSync(fileURLToPath(target));
    const rel=relative(root,path);
    if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('只能打包文档目录内的图片。');
    // A sandbox directory can contain a literal #. Encode it before checking
    // the URL extension so the directory name is not treated as a fragment.
    return 'data:'+imageType(pathToFileURL(path).href)+';base64,'+readFileSync(path).toString('base64');
  });
  return writeCopy(output,doc);
}
