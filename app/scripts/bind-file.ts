import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RELEASE, supportsEditor } from '../src/model.ts';
import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5';
import { chartFile, decode, encode } from './chart-file.ts';
import { draftStore, maxDraftBytes } from './draft-store.ts';

export type BindingTransport = 'file' | 'http';

/** One process binds one existing graph. The page cannot select a path through HTTP. */
export async function bindFile(input: string, transport: BindingTransport = 'file', editor?:string, topLevel=false) {
  const store=chartFile(input,true);
  const {path,snapshot}=store;
  const {chart:original}=store.read();
  if (!supportsEditor(original.format,original.resources)) throw Error('图文件与 MindMap 运行资源版本不匹配。');
  const fileURL = pathToFileURL(path);
  const encodedFile = encodeURIComponent(fileURL.href);
  const staticFiles = new Map<string, string>([[fileURL.pathname, path]]);
  if (editor) {
    // The editing host supplies its own client, including for pre-HTTP documents.
    // Never change disk references or serve arbitrary paths from the HTML.
    for (const name of ['app.css','app.js']) staticFiles.set('/editor/'+name,join(editor,name));
  } else if (transport==='http') {
    for (const reference of [...original.resources.css, ...original.resources.scripts]) {
      const resource = new URL(reference, fileURL);
      if (resource.protocol === 'file:') staticFiles.set(resource.pathname, fileURLToPath(resource));
    }
  }
  const secret = randomBytes(32).toString('hex');
  // A real editor reads the initial snapshot, then starts checking its revision.
  // Listening, loading static assets and unauthenticated OPTIONS are not evidence
  // that a browser can reach this document from its own network namespace.
  let confirmWatch!: () => void;
  const watching = new Promise<void>(resolve => { confirmWatch = resolve; });
  let port: number;
  let lastAccess=Date.now();
  function pageSource() {
    const source = snapshot().source;
    if (transport !== 'http') return source;
    const document = parse(editor ? encode(decode(source)) : source);
    const visit = (node: DefaultTreeAdapterMap['node']) => {
      if ('tagName' in node) {
        const name = node.tagName === 'script' ? 'src' : node.tagName === 'link' ? 'href' : '';
        const attribute = node.attrs.find(attr => attr.name === name);
        if (name==='src' && attribute && (editor || attribute.value.endsWith('runtime/'+RELEASE+'/app.js'))) {
          // Downloads must reopen after the loopback service exits, including on legacy hosts.
          const runtime = editor ? pathToFileURL(join(editor,'app.js')) : new URL(attribute.value,fileURL);
          if (runtime.protocol==='file:') node.attrs.push({name:'data-mindmap-runtime',value:runtime.href});
        }
        if (editor && name && attribute) {
          node.attrs.push({name:'data-mindmap-ref',value:attribute.value});
          attribute.value='/'+secret+'/editor/'+(name==='src'?'app.js':'app.css');
        } else if (attribute?.value.startsWith('file:')) {
          const resource = new URL(attribute.value, fileURL);
          if (!resource.host && staticFiles.has(resource.pathname)) {
            attribute.value = `http://127.0.0.1:${port}/${secret}${resource.pathname}`;
          }
        }
      }
      if ('childNodes' in node) node.childNodes.forEach(visit);
    };
    visit(document);
    return serialize(document);
  }
  const server = createServer(async (req, res) => {
    const end = (status: number) => { res.writeHead(status); res.end(); };
    const origin = req.headers.origin;
    if(topLevel){
      res.setHeader('Cross-Origin-Opener-Policy','same-origin');
      res.setHeader('X-Frame-Options','DENY');
    }
    const localOrigin = 'http://127.0.0.1:' + port;
    if (req.headers.host !== '127.0.0.1:' + port) return end(404);
    const drafts = req.url === '/drafts';
    if (req.url !== '/document' && !drafts) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
      if (transport!=='http') return end(404);
      if (origin && origin !== localOrigin) return end(403);
      let pathname: string;
      try { pathname = new URL(req.url ?? '/', localOrigin).pathname; }
      catch { return end(404); }
      const prefix = '/' + secret;
      if (!pathname.startsWith(prefix + '/')) return end(404);
      const sourcePath = pathname.slice(prefix.length);
      const file = staticFiles.get(sourcePath);
      if (!file) return end(404);
      try {
        const body = sourcePath === fileURL.pathname ? Buffer.from(pageSource()) : readFileSync(file);
        const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
          '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
        res.writeHead(200, { 'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Cache-Control': 'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch { end(404); }
      return;
    }
    if (origin !== undefined && origin !== 'null' && origin !== 'file://' && origin !== localOrigin) return end(403);
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.setHeader('X-MindMap-Binding', '1');
      res.setHeader('Access-Control-Allow-Methods', drafts ? 'GET, PUT, DELETE' : 'GET, PUT');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-MindMap-File, If-Match, If-None-Match');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      return end(204);
    }
    if (req.headers.authorization !== 'Bearer ' + secret || req.headers['x-mindmap-file'] !== encodedFile) return end(403);
    lastAccess=Date.now();
    try {
      if (drafts) {
        const copies = draftStore(path, secret);
        if (req.method === 'GET') {
          const json = JSON.stringify(copies.list());
          res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8' });
          return res.end(json);
        }
        if (req.method !== 'PUT' && req.method !== 'DELETE') return end(405);
        if (Number(req.headers['content-length']) > maxDraftBytes) return end(413);
        const chunks:Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size <= maxDraftBytes) chunks.push(chunk);
        }
        if (size > maxDraftBytes) return end(413);
        return end(copies.update(req.method, Buffer.concat(chunks).toString('utf8')));
      }
      if (req.method === 'GET') {
        const { source, size, modified, revision } = snapshot();
        if (req.headers['if-none-match'] === revision) {
          res.once('finish', confirmWatch);
          return end(304);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ source, size, modified, revision }));
      } else if (req.method === 'PUT') {
        const expected = req.headers['if-match'];
        if (typeof expected !== 'string') return end(428);
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const body=Buffer.concat(chunks).toString('utf8');
        if (body.includes(secret)) return end(422);
        try { end(store.replace(body, expected, original) ? 204 : 412); }
        catch (err) { end((err as NodeJS.ErrnoException).code ? 503 : 422); }
      } else end(405);
    } catch { end(503); }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('无法取得本机会话端口。');
  port = address.port;
  fileURL.hash = new URLSearchParams({ 'mindmap-session': secret, port: String(port) }).toString();
  const url = transport === 'http' ? `http://127.0.0.1:${port}/${secret}${fileURL.pathname}${fileURL.hash}` : fileURL.href;
  return { url, watching, get lastAccess(){return lastAccess}, close: () => server.close() };
}
if (process.argv[1] && /^bind-file\.(?:ts|mjs)$/.test(basename(process.argv[1])) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) { console.error('Usage: node bind-file.mjs <graph.html>'); process.exitCode = 2; }
  else console.log((await bindFile(process.argv[2])).url);
}
