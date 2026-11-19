import { readSnapshot, type FileHandle } from './file-session.ts';
import { parseGraph } from './model.ts';

interface PreparedHandle { commit(): void; discard(): Promise<void> }
interface FirstSaveOptions {
  loadedSource: string;
  entryURL: string;
  pick(): Promise<FileHandle[]>;
  prepare(handle: FileHandle): Promise<PreparedHandle>;
  active(): boolean;
}

function sourceIdentity(source: string): string {
  // Compare the loaded source, never the edited model. Browser HTML serialization may
  // normalize quoting/whitespace, so raw boot DOM bytes cannot identify the disk source.
  const parsed = parseGraph(source, false);
  if (!parsed.graph || parsed.diagnostics.length) throw new Error('无法核对原图文件，未执行保存；当前修改仍保留。');
  return JSON.stringify(parsed.graph);
}

/** Acquire a capability for the loaded file without loading it over the user's draft. */
export async function prepareFirstSave({ loadedSource, entryURL, pick, prepare, active }: FirstSaveOptions) {
  const expectedName = decodeURIComponent(new URL(entryURL).pathname.split('/').at(-1) ?? '');
  const [handle] = await pick(); // Keep the file picker on the original user activation.
  if (!active() || !handle) return null;
  if (!expectedName || handle.name !== expectedName) {
    throw new Error(`请选择当前打开的“${expectedName || '图文件'}”；未写入所选文件，当前修改仍保留。`);
  }
  // Request editing permission immediately after the picker, before disk/IndexedDB work.
  if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('未获得文件写入授权，内容未保存；当前修改仍保留，可再次点击“保存”授权。');
  }
  if (!active()) return null;
  let snapshot;
  try { snapshot = await readSnapshot(handle); }
  catch (error) { throw new Error('无法读取所选文件以核对保存目标；未执行保存，当前修改仍保留，可再次点击“保存”重试。', { cause: error }); }
  if (!active()) return null;
  if (sourceIdentity(loadedSource) !== sourceIdentity(snapshot.source)) {
    throw new Error('所选文件与页面载入时的内容不一致，可能选错文件或磁盘已有更新；未覆盖文件，当前修改仍保留。');
  }
  const prepared = await prepare(handle);
  if (!active()) { await prepared.discard(); return null; }
  return { handle, snapshot, commit: () => prepared.commit(), discard: () => prepared.discard() };
}
