import { access, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FORMAT, RELEASE, parseGraph, serializeGraph } from '../src/model.ts';

const runtime = fileURLToPath(new URL('../../dist/html/runtime/' + RELEASE + '/', import.meta.url));

/** Migration is a new file, never a change to a running binding or its shared resources. */
export async function upgradeCopy(input: string, output: string) {
  if (!/^[.]html?$/i.test(extname(output))) throw new Error('请为升级副本指定 HTML 文件名。');
  const { graph, diagnostics } = parseGraph(await readFile(input, 'utf8'), false);
  if (!graph || diagnostics.length) throw new Error('请先修复原图。' + diagnostics.map(d => d.message).join(' '));
  if (graph.format) throw new Error('已是新版文件，无须升级。');
  const reference = async (name: string) => {
    const file = resolve(runtime, name);
    await access(file);
    const path = relative(dirname(resolve(output)), file);
    return isAbsolute(path) ? pathToFileURL(file).href : path.split(sep).map(encodeURIComponent).join('/');
  };
  graph.resources = { css: [await reference('app.css')], scripts: [await reference('app.js')] };
  if (dirname(resolve(input)) !== dirname(resolve(output))) graph.assetBase ??= new URL('.', pathToFileURL(input)).href;
  graph.format = FORMAT;
  for (const node of graph.nodes) for (const edge of node.edges) edge.direction = 'directed';
  await writeFile(output, serializeGraph(graph), { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw new Error('用法 npm run upgrade:copy -- 原图.html 新副本.html');
  await upgradeCopy(process.argv[2], process.argv[3]);
  console.log('已创建升级副本', resolve(process.argv[3]));
}
