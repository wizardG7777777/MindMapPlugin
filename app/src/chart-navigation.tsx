import React, {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {bindCanvasPan, type View} from './canvas-pan.ts';
import {emptyQuery, nextResult, searchMatcher, type SearchQuery} from './graph-search.ts';
import {SearchBar} from './search-bar.tsx';
import {chartTarget} from './context-target.ts';
import type {ChartView, Dataset, Relation} from './document.ts';
import type {ObjectTarget} from './object-commands.ts';
import {MAX_ZOOM} from './model.ts';
import './chart-navigation.css';

type Remember=(undo:()=>void)=>void;
interface Options {
  root:RefObject<HTMLDivElement|null>;
  views:ChartView[];
  data?:Dataset;
  relations?:Relation[];
  disabled:boolean;
  clear():void;
  remember?:Remember;
}
const origin:View={x:0,y:0,scale:1};
function finishInput() {
  const editor=document.activeElement;
  if(!(editor instanceof HTMLElement&&editor.closest('.mm-inline')))return true;
  editor.blur();
  return editor!==document.activeElement; // keep an invalid edit intact
}

/** The graph canvas and individual chart panes share the pointer-capture
 * gesture. Panning and zooming change only presentation, never source data. */
function bindNavigation(canvas:HTMLElement,options:()=>Options) {
  let view=origin,zoomTime=0;
  const render=(v:View)=>{
    const zoomed=view.scale!==v.scale;
    view=v;
    canvas.style.setProperty('--chart-transform','translate('+v.x+'px,'+v.y+'px) scale('+v.scale+')');
    canvas.toggleAttribute('data-transformed',v.scale!==1||v.x!==0||v.y!==0);
    if(zoomed||canvas.querySelector('.pt-folder'))canvas.dispatchEvent(new CustomEvent('chartzoom',{detail:v.scale}));
    const button=canvas.closest('.mm-stage')?.querySelector<HTMLButtonElement>('.chart-home');
    if(button)button.title='回到原点 · '+Math.round(v.scale*100)+'%';
  };
  const enabled=()=>!options().disabled&&!canvas.matches('[data-marquee],[data-reconnecting]');
  const pan=bindCanvasPan(canvas,{enabled,readView:()=>view,renderView:render,
    recordPan:previous=>{zoomTime=0;options().remember?.(()=>render(previous))}});
  function wheel(event:WheelEvent) {
    if(!(event.ctrlKey||event.metaKey)||!event.cancelable||!event.deltaY)return;
    event.preventDefault();
    if(!enabled()||canvas.hasAttribute('data-panning'))return;
    if(event.target instanceof Element&&event.target.closest('.mm-chart-details')||!finishInput())return;
    const unit=event.deltaMode===1?16:event.deltaMode===2?canvas.clientHeight:1;
    const scale=Math.max(.25,Math.min(MAX_ZOOM,view.scale*Math.exp(-Math.max(-1,Math.min(1,event.deltaY*unit*.002)))));
    if(scale===view.scale)return;
    const previous=view,ratio=scale/view.scale;
    const start=canvas.firstElementChild!.getBoundingClientRect();
    render({scale,x:view.x+(event.clientX-start.left)*(1-ratio),y:view.y+(event.clientY-start.top)*(1-ratio)});
    const now=performance.now();
    if(!zoomTime||now-zoomTime>300)options().remember?.(()=>{zoomTime=0;render(previous)});
    zoomTime=now;
  }
  canvas.addEventListener('wheel',wheel,{passive:false});
  const navigate=(target?:Element,restore?:()=>void)=>{
    zoomTime=0;
    const previous=view;
    const offsets=[canvas,...canvas.querySelectorAll<HTMLElement>('.mm-statistics,.plan-scroll,.st-chart')]
      .map(el=>({el,x:el.scrollLeft,y:el.scrollTop}));
    if(target){
      // Reveal native overflow (including a wide Gantt) before centring.
      target.scrollIntoView({block:'nearest',inline:'nearest'});
      const pane=canvas.getBoundingClientRect(), item=target.getBoundingClientRect();
      const dx=(pane.left+pane.right-item.left-item.right)/2;
      const dy=(pane.top+pane.bottom-item.top-item.bottom)/2;
      render({...view,x:view.x+dx,y:view.y+dy});
    } else {
      render(origin);
      for(const {el} of offsets)el.scrollTo(0,0);
    }
    if(restore||view.x!==previous.x||view.y!==previous.y||view.scale!==previous.scale||
       offsets.some(({el,x,y})=>x!==el.scrollLeft||y!==el.scrollTop)){
      options().remember?.(()=>{
        render(previous);
        for(const {el,x,y} of offsets)el.scrollTo(x,y);
        restore?.();
      });
    }
  };
  return {canvas,navigate,destroy(){
    pan.destroy();canvas.removeEventListener('wheel',wheel);
    if(view.scale!==1)render(origin);
    canvas.style.removeProperty('--chart-transform');canvas.removeAttribute('data-transformed');
  }};
}

interface Find {view:string;query:SearchQuery;located:string|null}
/** Keep one result per visible object. The same row can have a name, a
 * numeric readout and a mark, but all three should navigate to that mark. */
function searchChart(canvas:HTMLElement,query:SearchQuery,{data,relations}:Options) {
  const matches=searchMatcher(query);
  const results=new Map<string,ObjectTarget & {el:Element}>();
  if(!matches)return results;
  const rows=new Map(data?.rows.map(r=>[r.id,r]));
  const edges=new Map(relations?.map(e=>[e.id,e]));
  for(const el of canvas.querySelectorAll('[data-link-id],[data-link-label],[data-plan-link],[data-source],[data-point]')){
    if(el.matches('[data-mark="boundary"],[data-mark="bin-width"],[data-mark="connector"],[data-mark="area"],[data-mark="link"]')||
       el.closest('[visibility="hidden"],.mm-chart-details'))continue;
    const owner=chartTarget(el);
    const kind=owner?.kind??(el.matches('[data-flow]')?'edge':'node');
    const id=owner?JSON.stringify([kind,owner.id]):JSON.stringify([kind,el.getAttribute('data-mark'),el.getAttribute('data-source')]);
    const edge=owner?.kind==='edge'&&edges.get(owner.id);
    const texts=edge?[edge.label,...Object.values(edge.values??{}).map(String)]:
      [el.getAttribute('aria-label')??'',el.getAttribute('title')??'',el.textContent??''];
    if(owner?.kind==='node'){
      const row=rows.get(owner.id);
      if(row)texts.push(...Object.values(row.values).map(v=>String(v??'')));
    }
    if(matches(kind,texts)&&(!results.has(id)||el.hasAttribute('data-link-label')))results.set(id,{id,kind,el});
  }
  return results;
}

export function useChartNavigation(options:Options) {
  const {root,views,data}=options;
  const panes=useRef(new Map<string,ReturnType<typeof bindNavigation>>());
  const latest=useRef(options),active=useRef<string|undefined>(undefined),input=useRef<HTMLInputElement>(null);
  const [find,setFind]=useState<Find>();
  const [hits,setHits]=useState<ObjectTarget[]>([]);
  useLayoutEffect(()=>{latest.current=options});
  const search=(v:ChartView)=>{
    if(options.disabled||!finishInput())return;
    options.clear();
    setFind(current=>current?.view===v.id?current:{view:v.id,query:{...emptyQuery},located:null});
    if(find?.view===v.id){input.current?.focus();input.current?.select()}
  };
  const searchRef=useRef(search);
  useLayoutEffect(()=>{searchRef.current=search});
  const key=JSON.stringify(views.map(v=>v.id));
  useLayoutEffect(()=>{
    if(!root.current)return;
    const map=panes.current;
    for(const canvas of root.current.querySelectorAll<HTMLElement>('.mm-stage[data-figure] .mm-chart')){
      const id=canvas.closest<HTMLElement>('[data-figure]')!.dataset.figure!;
      map.set(id,bindNavigation(canvas,()=>latest.current));
    }
    const focus=(e:Event)=>{
      if(e.target instanceof Element)active.current=e.target.closest<HTMLElement>('[data-figure]')?.dataset.figure;
    };
    const shortcut=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='f'||!map.size||latest.current.disabled)return;
      const list=latest.current.views;
      e.preventDefault();e.stopPropagation();
      searchRef.current(list.find(v=>v.id===active.current)??list[0]);
    };
    const el=root.current;
    el.addEventListener('pointerdown',focus,true);el.addEventListener('focusin',focus);
    window.addEventListener('keydown',shortcut,true);
    setFind(undefined);
    return ()=>{
      window.removeEventListener('keydown',shortcut,true);
      el.removeEventListener('pointerdown',focus,true);el.removeEventListener('focusin',focus);
      map.forEach(p=>p.destroy());map.clear();
    };
  },[root,key]);
  useLayoutEffect(()=>{input.current?.focus()},[find?.view]);
  const searching=views.find(v=>v.id===find?.view);
  useLayoutEffect(()=>{
    const pane=find&&panes.current.get(find.view);
    if(!pane)return;
    const results=searchChart(pane.canvas,find.query,latest.current);
    const mark=find.located?results.get(find.located)?.el:undefined;
    mark?.setAttribute('data-located','');
    setHits([...results.values()].map(({kind,id})=>({kind,id})));
    return ()=>mark?.removeAttribute('data-located');
  },[find,searching,data,options.relations]);
  function navigate(v:ChartView,step?:-1|1){
    const pane=panes.current.get(v.id);
    if(!pane||options.disabled)return;
    const current=find?.view===v.id?find:undefined;
    const target=step&&current?nextResult(hits,current.located,step):undefined;
    const el=target&&current?searchChart(pane.canvas,current.query,options).get(target.id)?.el:undefined;
    if(step&&!el)return;
    options.clear();
    if(current)setFind({...current,located:target?.id??null});
    pane.navigate(el,current?()=>setFind(f=>f?.query===current.query?current:f):undefined);
  }
  return {search,home:(v:ChartView)=>navigate(v),controls:(v:ChartView)=>{
    const open=find?.view===v.id;
    return <>
      <span className="chart-navigation">
        <button type="button" className="chart-home" aria-label="回到原点" title="回到原点 · 100%" disabled={options.disabled} onClick={()=>navigate(v)}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3H3V7M13 3h4V7M7 17H3v-4M13 17h4v-4"/><circle cx="10" cy="10" r="3"/></svg>
        </button>
        <button type="button" className="chart-search" aria-label="查找" title="查找 (Ctrl+F)" aria-expanded={open} disabled={options.disabled} onClick={()=>search(v)}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12 12l5 5"/></svg>
        </button>
      </span>
      {open&&<SearchBar chart query={find.query} count={hits.length} index={hits.findIndex(hit=>hit.id===find.located)}
        inputRef={input} onActivate={options.clear} onChange={query=>setFind({view:v.id,query,located:null})}
        onLocate={step=>navigate(v,step)} onClose={()=>{
          setFind(undefined);
          panes.current.get(v.id)?.canvas.closest('.mm-stage')?.querySelector<HTMLButtonElement>('.chart-search')?.focus({preventScroll:true});
        }}/>}
    </>;
  }};
}
