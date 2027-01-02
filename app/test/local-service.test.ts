import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {request} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {serve} from '../scripts/local-service.ts';
import {configPath,fileKey,hex,privateJSON,token} from '../scripts/service-files.ts';
import {startupPath,startupText} from '../scripts/service-startup.ts';
import {charts} from '../scripts/chart-api.ts';
import {RELEASE} from '../src/model.ts';
import {DOCUMENT_FORMAT} from '../src/document.ts';

test('login launchers use user paths and keep application arguments separate',()=>{
  const args=['/path with spaces/node','/应用/A&B/cli.mjs','service','run','--home','/data/$var/100%'];
  const plist=startupText('darwin',args);
  assert.ok(plist.includes('<string>/应用/A&amp;B/cli.mjs</string>'));
  assert.ok(plist.includes('<key>RunAtLoad</key><true/>'));
  assert.ok(startupText('linux',args).includes('"/path with spaces/node" "/应用/A&B/cli.mjs" "service" "run" "--home" "/data/\\\\$var/100%%"'));
  assert.equal(startupPath('linux',{XDG_CONFIG_HOME:'custom'},'home'),join('custom','autostart','magic-mindmap-files.desktop'));
  assert.equal(startupPath('darwin',{},'home'),join('home','Library','LaunchAgents','app.magic-mindmap.files.plist'));
});

test('broker checks file identity, snapshot, origin and one-time navigation before opening an editor',async t=>{
  const work=realpathSync.native(mkdtempSync(join(tmpdir(),'mm-discovery-')));
  const previous=process.env.MINDMAP_DATA_HOME;
  process.env.MINDMAP_DATA_HOME=work;
  t.after(()=>{
    if(previous)process.env.MINDMAP_DATA_HOME=previous;else delete process.env.MINDMAP_DATA_HOME;
    rmSync(work,{recursive:true,force:true});
  });
  const tmp=createServer();
  tmp.listen(0,'127.0.0.1');await once(tmp,'listening');
  const address=tmp.address();
  assert.ok(address&&typeof address==='object');
  const {port}=address;
  tmp.close();await once(tmp,'close');
  const c={port,control:token(),cli:'cli',version:RELEASE,startup:'login',startupHash:'fixture'};
  privateJSON(configPath(),c);
  const path=join(work,'test #1.html');
  const {chart}=charts.create(path);
  assert.ok(chart.format===DOCUMENT_FORMAT&&chart.localOpen);
  const original=readFileSync(path,'utf8');
  const key=fileKey(path,chart.localOpen.id);
  const ready='/ready/'+key+'/'+hex(original);
  assert.ok(!original.includes(c.control)&&!original.includes('mindmap-session='));
  const stop=await serve(c);
  const call=(route:string,headers:Record<string,string>={},method='GET')=>new Promise<{status:number;body:string}>((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path:route,method,headers},res=>{
      let body='';
      res.on('data',part=>body+=part).on('end',()=>resolve({status:res.statusCode!,body}));
    });
    req.on('error',reject);req.end();
  });
  const fileHeaders={Origin:'null','Sec-Fetch-Mode':'cors','Sec-Fetch-Dest':'empty'};
  const navigation={'Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
  try{
    assert.equal((await call('/stop',{},'POST')).status,405);
    assert.equal((await call(ready,{...fileHeaders,Host:'example.org'})).status,404);
    assert.equal((await call(ready,{...fileHeaders,Origin:'https://example.org'})).status,404);
    assert.equal((await call(ready.replace(key,token()),fileHeaders)).status,404);
    assert.equal((await call('/ready/'+encodeURIComponent(path),fileHeaders)).status,404);
    assert.equal((await call('/ready/'+key+'/'+token(),fileHeaders)).status,409);
    const ticket=await call(ready,fileHeaders);
    assert.equal(ticket.status,200);
    assert.match(ticket.body,/^[a-f0-9]{64}$/);
    const open='/open/'+ticket.body;
    assert.equal((await call(open,fileHeaders)).status,404);
    assert.equal((await call(open,{...navigation,'Sec-Fetch-Dest':'iframe'})).status,404);
    assert.equal((await call(open,navigation)).status,303);
    assert.equal((await call(open,navigation)).status,410);
    assert.equal(readFileSync(path,'utf8'),original);
    writeFileSync(path,original.replace(chart.localOpen.id,token()));
    assert.equal((await call('/ready/'+key+'/'+hex(readFileSync(path)),fileHeaders)).status,404);
  }finally{stop()}
});
