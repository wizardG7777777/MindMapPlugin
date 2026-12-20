import { build } from 'esbuild';
import { chmod, mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { serializeGraph, FORMAT, RELEASE, type Graph } from '../src/model.ts';
import { DOCUMENT_FORMAT } from '../src/document.ts';
import { starterChart } from './chart-file.ts';
import { serializeDocument } from '../src/document-codec.ts';
import { reviewData, subset } from './review-data.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, '../dist/html');
const runtime = resolve(output, 'runtime', RELEASE);
const pkg = JSON.parse(await readFile(resolve(root, '../package.json'), 'utf8'));
const runtimeFiles = ['app.js', 'app.css', 'app.js.LEGAL.txt', 'manifest.json'];
if (pkg.version !== RELEASE || runtimeFiles.some(name => !pkg.files.includes(`dist/html/runtime/${RELEASE}/${name}`))) {
  throw Error('请同步 npm 包版本及 files 中的编辑器资源路径。');
}
await mkdir(runtime, { recursive: true });
await build({ entryPoints: [resolve(root, 'src/app.tsx')], bundle: true, outfile: resolve(runtime, 'app.js'),
  platform: 'browser', format: 'iife', target: ['chrome120', 'firefox140'], minify: true, legalComments: 'linked',
  loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' } });
await build({ entryPoints: ['bind-file', 'open-editable', 'mindmap'].map(name => resolve(root, `scripts/${name}.ts`)), bundle: true,
  outdir: output, outExtension: { '.js': '.mjs' }, platform: 'node', format: 'esm', target: ['node22.18'] });
// npm links the executable directly on macOS and Linux.
await chmod(resolve(output, 'mindmap.mjs'), 0o755);
const graph: Graph = {
  format: FORMAT, lang: 'zh-CN', title: '最小图文件', classes: ['map', 'default'],
  resources: { css: [`../runtime/${RELEASE}/app.css`], scripts: [`../runtime/${RELEASE}/app.js`] },
  nodes: [{ id: 'node-1', classes: ['basic'], shape: 'round-rect', x: 0, y: 0,
    title: '最小图文件', card: '在页面中编辑，手动保存后写回这个 HTML。\n\n公式：$x^2 + y^2 = 1$。',
    notes: '这段笔记在收起时隐藏，但仍完整保存。', edges: [] }],
};
await mkdir(resolve(output, 'maps'), { recursive: true });
// Generated samples are templates. Never overwrite a file used for an ongoing test.
await writeFile(resolve(output, 'maps/minimal.html'), serializeGraph(graph));
const starter=starterChart('新文档',graph.resources);
await writeFile(resolve(output,'maps/starter.html'),serializeDocument(starter));
const review=await reviewData();
await writeFile(resolve(output,'maps/studio.html'),serializeDocument(review));
for(const set of review.datasets)
  await writeFile(resolve(output,'maps',set.id+'.html'),serializeDocument(subset(review,set.id)));
await writeFile(resolve(output,'file-interface.md'),await readFile(resolve(root,'../docs/design/file-interface.md')));
const packageReadme = await readFile(resolve(root, 'PACKAGE-README.md'), 'utf8');
await writeFile(resolve(output, 'README.md'), packageReadme.replaceAll('{{RELEASE}}', RELEASE));
const manifest: Record<string, unknown> = { release: RELEASE, format: DOCUMENT_FORMAT,
  formats:['mindmap/1',FORMAT,DOCUMENT_FORMAT], transport: 'local relative classic script', files: {} };
for (const filename of ['app.js', 'app.css']) {
  const bytes = await readFile(resolve(runtime, filename));
  (manifest.files as Record<string, unknown>)[filename] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
await writeFile(resolve(runtime, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Built ${output}; sample: maps/minimal.html`);
