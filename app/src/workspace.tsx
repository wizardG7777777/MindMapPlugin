import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {graphLayouts,viewKinds, type ChartProps, type ChartView, type DocumentModel, type InlineRequest, type ViewKind} from './document.ts';
import {activeView, applyRows, arrangeNodeGraph, removeRelation, removeRows, rowLabel, viewData} from './document-engine.ts';
import {ContextMenu,allocationPolicies} from './context-menu.tsx';
import {linkNames} from './link-presentation.tsx';
import {chartObject,chartTarget} from './context-target.ts';
import {objectShortcut,type ObjectTarget} from './object-commands.ts';
import {addLink, alternativeView, alternatives, duplicateView, duplicateObjects, chartTools, styleObjects, changeRelation, validateLinks, uniqueBand, insertObject, insertPage, names, removeView} from './visual-actions.ts';
import {useChartSelection} from './chart-selection.tsx';
import {useChartHistory,type ChartSelection as Selection} from './chart-history.ts';
import {useChartNavigation} from './chart-navigation.tsx';
import {ChartDetails,type ChartDetail} from './chart-details.tsx';
import {pointValuesAt} from './statistics-points.tsx';
import {comparisonTargets,connectLinePoints,linePointKey} from './line-edges.ts';
import type {DirectionChoice} from './edge-tools.ts';
import {newId} from './document-defaults.ts';
import {InlineEditor, resolveEdit, type Apply, type EditRun} from './inline-editor.tsx';
import type {BindingIssue} from './binding-recovery.ts';
import { StatisticsChart } from './statistics.tsx';
import { PlanningChart } from './planning.tsx';
import './workspace.css';
import {isFlatPalette,isMiami,isNature} from './chart-palettes.ts';
import {bundledThemes,setDatasetTheme,selectedTheme,themeStyle} from './theme-pack.ts';
import {ThemeMenu} from './theme-menu.tsx';
import {embedded} from './portable.ts';
import { NatureIcon } from './nature-icon.tsx';
import './nature.css';
import './nature-graph.css';
import './nature-statistics.css';
import './nature-planning.css';
import './miami.css';
import './miami-night.css';
import { PetBadge } from './pet-art.tsx';
import { PetRoom } from './pet-room.tsx';
import './pets.css';

interface WorkspaceProps {
  allowEmbedNavigation?:boolean;
  fixedNodeCount:number;
  manuallyMoved:boolean; base:string|null;
  doc:DocumentModel; apply:Apply; reading:boolean; onReading:(next:boolean)=>void;
  onSave():void; onExport():void; onCopy():void; onOpen():void; onLinkOriginal?():void; onUndo():void; canUndo:boolean;
  error?:string; onError:(message:string)=>void; temporary:boolean; download:boolean; busy:boolean;
  saveStatus?:React.ReactNode; saveBlocked?:boolean;
  onPreview?:React.ComponentProps<typeof InlineEditor>['onPreview'];
  bindingIssue?:BindingIssue['reason'];
}
type LinkStart={view:string;line?:ChartProps['lineStart'];from:string;directed:boolean;edge?:string;end?:'source'|'target'};
type ChartMenu={doc:DocumentModel;view:ChartView;object?:ObjectTarget;ids:string[];anchor:Element;x:number;y:number;key:number};
const paths={
  book:'M4 19V5h5v14zm8 0V9h4v10zm7 0V3h2v16z',
  undo:'M8 5 3 10l5 5M4 10h10a6 6 0 0 1 6 6v3',
  open:'M3 19V5h7l3 3h7v3M3 19l3-8h16l-4 8Z',
  save:'M4 3h12l4 4v14H4zM8 3v6h8V3M8 21v-8h8v8',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  edit:'M4 16l12-12 4 4L8 20H4zM13 7l4 4',
  insert:'M12 4v16M4 12h16',
  format:'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h3m4 0h9M9 4h4v4H9zM14 10h4v4h-4zM7 16h4v4H7z',
};
function Icon({name}:{name:keyof typeof paths}) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
function Menu({title,icon,children,act,value=''}:{title:string;icon:'insert'|'format';children:React.ReactNode;act:(cmd:string)=>void;value?:string}) {
  // An unmatched native value clears the selection. React's controlled select
  // would fall back to the first command, preventing it from firing on click.
  const reset=(el:HTMLSelectElement|null)=>{if(el)el.value=value};
  return <label className="mm-command" title={title}><Icon name={icon}/><span>{title}</span>
    <select aria-label={title} ref={reset} onChange={e=>{
      const command=e.currentTarget.value;
      reset(e.currentTarget);
      if(command)act(command);
    }}>
      {children}
    </select>
  </label>;
}
const canEdit=(v:ChartView)=>v.editable && v.editPolicy!=='readonly';
// Comparisons reuse the connection gesture only. Dataset link commands
// (including creating or duplicating incident edges) remain independent.
const connectionMode=(v:ChartView)=>v.kind==='line'&&v.encoding.series?'both':chartTools(v).link;
const planning=['gantt','hierarchy','network','sankey','treemap','kanban'];

