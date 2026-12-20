import { readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FORMAT, RELEASE, parseGraph, serializeGraph } from '../src/model.ts';
import { fromGraph, isDocumentSource, parseDocument, serializeDocument } from '../src/document-codec.ts';

import { editorResources } from './runtime.ts';

/** Migration is a new file, never a change to a running binding or its shared resources. */
export async function upgradeCopy(input: string, output: string, toV3 = false) {
  if (!/^[.]html?$/i.test(extname(output))) throw new Error('请为升级副本指定 HTML 文件名。');
  const original = await readFile(input, 'utf8');
  const base=dirname(resolve(input)) !== dirname(resolve(output)) ? new URL('.',pathToFileURL(input)).href : undefined;
  if (isDocumentSource(original)) {
    const document=parseDocument(original,{upgrade:true});
    if(!toV3 || document.resources.scripts[0].endsWith('runtime/'+RELEASE+'/app.js'))
      throw Error('已是多视图文档。旧版多视图可用 --v3 创建新版副本。');
    document.resources=editorResources(output);
    if (base) document.assetBase??=base;
    await writeFile(output,serializeDocument(document),{flag:'wx'});
    return;
  }
  const { graph, diagnostics } = parseGraph(original, false);
  if (!graph || diagnostics.length) throw new Error('请先修复原图。' + diagnostics.map(d => d.message).join(' '));
  if (graph.format && !toV3) throw new Error('已是新版文件。升级到多视图文档请指定 --v3。');
  graph.resources = editorResources(output);
  if (base) graph.assetBase ??= base;
  if (!toV3) {
    graph.format = FORMAT;
    for (const node of graph.nodes) for (const edge of node.edges) edge.direction = 'directed';
  }
  await writeFile(output, toV3 ? serializeDocument(fromGraph(graph)) : serializeGraph(graph), { flag: 'wx' });
}

if (process.argv[1] && /[\\/]upgrade-copy\.(ts|mjs)$/.test(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const toV3 = args[0] === '--v3';
  if (toV3) args.shift();
  if (args.length !== 2) throw new Error('用法 npm run upgrade:copy -- [--v3] 原图.html 新副本.html');
  await upgradeCopy(args[0], args[1], toV3);
  console.log('已创建升级副本', resolve(args[1]));
}
