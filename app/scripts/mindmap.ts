#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { charts } from './chart-api.ts';
import { readFileSync } from 'node:fs';
import { dataHint,deploy,doctor,listRuntimes,listThemes,manageTheme } from './resource-store.ts';
import { inspect,migrate,standalone } from './document-resources.ts';
import { showSkills,setup,setupHelp } from './setup.ts';
import { npmVersion } from './cli-install.ts';
import { serviceCommand } from './local-service.ts';
import { atStage,failureDetails } from './cli-errors.ts';
declare const MINDMAP_CLI_VERSION:string;

const usage = `${setupHelp}
mindmap-cli create <file.html> [title]
mindmap-cli service status|start|stop|remove
mindmap-cli open <file.html> [--view] [--url] [--stdio]
mindmap-cli read|validate|watch <file.html>
mindmap-cli save|update <file.html>   # JSON on stdin
mindmap-cli upgrade <file.html> <copy.html>
mindmap-cli check <port>
mindmap-cli doctor | repair | runtime list | theme list
mindmap-cli theme install <manifest.json> | theme remove <id@version>
mindmap-cli inspect <file.html>
mindmap-cli migrate|repair <file.html> [copy.html | --in-place] [--runtime-dir <trusted-directory>]
mindmap-cli standalone <file.html> [copy.html]
mindmap-cli --help | --version
MINDMAP_DATA_HOME sets an absolute, persistent directory for editor assets.
Set MINDMAP_DEBUG=1 to include stack traces in CLI errors.
Keep the open process running. Stop with Ctrl+C, or send close on stdin with --stdio.
--url emits private JSON for the caller. Do not log or share the address.`;
const print=(value:unknown)=>console.log(JSON.stringify(value));
async function input() {
  if (process.stdin.isTTY) throw Error('需要从标准输入传入 JSON。');
  let data='';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) data+=chunk;
  return JSON.parse(data.replace(/^\uFEFF/,''));
}

async function openBrowser(url:string) {
  // Fixed program and fixed PowerShell code. Never embed a file name or a session key in shell code.
  const child=process.platform==='win32'
    ? spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        '$ErrorActionPreference="Stop"; Start-Process -FilePath ([Console]::ReadLine())'],
        {stdio:['pipe','ignore','ignore'],windowsHide:true})
    : spawn(process.platform==='darwin'?'open':'xdg-open',[url],{stdio:'ignore'});
  try {
    const done=once(child,'exit');
    const sent=child.stdin && once(child.stdin,'finish');
    child.stdin?.end(url+'\n');
    const [[code]]=await Promise.all([done,sent]);
    if (code===0) return;
  } catch {
    // Do not include the private URL or spawn arguments in diagnostics.
  }
  throw Error('无法打开默认浏览器。请检查系统的浏览器启动工具，或用 --url 将地址交给浏览器宿主。');
}

function keepAlive(close:()=>void,stdio:boolean) {
  const lines=stdio?createInterface({input:process.stdin,terminal:false}):undefined;
  function finish() {
    process.off('SIGINT',finish);
    process.off('SIGTERM',finish);
    lines?.removeAllListeners('close');
    lines?.close();
    close();
  }
  process.once('SIGINT',finish);
  process.once('SIGTERM',finish);
  lines?.on('line',line=>{if(line.trim()==='close')finish()});
  lines?.once('close',finish);
}

async function main([action,path,...args]:string[]) {
  const [major,minor]=process.versions.node.split('.').map(Number);
  if (major<22 || major===22&&minor<18) throw Error('MindMap CLI 需要 Node.js 22.18.0 或更高版本。');
  if (action==='--version'||action==='-v') {console.log(typeof MINDMAP_CLI_VERSION==='string'?MINDMAP_CLI_VERSION:
    JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version);return;}
  if (action==='--help'||action==='-h'||action==='help') {console.log(usage);return;}
  if(action==='init')return setup(false,path===undefined?[]:[path,...args]);
  if(action==='skills' && (path==='agents'||path==='list'))return showSkills(path,args);
  if(action==='skills' && path==='remove')return setup(true,args);
  if(!path && (action==='doctor'||action==='repair')){
    if(action==='repair')deploy(true);
    const result=atStage('runtime doctor',doctor,dataHint);print(result);
    if(!result.valid)process.exitCode=1;
    return;
  }
  if(!path)throw Error(usage);
  if(action==='service')return serviceCommand(path,args);
  if(action==='runtime'&&path==='list'&&!args.length){print(listRuntimes());return;}
  if(action==='theme'){
    deploy();
    if(path==='list'&&!args.length)print(listThemes());
    else if(args.length===1)print(manageTheme(path,args[0]));
    else throw Error(usage);
    return;
  }
  if(action==='migrate'||action==='repair'||action==='standalone'){
    const inPlace=action!=='standalone'&&args[0]==='--in-place';
    if(inPlace)args.shift();
    const copy=!inPlace&&args[0]&&!args[0].startsWith('--')?args.shift()!:path.replace(/\.html?$/i,'-'+action+'.html');
    if(action==='standalone'&&!args.length)print(await standalone(path,copy));
    else if(action!=='standalone'&&(!args.length||args.length===2&&args[0]==='--runtime-dir'))
      print(migrate(path,inPlace?{inPlace:true}:copy,args[1],action==='repair'));
    else throw Error(usage);
    return;
  }
  if(args.length&&!['create','open','upgrade'].includes(action))throw Error(usage);
  switch(action){
    case 'open': {
      if (args.some(flag=>!['--view','--url','--stdio'].includes(flag))) throw Error(usage);
      const session=await charts.open(path,args.includes('--view'));
      try {
        if (args.includes('--url')) print({mode:session.mode,url:session.url});
        else await openBrowser(session.url);
        if (session.mode==='edit') {
          // Keep stdout reserved for the private --url descriptor.
          const pending = setTimeout(() => console.error(
            '尚未收到编辑器的文件检查请求。请确认浏览器可访问启动进程的本机回环地址，或直接打开 HTML 并关联原文件。'
          ), 15000).unref();
          void session.watching.then(() => {
            clearTimeout(pending);
            console.error('MindMap connected · 编辑器已开始检查原文件变化');
          });
          keepAlive(() => { clearTimeout(pending); charts.close(session); },args.includes('--stdio'));
        }
      } catch(e) { charts.close(session);throw e; }
      break;
    }
    case 'create':
      if (args.length>1) throw Error(usage);
      print(charts.create(path,args[0]));
      break;
    case 'inspect': print(inspect(path));break;
    case 'read': print(charts.read(path));break;
    case 'update': print(charts.update(path,await input()));break;
    case 'save': print(charts.save(path,await input()));break;
    case 'validate': {
      const result=charts.validate(path);
      print(result);
      if (!result.valid)process.exitCode=1;
      break;
    }
    case 'watch': keepAlive(charts.watch(path,print),false);break;
    case 'upgrade':
      if (args.length!==1) throw Error(usage);
      await charts.upgrade(path,args[0]);print(charts.read(args[0]));break;
    case 'check': await charts.check(path);console.log('MindMap host preflight OK');break;
    default: throw Error(usage);
  }
}
main(process.argv.slice(2)).catch(e=>{
  const action=process.argv[2]||'cli';
  console.error(JSON.stringify(failureDetails(e,action,action==='init'?npmVersion():undefined)));
  process.exitCode=2;
});
