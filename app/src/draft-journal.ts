export interface DraftRecord {
  id:string;
  base:string;
  data:string;
  updated:number;
}
export interface DraftStore {
  list(): Promise<DraftRecord[]>;
  put(record:DraftRecord): Promise<void>;
  remove(id:string,updated?:number): Promise<void>;
}
export type DraftState='clean'|'temporary'|'dirty'|'backed'|'saving'|'saved'|'error'|'limited';

// Each tab is its own writer. A restored draft is read-only until the new
// writer has a durable replacement. Never delete another tab's newer edit.
export function browserDrafts(key:string,matchOriginal?:string):DraftStore {
  const prefix='mindmap-draft-v1:'+encodeURIComponent(key)+':';
  return {
    async list(){
      const entries:DraftRecord[]=[];
      for(let i=0;i<localStorage.length;i++){
        const name=localStorage.key(i);
        if(!name?.startsWith(prefix))continue;
        const value=localStorage.getItem(name);
        if(value)try{
          const record=JSON.parse(value);
          if(record.id && prefix+record.id===name && (!matchOriginal||unpack(record).original===matchOriginal))
            entries.push(record);
        }catch{/* An unreadable entry must not hide the other backups. */}
      }
      return entries;
    },
    async put(record){ localStorage.setItem(prefix+record.id,JSON.stringify(record)); },
    async remove(id,updated){
      const key=prefix+id;
      const value=localStorage.getItem(key);
      if(value && (updated===undefined || JSON.parse(value).updated===updated))localStorage.removeItem(key);
    },
  };
}

export interface DraftData { original:string; working:string }
export function unpack(record:DraftRecord):DraftData {
  const data=JSON.parse(record.data);
  if(record.base!=='mindmap-draft-1'||typeof data?.original!=='string'||typeof data?.working!=='string')
    throw Error('无法识别草稿版本，已保留原始草稿。');
  return data;
}

export class DraftJournal {
  readonly id=crypto.randomUUID();
  readonly store:DraftStore;
  private notify:()=>void;
  private timer?:ReturnType<typeof setTimeout>;
  private pending:Promise<void>=Promise.resolve();
  private persisted?:DraftData;
  private previous?:DraftRecord;
  private candidates:DraftRecord[]=[];
  private closed=false;
  private written=false;
  private failure=false;
  private clean:DraftState;
  original:string;
  working:string;
  constructor(store:DraftStore,original:string,clean:DraftState,notify:()=>void){
    this.store=store;
    this.original=this.working=original;
    this.clean=clean;
    this.notify=notify;
  }
  get dirty(){return this.original!==this.working}
  get status():DraftState{
    if(this.failure)return 'limited';
    if(!this.dirty)return this.clean;
    return this.persisted?.working===this.working && this.persisted.original===this.original?'backed':'dirty';
  }
  get candidate(){return this.dirty?undefined:this.candidates[0]}
  get recovery(){
    const record=this.candidate;
    if(!record)return;
    return {updated:record.updated,changed:unpack(record).original!==this.original,count:this.candidates.length};
  }
  async discover(){
    try {
      const records=await this.store.list();
      this.candidates=records.filter(r=>{
        try{return r.id!==this.id && unpack(r).working!==this.original}
        catch{return false}
      })
        .sort((a,b)=>b.updated-a.updated);
    } catch {this.failure=true}
    this.notify();
  }
  async discardCandidate(){
    const record=this.candidate;
    if(!record)return;
    await this.store.remove(record.id,record.updated);
    this.candidates=this.candidates.filter(c=>c!==record);
    this.notify();
  }
  restore(record:DraftRecord){
    const data=unpack(record);
    this.previous=record;
    this.candidates=this.candidates.filter(c=>c!==record);
    this.update(data.working,data.original);
  }
  update(next:string,original=this.original){
    if(this.closed||this.working===next&&this.original===original)return;
    const before=this.status;
    this.original=original;
    this.working=next;
    this.failure=false;
    // A short bounded window coalesces typing without starving long edits.
    this.timer??=setTimeout(()=>void this.flush(),250);
    if(before!==this.status)this.notify();
  }
  async flush():Promise<boolean>{
    clearTimeout(this.timer);this.timer=undefined;
    if(this.closed)return false;
    const {working,original,previous}=this;
    const run=async()=>{
      try{
        if(working!==original){
          // A second tab can have recovered and retired our previous record.
          // A destructive reload requires a fresh write, even for identical text.
          await this.store.put({id:this.id,base:'mindmap-draft-1',updated:Date.now(),data:JSON.stringify({original,working})});
          this.written=true;
          this.persisted={working,original};
        }else if(this.written){
          await this.store.remove(this.id);
          this.written=false;this.persisted=undefined;
        }
        if(previous && previous===this.previous){
          await this.store.remove(previous.id,previous.updated);
          if(previous===this.previous)this.previous=undefined;
        }
        this.failure=false;
      }catch{this.failure=true}
      if(!this.closed)this.notify();
    };
    this.pending=this.pending.then(run);
    await this.pending;
    return !this.failure && this.working===working && this.original===original;
  }
  // Only a confirmed original-file write retires our recovery record.
  async saved(){
    this.closed=true;
    clearTimeout(this.timer);
    await this.pending;
    if(this.written)await this.store.remove(this.id);
    if(this.previous)await this.store.remove(this.previous.id,this.previous.updated);
  }
  close(){
    if(this.closed)return;
    if(this.timer)void this.flush();
    this.closed=true;
  }
}
