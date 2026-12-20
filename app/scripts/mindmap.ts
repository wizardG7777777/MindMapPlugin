#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { charts } from './chart-api.ts';

const usage = `mindmap create <file.html> [title]
mindmap open <file.html> [--view] [--url] [--stdio]
mindmap read|validate|watch <file.html>
mindmap save|update <file.html>   # JSON on stdin
mindmap upgrade <file.html> <copy.html>
mindmap check <port>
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
  child.stdin?.end(url+'\n');
  if ((await once(child,'exit'))[0]!==0) throw Error('无法打开默认浏览器，请改用 --url 交给浏览器宿主。');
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
  if (action==='--help'||action==='help') {console.log(usage);return;}
  if (!path || (args.length && !['create','open','upgrade'].includes(action))) throw Error(usage);
  switch(action){
    case 'open': {
      if (args.some(flag=>!['--view','--url','--stdio'].includes(flag))) throw Error(usage);
      const session=await charts.open(path,args.includes('--view'));
      try {
        if (args.includes('--url')) print({mode:session.mode,url:session.url});
        else await openBrowser(session.url);
        if (session.mode==='edit') keepAlive(()=>charts.close(session),args.includes('--stdio'));
      } catch(e) { charts.close(session);throw e; }
      break;
    }
    case 'create':
      if (args.length>1) throw Error(usage);
      print(charts.create(path,args[0]));
      break;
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
  console.error(JSON.stringify({error:e.message}));
  process.exitCode=2;
});
