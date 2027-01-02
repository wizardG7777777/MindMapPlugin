import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';
import {dataHome} from './resource-store.ts';
import {config,hex} from './service-files.ts';

export function startupPath(platform=process.platform,env=process.env,home=homedir()){
  if(platform==='win32')return join(env.APPDATA||join(home,'AppData','Roaming'),
    'Microsoft','Windows','Start Menu','Programs','Startup','MindMap File Service.lnk');
  if(platform==='darwin')return join(home,'Library','LaunchAgents','app.magic-mindmap.files.plist');
  if(platform==='linux')return join(env.XDG_CONFIG_HOME||join(home,'.config'),'autostart','magic-mindmap-files.desktop');
  throw Error('此系统不支持自动启动。可用 init --skip-service 安装 CLI 和 Skills。');
}

export function startupText(platform:string,command:string[]){
  if(platform==='darwin'){
    const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'+
      '<key>Label</key><string>app.magic-mindmap.files</string><key>RunAtLoad</key><true/>'+
      '<key>ProgramArguments</key><array>'+command.map(s=>'<string>'+escape(s)+'</string>').join('')+
      '</array></dict></plist>\n';
  }
  const quote=(s:string)=>'"'+s.replaceAll('%','%%').replace(/["\\$\x60]/g,c=>'\\'+c).replaceAll('\\','\\\\')+'"';
  return '[Desktop Entry]\nType=Application\nName=MindMap File Service\nTerminal=false\nExec='+command.map(quote).join(' ')+'\n';
}

export function checkStartup(path:string){
  if(!existsSync(path))return;
  const old=config();
  if(old?.startup!==path||old.startupHash!==hex(readFileSync(path)))
    throw Error('登录启动项不属于当前安装或已被修改，已保留 '+path);
}
export function installStartup(cli:string){
  const path=startupPath();
  checkStartup(path);
  mkdirSync(dirname(path),{recursive:true});
  const win=process.platform==='win32';
  const args=[cli,'service',win?'start':'run','--home',dataHome()];
  if(args.some(arg=>/[\r\n\0]/.test(arg)))throw Error('启动路径不能包含控制字符。');
  if(win){
    // Keep all paths out of PowerShell source. Start a short-lived CLI at
    // login; the detached listener itself has no console or inherited pipes.
    const program=join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe');
    // WScript.Shell uses the ANSI code page for both paths and arguments.
    // Use the Unicode Shell Link interface so non-ASCII homes work at login.
    const script=`$ErrorActionPreference="Stop"
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
[ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink {}
[ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellLinkW {
  void GetPath(); void GetIDList(); void SetIDList(); void GetDescription(); void SetDescription();
  void GetWorkingDirectory(); void SetWorkingDirectory(); void GetArguments();
  void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
  void GetHotkey(); void SetHotkey(); void GetShowCmd(); void SetShowCmd(int cmd);
  void GetIconLocation(); void SetIconLocation(); void SetRelativePath(); void Resolve();
  void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
}
public static class MindMapLink {
  public static void Save(string file,string node,string args){
    var link=(IShellLinkW)new ShellLink();
    link.SetPath(node); link.SetArguments(args); link.SetShowCmd(7);
    ((IPersistFile)link).Save(file,true);
  }
}
'@
[MindMapLink]::Save($env:MM_LINK,$env:MM_NODE,$env:MM_ARGS)`;
    const result=spawnSync(program,['-NoProfile','-NonInteractive','-Command',script],{
      windowsHide:true,env:{...process.env,MM_LINK:path,MM_NODE:process.execPath,
        MM_ARGS:args.map(s=>'"'+s.replace(/\\+$/,m=>m+m)+'"').join(' ')}});
    if(result.error||result.status!==0)throw Error('未能建立用户登录启动项。'+(result.error?.message??result.stderr?.toString().trim().slice(0,700)));
  }else writeFileSync(path,startupText(process.platform,[process.execPath,...args]),{mode:0o600});
  return {startup:path,startupHash:hex(readFileSync(path))};
}
export function removeStartup(){
  const path=startupPath();
  checkStartup(path);
  if(existsSync(path))unlinkSync(path);
}
