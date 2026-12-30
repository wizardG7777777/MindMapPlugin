import type { BoundFileHandle, DiskFile, Snapshot } from './file-session.ts';
import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5';

export class BindingError extends Error {
  readonly expired:boolean;
  constructor(expired=false) {
    super(expired?'原文件的绑定已失效。':'无法连接原文件的本机服务。');
    this.expired=expired;
  }
}

/** The session capability is launcher-only. Never persist it in graph HTML or IndexedDB. */
export function preboundFile(entry: string): BoundFileHandle | null {
  let file = new URL(entry);
  const params = new URLSearchParams(file.hash.slice(1));
  if (!['file:', 'http:'].includes(file.protocol) || !params.has('mindmap-session')) return null;
  const key = params.get('mindmap-session')!;
  const port = params.get('port') ?? '';
  if (!/^[a-f0-9]{64}$/.test(key) || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error('预绑定地址无效，请通过插件重新打开此图。');
  }
  const http = file.protocol === 'http:';
  if (http) {
    const prefix = '/' + key;
    if (file.hostname !== '127.0.0.1' || Number(file.port || 80) !== Number(port) ||
        file.username || file.password || file.search || !file.pathname.startsWith(prefix + '/')) {
      throw new Error('预绑定地址无效，请通过插件重新打开此图。');
    }
    file = new URL('file://' + file.pathname.slice(prefix.length));
  }
  const servedRoot = http ? `http://127.0.0.1:${port}/${key}` : '';
  file.hash = '';
  const endpoint = `http://127.0.0.1:${port}/document`;
  const headers = { Authorization: 'Bearer ' + key, 'X-MindMap-File': encodeURIComponent(file.href) };
  let cached: DiskFile | undefined;
  async function call(options: RequestInit,url=endpoint) {
    try {
      return await fetch(url, { ...options, cache: 'no-store', credentials: 'omit',
        redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
    } catch { throw new BindingError(); }
  }
  async function drafts(method:string,value?:unknown) {
    const body=value===undefined?undefined:JSON.stringify(value);
    const res=await call({method,headers:{...headers,'Content-Type':'application/json'},body,
      keepalive:!!body && new Blob([body]).size<60000},endpoint.replace(/document$/,'drafts'));
    if(!res.ok && !(method==='DELETE' && res.status===412))throw Error('本地草稿服务不可用，当前页面的编辑仍保留。');
    return res;
  }
  return {
    originalURL:file.href,
    drafts:{
      async list(){return (await drafts('GET')).json()},
      async put({id,base,data}){await drafts('PUT',{id,base,data})},
      async remove(id,updated){await drafts('DELETE',{id,updated})},
    },
    restoreEntry(source) {
      if (!servedRoot) return source;
      const document = parse(source);
      const visit = (node: DefaultTreeAdapterMap['node']) => {
        if ('tagName' in node) {
          const name = node.tagName === 'script' ? 'src' : node.tagName === 'link' ? 'href' : '';
          if (name==='src') node.attrs=node.attrs.filter(attr=>attr.name!=='data-mindmap-runtime');
          const original=node.attrs.find(attr=>attr.name==='data-mindmap-ref');
          if(name&&original){
            const attribute=node.attrs.find(attr=>attr.name===name);
            if(attribute)attribute.value=original.value;
            node.attrs=node.attrs.filter(attr=>attr!==original);
          } else for (const attr of node.attrs) {
            if (attr.name === name && attr.value.startsWith(servedRoot + '/')) {
              attr.value = 'file://' + attr.value.slice(servedRoot.length);
            }
          }
        }
        if ('childNodes' in node) node.childNodes.forEach(visit);
      };
      visit(document);
      return serialize(document);
    },
    name: decodeURIComponent(file.pathname.split('/').at(-1)!),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    async getFile() {
      const previous = cached;
      const res = await call({ headers: { ...headers, ...(previous?.revision ? { 'If-None-Match': previous.revision } : {}) } });
      if (res.status === 304 && previous) return previous;
      if (!res.ok) throw new BindingError(res.status===403);
      const { source, modified, size, revision } = await res.json();
      cached = { text: async () => source, lastModified: modified, size, revision };
      return cached;
    },
    async replaceIfCurrent(baseline: Snapshot, source: string) {
      if (!baseline.revision) throw new Error('缺少预绑定文件版本，未执行保存。');
      const res = await call({ method: 'PUT', headers: { ...headers, 'If-Match': baseline.revision,
        'Content-Type': 'text/html; charset=utf-8' }, body: source });
      if (res.status === 412) return false;
      if (res.status === 403 || res.status >= 500) throw new BindingError(res.status===403);
      if (!res.ok) throw new Error('预绑定文件写入失败，请检查文件和编辑会话。');
      return true;
    }
  };
}
