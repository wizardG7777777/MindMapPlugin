import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE } from '../src/model.ts';
import { parsePackResult } from './npm-pack.ts';

// Only the staged package can be published. Keep the checkout private and
// never ship development scripts, personal diagrams or the demo website.
const root = fileURLToPath(new URL('../../', import.meta.url));
const { name, version, engines, bin, type, files } = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8')
);
const npm = process.env.npm_execpath;
if (!npm || !/^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/.test(version)) {
  throw Error('Use npm run pack:public with a stable or alpha version.');
}
const tag = version.includes('-') ? 'alpha' : 'latest';
const output = join(root, 'dist', 'public');
await mkdir(output, {recursive: true});
const stage = await mkdtemp(join(output, 'pack-'));
try {
  for (const file of files) {
    if (!/^dist\/html\/[\w./-]+$/.test(file) || file.includes('..')) throw Error('Unexpected file ' + file);
    const dest = resolve(stage, file);
    await mkdir(dirname(dest), {recursive: true});
    await copyFile(join(root, file), dest);
  }
  const pkg = {
    name, version, type, engines, bin, files,
    description: 'Create and edit local HTML mind maps and charts with AI agents and the MindMap CLI.',
    homepage: 'https://mindmap-plugin.vercel.app/',
    keywords: ['mindmap', 'charts', 'agent-skills', 'offline', 'cli'],
    publishConfig: { access: 'public', tag, registry: 'https://registry.npmjs.org/' },
  };
  await writeFile(join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  const readme = await readFile(join(root, 'app', 'npm-readme.md'), 'utf8');
  await writeFile(join(stage, 'README.md'), readme.replaceAll('{{PACKAGE}}', name)
    .replaceAll('{{SPEC}}', name + '@' + (tag === 'latest' ? tag : version))
    .replaceAll('{{CHANNEL}}', tag === 'latest' ? '正式版' : '公开测试版')
    .replaceAll('{{ARCHIVE}}', name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz')
    .replaceAll('{{VERSION}}', version).replaceAll('{{EDITOR}}', RELEASE));
  const packed = parsePackResult(execFileSync(process.execPath, [
    npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', output,
  ], { cwd: stage, encoding: 'utf8', windowsHide: true }), pkg);
  const names = packed.files.map(item => item.path).sort();
  if (names.join('\n') !== [...files, 'package.json', 'README.md'].sort().join('\n')) {
    throw Error('Package contents differ from the release manifest');
  }
  console.log(join(output, packed.filename), packed.integrity);
} finally {
  await rm(stage, { recursive: true, force: true });
}
