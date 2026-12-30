import type { ChartView, Dataset, DataRow, Relation, RowChange } from './document.ts';
import { dayNumber, isoDay, planTasks, precedence, type Dependency } from './planning-schedule.ts';

export function labelOf(row: DataRow, view: ChartView) {
  return String(row.values[view.encoding.label ?? 'title'] ?? row.id).trim() || row.id;
}
export function editable(view: ChartView, data: Dataset, field?: string) {
  return !!field && !!view.editable && view.editPolicy !== 'readonly'
    && data.fields.some(f => f.id === field && !f.readonly);
}

function explicitLinks(rows: DataRow[], relations: Relation[], view: ChartView, semantic?: string) {
  const ids = new Set(rows.map(r => r.id));
  return relations.filter(r => r.dataset === view.dataset && (!semantic || r.semantic === semantic)
    && ids.has(r.source) && ids.has(r.target));
}

export function taskPlan(rows: DataRow[], relations: Relation[], view: ChartView) {
  const {start, duration, resource} = view.encoding;
  if (!start || !duration) throw Error('请指定开始日期和工期字段。');
  const links = explicitLinks(rows, relations, view, view.semantic || 'dependency')
    .filter(r => r.direction === 'directed').map(r => ({id:r.id,from:r.source, to:r.target}));
  const tasks = rows.map(row => {
    const first = dayNumber(String(row.values[start]));
    const days = row.values[duration];
    if (!Number.isFinite(first)) throw Error(labelOf(row,view) + ' 缺少有效的开始日期。');
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1) throw Error(labelOf(row,view) + ' 的工期应为正整数天。');
    return {id:row.id, start:first, days, resource:resource ? String(row.values[resource] ?? '').trim() : ''};
  });
  const auto = view.schedule === 'auto';
  return {...planTasks(tasks, links, auto, auto), links};
}

/** Reconcile an entire dataset after a transaction, including tasks hidden by a view filter. */
export function scheduleTasks(dataset: Dataset, relations: Relation[], view: ChartView): RowChange[] {
  if (view.kind !== 'gantt' || view.schedule !== 'auto' || !dataset.rows.length) return [];
  const {tasks} = taskPlan(dataset.rows,relations,view);
  const field = view.encoding.start!;
  return tasks.flatMap((task, i) => {
    const date = isoDay(task.start);
    if (dataset.rows[i].values[field] === date) return [];
    if (!editable(view, dataset, field)) throw Error('自动排程需要调整只读的开始日期。');
    return [{id:task.id, values:{[field]:date}}];
  });
}

/** A parent must be declared using a reference or a relation with the chosen semantic.
 * Never interpret generic outbound edges (e.g. hand-offs) as parent-child links. */
export function hierarchy(rows: DataRow[], relations: Relation[], view: ChartView) {
  const {parent} = view.encoding;
  const ids = rows.map(row => row.id);
  const links: Dependency[] = [];
  if (parent) {
    const visible = new Set(ids);
    for (const row of rows) {
      const key = row.values[parent];
      if (typeof key === 'string' && visible.has(key)) links.push({from:key, to:row.id});
    }
  } else {
    for (const r of explicitLinks(rows, relations, view, view.semantic || 'parent')) {
      if (r.direction === 'directed') links.push({from:r.source,to:r.target});
    }
  }
  const {parents,children,order} = precedence(ids,links);
  const roots: string[] = [], depth = new Map<string,number>(), slots = new Map<string,number>();
  for (const id of order) {
    const sources = parents.get(id)!;
    if (sources.size > 1) throw Error('同一对象有多个直属上级，请确定唯一上级或切换至关系网络。');
    const [p] = sources;
    if (!p) roots.push(id);
    depth.set(id, p ? depth.get(p)! + 1 : 0);
  }
  // Each subtree owns contiguous leaf rows. Parent cards center on their child span.
  let count = 0;
  const stack = roots.slice().reverse();
  while (stack.length) {
    const id = stack.pop()!, next = [...children.get(id)!];
    if (!next.length) slots.set(id,count++);
    else for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]);
  }
  for (const id of [...order].reverse()) {
    const kids = [...children.get(id)!];
    if (kids.length) slots.set(id,(slots.get(kids[0])! + slots.get(kids.at(-1)!)!)/2);
  }
  return {roots,children,order,depth,slots,count};
}

