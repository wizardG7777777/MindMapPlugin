import {fromMarkdown} from 'mdast-util-from-markdown';
import type {RootContent,Root} from 'mdast';
import type {DocumentModel} from './document.ts';
import {RELEASE,type Graph} from './model.ts';

type Resources=Graph['resources'];
export const embedded=(resources:Resources)=>resources.scripts[0]?.startsWith('data:')??false;
export function embeddedResources(js:string,css:string):Resources {
  return {scripts:['data:text/javascript;base64,'+js+'#/runtime/'+RELEASE+'/app.js'],
    css:['data:text/css;base64,'+css+'#/runtime/'+RELEASE+'/app.css']};
}
export function validEmbedded(ref:string,version:string,ext:string){
  const prefix='data:text/'+(ext==='js'?'javascript':'css')+';base64,';
  const fragment='#/runtime/'+version+'/app.'+ext;
  if(!ref.startsWith(prefix)||!ref.endsWith(fragment))return false;
  const bytes=ref.slice(prefix.length,-fragment.length);
  return bytes.length%4===0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(bytes);
}

// Match Markdown images (including references) without treating code samples
// as file requests. Store bytes separately so text, limits and undo remain intact.
export function imageSources(doc:DocumentModel) {
  const urls=new Set<string>();
  const scan=(value:unknown)=>{
    if(typeof value!=='string'||!value.includes('!['))return;
    const refs=new Map<string,string>(),names=new Set<string>();
    const visit=(node:Root|RootContent)=>{
      if(node.type==='image')urls.add(node.url);
      if(node.type==='imageReference')names.add(node.identifier);
      if(node.type==='definition')refs.set(node.identifier,node.url);
      if('children' in node)node.children.forEach(visit);
    };
    visit(fromMarkdown(value));
    for(const name of names)if(refs.has(name))urls.add(refs.get(name)!);
  };
  for(const set of doc.datasets)for(const row of set.rows){
    for(const key of ['title','card','notes'])scan(row.values[key]);
  }
  return [...urls].filter(s=>!/^data:image\//i.test(s));
}

export function base64(bytes:Uint8Array) {
  let binary='';
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary);
}
export const imageType=(url:string)=>{
  const ext=url.split(/[?#]/)[0].split('.').at(-1)?.toLowerCase();
  if(!ext||!['jpg','jpeg','png','gif','webp','avif'].includes(ext))throw Error('请使用 PNG、JPEG、GIF、WebP 或 AVIF 图片。');
  return 'image/'+(ext==='jpg'?'jpeg':ext);
};
export async function embedImages(doc:DocumentModel,load:(url:string)=>Promise<string>) {
  const images:Record<string,string>={};
  for(const url of imageSources(doc)){
    if(Object.hasOwn(Object.prototype,url)||url==='prototype')throw Error('请重命名图片。');
    images[url]=doc.images?.[url]??await load(url);
  }
  if(Object.keys(images).length)doc.images=images;
  else delete doc.images;
  delete doc.assetBase;
}

// Supplied by the build wrapper. Function source avoids dynamic code execution
// and works offline for file: pages even when fetch(file:) is unavailable.
declare function mindmapEditor(style?:string):void;
declare const mindmapStyle:string|undefined;
export async function browserResources():Promise<Resources>{
  const js=base64(new TextEncoder().encode('('+mindmapEditor.toString()+')();\n'));
  if(!mindmapStyle){
    const matches=Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]'))
      .map(el=>el.getAttribute('href')??'').filter(ref=>validEmbedded(ref,RELEASE,'css'));
    if(matches.length!==1)throw Error('找不到唯一的独立文档样式。');
    const css=matches[0];
    return {scripts:embeddedResources(js,'').scripts,css:[css]};
  }
  const packed=Uint8Array.from(atob(mindmapStyle),c=>c.charCodeAt(0));
  const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return embeddedResources(js,base64(new Uint8Array(await new Response(stream).arrayBuffer())));
}
