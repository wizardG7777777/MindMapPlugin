import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { seeds } from './resource-store.ts';
import { parsePackResult } from './npm-pack.ts';
import { accessDenied, atStage } from './cli-errors.ts';

const win = process.platform==='win32';
const command = 'mindmap-cli';
const entry = 'dist/html/mindmap.mjs';
const root = resolve(seeds,'../..');
const read = (file:string) => JSON.parse(readFileSync(file,'utf8'));
const present = (file:string) => lstatSync(file,{throwIfNoEntry:false});
const paths = () => (process.env.PATH||'').split(delimiter).filter(Boolean).map(p=>p.replace(/^"|"$/g,''));
const same = (a:string,b:string) => relative(a,b)==='' ||
  (existsSync(a) && existsSync(b) && relative(realpathSync.native(a),realpathSync.native(b))==='');

function run(program:string,args:string[],cwd:string) {
  const p=spawnSync(program,args,{cwd,windowsHide:true,encoding:'utf8',timeout:120000,
    env:{...process.env,MINDMAP_INSTALL_CHECK:'1'}});
  if(p.error)throw p.error;
  if(p.status!==0) {
    const message=p.stderr.trim()||p.stdout.trim();
    // The installed CLI reports a structured error during post-install checks.
    if(program===process.execPath && args[0]?.endsWith('mindmap.mjs') && message.startsWith('{')) {
      let detail;
      try { detail=JSON.parse(message); } catch { /* retain the original message */ }
      if(detail?.error) {
        const error=Object.assign(Error(detail.error),{code:detail.code,hint:detail.hint,stage:detail.stage});
        if(detail.stack)error.stack=detail.stack;
        throw error;
      }
    }
    throw Error(message||'执行失败 '+program);
  }
  return p.stdout.trim();
}
// Avoid passing npm arguments through cmd.exe or interpolating paths into shell commands.
function npm(args:string[],cwd:string) {
  const exec=process.env.npm_execpath;
  const cli=exec && basename(exec)==='npm-cli.js' ? exec : win ?
    [dirname(process.execPath),...paths()].map(dir=>join(dir,'node_modules/npm/bin/npm-cli.js')).find(p=>existsSync(p)) : undefined;
  if(win && !cli)throw Error('找不到 npm-cli.js，请使用 npm 或 npx 启动安装。');
  return run(cli?process.execPath:'npm',[...(cli?[cli]:[]),...args,'--offline','--ignore-scripts','--no-audit','--no-fund','--no-update-notifier'],cwd);
}

export function npmVersion() {
  const version=process.env.npm_config_user_agent?.match(/\bnpm\/([\d.]+)/)?.[1];
  if(version)return version;
  try { return npm(['--version'],root); } catch { return 'unknown'; }
}

function checkBin(bin:string,cli:string,owned:boolean) {
  const names=win?['','.cmd','.ps1','.exe','.bat','.com']:[''];
  for(const ext of names) {
    const path=join(bin,command+ext);
    const f=present(path);
    if(!f)continue;
    if(owned) {
      if(!win && f.isSymbolicLink() && same(path,cli))continue;
      if(win && ['','.cmd','.ps1'].includes(ext) && f.isFile() &&
        readFileSync(path,'utf8').replaceAll('\\','/').includes('/'+relative(bin,cli).replaceAll('\\','/')))continue;
    }
    throw Error('已有同名命令，已保留 '+path+'。请检查 PATH 或指定独立的 --prefix。');
  }
}
function pathVisible(bin:string,warnings:string[]) {
  for(const dir of paths()){
    if(relative(dir,bin)==='')return true;
    // npm injects the temporary execution directory before the real PATH.
    if(basename(dir)==='.bin' && basename(dirname(dir))==='node_modules')continue;
    try {
      if(same(dir,bin))return true;
      checkBin(dir,'',false);
    } catch(error) {
      // An unrelated PATH entry may be outside the sandbox. The actual
      // destination and any accessible command collisions remain mandatory.
      if(!accessDenied(error))throw error;
      warnings.push('无权检查 PATH 中的 '+dir+'，请确认该目录没有同名命令。');
    }
  }
  return false;
}

