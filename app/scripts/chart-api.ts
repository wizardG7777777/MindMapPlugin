import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkSource } from '../src/check-source.ts';
import { bindFile } from './bind-file.ts';
import { chartFile, createChart, requireHTML, type Chart } from './chart-file.ts';
import {boundEditor} from './resource-store.ts';
import { upgradeCopy } from './upgrade-copy.ts';

/** Run this in the browser's host environment, independently from the launcher.
 * A local listen() or a self-test inside an isolated process cannot prove host reachability.
 * The probe has neither the session credential nor access to file data. */
export async function checkBinding(port: string) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('绑定端口无效。');
  const url = 'http://127.0.0.1:' + port + '/document';
  const preflight = async (method: 'GET'|'PUT') => {
    const res = await fetch(url, {
      method: 'OPTIONS', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: {Origin:'null','Access-Control-Request-Method':method,
        'Access-Control-Request-Headers':'authorization,content-type,x-mindmap-file,if-match,if-none-match'},
    });
    const includes = (name:string, value:string) =>
      (res.headers.get(name)??'').toLowerCase().split(',').map(s=>s.trim()).includes(value.toLowerCase());
    if (res.status !== 204 || res.headers.get('X-MindMap-Binding') !== '1' ||
        res.headers.get('Access-Control-Allow-Origin') !== 'null' ||
        !includes('Access-Control-Allow-Methods',method) ||
        !['authorization','x-mindmap-file','content-type','if-match','if-none-match']
          .every(h=>includes('Access-Control-Allow-Headers',h))) throw Error('不兼容的文件服务。');
  };
  try { await Promise.all([preflight('GET'),preflight('PUT')]); }
  catch { throw Error('浏览器所在环境无法访问文件服务。请在同一宿主环境重新启动绑定，勿交付此地址。'); }
}

async function openChart(input:string, view=false) {
  if (view) {
    const file=chartFile(input);
    const url=pathToFileURL(file.path);
    const chart=file.read().chart;
    if(chart.format==='mindmap/3'&&chart.localOpen)url.hash='mindmap-view';
    return {mode:'view' as const,url:url.href,close:()=>{}};
  }
  const resources=chartFile(input).read().chart.resources;
  const binding=await bindFile(input,'http',boundEditor(resources));
  return {mode:'edit' as const,...binding};
}

// JSON Pointer with the add, replace and remove operations of JSON Patch.
// Only own properties can be addressed. Validate the complete transaction before committing.
export interface Change {op:'add'|'replace'|'remove';path:string;value?:unknown}
function patch(chart:Chart, changes:Change[]) {
  if (!Array.isArray(changes) || !changes.length) throw Error('请提供非空的 changes 数组。');
  for (const change of changes) {
    const {op,path,value}=change;
    if (typeof path!=='string'||!path.startsWith('/')||/~(?![01])/.test(path)||
      !['add','replace','remove'].includes(op)||(op!=='remove'&&!Object.hasOwn(change,'value')))
      throw Error('无效的局部修改。');
    const parts=path.slice(1).split('/').map(k=>k.replaceAll('~1','/').replaceAll('~0','~'));
    let node:unknown=chart;
    for (const [i,key] of parts.entries()) {
      const last=i===parts.length-1;
      if (!node || typeof node!=='object' || ['constructor','prototype','__proto__'].includes(key))
        throw Error('无效路径 '+path);
      if (Array.isArray(node)) {
        const insert=last&&op==='add';
        const index=insert&&key==='-'?node.length:/^(0|[1-9]\d*)$/.test(key)?Number(key):-1;
        if(index<0||index>node.length||(!insert&&index===node.length))throw Error('数组位置无效 '+path);
        if (!last) node=node[index];
        else if (insert) node.splice(index,0,value);
        else if (op==='remove') node.splice(index,1);
        else node[index]=value;
      } else {
        const record=node as Record<string,unknown>;
        if ((!last||op!=='add')&&!Object.hasOwn(record,key))throw Error('找不到字段 '+path);
        if (!last) node=record[key];
        else if (op==='remove') delete record[key];
        else record[key]=value;
      }
    }
  }
  return chart;
}

export const charts = {
  create:createChart,
  open:openChart,
  check:checkBinding,
  read:(path:string)=>chartFile(path).read(),
  save:(path:string,{revision,chart}:{revision:string;chart:Chart})=>
    chartFile(path,true).commit(revision,()=>chart),
  update:(path:string,{revision,changes}:{revision:string;changes:Change[]})=>
    chartFile(path,true).commit(revision,chart=>patch(chart,changes)),
  validate(path:string) {
    requireHTML(path);
    const result=checkSource(readFileSync(path,'utf8'));
    return {...result,valid:result.valid&&!result.diagnostics.length};
  },
  watch:(path:string,notify:Parameters<ReturnType<typeof chartFile>['watch']>[0])=>chartFile(path).watch(notify),
  close:(session:{close():void})=>session.close(),
  upgrade:(path:string,copy:string)=>upgradeCopy(path,copy,true),
};
