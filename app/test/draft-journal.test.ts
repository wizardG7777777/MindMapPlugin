import test from 'node:test';
import assert from 'node:assert/strict';
import {DraftJournal,unpack,type DraftRecord,type DraftStore} from '../src/draft-journal.ts';
import {content,mergeDraft,projectDraft,draftSource} from '../src/draft-content.ts';
import {starterChart} from '../scripts/chart-file.ts';
import {parseDocument,toGraph} from '../src/document-codec.ts';
import {RELEASE} from '../src/model.ts';

function setup(){
  const rows=new Map<string,DraftRecord>();
  const store:DraftStore={
    async list(){return [...rows.values()]},
    async put(r){rows.set(r.id,r)},
    async remove(id,updated){
      if(updated===undefined||rows.get(id)?.updated===updated)rows.delete(id);
    }
  };
  const open=()=>new DraftJournal(store,'original','clean',()=>{});
  return {rows,store,open};
}

test('a late backup does not falsely mark newer keystrokes safe or resurrect a saved draft',async()=>{
  const {store,open,rows}=setup();
  const journal=open();
  let complete!:()=>void;
  const wait=new Promise<void>(resolve=>complete=resolve);
  const put=store.put;
  store.put=async r=>{await wait;await put(r)};
  journal.update('first');
  const saving=journal.flush();
  journal.update('second');
  complete();
  assert.equal(await saving,false);
  assert.equal(journal.status,'dirty');
  await journal.flush();
  assert.equal(journal.status,'backed');
  assert.equal(unpack(rows.get(journal.id)!).working,'second');
  journal.update('third');
  const pending=journal.flush();
  await journal.saved();
  await pending;
  assert.equal(rows.size,0);
});

test('a failed replacement retains the last good draft, undo and confirmed save only clear the owned copy',async()=>{
  const {open,rows,store}=setup();
  const first=open(),second=open();
  first.update('tab 1');await first.flush();
  second.update('tab 2');await second.flush();
  const put=store.put;
  store.put=async()=>{throw Error('quota')};
  first.update('changed');assert.equal(await first.flush(),false);
  assert.equal(first.status,'limited');
  assert.equal(unpack(rows.get(first.id)!).working,'tab 1');
  store.put=put;
  assert.equal(await first.flush(),true);
  first.update('original');await first.flush();
  assert.equal(first.status,'clean');
  assert.deepEqual([...rows.keys()],[second.id]);
  await first.saved();await second.saved();
});

test('a live tab refreshes its backup after another tab recovers and saves a different version',async()=>{
  const {open,rows}=setup();
  const first=open(),second=open();
  first.update('first note');
  await first.flush();
  await second.discover();
  second.restore(second.candidate!);
  second.update('different note');
  await second.flush();
  await second.saved();
  assert.equal(rows.size,0);
  // The user in the first tab chooses to keep the draft and reload disk.
  assert.equal(await first.flush(),true);
  const reopened=open();
  await reopened.discover();
  assert.ok(reopened.candidate);
  assert.equal(unpack(reopened.candidate).working,'first note');
  first.close();
});

test('recovery is explicit and rebasing rewrites the stored baseline even with the same working text',async()=>{
  const {open,rows}=setup();
  const first=open();
  first.update('draft');await first.flush();first.close();
  const second=open();
  await second.discover();
  assert.equal(second.working,'original');
  assert.equal(second.recovery?.count,1);
  second.restore(second.candidate!);
  assert.equal(second.working,'draft');
  await second.flush();
  assert.equal(rows.size,1);
  second.update('draft','newer disk');
  assert.equal(second.status,'dirty');
  await second.flush();
  assert.equal(unpack(rows.get(second.id)!).original,'newer disk');
  await second.saved();
  assert.equal(rows.size,0);
});

test('projecting typed notes does not mutate the original or copy the runtime into a draft',()=>{
  const doc=starterChart('Test',{scripts:['runtime/'+RELEASE+'/app.js'],css:['runtime/'+RELEASE+'/app.css']});
  const original=content(doc),graph=toGraph(doc);
  graph.nodes[0].notes='未失焦\n第二行';
  const working=content(projectDraft(doc,graph,new Map(),false));
  assert.equal(content(doc),original);
  assert.ok(!working.includes('app.js'));
  const saved=parseDocument(draftSource(working,doc));
  assert.equal(toGraph(saved).nodes[0].notes,graph.nodes[0].notes);
  assert.deepEqual(saved.resources,doc.resources);
});

test('three-way merges use row identities across additions, and fail closed on edit/delete and same-field conflicts',()=>{
  const a={id:'a',title:'A',note:'original'},b={id:'b',title:'B'};
  const base=JSON.stringify([a,b]),local=JSON.stringify([{...a,note:'my draft'},b]);
  const disk=JSON.stringify([{id:'new'},b,{...a,title:'new title'}]);
  assert.deepEqual(JSON.parse(mergeDraft(base,local,disk)),[{id:'new'},b,{...a,title:'new title',note:'my draft'}]);
  assert.throws(()=>mergeDraft(base,local,JSON.stringify([b])),/未合并/);
  assert.throws(()=>mergeDraft(base,local,JSON.stringify([{...a,note:'their note'},b])),/未合并/);
  assert.equal(mergeDraft(base,local,local),local);
});
