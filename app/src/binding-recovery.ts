import { parse, serialize } from 'parse5';
import { FileReadError, readSnapshot, sameSnapshot, type BoundFileHandle, type Snapshot } from './file-session.ts';
import { BindingError } from './prebound-file.ts';

export type BindingIssue = {
  handle: BoundFileHandle | null;
  // First load has only the entry HTML. An interrupted live edit has a server revision.
  baseline?: Snapshot;
  entry?: string;
  reason: 'offline' | 'expired' | 'changed';
};

export class BindingConflict extends Error {
  constructor(){super('磁盘上的原文件已变化，未覆盖原文件。');}
}

export function bindingReason(error:unknown):BindingIssue['reason'] {
  if(error instanceof BindingConflict)return 'changed';
  const cause=error instanceof FileReadError ? error.cause : error;
  return cause instanceof BindingError && cause.expired?'expired':'offline';
}

/** The entry is DOM-serialized by the browser. Compare like for like, including
 * all content and resource references. Never compare the edited draft with the disk. */
export function sameEntry(entry:string, source:string) {
  return entry===source || serialize(parse(entry))===serialize(parse(source));
}

export async function recoverBinding(issue:BindingIssue) {
  if (!issue.handle) throw new BindingError(true);
  const snapshot=await readSnapshot(issue.handle);
  if (issue.baseline && !sameSnapshot(issue.baseline,snapshot)) throw new BindingConflict();
  if (issue.entry!==undefined) {
    const entry=issue.handle.restoreEntry?.(issue.entry)??issue.entry;
    if(!sameEntry(entry,snapshot.source))throw new BindingConflict();
  }
  return {handle:issue.handle,snapshot};
}
