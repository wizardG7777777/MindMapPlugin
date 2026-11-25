import { FileSession, readSnapshot, type FileHandle } from './file-session.ts';

interface FirstSaveOptions {
  pick(): Promise<FileHandle>;
  prepare(handle: FileHandle): Promise<{ commit(): void; discard(): Promise<void> }>;
  source(): string;
  active(): boolean;
  saved(handle: FileHandle): void;
}

/** Adopt the chosen destination only after the write closes. A conflict in another
 * file must never load that file over the temporary graph or discard its edits. */
export async function saveTemporaryGraph({ pick, prepare, source, active, saved }: FirstSaveOptions) {
  const handle = await pick(); // Native Save dialog owns naming and overwrite confirmation.
  if (!active()) return;
  if (!/\.html?$/i.test(handle.name)) throw new Error('请选择 HTML 文件名（.html 或 .htm）。');
  const snapshot = await readSnapshot(handle);
  if (!active()) return;
  const selection = await prepare(handle);
  let failure: unknown;
  const session = new FileSession(handle, snapshot, () => {}, error => { failure = error; });
  try {
    if (!active()) return;
    const written = await session.save(source(), Promise.resolve('granted')); // showSaveFilePicker grants write access.
    if (!active()) return;
    if (!written) throw failure ?? new Error('所选文件在保存期间发生了变化。请重新选择保存位置，当前修改仍保留。');
    try { selection.commit(); }
    finally { saved(handle); }
  } finally {
    session.stop();
    await selection.discard();
  }
}
