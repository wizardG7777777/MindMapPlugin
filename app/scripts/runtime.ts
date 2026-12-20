import { accessSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RELEASE } from '../src/model.ts';

// Source commands use the repository build. Bundled commands travel with the editor.
const here = fileURLToPath(import.meta.url);
const packageRoot = here.endsWith('.ts') ? fileURLToPath(new URL('../../dist/html/', import.meta.url)) : dirname(here);
export const editorDirectory = join(packageRoot, 'runtime', RELEASE);

export function editorResources(output: string) {
  function reference(name: string) {
    const file = join(editorDirectory, name);
    try { accessSync(file); }
    catch { throw Error('找不到编辑器资源，请先运行 npm run build 或恢复完整的交付包。'); }
    const path = relative(dirname(output), file);
    return isAbsolute(path) ? pathToFileURL(file).href : path.split(sep).map(encodeURIComponent).join('/');
  }
  return { css:[reference('app.css')], scripts:[reference('app.js')] };
}
