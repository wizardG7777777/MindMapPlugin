import {parseDocument} from './document-codec.ts';

async function digest(value:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}

// A local page gets only a short-lived navigation ticket. It cannot fetch
// the editor credential, choose a target path, read the file or write it.
export async function openRegisteredFile(source:string){
  if(location.protocol!=='file:'||location.host||location.hash||location.search||window!==window.top||
    !source.includes('"localOpen"'))return false;
  try{
    const entry=location.href;
    const available=()=>{
      if(location.href!==entry||sessionStorage.getItem('mindmap-file-session-v1:'+entry))return false;
      const prefix='mindmap-draft-v1:'+encodeURIComponent(location.pathname)+':';
      for(let i=0;i<localStorage.length;i++)if(localStorage.key(i)?.startsWith(prefix))return false;
      return true;
    };
    if(!available())return false;
    const local=parseDocument(source).localOpen;
    if(!local)return false;
    const [key,revision]=await Promise.all([
      digest(local.id+'\n'+decodeURIComponent(location.pathname)),digest(source),
    ]);
    const base='http://127.0.0.1:'+local.port;
    const res=await fetch(base+'/ready/'+key+'/'+revision,{
      cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(2500),
    });
    if(!res.ok)return false;
    const ticket=await res.text();
    if(!/^[a-f0-9]{64}$/.test(ticket)||!available())return false;
    location.replace(base+'/open/'+ticket);
    return true;
  }catch{return false} // Offline, moved file, blocked storage or an absent service.
}
