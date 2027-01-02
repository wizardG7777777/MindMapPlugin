import { createHash } from 'node:crypto';
import { constants, accessSync, closeSync, fstatSync, fsyncSync, fchmodSync, openSync, readFileSync,
  realpathSync, renameSync, unlinkSync, watchFile, unwatchFile, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseGraph, serializeGraph, FORMAT, LEGACY_FORMAT, type Graph } from '../src/model.ts';
import { fromGraph, isDocumentSource, parseDocument, serializeDocument } from '../src/document-codec.ts';
import { DOCUMENT_FORMAT, type DocumentModel } from '../src/document.ts';
import { transact } from '../src/document-engine.ts';
import {deploy, references, listThemes} from './resource-store.ts';
import {prepareRegistration,registerFile} from './service-files.ts';

export type Chart = Graph | DocumentModel;
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export function decode(source: string): Chart {
  if (isDocumentSource(source)) return parseDocument(source);
  const {graph, diagnostics} = parseGraph(source, false);
  if (!graph || diagnostics.length) throw Error(diagnostics.map(d => d.object+' '+d.message).join(' '));
  return graph;
}
export function encode(chart: Chart) {
  return chart.format===DOCUMENT_FORMAT ? serializeDocument(chart) : serializeGraph(chart);
}
function checked(chart: Chart) {
  const source=encode(chart);
  // Reject lossy legacy coercions (including invalid positions, fields and edges).
  if (!isDeepStrictEqual(decode(source), chart)) throw Error('内容无法无损保存，请检查字段和文件格式。');
  return source;
}
export function requireHTML(path: string) {
  if (!/\.html?$/i.test(path)) throw Error('请选择本地 MindMap HTML 文件。');
}

export function starterChart(title:string,resources:Graph['resources']) {
  const doc=fromGraph({format:FORMAT,lang:'zh-CN',title,classes:['map','default'],resources,
    nodes:[{id:'node-1',classes:['basic'],shape:'round-rect',x:0,y:0,title:'新节点',card:'',notes:'',edges:[]}]});
  // Allow an Agent to add /views/0/themeSlots/<row-id> directly via JSON Patch.
  doc.views[0].themeSlots={};
  return doc;
}

export function createChart(path: string, title=basename(path).replace(/\.html?$/i,'')) {
  requireHTML(path);
  const doc=starterChart(title,references(deploy()));
  doc.themes=listThemes();
  prepareRegistration(doc);
  writeFileSync(path, checked(doc), {flag:'wx'});
  registerFile(path,doc);
  return chartFile(path).read();
}

// Shared by the CLI and all browser sessions. HTML is always authoritative.
export function chartFile(input: string, writable=false) {
  const path=realpathSync.native(input);
  requireHTML(path);
  accessSync(path, constants.R_OK | (writable ? constants.W_OK : 0));
  function snapshot() {
    if (realpathSync.native(path)!==path) throw Error('绑定文件的路径发生了变化。');
    const fd=openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const before=fstatSync(fd);
      if (!before.isFile()) throw Error('目标不是普通文件。');
      const bytes=readFileSync(fd);
      const after=fstatSync(fd);
      if (before.mtimeMs!==after.mtimeMs || before.ctimeMs!==after.ctimeMs || bytes.length!==after.size)
        throw Error('读取时文件发生变化，请重试。');
      return {source:bytes.toString('utf8'),modified:after.mtimeMs,size:after.size,mode:after.mode,
        revision:'"'+digest(bytes)+':'+after.mtimeMs+'"'};
    } finally { closeSync(fd); }
  }
  function read() {
    const {source,revision}=snapshot();
    const chart=decode(source);
    return {revision,format:chart.format??LEGACY_FORMAT,chart};
  }

  // A sibling lock file serializes different binders and CLI writers, without locking readers.
  const temp=join(dirname(path),'.mindmap-'+digest(basename(path)).slice(0,24)+'.saving');
  function replace(source: string, expected: string, original: Chart) {
    if (!writable) throw Error('当前文件以只读模式打开。');
    const next=decode(source);
    if (next.format!==original.format || !isDeepStrictEqual(next.resources,original.resources) || encode(next)!==source)
      throw Error('拒绝更改文件格式、运行资源或写入无效内容。');
    const fd=openSync(temp,'wx',0o600);
    let moved=false;
    try {
      writeFileSync(fd,source);
      const current=snapshot();
      if (current.revision!==expected) return false;
      fchmodSync(fd,current.mode & 0o777);
      fsyncSync(fd);
      if (snapshot().revision!==expected) return false;
      renameSync(temp,path);
      moved=true;
      return true;
    } finally {
      closeSync(fd);
      if (!moved) unlinkSync(temp);
    }
  }

  function commit(revision: string, change: (chart:Chart)=>Chart) {
    const current=read();
    const conflict='文件已变化，请重新读取后再提交。';
    if (!revision || revision!==current.revision) throw Error(conflict);
    const next=change(structuredClone(current.chart));
    if(current.chart.format===DOCUMENT_FORMAT&&next.format===DOCUMENT_FORMAT){
      if(current.chart.localOpen)next.localOpen=current.chart.localOpen;
      else delete next.localOpen;
    }
    const chart=next.format===DOCUMENT_FORMAT ? transact(next,()=>{}) : next;
    if (!replace(checked(chart),revision,current.chart)) throw Error(conflict);
    return read();
  }
  function watch(notify:(event:ReturnType<typeof read>|{error:string})=>void) {
    const changed=()=>{
      try { notify(read()); }
      catch (e) { notify({error:(e as Error).message}); }
    };
    watchFile(path,{interval:500},changed);
    changed();
    return ()=>unwatchFile(path,changed);
  }
  return {path,snapshot,read,replace,commit,watch};
}