export interface Rect { x:number; y:number; width:number; height:number }
export interface Tile extends Rect { id:string; value:number; depth:number; group:boolean; sourceIds:string[] }

/** Weighted binary partition: cut the longer side close to half of the weight,
 * leaving a full rectangle for the remaining group. Only leaves count toward totals. */
export function treemap(rows:DataRow[], relations:Relation[], view:ChartView, bounds:Rect): Tile[] {
  const valueKey = view.encoding.value ?? view.encoding.size;
  if (!valueKey) throw Error('请指定面积字段。');
  const {order,children,depth,roots} = hierarchy(rows,relations,view);
  const values = new Map<string,number>(), sources = new Map<string,string[]>();
  const data = new Map(rows.map(r=>[r.id,r]));
  const sum = (ids:string[]) => ids.reduce((s,id)=>s+values.get(id)!,0);
  for (const id of [...order].reverse()) {
    const kids = [...children.get(id)!], row = data.get(id)!;
    const weight = kids.length ? sum(kids) : row.values[valueKey];
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
      throw Error(labelOf(row,view) + ' 需要非负的面积数值。');
    }
    values.set(id,weight);
    sources.set(id, kids.length ? kids.flatMap(k=>sources.get(k)!) : [id]);
  }
  const output: Tile[] = [];
  function place(group:string[], box:Rect) {
    const ids = group.filter(id => values.get(id)! > 0).sort((a,b) => values.get(b)! - values.get(a)!);
    if (!ids.length) return;
    const {width:w,height:h} = box;
    if (ids.length === 1) {
      const [id] = ids, kids = [...children.get(id)!];
      const heading = kids.length && w >= 96 && h >= 58 ? 25 : 0;
      if (heading || !kids.length) output.push({...box,id,value:values.get(id)!,group:!!kids.length,depth:depth.get(id)!,sourceIds:sources.get(id)!});
      if (kids.length) place(kids,{...box, y:box.y+heading, height:h-heading});
      return;
    }
    const total = sum(ids);
    if (!Number.isFinite(total)) throw Error('面积总和超出范围。');
    let cut=1, part=values.get(ids[0])!;
    while (cut < ids.length-1) {
      const next = part+values.get(ids[cut])!;
      if (Math.abs(total/2-next) >= Math.abs(total/2-part)) break;
      part=next; cut++;
    }
    const horizontal = w>=h, size = (horizontal?w:h)*(part/total);
    place(ids.slice(0,cut), horizontal?{...box,width:size}:{...box,height:size});
    place(ids.slice(cut),horizontal?{...box,x:box.x+size,width:w-size}:{...box,y:box.y+size,height:h-size});
  }
  place(roots,bounds);
  return output;
}

/** Do not infer editability from the number of participants. A single relation
 * has two endpoint IDs, and several parallel relations can share the exact pair. */
export interface Flow extends Dependency {
  id:string; ids:string[]; weight:number; directed:boolean; label:string;
  binding?: {relation:string} | {row:string; from:string; to:string};
}
export interface Vertex { name:string; ids:string[]; binding?:{row:string;field:string} }

