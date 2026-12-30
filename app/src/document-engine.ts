import { graphLayouts, type Calculation, type Cell, type ChartView, type DataRow, type Dataset, type DocumentModel, type Relation, type RowChange } from './document.ts';
import { validateDocument, validateCell, orderFormulas, toGraph } from './document-codec.ts';
import { hierarchy, scheduleTasks } from './planning.ts';
import { layoutNetwork } from './planning-layout.ts';
import { retainLineEdges } from './line-edges.ts';

export type Mutation = (draft:DocumentModel) => void;
export function activeView(doc: DocumentModel) {
  const view = doc.views.find(v=>v.id===doc.active);
  if (!view) throw Error('找不到当前视图。');
  return view;
}
export function sourceData(doc:DocumentModel, dataset=activeView(doc).dataset) {
  const data = doc.datasets.find(d=>d.id===dataset);
  if (!data) throw Error('找不到来源数据集。');
  return data;
}
export function relationsFor(doc:DocumentModel,view:ChartView) {
  return doc.relations.filter(r=>r.dataset===view.dataset && (!view.semantic || r.semantic===view.semantic));
}

export {arrangeNodeGraph as arrangeFree};

/** Apply a layout to this node graph only. Free positioning starts from the visible coordinates. */
export function arrangeNodeGraph(doc:DocumentModel,view:ChartView,mode:string) {
  if (view.kind!=='nodeGraph'||!Object.hasOwn(graphLayouts,mode)) throw Error('节点关系图排版方式无效。');
  const layout=view.layout??={cards:{},lines:{}};
  if (mode==='free'){
    layout.mode='free';
    return;
  }
  const graph=toGraph(doc,view.id);
  const {rows}=sourceData(doc,view.dataset);
  const links=doc.relations.filter(r=>r.dataset===view.dataset);
  const columns=Math.max(1,Math.ceil(Math.sqrt(rows.length)));
  const tree=mode==='hierarchy'?hierarchy(rows,links,{...view,semantic:'parent'}):null;
  if (tree && tree.roots.length===rows.length && rows.length>1) throw Error('请先为直属关系设置 parent 语义，或选择力导向排版。');
  const network=mode==='network'?layoutNetwork(rows.map(r=>r.id),
    links.map(r=>({from:r.source,to:r.target})),columns*160,columns*135):null;
  for (const [i,node] of graph.nodes.entries()){
    const point=network?.points.get(node.id);
    const x=point?point.x*3.8:tree?tree.depth.get(node.id)!*370:(i%columns)*328;
    const y=point?point.y*3.8:tree?tree.slots.get(node.id)!*210:Math.floor(i/columns)*220;
    layout.cards[node.id]={...layout.cards[node.id],x,y,shape:node.shape,classes:node.classes};
  }
  layout.mode=mode as keyof typeof graphLayouts;
  delete layout.zoom;
}

function degrees(rule:Calculation, relations:Relation[]) {
  const counts=new Map<string,number>();
  const count=(id:string)=>counts.set(id,(counts.get(id)??0)+1);
  for (const r of relations) {
    if(r.dataset!==rule.dataset || rule.left && r.semantic!==rule.left)continue;
    if(r.source===r.target) { count(r.source);continue; }
    if(rule.right!=='in'||r.direction==='undirected')count(r.source);
    if(rule.right!=='out'||r.direction==='undirected')count(r.target);
  }
  return counts;
}
function calculate(rule:Calculation, row:DataRow):Cell {
  const a=row.values[rule.left], b=row.values[rule.right];
  if (typeof a!=='number'||typeof b!=='number') return null;
  const value=rule.op==='+'?a+b:rule.op==='-'?a-b:rule.op==='*'?a*b:a/b;
  return Number.isFinite(value)?value:null;
}

/** Derive a read model without mutating evidence, including missing values and division by zero. */
export function materialize(doc:DocumentModel,id:string):Dataset {
  const source=sourceData(doc,id);
  const rules=orderFormulas((doc.calculations??[]).filter(c=>c.dataset===id));
  if (!rules.length) return source;
  const data=structuredClone(source);
  for (const rule of rules) {
    const field=data.fields.find(f=>f.id===rule.field)!;
    field.readonly=true;
    const counts=rule.op==='degree'?degrees(rule,doc.relations):null;
    for (const row of data.rows) {
      const value = counts ? counts.get(row.id)??0 : calculate(rule,row);
      validateCell(value,field,row.id+' · '+field.name);
      row.values[rule.field]=value;
    }
  }
  return data;
}

