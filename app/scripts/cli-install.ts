import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { seeds } from './resource-store.ts';

const win = process.platform==='win32';
const command = 'mindmap-cli';
const entry = 'dist/html/mindmap.mjs';
const root = resolve(seeds,'../..');
const read = (file:string) => JSON.parse(readFileSync(file,'utf8'));
const present = (file:string) => lstatSync(file,{throwIfNoEntry:false});
const paths = () => (process.env.PATH||'').split(delimiter).filter(Boolean).map(p=>p.replace(/^"|"$/g,''));
const same = (a:string,b:string) => relative(a,b)==='' ||
  (existsSync(a) && existsSync(b) && relative(realpathSync(a),realpathSync(b))==='');

function run(program:string,args:string[],cwd:string) {
  const p=spawnSync(program,args,{cwd,windowsHide:true,encoding:'utf8',timeout:120000});
  if(p.status!==0)throw Error(p.error?.message||p.stderr.trim()||p.stdout.trim()||'执行失败 '+program);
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
function pathVisible(bin:string) {
  for(const dir of paths()){
    if(same(dir,bin))return true;
    // npm injects the temporary execution directory before the real PATH.
    if(basename(dir)==='.bin' && basename(dirname(dir))==='node_modules')continue;
    checkBin(dir,'',false);
  }
  return false;
}

export function planCli(prefix?:string) {
  if(!existsSync(join(root,'package.json')))throw Error('安装需要完整的 MindMap npm 包。');
  const pkg=read(join(root,'package.json'));
  if(pkg.name!=='@mindmap-plugin/cli' || pkg.bin?.[command]!==entry || !existsSync(join(root,entry)))
    throw Error('请从完整的 MindMap npm 包或构建后的源码仓库执行安装。');
  // A real global shim lives outside node_modules, unlike npx's .bin shim.
  // Respect custom prefixes on subsequent invocations of the installed CLI.
  const localPrefix=resolve(root,win?'../../..':'../../../..');
  const localBin=win?localPrefix:join(localPrefix,'bin');
  const localRoot=join(localPrefix,...win?[]:['lib'],'node_modules',pkg.name);
  const shimName=command+(win?'.cmd':'');
  const global=same(root,localRoot) && existsSync(join(localBin,shimName));
  const target=prefix ? resolve(prefix) : global?localPrefix:npm(['prefix','--global'],root);
  if(!isAbsolute(target))throw Error('无法确定 npm 全局目录，请指定 --prefix。');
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
  const onPath=pathVisible(bin);
  const plan={name:pkg.name as string,version:pkg.version as string,previous:old?.version,
    cli,bin,onPath,action:current?'current':installed?'update':'install'};
  function apply(){
    const work=mkdtempSync(join(tmpdir(),'mindmap-setup-'));
    try {
      if(!current) {
        // Repack the actual executing package. A global directory link to the npx
        // cache would stop working as soon as that cache is cleaned.
        const [packed]=JSON.parse(npm(['pack','--json','--pack-destination',work],root));
        if(packed.name!==pkg.name||packed.version!==pkg.version)throw Error('打包版本不一致。');
        try {
          npm(['install','--global','--prefix',target,'--bin-links','--engine-strict',join(work,packed.filename)],work);
        } catch(e) {
          throw Error((e as Error).message+'\n请检查 npm 全局目录权限，或指定可写的 --prefix。');
        }
      }
      checkBin(bin,cli,true);
      if(!existsSync(shim) || !matches() || run(process.execPath,[cli,'--version'],work)!==plan.version)
        throw Error('安装的命令、版本或资源校验失败 '+cli);
      const call=(...args:string[])=>JSON.parse(run(process.execPath,[cli,...args],work));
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
