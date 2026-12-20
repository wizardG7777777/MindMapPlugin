import type { ChartView, DataRow, LineEdge } from './document.ts';
import { newId } from './document-defaults.ts';
import { LIMITS, length, normalize } from './model.ts';
import { groupValues, ordered, sourceIDs } from './statistics-data.ts';

/** Neither source row order nor reversing a polyline changes its note. */
export const linePointKey=(ids:readonly string[])=>JSON.stringify([...ids].sort());
export const linePairKey=(source:readonly string[],target:readonly string[])=>
  JSON.stringify([linePointKey(source),linePointKey(target)].sort());

function checkEndpoints(view:ChartView,source:string[],target:string[]) {
  if(view.kind!=='line')throw Error('请在折线图中操作。');
  if(!source.length||!target.length||new Set([...source,...target]).size!==source.length+target.length)
    throw Error('请选择两个不同的数据点。');
}

// Use the same projection as the plot. A subset of an aggregate cannot be
// substituted for a point, even if all its records have the right x value.
function plottedPair(view:ChartView,source:string[],target:string[],rows:DataRow[]) {
  const {x,y,series}=view.encoding;
  const groups=groupValues(rows,x,series,y,view.aggregate);
  const points=new Map(groups.map(group=>[linePointKey(sourceIDs(group.rows)),group]));
  const a=points.get(linePointKey(source)),b=points.get(linePointKey(target));
  if(!a||!b)throw Error('数据点已变化，请重新选择。');
  return {a,b,groups};
}

export function addComparison(view:ChartView,source:string[],target:string[],directed:boolean,rows:DataRow[]):LineEdge {
  checkEndpoints(view,source,target);
  const {a,b}=plottedPair(view,source,target,rows);
  if(a.key!==b.key||a.series===b.series)throw Error('只能连接同一列中不同折线的数据点。');
  const pair=linePairKey(source,target);
  if(view.lineEdges?.some(e=>e.kind==='comparison'&&linePairKey(e.source,e.target)===pair))
    throw Error('这两个点之间已有比较线。');
  const edge:LineEdge={id:newId('comparison'),kind:'comparison',source:[...source],target:[...target],
    direction:directed?'directed':'undirected',label:''};
  view.lineEdges=[...(view.lineEdges??[]),edge];
  return edge;
}

// Compare complete groups, even when the user picks an aggregate by one member.
export function comparisonTargets(view:ChartView,rows:DataRow[],from:string){
  const {x,y,series}=view.encoding;
  const groups=groupValues(rows,x,series,y,view.aggregate);
  const start=groups.find(g=>g.rows.some(r=>r.id===from));
  const targets=new Set<string>();
  if(!start)return targets;
  const source=sourceIDs(start.rows);
  const linked=new Set(view.lineEdges?.filter(e=>e.kind==='comparison').map(e=>linePairKey(e.source,e.target)));
  for(const g of groups){
    if(g.key!==start.key||g.series===start.series)continue;
    const ids=sourceIDs(g.rows);
    if(!linked.has(linePairKey(source,ids)))targets.add(linePointKey(ids));
  }
  return targets;
}

// A connector refers to a visible mark by one of its rows. Always expand back
// to the complete mark before creating a note, including for summed series.
export function connectLinePoints(view:ChartView,rows:DataRow[],from:string,to?:string,directed=false){
  const {x,y,series}=view.encoding;
  const groups=groupValues(rows,x,series,y,view.aggregate);
  const byRow=new Map<string,typeof groups[number]>();
  for(const g of groups)for(const r of g.rows)byRow.set(r.id,g);
  const start=byRow.get(from);
  if(!start)throw Error('请选择折线上的数据点。');
  if(to!==undefined){
    const end=byRow.get(to);
    if(!end)throw Error('请选择同一列的目标点。');
    return addComparison(view,sourceIDs(start.rows),sourceIDs(end.rows),directed,rows);
  }
  // Join neighbors from top to bottom once. Subsequent value edits keep the
  // chosen endpoints even if two series exchange their vertical order.
  const column=groups.filter(g=>g.key===start.key).sort((a,b)=>b.value-a.value);
  const pairs=new Set(view.lineEdges?.filter(e=>e.kind==='comparison').map(e=>linePairKey(e.source,e.target)));
  let last:LineEdge|undefined;
  for(let i=1;i<column.length;i++){
    const a=sourceIDs(column[i-1].rows),b=sourceIDs(column[i].rows);
    if(!pairs.has(linePairKey(a,b)))last=addComparison(view,a,b,false,rows);
  }
  return last;
}

/** Without rows, the caller already identified a rendered segment. Supplying
 * the visible rows also checks adjacency for edits originating off the plot. */
export function writeSegmentNote(view:ChartView,source:string[],target:string[],value:string,rows?:DataRow[]):void {
  checkEndpoints(view,source,target);
  const label=normalize(value);
  if(length(label)>LIMITS.label)throw Error('连线说明不能超过 '+LIMITS.label+' 个字符。');
  if(rows&&label){
    const {a,b,groups}=plottedPair(view,source,target,rows);
    const keys=ordered(groups.filter(g=>g.series===a.series).map(g=>g.key));
    if(a.series!==b.series||Math.abs(keys.indexOf(a.key)-keys.indexOf(b.key))!==1)
      throw Error('请选择同一条折线的相邻数据点。');
  }
  const pair=linePairKey(source,target);
  const edges=view.lineEdges??[];
  const index=edges.findIndex(e=>e.kind==='segment'&&linePairKey(e.source,e.target)===pair);
  if(index<0){
    if(label)view.lineEdges=[...edges,{id:newId('segment'),kind:'segment',direction:'undirected',
      source:[...source],target:[...target],label}];
  }else if(!label){
    if(edges.length===1)delete view.lineEdges;
    else view.lineEdges=edges.filter((_,i)=>i!==index);
  }else{
    view.lineEdges=edges.map((edge,i)=>i===index?{...edge,label}:edge);
  }
}

/** Only permanent deletion invalidates a reference. Hiding, filtering and
 * regrouping merely leave a note dormant until both endpoints match again. */
export function retainLineEdges(view:ChartView,hasRow:(id:string)=>boolean) {
  if(!view.lineEdges)return;
  const edges=view.lineEdges.filter(e=>e.source.every(hasRow)&&e.target.every(hasRow));
  if(edges.length)view.lineEdges=edges;
  else delete view.lineEdges;
}
