import { activeView, sourceData, viewData } from './document-engine.ts';
import { paletteFor } from './chart-palettes.ts';
import { copiedEnds } from './object-commands.ts';
import { hierarchy, taskPlan } from './planning.ts';
import { adjustLineAnchors } from './document-codec.ts';
import type { DirectionChoice } from './edge-tools.ts';
import { newId, newRow, numeric } from './document-defaults.ts';
import { NODE_GRAPH_NAME, type ChartView, type Dataset, type DocumentModel, type Encoding, type Field, type ViewKind } from './document.ts';

export const names:Record<ViewKind,string>={
  nodeGraph:NODE_GRAPH_NAME,scatter:'散点图',bubble:'气泡图',bar:'柱状图',stacked:'堆叠柱状图',balance:'差额柱状图',
  line:'折线图',pie:'扇形图',histogram:'直方图',heatmap:'热力图',radar:'雷达图',box:'箱线图',
  gantt:'甘特图',hierarchy:'组织架构图',network:'关系网络',sankey:'桑基图',treemap:'树状矩形图',kanban:'看板'
};
export const objectNames:Partial<Record<ViewKind,string>>={
  bar:'柱子',line:'数据点',pie:'扇区',scatter:'散点',bubble:'气泡',kanban:'任务',gantt:'任务',
  hierarchy:'子项',treemap:'子项',network:'节点',histogram:'样本',box:'样本',radar:'轮廓',
  stacked:'分段',balance:'收支项',heatmap:'色块',sankey:'流量'
};

export function chartTools(v:ChartView){
  const points=v.kind==='scatter'||v.kind==='bubble';
  const tree=v.kind==='hierarchy'||v.kind==='treemap';
  const flow=!!(v.encoding.source&&v.encoding.target);
  const link=flow||v.encoding.parent?undefined:points||v.kind==='network'?'both':v.kind==='gantt'?'task'
    :tree?'child':v.kind==='sankey'?'directed':undefined;
  const noun=flow?'流量':objectNames[v.kind]??'对象';
  return {points,tree,flow,link,noun,insert:!!objectNames[v.kind],line:points||v.kind==='network'&&!flow} as const;
}

export function styleObjects(view:ChartView,ids:string[],action:'hide'|'color',color?:string){
  if(action==='hide'){
    view.exclude=[...new Set([...(view.exclude??[]),...ids])];
    return;
  }
  const colors=view.colors??={};
  for(const id of ids)if(color)colors[id]=color;else delete colors[id];
  if(!Object.keys(colors).length)delete view.colors;
}