export function network(rows:DataRow[], relations:Relation[], view:ChartView) {
  const {source,target,value,series} = view.encoding;
  const vertices = new Map<string, Vertex>(), flows:Flow[]=[];
  const add = (name:string,id:string,field:string) => {
    const node = vertices.get(name);
    if (!node) vertices.set(name,{name,ids:[id],binding:{row:id,field}});
    else {
      if (node.ids.at(-1) !== id) node.ids.push(id);
      if (node.binding?.row!==id || node.binding.field!==field) delete node.binding;
    }
  };
  const weight = (n:unknown) => {
    if (typeof n !== 'number' || n < 0 || !Number.isFinite(n)) throw Error('连接权重应为非负数值。');
    return n;
  };
  if (source && target) {
    for (const row of rows) {
      const reverse = series && view.negative !== undefined && String(row.values[series])===view.negative;
      const binding = {row:row.id,from:reverse?target:source,to:reverse?source:target};
      const from = String(row.values[binding.from] ?? '').trim(), to = String(row.values[binding.to] ?? '').trim();
      if (!from || !to) throw Error('流向需要完整的来源、目标字段。');
      add(from,row.id,binding.from); add(to,row.id,binding.to);
      flows.push({id:row.id,ids:[row.id],from,to,weight:value?weight(row.values[value]):1,binding,
        directed:true,label:series?String(row.values[series] ?? ''):view.encoding.label?labelOf(row,view):''});
    }
  } else {
    for (const row of rows) vertices.set(row.id,{name:labelOf(row,view),ids:[row.id],
      binding:{row:row.id,field:view.encoding.label??'title'}});
    for (const r of explicitLinks(rows, relations, view, view.semantic)) {
      flows.push({id:r.id,ids:r.source===r.target?[r.source]:[r.source,r.target],from:r.source,to:r.target,
        weight:weight(r.values?.weight ?? 1),directed:r.direction==='directed',label:r.label,binding:{relation:r.id}});
    }
  }
  return {vertices,flows};
}

/** Two stages duplicate each participant by role; reciprocal flows do not form a loop.
 * Merge rows with identical endpoints while retaining every contributing source ID. */
export function sankey(flows:Flow[], height:number) {
  const outgoing = new Map<string,number>(), incoming = new Map<string,number>();
  const totals = new Map<string,Flow>();
  let total=0;
  for (const link of flows) {
    if (!link.directed || !link.weight) continue;
    const key = JSON.stringify([link.from,link.to]), item = totals.get(key);
    if (item) {
      item.weight += link.weight;
      item.ids.push(...link.ids); item.label='';
      delete item.binding; // a total cannot be written back to one arbitrarily chosen link
    } else totals.set(key,{...link,ids:[...link.ids]});
    outgoing.set(link.from,(outgoing.get(link.from)??0)+link.weight);
    incoming.set(link.to,(incoming.get(link.to)??0)+link.weight);
    total+=link.weight;
  }
  if (!Number.isFinite(total)) throw Error('流量总和超出范围。');
  const size=Math.max(1,outgoing.size,incoming.size);
  const unit = (height - 26*(size-1))/(total || 1);
  function arrange(amounts:Map<string,number>) {
    const nodes = new Map<string,{y:number; height:number; value:number}>();
    const gap = (height - unit * total)/Math.max(1,amounts.size-1);
    let y = amounts.size===1 ? (height-unit*total)/2 : 0;
    for (const [key,value] of amounts) {
      nodes.set(key,{y,height:unit*value,value}); y+=unit*value+gap;
    }
    return nodes;
  }
  const left=arrange(outgoing), right=arrange(incoming);
  const offsetsA = new Map<string,number>(), offsetsB = new Map<string,number>();
  const bands=[...totals.values()].sort((a,b)=>left.get(a.from)!.y-left.get(b.from)!.y || right.get(a.to)!.y-right.get(b.to)!.y).map(f=>{
    const h=unit*f.weight, y1=offsetsA.get(f.from) ?? left.get(f.from)!.y, y2=offsetsB.get(f.to) ?? right.get(f.to)!.y;
    offsetsA.set(f.from,y1+h); offsetsB.set(f.to,y2+h);
    return {...f,ids:[...new Set(f.ids)],height:h,y1,y2};
  });
  return {left,right,bands,total};
}
