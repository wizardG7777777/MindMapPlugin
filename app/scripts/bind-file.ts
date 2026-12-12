import { createHash, randomBytes } from 'node:crypto';
import { constants, accessSync, closeSync, fstatSync, fsyncSync, fchmodSync, openSync, readFileSync,
  realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseGraph, LEGACY_RELEASE, RELEASE, serializeGraph } from '../src/model.ts';

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

/** One process binds one existing graph. The page cannot select a path through HTTP. */
export async function bindFile(input: string) {
  const path = realpathSync(input);
  if (!/^\.html?$/i.test(extname(path))) throw new Error('请选择本地 MindMap HTML 文件。');
  accessSync(path, constants.R_OK | constants.W_OK);
  function snapshot() {
    if (realpathSync(path) !== path) throw new Error('绑定文件的路径发生了变化。');
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const before = fstatSync(fd);
      if (!before.isFile()) throw new Error('目标不是普通文件。');
      const bytes = readFileSync(fd);
      const after = fstatSync(fd);
      if (before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || bytes.length !== after.size) {
        throw new Error('读取时文件发生变化，请重试。');
      }
      return { source: bytes.toString('utf8'), modified: after.mtimeMs, size: after.size, mode: after.mode,
        revision: '"' + digest(bytes) + ':' + after.mtimeMs + '"' };
    } finally { closeSync(fd); }
  }
  const { graph: original, diagnostics } = parseGraph(snapshot().source);
  if (!original) throw new Error(diagnostics.map(d => d.object + ' ' + d.message).join(' '));
  const releases = original.format ? [RELEASE, '1.0.0-alpha.48.mixed.1', '1.0.0-alpha.43'] : [RELEASE, '1.0.0-alpha.48', LEGACY_RELEASE];
  if (original.resources.scripts.length !== 1 || !releases.some(version =>
    original.resources.scripts[0].endsWith(`runtime/${version}/app.js`))) {
    throw new Error('图文件与 MindMap 运行资源版本不匹配。');
  }
  const format = original.format;
  const references = JSON.stringify(original.resources);
  const fileURL = pathToFileURL(path);
  const encodedFile = encodeURIComponent(fileURL.href);
  const secret = randomBytes(32).toString('hex');
  // Also serializes commits by different binders of the same file, without locking readers.
  const temp = join(dirname(path), '.mindmap-' + digest(basename(path)).slice(0, 24) + '.saving');
  function replace(source: string, expected: string) {
    const graph = parseGraph(source, false);
    if (!graph.graph || graph.graph.format !== format || graph.diagnostics.length || JSON.stringify(graph.graph.resources) !== references ||
        serializeGraph(graph.graph) !== source) return 422;
    const fd = openSync(temp, 'wx', 0o600);
    let moved = false;
    try {
      writeFileSync(fd, source);
      const current = snapshot();
      if (expected !== current.revision) return 412;
      fchmodSync(fd, current.mode & 0o777);
      fsyncSync(fd);
      if (snapshot().revision !== expected) return 412;
      renameSync(temp, path); moved = true;
      return 204;
    } finally {
      closeSync(fd);
      if (!moved) unlinkSync(temp);
    }
  }

  let port: number;
  const server = createServer(async (req, res) => {
    const end = (status: number) => { res.writeHead(status); res.end(); };
    const origin = req.headers.origin;
    if (req.headers.host !== '127.0.0.1:' + port || req.url !== '/document') return end(404);
    if (origin !== 'null' && origin !== 'file://') return end(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, PUT');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-MindMap-File, If-Match, If-None-Match');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      return end(204);
    }
    if (req.headers.authorization !== 'Bearer ' + secret || req.headers['x-mindmap-file'] !== encodedFile) return end(403);
    try {
      if (req.method === 'GET') {
        const { source, size, modified, revision } = snapshot();
        if (req.headers['if-none-match'] === revision) return end(304);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ source, size, modified, revision }));
      } else if (req.method === 'PUT') {
        const expected = req.headers['if-match'];
        if (typeof expected !== 'string') return end(428);
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        end(replace(Buffer.concat(chunks).toString('utf8'), expected));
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
  return { url: fileURL.href, close: () => server.close() };
}
if (process.argv[1] && /^bind-file\.(?:ts|mjs)$/.test(basename(process.argv[1])) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) { console.error('Usage: node bind-file.mjs <graph.html>'); process.exitCode = 2; }
  else console.log((await bindFile(process.argv[2])).url);
}