export function insertObject(doc:DocumentModel, v:ChartView, id:string, original?:string) {
  const ds=sourceData(doc,v.dataset), enc=v.encoding;
  const src=ds.rows.find(r=>r.id===original);
  const row=src?structuredClone(src):newRow(doc,ds);
  row.id=id;
  const occupied=new Set(ds.rows.map(r=>r.values[enc.label??enc.x??'title']));
  const label=enc.label??(v.kind==='histogram'?undefined:enc.x)??(v.kind==='nodeGraph'?'title':undefined);
  const nameField=ds.fields.find(f=>f.id===label&&f.type==='text'&&!f.readonly&&f.id!==v.filter?.field);
  const labelName=original&&nameField?String(row.values[nameField.id])+' 副本':'新'+(objectNames[v.kind]??'项目');
  if (nameField) {
    let name=labelName, n=1;
    while (occupied.has(name))name=labelName+' '+(++n);
    row.values[nameField.id]=name;
  }
  // A copied observation keeps all measured data, including both coordinates.
  if(src){ds.rows.push(row);return row}
  for(const f of ds.fields) {
    if(!numeric(f)||f.readonly||doc.calculations?.some(c=>c.dataset===ds.id&&c.field===f.id))continue;
    if(f.id===enc.duration||f.id===enc.progress) continue;
    const samples=ds.rows.map(r=>r.values[f.id]).filter((n):n is number=>typeof n==='number').sort((a,b)=>a-b);
    const tick=f.step??1;
    const center=samples.length?samples[Math.floor(samples.length/2)]:10;
    const offset=f.id===enc.x?(samples.length>1?(samples.at(-1)!-samples[0])*.12:tick):0;
    let next=Math.round((center+offset)/tick)*tick;
    if(f.id===enc.x && samples.includes(next)) next+=tick;
    const val=Math.min(f.max??Infinity,Math.max(f.min??-Infinity,next));
    if(Number.isFinite(val)) row.values[f.id]=val;
  }
  if(enc.start) {
    const last=ds.rows.map(r=>String(r.values[enc.start!]??'')).sort().at(-1);
    if(last)row.values[enc.start]=last;
  }
  if(enc.source&&enc.target){
    for(const [key,text] of [[enc.source,'新来源'],[enc.target,'新去向']]) {
      const f=ds.fields.find(f=>f.id===key);
      if(f?.type==='text'&&!f.readonly)row.values[key]=text;
    }
  }
  const category=v.kind==='heatmap'?enc.y:enc.series;
  if(category&&row.values[category]===''){
    row.values[category]=ds.rows.find(item=>item.values[category])?.values[category]??'新类别';
  }
  // A new balance category is visible only with both terms. Keep its two
  // sources in the same creation transaction; never merge unrelated rows.
  if(v.kind==='balance'&&enc.x&&enc.y&&enc.series&&v.positive&&v.negative){
    const {x,series}=enc;
    if(v.filter)row.values[v.filter.field]=v.filter.equals;
    const matching=ds.rows.filter(r=>r.values[x]===row.values[x]);
    const positive=matching.some(r=>r.values[series]===v.positive);
    const negative=matching.some(r=>r.values[series]===v.negative);
    row.values[series]=positive&&!negative?v.negative:v.positive;
    if(!positive&&!negative){
      const opposite=newRow(doc,ds,{[x]:row.values[x],[series]:v.negative});
      if(v.filter)opposite.values[v.filter.field]=v.filter.equals;
      ds.rows.push(opposite);
    }
  }
  if(v.filter) row.values[v.filter.field]=v.filter.equals;
  ds.rows.push(row);
  return row;
}

export function duplicateObjects(doc:DocumentModel,view:ChartView,ids:string[]){
  const ds=sourceData(doc,view.dataset);
  const {rows,relations}=viewData(doc,view);
  const wanted=new Set(ids),copies=new Map<string,string>();
  for(const row of rows)if(wanted.has(row.id))copies.set(row.id,newId('item'));
  if(!copies.size||copies.size!==wanted.size)throw Error('请选择当前图中的对象。');
  for(const [original,id] of copies){
    const row=insertObject(doc,view,id,original);
    for(const f of ds.fields)if(f.type==='reference'&&f.ref===ds.id&&typeof row.values[f.id]==='string'){
      const next=copies.get(row.values[f.id] as string);
      if(next)row.values[f.id]=next;
    }
    if(view.colors?.[original])view.colors[id]=view.colors[original];
    if(view.barBounds?.[original])view.barBounds[id]=[...view.barBounds[original]];
  }
  const tools=chartTools(view);
  if(tools.link&&(!tools.points||view.overlay))for(const rel of relations){
    const ends=copiedEnds(rel.source,rel.target,copies);
    if(!ends)continue;
    // Existing children cannot acquire a second parent from a duplicated manager.
    const parent=doc.views.some(v=>v.dataset===ds.id&&chartTools(v).tree&&!v.encoding.parent&&rel.semantic===(v.semantic??'parent'));
    if(parent&&!copies.has(rel.target))continue;
    const id=newId('edge');
    doc.relations.push({...structuredClone(rel),...ends,id});
    if(view.lineKinds?.[rel.id])view.lineKinds[id]=view.lineKinds[rel.id];
  }
  return Array.from(copies.values());
}

export function validateLinks(doc:DocumentModel,v:ChartView){
  const ds=sourceData(doc,v.dataset);
  for(const chart of doc.views)if(chart.dataset===ds.id){
    if(chartTools(chart).tree)hierarchy(ds.rows,doc.relations,chart);
    if(chart.kind==='gantt'&&chart.schedule!=='auto')taskPlan(ds.rows,doc.relations,chart);
  }
}

