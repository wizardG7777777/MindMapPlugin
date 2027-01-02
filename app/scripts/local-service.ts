import {spawn} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {existsSync,readFileSync,unlinkSync} from 'node:fs';
import {createServer,type Server} from 'node:http';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {bindFile} from './bind-file.ts';
import {chartFile,decode} from './chart-file.ts';
import {bundledRuntime,dataHome,seeds} from './resource-store.ts';
import {DOCUMENT_FORMAT} from '../src/document.ts';
import {RELEASE} from '../src/model.ts';
import {config,configPath,hex,privateJSON,registeredPath,token,type ServiceConfig} from './service-files.ts';
import {checkStartup,installStartup,removeStartup,startupPath} from './service-startup.ts';

const host='127.0.0.1';
const proof=(c:ServiceConfig,challenge:string)=>createHmac('sha256',c.control).update(challenge).digest('hex');
function listen(server:Server,port:number){
  return new Promise<number>((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,host,()=>{
      server.off('error',reject);
      const address=server.address();
      if(!address||typeof address==='string')return reject(Error('无法绑定本机端口。'));
      resolve(address.port);
    });
  });
}

// The broker accepts no filesystem paths. A fresh top-level navigation,
// not the file page's script, receives the existing single-file editor URL.
export async function serve(c:ServiceConfig){
  const runtime=bundledRuntime();
  const tickets=new Map<string,{key:string;expires:number}>();
  const editors=new Map<string,Awaited<ReturnType<typeof bindFile>>>();
  let retired=false;
  const sweep=()=>{
    const now=Date.now();
    for(const [key,item] of tickets)if(item.expires<=now)tickets.delete(key);
    for(const [key,editor] of editors)if(now-editor.lastAccess>15*60_000){
      editor.close();editors.delete(key);
    }
    if(retired&&!editors.size)clearInterval(interval);
  };
  function stop(retain=false){
    retired=true;
    server.close();
    tickets.clear();
    if(!retain){for(const editor of editors.values())editor.close();editors.clear()}
    sweep();
  }
  const server=createServer({maxHeaderSize:4096,requestTimeout:5000},async(req,res)=>{
    const url=req.url??'',headers=req.headers;
    const end=(code:number,text='')=>{res.writeHead(code);res.end(text)};
    res.setHeader('Cache-Control','no-store');
    // A post-stop probe must open a fresh socket, never reuse one that
    // was accepted while the broker was still running.
    res.setHeader('Connection','close');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Type','text/plain; charset=utf-8');
    if(retired||headers.host!==host+':'+c.port)return end(404);
    try{
      const status=url.match(/^\/status\/([a-f0-9]{64})$/);
      if(status&&req.method==='GET'&&!headers.origin)
        return end(200,JSON.stringify({pid:process.pid,version:RELEASE,proof:proof(c,status[1])}));
      if(req.method==='POST'&&(url==='/stop'||url==='/retire')&&!headers.origin&&
        headers.authorization==='Bearer '+c.control){
        end(204);stop(url==='/retire');return;
      }
      if(req.method!=='GET')return end(405);
      const ready=url.match(/^\/ready\/([a-f0-9]{64})\/([a-f0-9]{64})$/);
      if(ready&&(headers.origin==='null'||headers.origin==='file://')&&
          headers['sec-fetch-mode']==='cors'&&headers['sec-fetch-dest']==='empty'){
        const [,key,revision]=ready;
        const {path,id}=registeredPath(key);
        const {source}=chartFile(path,true).snapshot();
        if(hex(source.replace(/\r\n?/g,'\n'))!==revision)return end(409);
        const chart=decode(source);
        if(chart.format!==DOCUMENT_FORMAT||!chart.localOpen||chart.localOpen.id!==id||chart.localOpen.port!==c.port)return end(404);
        sweep();
        if(tickets.size>=128)return end(429);
        const ticket=token();
        tickets.set(ticket,{key,expires:Date.now()+10000});
        res.setHeader('Access-Control-Allow-Origin',headers.origin);
        return end(200,ticket);
      }
      const open=url.match(/^\/open\/([a-f0-9]{64})$/);
      if(!open||headers['sec-fetch-mode']!=='navigate'||headers['sec-fetch-dest']!=='document'||
         headers.origin||headers.referer)return end(404);
      const item=tickets.get(open[1]);
      tickets.delete(open[1]);
      if(!item||item.expires<=Date.now())return end(410);
      const {path,id}=registeredPath(item.key);
      const chart=chartFile(path,true).read().chart;
      if(chart.format!==DOCUMENT_FORMAT||chart.localOpen?.id!==id)return end(409);
      let editor=editors.get(item.key);
      if(!editor){
        if(editors.size>=128)return end(429);
        editor=await bindFile(path,'http',runtime,true);
        if(retired){editor.close();return end(503)}
        if(editors.has(item.key)){editor.close();editor=editors.get(item.key)!}
        else editors.set(item.key,editor);
      }
      res.setHeader('Location',editor.url);
      end(303);
    }catch{end(404,'无法关联原文件，请重新打开。')}
  });
  server.maxConnections=128;
  await listen(server,c.port);
  const interval=setInterval(sweep,60000);
  return ()=>stop();
}

