import { copyFile, mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { RELEASE } from '../src/model.ts';
import { viewKinds } from '../src/document.ts';
import { parseDocument, serializeDocument } from '../src/document-codec.ts';
import { embedded } from '../src/portable.ts';
import { bundledThemes } from '../src/theme-pack.ts';
import { showcaseDocument, descriptions } from './showcase-data.ts';

import { locales, edition, localDocument } from './showcase-i18n.ts';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const site = resolve(repo, 'site');
const cli = resolve(repo, 'dist/html/mindmap.mjs');
const { name: cliName, version: cliVersion } = JSON.parse(
  await readFile(resolve(repo, 'package.json'), 'utf8')
);
const doc = showcaseDocument();
const entries = doc.views.map((view) => {
  const [name, title, prompt] = descriptions[view.id];
  return { id: view.id, name, title, prompt, kind: view.kind };
});
const archive = cliName.replace(/^@/, '').replace('/', '-') + '-' + cliVersion + '.tgz';
// Only the public package can be installed from npm. Local builds ship their own archive.
const installFromNpm = cliName === '@magic_mindmap/cli' && !process.argv.includes('--direct');
const catalog = {
  entries,
  themes: bundledThemes,
  release: RELEASE,
  cliName,
  cliVersion,
  archive,
  installFromNpm,
  kinds: viewKinds.length,
};
const output = resolve(repo, 'dist');
await mkdir(output, { recursive: true });
const work = await mkdtemp(resolve(output, 'site-build-'));
try {
  const source = resolve(work, 'examples.html'),
    portable = resolve(work, 'demo.html');
  await writeFile(source, serializeDocument(doc));
  // Use the packaged CLI export path, isolated from installed or private themes.
  execFileSync(process.execPath, [cli, 'standalone', source, portable], {
    cwd: work,
    env: { ...process.env, MINDMAP_DATA_HOME: resolve(work, 'profile') },
    windowsHide: true,
  });
  const html = await readFile(portable, 'utf8'),
    checked = parseDocument(html);
  if (!embedded(checked.resources) || checked.assetBase || checked.views.length !== entries.length)
    throw Error('独立示例验证失败');
  const languages: Record<string, ReturnType<typeof edition>['catalog']> = {};
  for (const code of locales) {
    const result = edition(code, checked);
    languages[code] = result.catalog;
    if (code !== 'zh-CN')
      await writeFile(resolve(site, 'demo-' + code + '.html'), localDocument(result.doc));
  }
  await copyFile(resolve(output, 'public', archive), resolve(site, archive));
  await writeFile(resolve(site, 'demo.html'), html);
  await writeFile(
    resolve(site, 'catalog.js'),
    'window.mindmapCatalog = ' + JSON.stringify({ ...catalog, languages }) + ';\n'
  );
  console.log(
    'MindMap ' +
      RELEASE +
      ' · ' +
      entries.length +
      ' editable examples · ' +
      viewKinds.length +
      ' view kinds'
  );
} finally {
  await rm(work, { recursive: true, force: true });
}