/** A merged band cannot be the current target for a single-edge command. */
export function uniqueBand(doc:DocumentModel,v:ChartView,id:string){
  if(v.kind!=='sankey')return true;
  const rel=doc.relations.find(r=>r.id===id);
  if(!rel||rel.direction!=='directed'||!Number(rel.values?.weight??1))return false;
  return !doc.relations.some(other=>other.id!==id&&other.dataset===v.dataset&&other.direction==='directed'&&
    (!v.semantic||other.semantic===v.semantic)&&other.source===rel.source&&other.target===rel.target&&Number(other.values?.weight??1)>0);
}

export function changeRelation(doc:DocumentModel,v:ChartView,id:string,choice:DirectionChoice|{end:'source'|'target';to:string}){
  const rel=doc.relations.find(r=>r.id===id&&r.dataset===v.dataset);
  if(!rel)throw Error('连线已移除。');
  const before={...rel};
  if(typeof choice==='string'){
    if(choice==='reverse')[rel.source,rel.target]=[rel.target,rel.source];
    rel.direction=choice==='undirected'?'undirected':'directed';
  }else rel[choice.end]=choice.to;
  for(const other of doc.views){
    const line=other.layout?.lines[id];
    if(line)adjustLineAnchors(line,before,rel);
  }
  validateLinks(doc,v);
}

export function addLink(doc:DocumentModel, view:ChartView, source:string,target:string, directed:boolean) {
  const semantic=view.semantic??(['hierarchy','treemap'].includes(view.kind)?'parent':view.kind==='gantt'?'dependency':undefined);
  const id=newId('edge');
  doc.relations.push({id,dataset:view.dataset,source,target,direction:directed?'directed':'undirected',
    label:'',...(semantic?{semantic}:{})});
  return id;
}

export function removeView(doc:DocumentModel) {
  const v=activeView(doc);
  const other=doc.views.find(other=>other.dataset===v.dataset&&v.id!==other.id);
  if(!other)throw Error('请保留至少一张图。');
  doc.views=doc.views.filter(item=>item.id!==v.id);
  for (const other of doc.views) if(other.compare===v.id)delete other.compare;
  doc.active=other.id;
}

export function duplicateView(doc:DocumentModel) {
  const prev=activeView(doc),next=structuredClone(prev);
  next.id=newId('view');next.name+=' 副本';delete next.compare;
  doc.views.splice(doc.views.indexOf(prev)+1,0,next);doc.active=next.id;
}

