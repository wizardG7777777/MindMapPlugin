import { RELEASE, type Graph } from './model.ts';
import { readSnapshot, type FileHandle, type Snapshot } from './file-session.ts';

interface OpenedHTML {
  handle: FileHandle | null;
  snapshot: Snapshot;
  importedName: string | null;
}

/** A file input gives us a snapshot and a name, never a writable handle or a directory. */
function chooseHTML(): Promise<File | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.html,.htm,text/html';
    input.hidden = true;
    const finish = () => {
      input.remove();
      resolve(input.files?.[0] ?? null);
    };
    input.onchange = input.oncancel = finish;
    document.body.append(input);
    try { input.click(); }
    catch (error) { input.remove(); reject(error); }
  });
}

export async function openHTML(): Promise<OpenedHTML | null> {
  if (window.showOpenFilePicker) {
    const [handle] = await window.showOpenFilePicker({
      multiple: false, types: [{ description: 'MindMap HTML', accept: { 'text/html': ['.html', '.htm'] } }],
    });
    return handle ? { handle, snapshot: await readSnapshot(handle), importedName: null } : null;
  }
  const file = await chooseHTML();
  if (!file) return null;
  if (!/\.html?$/i.test(file.name)) throw new Error('请选择 HTML 文件（.html 或 .htm）。');
  const snapshot = { source: await file.text(), modified: file.lastModified, size: file.size };
  return { handle: null, snapshot, importedName: file.name };
}

/** Never export an ephemeral loopback address or run a script supplied by an imported file. */
function editorResources(script: string): Graph['resources'] {
  const url = URL.canParse(script) ? new URL(script) : null;
  if (!url || !['file:', 'https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !url.pathname.endsWith('/runtime/' + RELEASE + '/app.js') || url.search || url.hash ||
      /\/[a-f0-9]{64}\//.test(url.pathname)) {
    throw new Error('找不到可供重新打开的编辑器资源。请保留本页草稿。');
  }
  return { scripts: [url.href], css: [new URL('app.css', url).href] };
}

/** Reopening from another directory must not depend on the download location.
 * A file input hides the parent directory, so never borrow the previous chart's image base. */
export function prepareCopy(model: Pick<Graph, 'resources' | 'assetBase'>, base: string | null, runtime?: string) {
  if(model.resources.scripts[0]?.startsWith('data:'))return;
  if (runtime !== undefined || !base) {
    model.resources = editorResources(runtime ?? '');
  } else {
    const resolve = (url: string) => new URL(url, base).href;
    model.resources = { scripts: model.resources.scripts.map(resolve), css: model.resources.css.map(resolve) };
  }
  if (base) model.assetBase ??= new URL('.', base).href;
}

export function downloadHTML(name: string, source: string) {
  const link = document.createElement('a');
  link.download = /\.html?$/i.test(name) ? name : name + '.html';
  link.href = URL.createObjectURL(new Blob([source], { type: 'text/html;charset=utf-8' }));
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    // Firefox may still be dispatching the save dialog after click() returns.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}