export function Workspace({doc,apply,onSave,onExport,onCopy,onOpen,onLinkOriginal,onUndo,canUndo,error,onError,temporary,download,busy,reading,onReading,bindingIssue,manuallyMoved,base,allowEmbedNavigation,fixedNodeCount,saveStatus,saveBlocked,onPreview}:WorkspaceProps) {
  const view=activeView(doc);
  const filePanel=useRef<HTMLDetailsElement>(null);

  const pack=selectedTheme(doc,view);
  const runtime=doc.resources.scripts[0]?.match(/runtime\/([^/]+)\/app\.js$/)?.[1];
  useEffect(()=>{
    const close=(e:Event)=>{const el=filePanel.current;if(el&&!el.contains(e.target as Node))el.open=false};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&filePanel.current)filePanel.current.open=false};
    document.addEventListener('pointerdown',close);
    document.addEventListener('keydown',escape);
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)};
  },[]);
  const [selection,setSelection]=useState<Selection|null>(null);
  const [run,setRun]=useState<EditRun|null>(null);
  const [link,setLink]=useState<LinkStart|null>(null);
  const [menu,setMenu]=useState<ChartMenu|null>(null);
  const [detail,setDetail]=useState<ChartDetail|null>(null);
  const commit=useRef<(()=>boolean)|null>(null);
  const serial=useRef(0),nav=useRef<HTMLElement>(null),root=useRef<HTMLDivElement>(null);
  const clear=()=>{setSelection(null);setLink(null);setRun(null);setMenu(null);setDetail(null)};
  const changeView=(id:string)=>{
    if (id!==view.id && apply(d=>{d.active=id},false))clear();
  };
  // Only same-origin hosts can dispatch a DOM event on this workspace.
  // The host may select an existing view or a built-in theme, never supply
  // rows, replace the document, open a file or perform a save.
  useLayoutEffect(()=>{
    const el=root.current;
    if(!allowEmbedNavigation||!el)return;
    const navigate=(event:Event)=>{
      const request=(event as CustomEvent).detail;
      if(busy||!request||typeof request!=='object')return;
      const next=doc.views.find(v=>v.id===request.view);
      const theme=bundledThemes.find(t=>t.id===request.theme);
      if((!next&&!theme)||(theme&&reading)||commit.current?.()===false)return;
      if(!apply(d=>{
        if(next)d.active=next.id;
        if(theme)for(const set of d.datasets)setDatasetTheme(d,set.id,theme);
      },!!theme&&!request.initialize))return;
      clear();
      event.preventDefault(); // acknowledge after validation and commit
    };
    el.addEventListener('mindmap:navigate',navigate);
    return ()=>el.removeEventListener('mindmap:navigate',navigate);
  });
  useEffect(()=>{
    const tab = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if(tab) nav.current!.scrollLeft=tab.offsetLeft+tab.clientWidth/2-nav.current!.clientWidth/2;
    clear();
  },[doc.active]);
  const projection=useMemo(()=>viewData(doc,view),[doc,view]);
  const data=projection.dataset;
  // Resolve defaults for rendering without writing them into untouched documents.
  const palette=pack.base;
  const renderViews=useMemo(()=>new Map(doc.views.filter(v=>v.dataset===data.id).map(v=>[v.id,
    {...v,palette,seriesColors:pack.colors,editable:reading?false:v.editable}])),[doc,data.id,pack,reading,palette]);
  const nodeGraph=view.kind==='nodeGraph';
  const mode=manuallyMoved?'free':view.layout?.mode??'free';
  const visibleViews=doc.views.filter(v=>v.dataset===data.id);
  const candidates=visibleViews.filter(v=>v.kind!=='nodeGraph'&&v.id!==view.id);
  const companion=candidates.find(v=>v.id===view.compare);
  const secondary=useMemo(()=>companion?viewData(doc,companion,data):null,[doc,companion,data]);
  const available=alternatives(view,data);
  const target=companion&&selection?.view===companion.id?companion:view;
  const selected=selection?.ids.filter(id=>data.rows.some(r=>r.id===id))??[];
  const single=selected.length===1?selected[0]:undefined;
  const rel=selection?.relation&&uniqueBand(doc,target,selection.relation)
    ?doc.relations.find(r=>r.id===selection.relation):undefined;
  const drawing=!reading && canEdit(target);
  const tools=chartTools(target);
  const canInsert=drawing&&tools.insert;
  const sourceFor=(v:ChartView)=>v===view?projection:v===companion?secondary:null;
  const valid=(v:ChartView,ids:string[])=>{
    const source=sourceFor(v);
    if(!source||!ids.length)return false;
    const visible=new Set(source.rows.map(row=>row.id));
    return ids.every(id=>visible.has(id));
  };
  const selectedObject=selection?.view===target.id&&!link&&!selection.group?chartObject(selection.ids,selection.relation):null;
  const current=selectedObject&&drawing&&!busy&&(selectedObject.kind==='edge'?rel:valid(target,selection!.ids))?selectedObject:null;
  const actionable=!!(drawing&&!busy&&!link&&!rel&&selection?.view===target.id&&!selection.relation&&!selection.group&&
    (selection.batch||current?.kind==='node')&&valid(target,selection.ids));
  const history=useChartHistory(doc,selection,setSelection,onUndo);
  const charts=companion?[view,companion]:[view];
  const disabled=!!(nodeGraph||reading||busy||link);
  useChartSelection({root,views:charts,disabled,selection,onChange:(v,ids)=>{
    if(ids.length||selection?.batch){
      const previous=selection;
      history.remember(()=>{clear();setSelection(previous)});
    }
    clear();
    if(ids.length)setSelection({view:v.id,ids,batch:true});
  }});
  const navigation=useChartNavigation({root,views:charts,data,relations:doc.relations,disabled:!!(nodeGraph||busy||link),clear,
    remember:reading?undefined:history.remember});
  const undo=()=>{
    if(link){clear();return}
    setMenu(null);
    if(nodeGraph)onUndo();else history.undo();
  };
  const noun=(v:ChartView,obj:ObjectTarget)=>obj.kind==='edge'?'连线':chartTools(v).noun;
  function objectCommand(v:ChartView,ids:string[],action:'delete'|'hide'|'color',relation?:string,color?:string) {
    if(reading||busy||!canEdit(v))return;
    if(relation?!sourceFor(v)?.relations.some(r=>r.id===relation):!valid(v,ids))return;
    if(!apply(d=>{
      if(action!=='delete')styleObjects(d.views.find(entry=>entry.id===v.id)!,ids,action,color);
      else if(relation)removeRelation(d,relation);
      else removeRows(d,v.dataset,new Set(ids));
    }))return;
    if(action==='color')return;
    if(relation?selection?.relation===relation:selection?.ids.some(id=>ids.includes(id)))clear();
    else setLink(null);
    if(detail?.ids.some(id=>ids.includes(id)))setDetail(null);
  }
  function hit(el:Element){
    const inEditor=!!el.closest('.mm-inline');
    const figure=el.closest('[data-figure]')?.getAttribute('data-figure');
    const v=inEditor?target:charts.find(item=>item.id===figure);
    if(!v||nodeGraph||reading||busy||el.closest('.mm-context-root,[role="search"],[data-line-edge],[data-line-note]'))return;
    const source=sourceFor(v)!;
    if(el.closest('.mm-chart-details')&&detail?.view===v.id&&valid(v,detail.ids)){
      return {view:v,ids:detail.ids,object:chartObject(detail.ids)??undefined,anchor:detail.anchor};
    }
    const anchor=inEditor&&run?(typeof run.request.anchor==='function'?run.request.anchor():run.request.anchor)??el:el;
    const mark=anchor.closest('[data-source]');
    if(anchor.closest('[data-mark="bin-width"],[data-mark="boundary"],[data-point-group],.pt-folder-icon,.pt-folder-action,.edge-endpoint'))return;
    if(anchor.closest('.pt-folder')&&!anchor.closest('[data-member]'))return;
    const object=inEditor?selectedObject:chartTarget(el);
    const relation=object?.kind==='edge'?source.relations.find(r=>r.id===object.id):undefined;
    if(relation&&object)return {view:v,object,ids:[relation.source,relation.target],anchor};
    const participant=chartTools(v).flow&&mark?.getAttribute('data-mark')==='participant';
    if(object?.kind==='node'&&!participant&&valid(v,[object.id]))return {view:v,object,ids:[object.id],anchor};
    const ids:string[]=inEditor?selection?.ids??[]:JSON.parse(mark?.getAttribute('data-source')??'[]');
    if(ids.length&&valid(v,ids))return {view:v,ids:[...new Set(ids)],anchor};
    if(mark||inEditor||!el.closest('.mm-chart')||el.closest('button,input,textarea,select,a,[role="button"]'))return;
    return {view:v,ids:[],anchor};
  }
  function contextMenu(){
    if(!menu||menu.doc!==doc||reading||busy)return;
    const {view:v,object,ids,x,y,anchor}=menu,source=sourceFor(v);
    if(!source)return;
    const edge=object?.kind==='edge'?source.relations.find(r=>r.id===object.id):undefined;
    const editable=!!canEdit(v);
    const t=chartTools(v);
    const group=!object&&ids.length>0;
    const title=(id:string)=>{
      const row=source.rows.find(r=>r.id===id)!;
      const key=v.encoding.label??v.encoding.x;
      return String(key&&row.values[key]!=null?row.values[key]:rowLabel(data,row));
    };
    const pointName=v.kind==='line'&&anchor.closest('[data-mark="line"]')?.getAttribute('aria-label');
    const name=pointName||(edge?edge.label||'关系':object?title(object.id):group?'合计 '+ids.length+' 项':v.name);
    const same=detail?.view===v.id&&detail.ids.length===ids.length&&ids.every((id,i)=>id===detail.ids[i]);
    const links=object?.kind==='node'?doc.relations.filter(r=>r.dataset===v.dataset&&(r.source===object.id||r.target===object.id)).length:0;
    const impact=!editable?'此图仅供查看。':group?'汇总项可查看来源，隐藏仅影响此图。':edge?'只删除这条连线，保留两端对象。':
      object?'删除会同步到其他视图'+(links?'，同时删除 '+links+' 条关联线。':'。'):undefined;
    const create=editable&&t.insert&&!edge&&!group?
      (object&&t.tree?'新建下级':object&&v.kind==='gantt'?'新建后续任务':'新建'+t.noun):undefined;
    const properties=editable&&ids.length&&!edge;
    const policy=editable&&['stacked','pie'].includes(v.kind)?v.editPolicy??'direct':undefined;
    const column=v.kind==='line'&&anchor.closest('[data-line-column]')?.getAttribute('data-line-column');
    const comparable=!!(editable&&column&&Number(column)>1);
    const direction=editable&&edge&&t.link==='both'?{value:edge.direction,ends:[title(edge.source),title(edge.target)] as [string,string]}:undefined;
    const color=properties&&ids.every(id=>v.colors?.[id]===v.colors?.[ids[0]])?v.colors?.[ids[0]]:undefined;
    return <ContextMenu key={menu.key} target={object??{kind:'canvas'}} x={x} y={y} expanded={!!same}
      canCopy={editable&&!!object&&!edge} direction={direction} line={editable&&edge&&t.line?v.lineKinds?.[edge.id]??'bezier':undefined}
      color={properties?color??null:undefined}
      chart={{name,noun:object?noun(v,object):group?'汇总项':'画布',impact,editable,group:group?ids.length:undefined,create,
        link:editable&&(v.kind==='line'?comparable:object?.kind==='node')?connectionMode(v):undefined,
        column:comparable,policy,restore:editable&&!!v.exclude?.length,reverse:v.kind!=='gantt'}}
      onClose={()=>setMenu(null)} onAction={a=>{
        if(a.kind==='expand'){setDetail(same?null:{view:v.id,ids,anchor});return}
        if(a.kind==='home'||a.kind==='search'){
          if(!commit.current||commit.current())navigation[a.kind](v);
          return;
        }
        if(!editable)return;
        if(a.kind==='hide'||a.kind==='delete'||a.kind==='color'){
          if(a.kind==='delete'&&!object)return;
          objectCommand(v,ids,a.kind,edge?.id,a.kind==='color'?a.value:undefined);return;
        }
        if(a.kind==='restore'){restore(v);return}
        if(a.kind==='policy'){setView(v.id,{editPolicy:a.value});return}
        if(a.kind==='line'&&edge){setView(v.id,{lineKinds:{...v.lineKinds,[edge.id]:a.line}});return}
        if(a.kind==='direction'&&edge){changeDirection(v,edge.id,a.choice);return}
        if(a.kind==='copy'&&object&&run&&single!==object.id){copy(v,[object.id],false,true);return}
        if(commit.current&&!commit.current())return;
        if(a.kind==='extend')insert(v,object?.id,menu);
        if(a.kind==='copy'&&object)copy(v,[object.id]);
        if(a.kind==='connect'&&(object||comparable))beginLink(v,ids[0],a.directed);
        if(a.kind==='column'&&comparable){
          if(apply(d=>{connectLinePoints(d.views.find(i=>i.id===v.id)!,source.rows,ids[0])}))clear();
        }
        if(a.kind==='reconnect'&&edge)beginLink(v,edge.source,edge.direction==='directed',edge.id,a.end);
        if(a.kind==='edit'&&edge){
          const owner=anchor.closest('[data-link-label],[data-plan-link],[data-mark="link"]');
          owner?.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true}));
        }
      }}/>;
  }
  const setView=(id:string,patch:Partial<ChartView>)=>apply(d=>{Object.assign(d.views.find(v=>v.id===id)!,patch)});
  const restore=(v:ChartView)=>apply(d=>{delete d.views.find(i=>i.id===v.id)!.exclude});
  function changeDirection(v:ChartView,id:string,choice:DirectionChoice){
    if(choice==='undirected'&&chartTools(v).link!=='both')return;
    if(apply(d=>changeRelation(d,v,id,choice)))clear();
  }
  function beginLink(v:ChartView,from:string,directed:boolean,edge?:string,end?:'source'|'target'){
    clear();
    setSelection({view:v.id,ids:[from],relation:edge});
    const line=v.kind==='line'?{from,directed,targets:comparisonTargets(v,sourceFor(v)!.rows,from)}:undefined;
    if(line&&!line.targets.size){
      onError('同列没有可连接的新数据点。已有连线可右键修改方向或编辑笔记。');
      return;
    }
    onError('');
    setLink({view:v.id,from,directed,edge,end,line});
  }
  function completeLink(v:ChartView,start:LinkStart,to:string){
    const t=chartTools(v);
    if(!canEdit(v)||reading||busy||start.view!==v.id||!connectionMode(v)||!valid(v,[start.from,to]))return;
    if(!start.edge&&start.from===to){clear();return}
    if(v.kind==='line'){
      let id:string|undefined;
      const ok=apply(d=>{
        id=connectLinePoints(d.views.find(i=>i.id===v.id)!,sourceFor(v)!.rows,start.from,to,start.directed)?.id;
      });
      clear();
      if(ok&&id)setSelection({view:v.id,ids:[],relation:id});
      return;
    }
    let next:Selection|undefined;
    if(!apply(d=>{
      if(start.edge&&start.end){
        changeRelation(d,v,start.edge,{end:start.end,to});
        const updated=d.relations.find(r=>r.id===start.edge)!;
        if(uniqueBand(d,v,updated.id))next={view:v.id,ids:[updated.source,updated.target],relation:updated.id};
      }else{
        const relation=addLink(d,v,start.from,to,t.link!=='both'||start.directed);
        if(t.points)d.views.find(a=>a.id===v.id)!.overlay=true;
        validateLinks(d,v);
        if(uniqueBand(d,v,relation))next={view:v.id,ids:[start.from,to],relation};
      }
    }))return;
    clear();
    if(next)setSelection(next);
  }
  function select(v:ChartView,ids:string[],detail?:string,relation?:string){
    if(link){
      if(!ids.length||ids.length!==1&&v.kind!=='line'||relation||link.view!==v.id)return false;
      if(link.line&&ids[0]!==link.from&&!link.line.targets.has(linePointKey(ids)))return false;
      completeLink(v,link,ids[0]);
      return false;
    }
    setSelection({view:v.id,ids,detail,relation,group:!relation&&ids.length>1});
    setRun(null);onError('');
    return true;
  }
  const inline=(v:ChartView,req:InlineRequest)=>{
    if(link?.line)return;
    const ids=req.ids??(req.row?[req.row]:[]);
    if(!select(v,ids,undefined,req.relation)||reading)return;
    try { setRun(resolveEdit(req,v,data,doc.relations,++serial.current)) }
    catch(e) { onError((e as Error).message); }
  };
  const rename=(el:Element,v:ChartView,page=false)=>{
    if(reading)return;
    clear();
    const value=page?data.name:v.name;
    const name=page?'页名称':'图表标题';
    setRun({key:++serial.current,viewId:v.id,request:{anchor:el,field:'name'},label:name,value,
      field:{id:'name',name,type:'text'},write:(text,d)=>{
        if(!String(text).trim())throw Error('名称不能为空。');
        const item=page?d.datasets.find(item=>item.id===data.id)!:d.views.find(item=>item.id===v.id)!;
        item.name=String(text).trim();
      }});
  };
  function focusNew(v:ChartView,id:string){
    clear();
    setSelection({view:v.id,ids:[id]});
    requestAnimationFrame(()=>{
      const scope=root.current?.querySelector('[data-figure="'+CSS.escape(v.id)+'"] .mm-chart');
      const matches=Array.from(scope?.querySelectorAll<HTMLElement>('[data-source]')??[])
        .filter(el=>!el.closest('[data-series],[data-mark="link"],[data-plan-link],[data-mark="connector"],[data-mark="area"],[data-mark="boundary"],[data-mark="bin-width"]')&&JSON.parse(el.dataset.source!).includes(id));
      const mark=matches.find(el=>el.dataset.source===JSON.stringify([id]))??matches[0];
      if(!mark)return;
      if(JSON.parse(mark.dataset.source!).length>1){
        setDetail({view:v.id,ids:[id],anchor:mark});return;
      }
      mark.scrollIntoView({block:'nearest',inline:'nearest'});
      mark.focus({preventScroll:true});
      if(mark instanceof SVGElement)mark.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      else mark.click();
    });
  }
  function insert(v:ChartView,parent?:string,at?:ChartMenu){
    const id=newId('item'),t=chartTools(v);
    if(!t.insert||!canEdit(v)||reading||busy)return;
    if(!apply(d=>{
      const row=insertObject(d,v,id);
      if(!parent&&at&&t.points)Object.assign(row.values,pointValuesAt(at.anchor,at.x,at.y,v,data));
      if(!parent&&at&&v.encoding.status){
        const status=at.anchor.closest('[data-status]')?.getAttribute('data-status');
        if(status)row.values[v.encoding.status]=status;
      }
      if(parent&&t.tree&&v.encoding.parent)row.values[v.encoding.parent]=parent;
      if(parent&&t.link){
        addLink(d,v,parent,id,true);
        if(t.points)d.views.find(item=>item.id===v.id)!.overlay=true;
      }
      if(v.kind==='sankey'&&!t.flow&&!parent){
        const first=d.datasets.find(ds=>ds.id===v.dataset)?.rows.find(r=>r.id!==id);
        if(!first)throw Error('请先创建一个流量起点。');
        addLink(d,v,first.id,id,true);
      }
      validateLinks(d,v);
    }))return;
    focusNew(v,id);
  }
  function copy(v:ChartView,ids:string[],batch=false,keepFocus=false){
    if(!canEdit(v)||reading||busy||!valid(v,ids))return;
    let copies:string[]=[];
    if(!apply(d=>{
      copies=duplicateObjects(d,d.views.find(item=>item.id===v.id)!,ids);
      validateLinks(d,v);
    }))return;
    if(!keepFocus){
      clear();
      setSelection({view:v.id,ids:copies,batch:batch||copies.length>1});
    }
  }
  function act(cmd:string){
    if(!cmd || reading)return;
    const [action,param]=cmd.split(':');
    if(action==='delete'||action==='hide'){
      if(current?.kind==='edge'||actionable)objectCommand(target,selected,action,rel?.id);
      return;
    }
    if(action==='copy'&&actionable)return copy(target,selected,selection?.batch);
    if(action==='add')return insert(target,tools.tree?single:undefined);
    if(action==='link'&&single)return beginLink(target,single,param==='directed');
    if(action==='reconnect'&&rel)return beginLink(target,rel.source,rel.direction==='directed',rel.id,param==='source'?'source':'target');
    if(action==='flip'&&rel)return changeDirection(target,rel.id,param==='plain'?'undirected':param==='reverse'?'reverse':'directed');
    if(action==='restore'){restore(target);clear();return}
    const ok=apply(d=>{
      const v=d.views.find(i=>i.id===target.id)!;
      if(action==='chart')insertPage(d,param as ViewKind);
      if(action==='another')alternativeView(d,param as ViewKind);
      if(action==='duplicate')duplicateView(d);
      if(action==='remove')removeView(d);
      if(action==='arrange')arrangeNodeGraph(d,v,param);
      if(action==='policy')v.editPolicy=param as ChartView['editPolicy'];
    });
    if(ok)clear();
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||nodeGraph||busy||root.current?.querySelector('[data-marquee],[data-node-dragging]'))return;
      if(e.key==='Escape'&&!run){clear();onError('');return}
      if(run||reading||e.target instanceof Element&&e.target.closest('input,textarea,[contenteditable]'))return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){
        e.preventDefault();undo();return;
      }
      if(!drawing||menu?.doc===doc||link||e.target instanceof HTMLSelectElement)return;
      const command=objectShortcut(e);
      if(command==='copy'||command==='delete'&&(current||actionable)){
        e.preventDefault();if(!e.repeat)act(command);
      }
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  function figure(v:ChartView,source:typeof projection,primary:boolean) {
    const editable=canEdit(v)&&!reading&&!busy;
    const connect=editable&&!!connectionMode(v);
    const rendered=renderViews.get(v.id)!;
    const chartProps:ChartProps={...source,view:rendered,selected,focused:selection?.view===v.id,
      selectedRelation:v.kind==='line'?(selection?.view===v.id?selection.relation:undefined):rel?.id,batch:selection?.batch,
      lineStart:link?.view===v.id?link.line:undefined,onUndo:undo,
      onRelation:id=>{
        if(v.kind==='line'){select(v,[],undefined,id);return}
        const edge=source.relations.find(r=>r.id===id);
        if(edge)select(v,[edge.source,edge.target],undefined,id);
      },
      onConnect:!connect||link?undefined:(from,to,directed)=>{
        if(to!==undefined)completeLink(v,{view:v.id,from,directed},to);
        else beginLink(v,from,directed);
      },
      onReconnect:!connect||link?undefined:(id,end,to)=>{
        const edge=source.relations.find(r=>r.id===id);
        if(edge)completeLink(v,{view:v.id,from:edge.source,directed:edge.direction==='directed',edge:id,end},to);
      },
      onSelect:(ids,text)=>{select(v,ids,text)},
      onInline:req=>inline(v,req),
      onEdit:(changes,patch)=>{
        if(reading||(!canEdit(v)&&changes.length))return;
        if(v.kind==='line'&&patch&&Object.hasOwn(patch,'lineEdges')){
          if(editable)apply(d=>{
            const line=d.views.find(item=>item.id===v.id)!;
            if(patch.lineEdges?.length)line.lineEdges=patch.lineEdges;
            else delete line.lineEdges;
          });
          return;
        }
        if(apply(d=>{
          applyRows(d,v.dataset,changes);
          if(patch)Object.assign(d.views.find(item=>item.id===v.id)!,patch);
        }))setSelection({view:v.id,ids:changes.map(c=>c.id),
          batch:!!(chartTools(v).points&&selection?.batch&&selection.view===v.id&&selection.ids.length===changes.length&&changes.every(c=>selection.ids.includes(c.id)))});
      },onError
    };
    const Chart=planning.includes(v.kind)?PlanningChart:StatisticsChart;
    const filter=v.filter, values=filter?Array.from(new Set(data.rows.map(r=>r.values[filter.field]??null))):[];
    return <section key={v.id} className="mm-stage" data-figure={v.id} data-palette={rendered.palette} style={themeStyle(pack)}
      data-nature={isNature(rendered.palette)||undefined} data-flat={isFlatPalette(rendered.palette)||undefined} aria-label={v.name}>
      {palette==='pets'&&<PetRoom/>}
      <div className="mm-caption">
        <h1>{reading?v.name:<button className="mm-title" title="点击修改图表标题" onClick={e=>rename(e.currentTarget,v)}>{v.name}</button>}</h1>
        {v.name!==names[v.kind]&&<span>{names[v.kind]}</span>}
        {navigation.controls(v)}
        {filter&&<select disabled={reading} aria-label={data.fields.find(f=>f.id===filter.field)?.name??'筛选'} value={values.indexOf(filter.equals)}
          onChange={e=>setView(v.id,{filter:{...filter,equals:values[Number(e.target.value)]}})}>
          {values.map((item,i)=><option key={i} value={i}>{String(item??'空')}</option>)}</select>}
        {!reading && (v.kind==='bubble'||v.kind==='scatter') && source.relations.length>0 &&
          <button aria-pressed={!!v.overlay} onClick={()=>setView(v.id,{overlay:!v.overlay})}>叠加关系</button>}
        {!reading && primary && candidates.length>0 && <select className="mm-compare" aria-label="对照视图" value={v.compare??''} onChange={e=>{
          const id=e.target.value;
          clear();setView(v.id,{compare:id||undefined});
        }}>
          <option value="">{companion?'关闭对照':'＋ 对照'}</option>
          {candidates.map(other=><option key={other.id} value={other.id}>{other.name}</option>)}
        </select>}
        {!reading&&!primary&&<button onClick={()=>{clear();setView(view.id,{compare:undefined})}}>关闭对照</button>}
        {isNature(rendered.palette)&&<span className="nature-theme">
          <NatureIcon palette={rendered.palette}/>{pack.name}
        </span>}
        {palette==='pets'&&<span className="pet-theme"><PetBadge index={0} size={25}/><PetBadge index={1} size={25}/>{pack.name}</span>}
        {isMiami(palette)&&<span className="mm-miami-mode">
          <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
            {palette==='miami-night'?<path fill="currentColor" d="M21.8 14.3A10 10 0 0 1 9.7 2.2a10 10 0 1 0 12.1 12.1Z"/>:<>
            <circle cx="12" cy="12" r="6" fill="currentColor"/>
            <path d="M12 1v2M12 21v2M1 12h2M21 12h2M4 4l1.5 1.5M18.5 18.5 20 20M4 20l1.5-1.5M18.5 5.5 20 4"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </>}
          </svg>{pack.name}
        </span>}
      </div>
      <div className="mm-chart"><Chart {...chartProps}/>
        <ChartDetails images={doc.images} chart={chartProps} detail={detail} base={base} onClose={()=>setDetail(null)}/>
      </div>
    </section>;
  }
  const prompt=link&&target.kind==='line'?linkNames[link.directed?'directed':'undirected'].add+' · 点击同列高亮点':
    link&&!link.edge&&tools.link==='both'?linkNames[link.directed?'directed':'undirected'].add+' · 点击另一对象':'点击要连接的另一个对象';
  const info=link?prompt+' · Esc 取消':selection?.batch?'已选 '+selected.length+' 项'+(actionable?' · Ctrl+D 复制 · Delete 删除':' · 只读'):selection?.detail;
  const shortcut=current?'Delete '+(current.kind==='node'?'跨图删除':'删除')+noun(target,current)+' · ':'';
  const status=info || (reading?'点选图形查看 · 当前为阅读模式':run?shortcut+run.label+(run.request.tab?'　Tab 下一项 · Esc 取消':'　Enter 确认 · Esc 取消'):'');
  return <div ref={root} className={'mm-workspace'+(nodeGraph?' is-node-graph':'')+(reading?' is-reading':'')} aria-busy={busy}
    data-embed-view={allowEmbedNavigation?doc.active:undefined}
    data-palette={palette} style={themeStyle(pack)} data-nature={isNature(palette)||undefined} data-flat={isFlatPalette(palette)||undefined}
    onContextMenu={e=>{
      if(nodeGraph||reading||busy||!(e.target instanceof Element))return;
      const found=hit(e.target);
      if(!found)return;
      e.preventDefault();e.stopPropagation();
      setLink(null);setMenu({...found,doc,x:e.clientX,y:e.clientY,key:++serial.current});
    }}
    onPointerDownCapture={e=>{
      if(e.button===2&&e.target instanceof Element&&hit(e.target)){e.preventDefault();return}
      if(!disabled&&e.button===0&&e.pointerType==='mouse'&&e.target instanceof Element&&e.target.closest('.mm-chart'))return;
      if(e.target instanceof Element && e.target.matches('.mm-chart,.mm-stage,.mm-views,.st-plot,.st-axis line,figure,.mm-caption,.plan-scroll,.st-chart'))clear();
    }}>
    <header className="mm-head">
      <details className="mm-file" ref={filePanel}>
        <summary aria-label="文件" title="文件与导出">
          <div className="mm-logo">
            {isNature(palette)?<NatureIcon palette={palette}/>:palette==='pets'?<PetBadge index={0} size={32}/>:<Icon name="book"/>}
          </div><b>文件</b>
        </summary>
        <div className="mm-file-panel" onClick={()=>{if(filePanel.current)filePanel.current.open=false}}>
          <strong>{doc.title}</strong>
          <small>{embedded(doc.resources)?'独立 HTML':'外部资源'} · {doc.format}</small>
          <small>运行资源 {runtime}</small>
          <small>{pack.name} · {pack.version}</small>
          <button onClick={onOpen} disabled={busy}>打开…</button>
          <button onClick={onCopy} disabled={busy||reading}>下载副本</button>
          <button onClick={onExport} disabled={busy}><Icon name="download"/>导出独立 HTML</button>
        </div>
      </details>
      <select aria-label="切换页面" value={data.id} onChange={e=>changeView(doc.views.find(v=>v.dataset===e.target.value)!.id)}>
        {doc.datasets.filter(d=>doc.views.some(v=>v.dataset===d.id)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      <div className="mm-spacer"/>
      <button className="mm-icon" title="打开其他图" aria-label="打开其他图" onClick={onOpen}><Icon name="open"/></button>
      <button className="mm-icon" title="撤销 (Ctrl+Z)" aria-label="撤销" disabled={!canUndo&&!history.local||reading} onClick={undo}><Icon name="undo"/></button>
      {!reading&&<>
        <Menu title="插入" icon="insert" act={act}>
          {canInsert&&<option value="add">添加{tools.noun}</option>}
          {canInsert&&actionable&&<option value="copy">复制所选对象</option>}
          {actionable&&single&&connectionMode(target)&&<>
            <option value="link:directed">{target.kind==='gantt'?'连接后续任务':target.kind==='hierarchy'?'连接直属下级':linkNames.directed.add}</option>
            {connectionMode(target)==='both'&&<option value="link:plain">{linkNames.undirected.add}</option>}
          </>}
          <optgroup label="用当前内容另画一张图">
            <option value="duplicate">复制当前视图</option>
            {Object.keys(available).map(k=><option value={'another:'+k} key={k}>{names[k as ViewKind]}</option>)}
          </optgroup>
          <optgroup label="新建独立页面">{viewKinds.map(k=><option key={k} value={'chart:'+k}>{names[k]}</option>)}</optgroup>
        </Menu>
        <ThemeMenu key={data.id} dataset={data.name} count={visibleViews.length} current={pack}
          resetColors={nodeGraph?{count:fixedNodeCount,run:()=>{
            // apply flushes pending graph edits first, including copies and deletions.
            if(apply(d=>{
              const current=activeView(d);
              if(current.kind==='nodeGraph')delete current.colors;
            }))clear();
          }}:undefined}
          packs={doc.themes} busy={busy} choose={theme=>{
            if(apply(d=>setDatasetTheme(d,data.id,theme)))clear();
          }}/>
        <Menu title="格式" icon="format" value={nodeGraph?'arrange:'+mode:''} act={cmd=>{
          if(cmd==='axis-scale'){setView(target.id,{xScale:target.xScale==='log'?'linear':'log'});return}
          if(cmd==='bubble-size'){setView(target.id,{bubbleLabels:target.bubbleLabels==='adaptive'?'outside':'adaptive'});return}
          if(cmd==='calendar-unit'){setView(target.id,{timeUnit:target.timeUnit==='week'?'day':'week'});return}
          if(cmd==='rename'){const el=root.current?.querySelector('.mm-head select');if(el)rename(el,view,true)}
          else act(cmd);
        }}>
          {tools.points&&<option value="axis-scale">{target.xScale==='log'?'横轴改用线性刻度':'正值横轴使用对数刻度'}</option>}
          {target.kind==='bubble'&&<option value="bubble-size">{target.bubbleLabels==='adaptive'?'数值始终外置':'气泡数值自适应内外放置'}</option>}
          {target.kind==='gantt'&&<option value="calendar-unit">{target.timeUnit==='week'?'按日显示排期':'按周显示排期'}</option>}
          {nodeGraph&&<optgroup label="排版方式">
            {Object.entries(graphLayouts).map(([id,label])=><option key={id} value={'arrange:'+id}>{label}</option>)}
          </optgroup>}
          {target.kind==='balance'&&<optgroup label="调整差额"><option value="policy:positive">只改{target.positive}</option><option value="policy:negative">只改{target.negative}</option></optgroup>}
          {['pie','stacked'].includes(target.kind)&&<optgroup label="拖动分界时"><option value="policy:direct">直接调整</option><option value="policy:adjacent">保持总额，相邻分摊</option><option value="policy:proportional">保持总额，按比例分摊</option></optgroup>}
          {rel && drawing && <optgroup label="连线">
            {tools.link==='both'&&<><option value="flip:arrow">{linkNames.directed.change}</option><option value="flip:plain">{linkNames.undirected.change}</option></>}
            {target.kind!=='gantt'&&<option value="flip:reverse">反向</option>}
            <option value="reconnect:source">改接起点</option><option value="reconnect:target">改接终点</option>
            <option value="delete">删除连线</option>
          </optgroup>}
          {actionable&&<><option value="hide">仅在此图隐藏</option><option value="delete">在各图删除所选对象</option></>}
          {!!target.exclude?.length&&<option value="restore">显示隐藏对象</option>}
          <option value="rename">重命名页面</option>
          {visibleViews.length>1&&<option value="remove">移除当前视图</option>}
        </Menu>
      </>}
      <button className="mm-mode" aria-pressed={reading} title={reading?'返回编辑':'阅读时锁定图形'} aria-label={reading?'返回编辑':'阅读模式'}
        onClick={()=>{clear();onReading(!reading)}}><Icon name={reading?'edit':'eye'}/><span>{reading?'返回编辑':'阅读'}</span></button>
      {saveStatus}
      <button className="mm-cta" onClick={onSave} disabled={saveBlocked||busy||reading||!!bindingIssue&&bindingIssue!=='offline'}
        aria-label="保存" data-save-mode={bindingIssue??(download?'download':onLinkOriginal?'original':temporary?'temporary':'bound')}
        title={saveBlocked?'原文件已更新，请先处理冲突':bindingIssue==='offline'?'重新连接并保存':bindingIssue?'原文件不可写，请保存副本':download?'下载 HTML 副本（Ctrl+S），不会自动写回原文件':onLinkOriginal?'授权并保存到原文件':temporary?'首次保存时选择文件位置':'保存到原文件'}>
        <Icon name={download?'download':'save'}/>{download?'下载保存':temporary&&!onLinkOriginal?'保存…':'保存'}
      </button>
    </header>
    <div className="mm-navigation">
      <nav className="mm-tabs" ref={nav} aria-label="可切换视图" onWheel={e=>{
        if (Math.abs(e.deltaY)>Math.abs(e.deltaX)) e.currentTarget.scrollLeft+=e.deltaY;
      }}>
        {visibleViews.map(v=><button key={v.id} data-view={v.id} aria-current={v.id===view.id?'page':undefined}
          title={names[v.kind]} onClick={()=>changeView(v.id)} onDoubleClick={e=>rename(e.currentTarget,v)}>{v.name}</button>)}
      </nav>
      {onLinkOriginal && <button type="button" className="link-original" disabled={busy}
        onClick={onLinkOriginal} title="选择当前 HTML，启用原地保存和外部修改自动刷新">关联原文件</button>}
      <label className="mm-all">全部视图 <span aria-hidden="true">⌄</span>
        <select aria-label="全部视图" value={view.id} onChange={e=>changeView(e.target.value)}>
          {doc.datasets.map(d=><optgroup label={d.name} key={d.id}>{doc.views.filter(v=>v.dataset===d.id).map(v=>
            <option value={v.id} key={v.id}>{v.name===names[v.kind]?v.name:v.name+' · '+names[v.kind]}</option>)}</optgroup>)}
        </select>
      </label>
    </div>
    {!nodeGraph && <div className={'mm-views'+(secondary?' is-paired':'')}>
      {figure(view,projection,true)}
      {secondary && companion && figure(companion,secondary,false)}
    </div>}
    {run && <InlineEditor key={run.key} run={run} apply={apply} onSave={onSave} onUndo={undo} onError={onError} commit={commit}
      onPreview={onPreview}
      onCopy={actionable?()=>act('copy'):undefined}
      onDelete={current&&menu?.doc!==doc?()=>act('delete'):undefined}
      close={next=>{if(next)inline(doc.views.find(v=>v.id===run.viewId)!,next);else setRun(null)}}/>}
    {contextMenu()}
    {!!status&&!error&&<div className="mm-insight" role="status">{status}</div>}
    {error&&<div role="alert" className="mm-message is-error">{error}<button aria-label="关闭消息" onClick={()=>onError('')}>×</button></div>}
  </div>;
}