async function control(c:ServiceConfig,path:string,post=false){
  return fetch('http://'+host+':'+c.port+path,{redirect:'error',signal:AbortSignal.timeout(1500),
    ...(post?{method:'POST',headers:{Authorization:'Bearer '+c.control}}:{})});
}
async function probe(c:ServiceConfig){
  const challenge=token();
  let response;
  try{response=await control(c,'/status/'+challenge)}catch{return}
  const result=await response.json().catch(()=>null);
  if(!response.ok||result?.proof!==proof(c,challenge))throw Error('本机端口被其他程序使用，未连接。');
  return {pid:result.pid as number,version:result.version as string};
}

export async function serviceStatus(){
  const c=config();
  if(!c)return {installed:false,running:false};
  const info=await probe(c);
  return {installed:true,running:!!info,...info,port:c.port,startup:c.startup,
    autostart:existsSync(c.startup)&&hex(readFileSync(c.startup))===c.startupHash};
}

async function start(c:ServiceConfig,cli:string){
  if(await probe(c))return serviceStatus();
  const child=spawn(process.execPath,[cli,'service','run','--home',dataHome()],
    {cwd:dataHome(),detached:true,stdio:'ignore',windowsHide:true});
  let error:Error|undefined;
  child.once('error',e=>{error=e});
  child.unref();
  for(let i=0;i<100;i++){
    await delay(80);
    if(error)throw error;
    if(await probe(c))return serviceStatus();
    if(child.exitCode!==null)break;
  }
  throw Error('本机文件服务未通过启动检查，请检查端口或运行 mindmap-cli service start。');
}

async function halt(c:ServiceConfig,retain=false){
  if(!await probe(c))return;
  const result=await control(c,retain?'/retire':'/stop',true);
  if(!result.ok)throw Error('无法停止文件服务。');
  for(let i=0;i<40;i++){
    if(!await probe(c))return;
    await delay(50);
  }
  throw Error('等待本机文件服务退出超时。');
}

export async function installService(cli:string){
  const previous=config();
  checkStartup(startupPath());
  const current=previous&&await probe(previous);
  const reuse=previous?.version===RELEASE&&previous.cli===cli;
  const portServer=createServer();
  const port=previous?.port??await listen(portServer,0);
  if(portServer.listening)await new Promise<void>(done=>portServer.close(()=>done()));
  const launch=reuse&&previous.startup===startupPath()&&existsSync(previous.startup)
    ?{startup:previous.startup,startupHash:previous.startupHash}:installStartup(cli);
  const settings={...launch,control:previous?.control??token(),port,cli,version:RELEASE};
  if(previous&&current&&(!reuse||current.version!==RELEASE))await halt(previous,true);
  privateJSON(configPath(),settings);
  return start(settings,cli);
}

export async function serviceCommand(action:string,args:string[]){
  if(args.length){
    if(!['start','run'].includes(action)||args.length!==2||args[0]!=='--home')throw Error('无效的文件服务参数。');
    process.env.MINDMAP_DATA_HOME=resolve(args[1]);
  }
  const c=config();
  if(action==='status')return console.log(JSON.stringify(await serviceStatus()));
  if(!c)throw Error('尚未安装本机文件服务，请运行 mindmap-cli init。');
  if(action==='run'){
    const close=await serve(c);
    process.once('SIGINT',close);process.once('SIGTERM',close);
    return;
  }
  if(action==='start')return console.log(JSON.stringify(await start(c,join(seeds,'mindmap.mjs'))));
  if(action!=='stop'&&action!=='remove')throw Error('无效的文件服务命令。');
  if(action==='remove')checkStartup(startupPath());
  await halt(c);
  if(action==='remove'){
    removeStartup();
    unlinkSync(configPath());
  }
  console.log(JSON.stringify(await serviceStatus()));
}
