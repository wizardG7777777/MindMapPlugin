import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RELEASE, DOCUMENT_RELEASES, LEGACY_RELEASE, type Graph } from '../src/model.ts';
import { bundledThemes,checkTheme,themeId,themeKey,themeVersion,type ThemePack } from '../src/theme-pack.ts';
import { accessDenied, atStage } from './cli-errors.ts';

const here=fileURLToPath(import.meta.url);
export const seeds=here.endsWith('.ts')?resolve(dirname(here),'../../dist/html'):dirname(here);
export const dataHint='请允许访问 MindMap 资源目录，或将 MINDMAP_DATA_HOME 设为沙盒可读写的绝对路径，并在后续命令中沿用。已有文档仍引用原目录。';
export function dataHome(platform=process.platform,env=process.env,home=homedir()) {
  const custom=env.MINDMAP_DATA_HOME;
  if(custom){
    if(!isAbsolute(custom))throw Error('MINDMAP_DATA_HOME 必须是绝对路径。');
    return resolve(custom);
  }
  if(platform==='win32')return join(env.LOCALAPPDATA||join(home,'AppData','Local'),'MindMap');
  if(platform==='darwin')return join(home,'Library','Application Support','MindMap');
  const xdg=env.XDG_DATA_HOME;
  return join(xdg&&isAbsolute(xdg)?xdg:join(home,'.local','share'),'mindmap');
}
const managed=(...parts:string[])=>join(dataHome(),...parts);
const files=['app.js','app.css'] as const;
const legal='app.js.LEGAL.txt';
const manifest='manifest.json';
const json=(v:unknown)=>JSON.stringify(v,null,2)+'\n';
const parse=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
function directories(root:string,check:(name:string)=>boolean) {
  try {
    return readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&check(d.name)).map(d=>d.name).sort();
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==='ENOENT')return [];
    throw error;
  }
}
const releaseName=(name:string)=>/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(name);
export function releaseOf(resources:Graph['resources']) {
  const version=resources.scripts[0]?.match(/(?:^|\/)runtime\/([^/]+)\/app\.js$/)?.[1];
  if(!version||!releaseName(version)||![...DOCUMENT_RELEASES,LEGACY_RELEASE,'1.0.0-alpha.43','1.0.0-alpha.48',
    '1.0.0-alpha.48.mixed.1','1.0.0-alpha.48.mixed.2'].includes(version))throw Error('无法识别文档的运行版本。');
  return version;
}
export function sharedDirectory(version=RELEASE) {
  if(!releaseName(version))throw Error('无效的运行资源版本。');
  return managed('runtime',version);
}
export function references(dir:string):Graph['resources'] {
  // Moving a document to another folder on the same machine must not break its links.
  return {scripts:[pathToFileURL(join(dir,'app.js')).href],css:[pathToFileURL(join(dir,'app.css')).href]};
}
function verify(dir:string,version:string) {
  const info=parse(join(dir,manifest));
  if(info.release!==version)throw Error('运行版本不匹配 '+dir);
  for(const file of files) {
    const bytes=readFileSync(join(dir,file));
    if(info.files?.[file]?.bytes!==bytes.length ||
       info.files[file].sha256!==createHash('sha256').update(bytes).digest('hex'))throw Error('运行资源校验失败 '+join(dir,file));
  }
  return info;
}
const fingerprint=(info:ReturnType<typeof verify>)=>files.map(f=>info.files[f].sha256).join(':');
export function bundledRuntime() {
  const dir=join(seeds,'runtime',RELEASE);
  verify(dir,RELEASE);
  return dir;
}
function publish(dir:string,contents:Map<string,string|Buffer>,replace=false) {
  const parent=dirname(dir);
  mkdirSync(parent,{recursive:true});
  const temp=mkdtempSync(join(parent,'.deploy-'));
  try {
    for(const [name,value] of contents)writeFileSync(join(temp,name),value,{flag:'wx'});
    if(!replace)renameSync(temp,dir);
    else {
      // Explicit repair preserves the damaged copy in case it was edited manually.
      const backup=join(parent,'.backup-'+basename(dir)+'-'+randomUUID());
      renameSync(dir,backup);
      try { renameSync(temp,dir); }
      catch(e) {renameSync(backup,dir);throw e;}
    }
  } finally {rmSync(temp,{recursive:true,force:true});}
}

