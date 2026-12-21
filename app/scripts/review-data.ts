import { readFile } from 'node:fs/promises';
import type { ChartView, Dataset, DocumentModel, Encoding, Field, Relation, Values, ViewKind } from '../src/document.ts';
import { parseGraph, RELEASE } from '../src/model.ts';
import { fromGraph } from '../src/document-codec.ts';

const text=(id:string,name:string):Field=>({id,name,type:'text'});
const number=(id:string,name:string,unit?:string):Field=>({id,name,type:'number',min:0,...(unit?{unit}:{}),
  ...(['人','项','条'].includes(unit??'')?{step:1}:{})});
const category=(id:string,name:string,options:string[]):Field=>({id,name,type:'category',options});
const view=(dataset:string,kind:ViewKind,name:string,encoding:Encoding,more:Partial<ChartView>={}):ChartView=>
  ({dataset,id:dataset+'-'+kind,name,kind,encoding,editable:true,...more});
const link=(dataset:string,id:string,source:string,target:string,semantic:string):Relation=>
  ({id,dataset,source,target,semantic,direction:'directed',label:semantic==='parent'?'直属':'完成后开始'});
export const resources = { css:[`../runtime/${RELEASE}/app.css`],scripts:[`../runtime/${RELEASE}/app.js`] };

function addHousing(doc:DocumentModel) {
  const id='homes';
  const samples:[string,number,number,number][]=[
    ['江岸',1.2,35000,120],['东城',2.5,29000,85],['江岸',3.1,26000,110],
    ['湖畔',5.8,21000,95],['东城',7.2,18000,140],['湖畔',9.5,13000,75],
    ['江岸',6.3,24200,90],['东城',4.4,22500,66],['湖畔',3.8,29400,96],
    ['东城',8.5,15400,96],['湖畔',2.7,32100,165],['江岸',5.8,21000,77],
    ['东城',1.6,27000,134],['江岸',7.4,14700,111],['湖畔',4.9,28100,86],
  ];
  doc.datasets.push({id,name:'住宅观测',fields:[text('label','房源'),category('zone','片区',['江岸','东城','湖畔']),
    number('distance','距广场','km'),number('price','住宅单价','元/㎡'),number('area','面积','㎡'),number('total','总价','元')],
    rows:samples.map(([zone,distance,price,area],i)=>{
      const label='H'+String(i+1).padStart(2,'0');
      return {id:label,values:{label,zone,distance,price,area}};
    })});
  doc.calculations!.push({dataset:id,field:'total',left:'area',op:'*',right:'price'});
  const xy={x:'distance',y:'price',color:'zone',label:'label'};
  doc.views.push(view(id,'scatter','距广场与单价',xy),
    view(id,'bubble','住宅面积',{...xy,size:'area'}),
    view(id,'histogram','价格分布',{x:'price'},{bins:6}),
    view(id,'box','片区箱线',{x:'zone',y:'price'}));
}

function addTrade(doc:DocumentModel) {
  const id='trade', years=['2021','2022','2023','2024'];
  const data:Dataset={id,name:'贸易收支',fields:[
    category('year','年份',years),text('reporter','报告方'),text('partner','伙伴方'),
    category('flow','收支',['出口','进口']),number('amount','金额','亿美元')],
    rows:[[500,180],[560,200],[480,190],[530,210]].flatMap((pair,i)=>pair.map((amount,j)=>({
      id:years[i]+(j?'-import':'-export'),values:{year:years[i],reporter:'中国',partner:'美国',flow:j?'进口':'出口',amount}
    })))};
  const xy={x:'year',y:'amount',series:'flow'};
  const filter={field:'year',equals:'2024'};
  const flow={source:'reporter',target:'partner',series:'flow',value:'amount'};
  doc.datasets.push(data);
  doc.views.push(view(id,'bar','年度进出口',xy),view(id,'balance','年度差额',xy,
      {positive:'出口',negative:'进口',editPolicy:'positive'}),
    view(id,'line','变化趋势',xy),view(id,'stacked','进出口总额',xy),
    view(id,'pie','年度构成',{x:'flow',y:'amount',label:'flow',value:'amount'},{filter,editPolicy:'adjacent'}),
    view(id,'heatmap','金额热力',{x:'year',y:'flow',value:'amount'}),
    view(id,'network','货物流向',flow,{negative:'进口',filter}),
    view(id,'sankey','货物流量',flow,{negative:'进口',filter}));
}