export function viewData(doc:DocumentModel,view=activeView(doc),dataset=materialize(doc,view.dataset)) {
  if(view.dataset!==dataset.id)throw Error('视图的数据来源不一致。');
  const hidden=new Set(view.exclude);
  const rows=dataset.rows.filter(row=> !hidden.has(row.id) &&
    (!view.filter || (row.values[view.filter.field]??null)===view.filter.equals));
  const ids=new Set(rows.map(r=>r.id));
  const relations=relationsFor(doc,view).filter(r=>ids.has(r.source)&&ids.has(r.target));
  return {dataset,rows,relations};
}
export function applyRows(doc:DocumentModel, id:string, changes:RowChange[]) {
  const data=sourceData(doc,id);
  const readonly=new Set(doc.calculations?.filter(c=>c.dataset===id).map(c=>c.field));
  const byId=new Map(data.rows.map(r=>[r.id,r]));
  for (const change of changes) {
    const row=byId.get(change.id);
    if (!row) throw Error('来源已变化，请重新选择记录。');
    for (const [key,value] of Object.entries(change.values)) {
      const field=data.fields.find(f=>f.id===key);
      if (!field) throw Error('找不到字段 '+key);
      if (readonly.has(key)||field.readonly) throw Error(field.name+' 为只读字段。');
      row.values[key]=value;
    }
  }
}

/** Validate and propagate in isolation. No draft escapes on error. A known-good
 * history entry can reuse unaffected datasets without running unrelated schedules. */
export function transact(doc:DocumentModel, action:Mutation, incremental=false):DocumentModel {
  // Runtime URLs can be several MB in a portable file. Copy their arrays,
  // share the immutable strings across undo frames and retain isolation.
  const draft:DocumentModel={...structuredClone({...doc,resources:undefined,images:undefined}),
    resources:{scripts:[...doc.resources.scripts],css:[...doc.resources.css]}};
  if(doc.images)draft.images={...doc.images};
  else delete draft.images;
  action(draft);
  validateDocument(draft);
  const affected=new Set<string>();
  const inputs=(d:DocumentModel,ds:Dataset)=>JSON.stringify([ds,d.calculations?.filter(c=>c.dataset===ds.id),
    d.relations.filter(r=>r.dataset===ds.id),d.views.filter(v=>v.dataset===ds.id && v.kind==='gantt'&&v.schedule==='auto')]);
  for(const set of draft.datasets) {
    const previous=incremental && doc.datasets.find(d=>d.id===set.id);
    if(!previous || inputs(draft,set)!==inputs(doc,previous)) affected.add(set.id);
  }
  const schedules=draft.views.filter(v=>v.kind==='gantt' && v.schedule==='auto' && affected.has(v.dataset));
  for (const view of schedules) {
    const changes=scheduleTasks(materialize(draft,view.dataset),relationsFor(draft,view),view);
    applyRows(draft,view.dataset,changes);
  }
  if (schedules.length) {
    validateDocument(draft);
    for (const v of schedules) if (scheduleTasks(materialize(draft,v.dataset),relationsFor(draft,v),v).length)
      throw Error('自动排程规则冲突，请只启用一套自动排程。');
  }
  for (const id of new Set(draft.calculations?.map(c=>c.dataset))) if(affected.has(id))materialize(draft,id);
  return draft;
}