export function installRuntime(version=RELEASE,source=join(seeds,'runtime',version),repair=false) {
  const dir=sharedDirectory(version);
  const expected=verify(source,version);
  const installed=existsSync(dir);
  if(installed){
    if(lstatSync(dir).isSymbolicLink())throw Error('运行目录不能是符号链接。');
    let current;
    try {current=verify(dir,version);}
    catch(error) {
      if(accessDenied(error))throw error;
      if(!repair)throw Error('公共运行资源损坏，请运行 mindmap-cli repair。');
    }
    if(current){
      if(fingerprint(current)!==fingerprint(expected))throw Error('同版本资源内容不同，已保留原版本。请使用新的运行版本。');
      return dir;
    }
  }
  const data=new Map<string,Buffer>();
  for(const name of [...files,manifest,legal]){
    const path=join(source,name);
    if(name!==legal||existsSync(path))data.set(name,readFileSync(path));
  }
  // Check the exact bytes we publish, even if another process changed the
  // source between validating the manifest and reading the files.
  const copied=JSON.parse(data.get(manifest)!.toString());
  if(copied.release!==version||fingerprint(copied)!==fingerprint(expected)||
    files.some(name=>createHash('sha256').update(data.get(name)!).digest('hex')!==expected.files[name].sha256))
    throw Error('部署期间运行资源发生变化。');
  try {publish(dir,data,installed);}
  catch(e){if(installed||!existsSync(dir))throw e;} // concurrent install
  if(fingerprint(verify(dir,version))!==fingerprint(expected))throw Error('部署的运行资源不一致。');
  return dir;
}
function themeDir(t:ThemePack){return managed('themes',t.id,t.version);}
function readTheme(id:string,version:string) {
  const pack=checkTheme(parse(managed('themes',id,version,manifest)));
  if(pack.id!==id||pack.version!==version)throw Error('主题路径与清单不一致。');
  return pack;
}
export function listThemes(problems?:string[]) {
  const result:ThemePack[]=[];
  for(const id of directories(managed('themes'),themeId)){
    for(const version of directories(managed('themes',id),themeVersion)){
      try{result.push(readTheme(id,version));}
      catch{problems?.push('无法读取主题 '+id+'@'+version);}
    }
  }
  return result;
}
export function installTheme(t:ThemePack,repair=false) {
  checkTheme(t);
  const dir=themeDir(t),exists=existsSync(dir);
  if(exists){
    let old;
    try{old=readTheme(t.id,t.version);}catch(e){if(!repair)throw e;}
    if(old){
      if(json(old)===json(t))return false;
      if(!repair)throw Error('已安装同名同版本的不同主题，请增加版本号。');
    }
  }
  try {publish(dir,new Map([[manifest,json(t)]]),exists);}
  catch(e){if(!exists&&existsSync(dir)&&json(readTheme(t.id,t.version))===json(t))return false;throw e;}
  return true;
}
export function listRuntimes(){
  return directories(managed('runtime'),releaseName).map(version=>{
    const directory=sharedDirectory(version);
    try {verify(directory,version);return {version,directory,valid:true};}
    catch(e){return {version,directory,valid:false,error:(e as Error).message};}
  });
}
// The index is advisory. Rebuild it from versioned files; HTML never reads it.
export function updateIndex(){
  const index={runtimes:directories(managed('runtime'),releaseName),themes:listThemes().map(themeKey)};
  const file=managed('registry.json'),content=json(index);
  if(existsSync(file)&&readFileSync(file,'utf8')===content)return;
  const temp=managed('.index-'+randomUUID());
  try {writeFileSync(temp,content,{flag:'wx'});renameSync(temp,file);}
  finally {rmSync(temp,{force:true});}
}
export function deploy(repair=false) {
  return atStage('runtime deploy',()=>{
    const dir=installRuntime(RELEASE,undefined,repair);
    const themes:ThemePack[]=parse(join(seeds,'themes.json'));
    for(const t of themes)installTheme(t,repair);
    updateIndex();
    return dir;
  },dataHint);
}
export function manageTheme(action:string,arg:string){
  if(action==='install') {
    const pack=checkTheme(parse(arg));
    installTheme(pack);
    updateIndex();
    return pack;
  }
  if(action==='remove'){
    const pack=listThemes().find(t=>themeKey(t)===arg);
    if(!pack || bundledThemes.some(t=>themeKey(t)===arg))throw Error('请选择已安装的扩展主题 id@版本。');
    renameSync(themeDir(pack),managed('themes',pack.id,'.removed-'+pack.version+'-'+randomUUID()));
    updateIndex();
    return {removed:arg};
  }
  throw Error('无效主题命令。');
}
export function doctor(){
  const runtimes=listRuntimes();
  const problems:string[]=[];
  let themes:string[]=[];
  const fresh=!runtimes.length && !existsSync(managed('runtime')) &&
    !existsSync(managed('themes')) && !existsSync(managed('registry.json'));
  try {
    const expected=verify(join(seeds,'runtime',RELEASE),RELEASE);
    themes=listThemes(problems).map(themeKey);
    for(const t of parse(join(seeds,'themes.json')) as ThemePack[]) {
      checkTheme(t);
      if(fresh)continue;
      if(!themes.includes(themeKey(t))||json(readTheme(t.id,t.version))!==json(t))problems.push('需要修复主题 '+themeKey(t));
    }
    if(!fresh){
      if(!runtimes.some(r=>r.version===RELEASE&&r.valid))problems.push('请运行 mindmap-cli repair 部署当前运行资源。');
      else if(fingerprint(verify(sharedDirectory(),RELEASE))!==fingerprint(expected))
        problems.push('同版本公共运行资源与安装包内容不一致。');
    }
  }catch(e){problems.push((e as Error).message);}
  const valid=!problems.length&&runtimes.every(r=>r.valid);
  return {home:dataHome(),runtime:RELEASE,runtimes,themes,problems,valid,
    state:!valid?'damaged':fresh?'uninitialized':'ready',
    hint:valid && fresh?'运行 mindmap-cli init，或在首次创建图表时自动部署资源。':undefined};
}
// Use only editors installed in the managed store. A document may point
// anywhere; its script must never become the client of a writable session.
export function boundEditor(resources:Graph['resources']) {
  const current=deploy();
  const version=releaseOf(resources);
  if(version===RELEASE||!existsSync(sharedDirectory(version)))return current;
  const pinned=sharedDirectory(version);
  try {
    if(!lstatSync(pinned).isSymbolicLink() && verify(pinned,version).binding===1)return pinned;
  }catch { /* A compatible CLI can still open the file for recovery. */ }
  return current;
}
export function verifyShared(version:string){
  const dir=sharedDirectory(version);
  verify(dir,version);
  return dir;
}