function addTasks(doc:DocumentModel) {
  const id='tasks';
  const tasks:[string,string,number,number,string,string][]=[
    ['产品设计','2026-12-01',3,100,'产品组','已完成'],
    ['样机研发','2026-12-04',5,60,'研发组','进行中'],
    ['准备工装','2026-12-04',3,80,'工艺组','进行中'],
    ['测试验收','2026-12-09',3,0,'测试组','未开始'],
    ['正式发布','2026-12-12',1,0,'产品组','未开始'],
  ];
  doc.datasets.push({id,name:'项目排期',fields:[text('label','任务'),{id:'start',name:'开始日期',type:'date',required:true},
    {id:'duration',name:'工期',type:'duration',unit:'天',min:1,step:1,required:true},{...number('progress','进度','%'),max:100},
    text('resource','负责人'),category('status','状态',['未开始','进行中','已完成'])],
    rows:tasks.map(([label,start,duration,progress,resource,status],i)=>({id:'t'+(i+1),values:{label,start,duration,progress,resource,status}}))});
  for(const [a,b] of [[1,2],[1,3],[2,4],[3,4],[4,5]]) doc.relations.push(link(id,'dep'+a+b,'t'+a,'t'+b,'dependency'));
  const enc={label:'label',start:'start',duration:'duration',progress:'progress',resource:'resource',status:'status'};
  doc.views.push(view(id,'gantt','里程碑与依赖',enc,{schedule:'auto',semantic:'dependency'}),view(id,'kanban','任务看板',enc),
    view(id,'bar','工期对比',{x:'label',y:'duration'}));
}

function addOrg(doc:DocumentModel) {
  const id='org';
  const groups:[string,number][]=[['产品中心',52],['工程部',31],['运营部',21],['前端组',14],['后端组',17],['内容组',9],['用户组',12]];
  doc.datasets.push({id,name:'组织架构',fields:[text('label','部门'),number('value','人数','人')],
    rows:groups.map(([label,value],i)=>({id:'g'+i,values:{label,value}}))});
  for (let i=1;i<groups.length;i++)doc.relations.push(link(id,'parent'+i,'g'+Math.floor((i-1)/2),'g'+i,'parent'));
  doc.relations.push({...link(id,'handover','g4','g6','handover'),label:'上线交接'});
  const enc={label:'label',value:'value'};
  doc.views.push(view(id,'hierarchy','直属关系',enc,{semantic:'parent'}),
    view(id,'treemap','团队规模',enc,{semantic:'parent'}),view(id,'network','全部关系',enc));
}

export async function reviewData():Promise<DocumentModel> {
  const source=await readFile(new URL('../../verification/undirected-edges/mixed.html',import.meta.url),'utf8');
  const parsed=parseGraph(source,false);
  if(!parsed.graph || parsed.diagnostics.length)throw Error('样机联调基准图无效。');
  const doc=fromGraph(parsed.graph), teams=doc.datasets[0];
  doc.title='多视图实验室 · 示例数据';
  doc.resources=resources;
  teams.name='团队协作';
  const metrics:Record<string,number[]>={design:[6,20,50],process:[10,28,60],dev:[12,35,80],qa:[8,42,30],parts:[15,24,45],field:[5,31,24]};
  teams.fields.push(number('members','人数','人'),number('tasks','完成任务','项'),number('budget','经费','万元'),
    number('links','关联数量','条'),number('perPerson','人均经费','万元'));
  for(const r of teams.rows) {
    const [members,tasks,budget]=metrics[r.id];
    Object.assign(r.values,{members,tasks,budget});
  }
  doc.calculations=[{dataset:'cards',field:'links',op:'degree',left:'',right:'both'},
    {dataset:'cards',field:'perPerson',op:'/',left:'budget',right:'members'}];
  doc.views.push(view('cards','bubble','经费与工作量',{label:'title',x:'members',y:'tasks',size:'budget'},{overlay:true}),
    view('cards','pie','经费分配',{label:'title',value:'budget',x:'title',y:'budget'},{editPolicy:'proportional'}),
    view('cards','bar','协作次数',{x:'title',y:'links'},{editable:false}),
    view('cards','bar','人均经费',{x:'title',y:'perPerson'},{id:'per-head',editable:false}),
    view('cards','radar','团队对比',{label:'title'},{metrics:['members','tasks','budget','links','perPerson']}));
  doc.active='cards-bubble';
  addHousing(doc);addTrade(doc);addTasks(doc);addOrg(doc);
  return doc;
}
export function subset(doc:DocumentModel,id:string):DocumentModel {
  const copy=structuredClone(doc);
  copy.datasets=copy.datasets.filter(d=>d.id===id);
  if(copy.datasetThemes)copy.datasetThemes=Object.fromEntries(Object.entries(copy.datasetThemes).filter(([key])=>key===id));
  copy.relations=copy.relations.filter(r=>r.dataset===id);
  copy.views=copy.views.filter(v=>v.dataset===id);
  copy.calculations=copy.calculations?.filter(c=>c.dataset===id);
  copy.active=copy.views[0].id;copy.title=copy.datasets[0].name+' · 示例数据';
  return copy;
}
