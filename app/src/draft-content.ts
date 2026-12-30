import {parseDocument,serializeDocument,syncNodeGraph} from './document-codec.ts';
import {DOCUMENT_FORMAT,type DocumentModel} from './document.ts';
import {parseGraph,serializeGraph,type Graph} from './model.ts';

export type DraftModel=DocumentModel|Graph;

// Keep the working data, never a second copy of the embedded editor or a
// temporary session URL. Reattach only the current file's trusted resources.
export function content(model:DraftModel):string {
  return JSON.stringify({...model,resources:undefined},(_key,value)=>
    value && typeof value==='object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])) : value);
}
export function draftSource(raw:string,current:DraftModel):string {
  const model=JSON.parse(raw);
  if(!model || model.format!==current.format)throw Error('草稿与当前文件格式不同，已保留两份内容。');
  model.resources=current.resources;
  if(model.format===DOCUMENT_FORMAT){
    const source=serializeDocument(model);
    parseDocument(source);
    return source;
  }
  const source=serializeGraph(model);
  const parsed=parseGraph(source,false);
  if(!parsed.graph || parsed.diagnostics.length)throw Error('草稿校验失败，未替换当前内容。');
  return source;
}

// Unlike an explicit save, autosave must not blur inputs, settle a gesture,
// change undo history or compute new ports as a side effect of typing.
export function projectDraft(doc:DocumentModel,graph:Graph,copies:Map<string,string>,moved:boolean) {
  const copy={...structuredClone({...doc,resources:undefined,images:undefined}),
    resources:doc.resources,images:doc.images};
  syncNodeGraph(copy,doc.active,graph,copies);
  if(moved)copy.views.find(v=>v.id===doc.active)!.layout!.mode='free';
  return copy;
}

type Value=unknown;
const equal=(a:Value,b:Value)=>JSON.stringify(a)===JSON.stringify(b);
const record=(v:Value):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function conflict():never {
  throw Error('双方修改了同一处内容，未合并。请下载当前副本后对照磁盘版，原文件和草稿均保留。');
}
// A missing value is a deletion. Never restore a deleted row automatically
// when the other writer edited it. Arrays without IDs are atomic values.
function merge(base:Value,local:Value,disk:Value):Value {
  if(equal(base,local)||equal(local,disk))return disk;
  if(equal(base,disk))return local;
  if(record(base)&&record(local)&&record(disk)){
    const keys=new Set([...Object.keys(base),...Object.keys(local),...Object.keys(disk)]);
    const get=(o:Record<string,unknown>,key:string)=>Object.hasOwn(o,key)?o[key]:undefined;
    const entries=[];
    for(const k of keys){
      const v=merge(get(base,k),get(local,k),get(disk,k));
      if(v!==undefined)entries.push([k,v]);
    }
    return Object.fromEntries(entries);
  }
  if(Array.isArray(base)&&Array.isArray(local)&&Array.isArray(disk)){
    const byId=(items:unknown[])=>{
      const map=new Map<string,unknown>();
      for(const item of items) {
        if(!record(item)||typeof item.id!=='string'||map.has(item.id))return conflict();
        map.set(item.id,item);
      }
      return map;
    };
    const a=byId(base),b=byId(local),c=byId(disk);
    const order=[...a.keys()],left=[...b.keys()],right=[...c.keys()];
    if(!equal(order,left)&&!equal(order,right)&&!equal(left,right))return conflict();
    const result=new Map<string,unknown>();
    for(const id of new Set([...order,...left,...right])){
      const value=merge(a.get(id),b.get(id),c.get(id));
      if(value!==undefined)result.set(id,value);
    }
    return (equal(order,left)?right:left).map(id=>result.get(id));
  }
  return conflict();
}
export function mergeDraft(original:string,working:string,disk:string):string {
  return JSON.stringify(merge(JSON.parse(original),JSON.parse(working),JSON.parse(disk)));
}