export function removeRelation(doc:DocumentModel,id:string) {
  doc.relations=doc.relations.filter(r=>r.id!==id);
  for (const v of doc.views) {
    if(v.layout)delete v.layout.lines[id];
    if(v.lineKinds)delete v.lineKinds[id];
  }
}
export function removeRow(doc:DocumentModel,dataset:string,id:string) {
  removeRows(doc,dataset,new Set([id]));
}
export function removeRows(doc:DocumentModel,dataset:string,ids:ReadonlySet<string>) {
  for (const d of doc.datasets) for (const f of d.fields) {
    if(f.type==='reference' && f.ref===dataset && d.rows.some(r=>ids.has(r.values[f.id] as string) && (d.id!==dataset||!ids.has(r.id))))
      throw Error(d.name+' 中的「'+f.name+'」仍在引用该记录。');
  }
  const source=sourceData(doc,dataset);
  source.rows=source.rows.filter(r=>!ids.has(r.id));
  const removed=new Set<string>();
  doc.relations=doc.relations.filter(r=>{
    if(r.dataset!==dataset||!ids.has(r.source)&&!ids.has(r.target))return true;
    removed.add(r.id);return false;
  });
  for(const v of doc.views) if(v.dataset===dataset) {
    if(v.exclude)v.exclude=v.exclude.filter(r=>!ids.has(r));
    for(const id of ids) {
      if(v.layout)delete v.layout.cards[id];
      if(v.colors)delete v.colors[id];
      if(v.themeSlots)delete v.themeSlots[id];
      if(v.barBounds)delete v.barBounds[id];
    }
    if(v.themeSlots&&!Object.keys(v.themeSlots).length)delete v.themeSlots;
    if(v.barBounds&&!Object.keys(v.barBounds).length)delete v.barBounds;
    retainLineEdges(v,id=>!ids.has(id));
    for(const id of removed) {
      if(v.layout)delete v.layout.lines[id];
      if(v.lineKinds)delete v.lineKinds[id];
    }
  }
}

export function rowLabel(data:Dataset,row:DataRow) {
  const title = row.values.title ?? row.values.label ?? row.values[data.fields.find(f=>f.type==='text')?.id??''];
  return String(title||row.id);
}
export class DocumentHistory {
  current: DocumentModel;
  private readonly past:DocumentModel[]=[];
  constructor(initial:DocumentModel) { this.current=transact(initial,()=>{}); }
  get canUndo() { return this.past.length>0; }
  apply(action:Mutation,remember=true) {
    return this.commit(transact(this.current,action,true),remember);
  }
  /** Node graph gestures have their own fine-grained local undo. Promote the surviving
   * checkpoints in order when leaving, so two edits remain two undo steps in other views. */
  flush(checkpoints:Mutation[],final:Mutation,remember:boolean,tombstones?:ReadonlySet<string>) {
    const next=transact(this.current,final,true);
    const frames=checkpoints.map(change=>transact(this.current,change,true));
    for(const frame of frames)this.commit(frame,true);
    this.commit(next,remember);
    if(tombstones?.size) {
      // A card whose empty title triggered automatic removal is permanently gone.
      // Rebase earlier snapshots, including other views, instead of reviving it on Ctrl+Z.
      const dataset=activeView(next).dataset;
      for(let i=this.past.length-1;i>=0;i--){
        const prev=this.past[i];
        const removed=prev.datasets.find(s=>s.id===dataset)?.rows.filter(r=>tombstones.has(r.id));
        if(!removed?.length)continue;
        try {
          this.past[i]=transact(prev,draft=>{
            for (const r of removed) removeRow(draft,dataset,r.id);
          });
        } catch {
          // A past version that still needs this record cannot be safely restored.
          this.past.splice(i,1);
        }
      }
    }
  }
  private commit(next:DocumentModel,remember:boolean) {
    const equal=(a:string[],b:string[])=>a.length===b.length&&a.every((s,i)=>s===b[i]);
    if(equal(next.resources.scripts,this.current.resources.scripts)&&equal(next.resources.css,this.current.resources.css)&&
      JSON.stringify({...next,resources:undefined})===JSON.stringify({...this.current,resources:undefined}))return false;
    if (remember) {
      this.past.push(this.current);
      if (this.past.length>100) this.past.shift();
    }
    this.current=next;
    return true;
  }
  undo() {
    const prev=this.past.pop();
    if (!prev) return false;
    const active=this.current.active;
    // Retain the snapshot's identity for the selection and viewport history bound to it.
    this.current=prev.active!==active&&prev.views.some(v=>v.id===active)?{...prev,active}:prev;
    return true;
  }
}
