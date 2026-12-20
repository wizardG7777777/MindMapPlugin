import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGraph, serializeGraph } from '../src/model.ts';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = resolve(repo, 'test-results/tmp');
await mkdir(temporary, { recursive: true });
const destination = await mkdtemp(resolve(temporary, 'html-manual-'));
await cp(resolve(repo, 'dist/html'), destination, { recursive: true });
const source = await readFile(resolve(destination, 'maps/minimal.html'), 'utf8');
for (const host of ['chrome', 'codex']) {
  const graph = parseGraph(source).graph!;
  graph.title = `${host} 文件流程验证`;
  graph.nodes[0].title = `${host} 初始图`;
  await writeFile(resolve(destination, `maps/${host}.html`), serializeGraph(graph));
}
for (const name of ['undirected', 'mixed']) {
  const fixture = await readFile(resolve(repo, 'verification/undirected-edges', name + '.html'), 'utf8');
  const { graph, diagnostics } = parseGraph(fixture, false);
  if (!graph || diagnostics.length) throw new Error('测试图无效 ' + name);
  graph.resources = parseGraph(source).graph!.resources;
  await writeFile(resolve(destination, 'maps', name + '.html'), serializeGraph(graph));
  if (name === 'mixed') {
    const dev = graph.nodes.find(node => node.id === 'dev');
    if (!dev) throw new Error('混合测试图缺少研发组。');
    Object.assign(dev, { x: -470, y: 280 });
    graph.title = '研发组 · 箭头弧度复测';
    await writeFile(resolve(destination, 'maps/dev-fan-in.html'), serializeGraph(graph));
  }
}
console.log(JSON.stringify({ ...Object.fromEntries(['studio','starter','cards','homes','trade','tasks','org'].map(name=>[name,resolve(destination,'maps',name+'.html')])),
  fanIn: resolve(destination, 'maps/dev-fan-in.html'),
  undirected: resolve(destination, 'maps/undirected.html'), mixed: resolve(destination, 'maps/mixed.html'),
  directory: destination, chrome: resolve(destination, 'maps/chrome.html'), codex: resolve(destination, 'maps/codex.html') }, null, 2));