export function planCli(prefix?:string,warnings:string[]=[]) {
  if(!existsSync(join(root,'package.json')))throw Error('安装需要完整的 MindMap npm 包。');
  const pkg=read(join(root,'package.json'));
  if(pkg.name!=='@magic_mindmap/cli' || pkg.bin?.[command]!==entry || !existsSync(join(root,entry)))
    throw Error('请从完整的 MindMap npm 包或构建后的源码仓库执行安装。');
  // A real global shim lives outside node_modules, unlike npx's .bin shim.
  // Respect custom prefixes on subsequent invocations of the installed CLI.
  const localPrefix=resolve(root,win?'../../..':'../../../..');
  const localBin=win?localPrefix:join(localPrefix,'bin');
  const localRoot=join(localPrefix,...win?[]:['lib'],'node_modules',pkg.name);
  const shimName=command+(win?'.cmd':'');
  const global=!prefix && relative(root,localRoot)==='' && existsSync(join(localBin,shimName));
  const target=prefix ? resolve(prefix) : global ? localPrefix :
    process.env.npm_config_global_prefix || atStage('npm prefix',()=>npm(['prefix','--global'],root));
  if(!isAbsolute(target)||target.includes('***'))throw Error('无法确定 npm 全局目录，请指定 --prefix。');
  const bin=win?target:join(target,'bin');
  const dir=join(target,...win?[]:['lib'],'node_modules',pkg.name);
  const cli=join(dir,entry);
  const installed=present(dir);
  const old=installed?.isDirectory() && existsSync(join(dir,'package.json')) ? read(join(dir,'package.json')) : undefined;
  if(installed && (old?.name!==pkg.name || old?.bin?.[command]!==entry))
    throw Error('无法确认已有安装目录的归属，已保留 '+dir);
  const shim=join(bin,shimName);
  const matches=()=>pkg.files.every((file:string)=>existsSync(join(dir,file)) &&
    readFileSync(join(dir,file)).equals(readFileSync(join(root,file))));
  const current=old?.version===pkg.version && existsSync(shim) && matches();
  checkBin(bin,cli,!!old);
  const onPath=pathVisible(bin,warnings);
  const plan={name:pkg.name as string,version:pkg.version as string,previous:old?.version,
    cli,bin,onPath,action:current?'current':installed?'update':'install'};
  function apply(){
    const work=mkdtempSync(join(tmpdir(),'mindmap-setup-'));
    try {
      if(!current) {
        // Repack the actual executing package. A global directory link to the npx
        // cache would stop working as soon as that cache is cleaned.
        const output=atStage('npm pack',()=>npm(['pack','--json','--pack-destination',work],root));
        const packed=atStage('npm pack --json',()=>parsePackResult(output,pkg));
        atStage('npm install',()=>{
          try {
            npm(['install','--global','--prefix',target,'--bin-links','--engine-strict',join(work,packed.filename)],work);
          } catch(error) {
            throw Object.assign(error as Error,{hint:'请检查 npm 全局目录权限，或指定可写的 --prefix。'});
          }
        });
      }
      checkBin(bin,cli,true);
      if(!existsSync(shim) || !matches() || run(process.execPath,[cli,'--version'],work)!==plan.version)
        throw Error('安装的命令、版本或资源校验失败 '+cli);
      const call=(...args:string[])=>atStage('verify '+args[0],()=>JSON.parse(run(process.execPath,[cli,...args],work)));
      const file=join(work,'安装验证.html');
      const first=call('create',file,'安装验证');
      if(first.revision!==call('read',file).revision || !call('validate',file).valid)
        throw Error('安装后读写验证失败。');
      const doctor=call('doctor');
      return {runtime:doctor.runtime,home:doctor.home,themes:doctor.themes.length,verified:true};
    } finally {
      rmSync(work,{recursive:true,force:true});
    }
  }
  return {plan,apply};
}