/** A gallery command inserts an editable chart, with example objects already on the page. */
export function insertPage(doc:DocumentModel,kind:ViewKind) {
  const id=newId('page'), title=names[kind];
  const label:Field={id:'label',type:'text',name:'名称',required:true};
  const value:Field={id:'value',type:'number',name:'数值',min:0};
  const ds:Dataset={id,name:title,fields:[label,value],rows:['甲','乙','丙'].map((name,i)=>({
    id:newId('shape'),values:{label:'项目'+name,value:[32,55,24][i]}
  }))};
  const encoding:Encoding={label:'label',x:'label',y:'value',value:'value'};
  const v:ChartView={id:newId('view'),kind,name:title,dataset:id,editable:true,encoding};
  if(kind==='nodeGraph') {
    ds.fields=[{...label,id:'title',name:'标题'},{id:'card',type:'text',name:'正文'},{id:'notes',type:'text',name:'笔记'}];
    ds.rows=[{id:newId('node'),values:{title:'新节点',card:'',notes:''}}];
    v.encoding={label:'title'};
    v.layout={mode:'free',cards:{},lines:{}};
  } else if (kind==='gantt'||kind==='kanban') {
    ds.name='工作计划';
    ds.fields=[label,{id:'start',type:'date',name:'开始日期',required:true},
      {id:'duration',type:'duration',name:'工期',min:1,step:1,required:true},{id:'progress',type:'number',min:0,max:100,name:'进度'},
      {id:'status',type:'category',options:['未开始','进行中','已完成'],name:'状态'},{id:'owner',type:'text',name:'负责人'}];
    const now=new Date();
    ds.rows.forEach((r,i)=>{
      const day=new Date(now.getFullYear(),now.getMonth(),now.getDate()+3*i,12);
      r.values={label:'任务 '+(i+1),start:[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-'),
        duration:3,progress:[100,50,0][i],status:['已完成','进行中','未开始'][i],owner:'小组 '+(i+1)};
    });
    v.encoding={label:'label',start:'start',duration:'duration',progress:'progress',status:'status',resource:'owner'};
    v.semantic='dependency';v.schedule='auto';
  } else if (kind==='bubble'||kind==='scatter'||kind==='radar'){
    ds.fields.push({...value,id:'x',name:'横坐标'},{...value,id:'size',name:'规模'});
    ds.rows.forEach((row,i)=>Object.assign(row.values,{x:[10,23,35][i],size:[15,33,24][i]}));
    v.encoding={x:'x',y:'value',label:'label',...(kind==='bubble'?{size:'size'}:{})};
    if (kind==='radar')v.metrics=['x','value','size'];
  } else if (kind==='histogram') {
    v.encoding={x:'value',label:'label'};v.bins=4;
  } else if (['balance','stacked','heatmap','box'].includes(kind)) {
    ds.fields.push({id:'group',type:'text',name:'系列'});
    ds.rows=ds.rows.flatMap((row,i)=>['收入','支出'].map((group,j)=>({id:newId('shape'),
      values:{...row.values,group,value:Number(row.values.value)-(j?10+i*5:0)}})));
    v.encoding=kind==='heatmap'?{x:'label',y:'group',value:'value'}:{x:'label',y:'value',...(kind==='stacked'||kind==='balance'?{series:'group'}:{})};
    if(kind==='balance')Object.assign(v,{positive:'收入',negative:'支出',editPolicy:'positive'});
  }
  let i=1; const prefix=ds.name;
  while(doc.datasets.some(d=>d.name===ds.name))ds.name=prefix+' '+ ++i;
  doc.datasets.push(ds);doc.views.push(v);doc.active=v.id;
  if(['hierarchy','treemap','network','sankey','gantt'].includes(kind)){
    for(let k=1;k<ds.rows.length;k++) {
      addLink(doc,v,ds.rows[kind==='gantt'?k-1:0].id,ds.rows[k].id,true);
      if(kind==='sankey')doc.relations.at(-1)!.values={weight:ds.rows[k].values.value};
    }
  }
}

/** Suggest visual alternatives, preserving the metric already selected in this chart. */
export function alternatives(view:ChartView,data:Dataset):Partial<Record<ViewKind,Encoding>> {
  const e=view.encoding;
  const nums=data.fields.filter(numeric).map(f=>f.id);
  const label=e.label??data.fields.find(f=>f.id==='title'||f.id==='label')?.id??data.fields.find(f=>!numeric(f))?.id;
  const amount=[e.size,e.y,e.value,e.duration,...nums].find(f=>f&&nums.includes(f));
  const x=e.x&&!nums.includes(e.x)?e.x:label;
  const xy:Encoding={x,y:amount,series:e.series};
  const next:Partial<Record<ViewKind,Encoding>>={};
  if (x&&amount) {
    next.bar=xy;next.line=xy;next.box={x,y:amount};
    if(!e.series)next.pie={x,y:amount,label:x,value:amount};
    if(e.series){next.stacked=xy;next.heatmap={x,y:e.series,value:amount};}
  }
  if(amount)next.histogram={x:amount,label};
  if(nums.length>=2)next.scatter={x:nums[0],y:nums[1],label};
  if(nums.length>=3){next.bubble={...next.scatter,size:nums[2]};next.radar={label};}
  if(e.status)next.kanban=e;
  if(e.start&&e.duration)next.gantt=e;
  if(label){next.network={label};next.hierarchy={label};}
  if(label&&amount)next.treemap={label,value:amount};
  delete next[view.kind];
  return next;
}
export function alternativeView(doc:DocumentModel,kind:ViewKind) {
  const prev=activeView(doc),ds=sourceData(doc);
  const encoding=alternatives(prev,ds)[kind];
  if(!encoding)throw Error('当前图不支持这种转换。');
  const next:ChartView={id:newId('view'),kind,name:names[kind],encoding,dataset:ds.id,editable:true,
    filter:prev.filter,exclude:prev.exclude?.slice(),palette:paletteFor(prev)};
  if(kind==='radar')next.metrics=ds.fields.filter(numeric).map(f=>f.id);
  if(kind==='bubble'||kind==='scatter')next.overlay=doc.relations.some(r=>r.dataset===ds.id);
  doc.views.push(next);doc.active=next.id;
}
