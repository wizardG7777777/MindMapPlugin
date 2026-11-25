import type { BoundFileHandle, DiskFile, Snapshot } from './file-session.ts';

const unavailable = '无法连接本机预绑定会话。请确认打开此图的进程仍在运行。';

/** The fragment is launcher-only. Never persist its capability in graph HTML or IndexedDB. */
export function preboundFile(entry: string): BoundFileHandle | null {
  const file = new URL(entry);
  const params = new URLSearchParams(file.hash.slice(1));
  if (file.protocol !== 'file:' || !params.has('mindmap-session')) return null;
  const key = params.get('mindmap-session')!;
  const port = params.get('port') ?? '';
  if (!/^[a-f0-9]{64}$/.test(key) || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error('预绑定地址无效，请通过插件重新打开此图。');
  }
  file.hash = '';
  const endpoint = `http://127.0.0.1:${port}/document`;
  const headers = { Authorization: 'Bearer ' + key, 'X-MindMap-File': encodeURIComponent(file.href) };
  let cached: DiskFile | undefined;
  async function call(options: RequestInit) {
    try {
      return await fetch(endpoint, { ...options, cache: 'no-store', credentials: 'omit',
        redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
    } catch { throw new Error(unavailable); }
  }
  return {
    name: decodeURIComponent(file.pathname.split('/').at(-1)!),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    async getFile() {
      const previous = cached;
      const res = await call({ headers: { ...headers, ...(previous?.revision ? { 'If-None-Match': previous.revision } : {}) } });
      if (res.status === 304 && previous) return previous;
      if (!res.ok) throw new Error(unavailable);
      const { source, modified, size, revision } = await res.json();
      cached = { text: async () => source, lastModified: modified, size, revision };
      return cached;
    },
    async replaceIfCurrent(baseline: Snapshot, source: string) {
      if (!baseline.revision) throw new Error('缺少预绑定文件版本，未执行保存。');
      const res = await call({ method: 'PUT', headers: { ...headers, 'If-Match': baseline.revision,
        'Content-Type': 'text/html; charset=utf-8' }, body: source });
      if (res.status === 412) return false;
      if (!res.ok) throw new Error('预绑定文件写入失败，请检查文件和编辑会话。');
      return true;
    }
  };
}
