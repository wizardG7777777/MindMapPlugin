import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataHome } from './resource-store.ts';

export const maxDraftBytes = 16 * 1024 * 1024;
const maxTotalBytes = 64 * 1024 * 1024;
const maxDrafts = 32;
const validId = (id:unknown):id is string => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

type Draft = { id:string; base:string; data:string; updated:number };

// The canonical file path comes exclusively from chartFile(). In particular,
// neither the transient port nor any part of a browser URL identifies a file.
export function draftStore(path:string, secret:string) {
  const root = join(dataHome(), 'drafts');
  const dir = join(root, createHash('sha256').update(path).digest('hex'));

  function directory(create = false) {
    for (const folder of [root, dir]) {
      if (create) mkdirSync(folder, { recursive:true, mode:0o700 });
      const stat = lstatSync(folder, { throwIfNoEntry:false });
      if (!stat) return false;
      if (!stat.isDirectory()) throw Error('草稿目录不可用。');
    }
    return true;
  }
  function files() {
    const result:{id:string; updated:number; bytes:number; file:string}[] = [];
    if (directory()) for (const name of readdirSync(dir)) {
      const [id,stamp,ext,extra] = name.split('.');
      if (extra !== undefined || ext !== 'json' || !validId(id) || !/^\d{1,15}$/.test(stamp)) continue;
      const file = join(dir,name);
      const stat = lstatSync(file, { throwIfNoEntry:false });
      if (stat?.isFile()) result.push({id,updated:Number(stamp),bytes:stat.size,file});
    }
    return result.sort((a,b) => b.updated - a.updated);
  }
  function valid(draft:Draft) {
    return validId(draft?.id) && typeof draft.base === 'string' && draft.base.length > 0 &&
      draft.base.length <= 256 && typeof draft.data === 'string' && draft.data.length > 0 &&
      ![draft.base,draft.data].some(s => s.includes(secret) ||
        /(?:mindmap-session=|https?:\/\/127\.0\.0\.1:\d+\/)[0-9a-f]{64}/i.test(s));
  }
  function list() {
    const drafts = new Map<string,Draft>();
    for (const {id,updated,bytes,file} of files()) {
      if (drafts.has(id) || bytes > maxDraftBytes + 1024) continue;
      try {
        const draft:Draft = JSON.parse(readFileSync(file,'utf8'));
        if (draft?.id === id && valid(draft) && draft.updated === updated) drafts.set(id,draft);
      } catch (error) {
        // A concurrent deletion or a damaged entry must not hide other drafts.
        if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return [...drafts.values()];
  }
  function update(method:'PUT'|'DELETE', body:string) {
    let draft:Draft;
    try {
      draft = JSON.parse(body);
      if (!validId(draft?.id) || body.includes(secret)) return 422;
      if (method === 'PUT') {
        if (!valid(draft)) return 422;
        JSON.parse(draft.data);
      }
    } catch { return 422; }
    const {id,base,data} = draft;
    const entries = files();
    const previous = entries.filter(e=>e.id===id);
    // A version in the filename keeps a conditional removal safe even if a
    // different binding process writes a new version after this scan.
    const removePrevious = () => {
      for (const entry of previous) rmSync(entry.file, { force:true });
    };
    if (method === 'DELETE') {
      if (draft.updated !== undefined) {
        if (!Number.isSafeInteger(draft.updated)) return 422;
        if (previous.length && previous[0].updated !== draft.updated) return 412;
      }
      removePrevious();
      return 204;
    }
    // Keep the last successful snapshot per tab until explicitly removed.
    // Never evict another tab's unsaved work to make room for this one.
    const updated = Math.max(Date.now(), (previous[0]?.updated ?? 0) + 1);
    const json = JSON.stringify({ id, base, data, updated });
    const others = entries.filter(e=>e.id!==id);
    let total = Buffer.byteLength(json);
    for (const {bytes} of others) total += bytes;
    if (others.length >= maxDrafts || total > maxTotalBytes) return 507;
    directory(true);
    const temp = join(dir, randomUUID() + '.tmp');
    try {
      writeFileSync(temp, json, { flag:'wx', mode:0o600, flush:true });
      renameSync(temp,join(dir,id+'.'+updated+'.json'));
      removePrevious();
    } finally { rmSync(temp, { force:true }); }
    return 204;
  }
  return { list, update };
}
