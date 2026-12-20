import React, {useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ContextMenu} from './context-menu.tsx';
import {EdgeLabel} from './edge-view.tsx';
import {edgeActivation} from './edge-interaction.ts';
import type {EdgeLabelLayout} from './edge-label.ts';
import {blank, length, LIMITS, normalize} from './model.ts';
import {writeSegmentNote} from './line-edges.ts';
import type {LineEdge} from './document.ts';
import type {Bounds} from './node-position.ts';
import type {PlotInput} from './statistics-plot.tsx';

export interface Stroke extends LineEdge {
  path:string; color:string; paint?:string; caption:string; from:string; to:string;
}

/** A trend segment exists even when it has no note. Only comparison lines
 * can be removed. A segment's UI key stays fixed across its first keystroke. */
export function LineStroke({ctx,edge,layout,obstacles,layer}:{
  ctx:PlotInput;edge:Stroke;layout:EdgeLabelLayout;obstacles:Bounds[];layer:SVGGElement|null;
}){
  const {view,selectedRelation}=ctx;
  const {id,kind,path,color,direction,caption,source,target}=edge;
  const comparison=kind==='comparison';
  const selected=selectedRelation===id;
  const editable=!!view.editable&&view.editPolicy!=='readonly'&&!ctx.lineStart;
  const line=useRef<SVGPathElement>(null);
  const [writing,write]=useState(false);
  const [composition,compose]=useState<string>();
  const composing=useRef(false);
  const [menu,showMenu]=useState<{x:number;y:number;host:Element}>();
  const editing=selected&&editable&&writing;
  const select=()=>ctx.onRelation?.(id);
  const edit=()=>{if(editable){select();write(true)}};
  const finish=()=>{write(false);compose(undefined);composing.current=false};
  const change=(text:string)=>{
    const value=normalize(text);
    if(composing.current){compose(value);return}
    if(!editable||length(value)>LIMITS.label||edge.label===value)return;
    const next={...view};
    if(comparison)next.lineEdges=view.lineEdges?.map(e=>e.id===id?{...e,label:value}:e);
    else writeSegmentNote(next,source,target,value);
    ctx.onEdit([],{lineEdges:next.lineEdges});
  };
  const remove=()=>{
    if(!editable)return;
    if(comparison)ctx.onEdit([],{lineEdges:view.lineEdges?.filter(e=>e.id!==id)});
    else change('');
    finish();ctx.onSelect([],'');
  };
  useLayoutEffect(()=>{
    if(!selected||!editable){finish();showMenu(undefined)}
  },[selected,editable]);
  useLayoutEffect(()=>{
    if(!selected||!editable||menu)return;
    const key=(e:KeyboardEvent)=>{
      if(e.isComposing||e.defaultPrevented||composing.current)return;
      if(editing){
        if(e.key==='Escape'){e.preventDefault();finish();line.current?.parentElement?.focus({preventScroll:true})}
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){
          e.preventDefault();ctx.onUndo?.();
        }
        return;
      }
      if(e.target instanceof Element&&e.target.closest('textarea,input,select,[contenteditable],.mm-context-root'))return;
      if(e.key==='F2'){e.preventDefault();edit()}
      if(e.key==='Delete'){e.preventDefault();if(!e.repeat)remove()}
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  const context=(e:React.MouseEvent)=>{
    if(!editable||editing)return;
    e.stopPropagation();e.preventDefault();
    select();
    showMenu({x:e.clientX,y:e.clientY,host:e.currentTarget.closest('.mm-workspace')!});
  };
  const activation=edgeActivation(select,edit);
  const value=composition??edge.label;
  const title=caption+(edge.label?' · '+edge.label:'');
  return <>
    <g className={'edge ln-stroke'+(selected?' selected':'')} data-line-edge={kind} data-direction={direction}
      data-link-id={id} data-mark="link" onContextMenu={context} aria-label={title}>
      <g role="button" tabIndex={0} aria-label={title} aria-pressed={selected} aria-keyshortcuts={editable?'F2':undefined}
        {...activation} onKeyDown={event=>{
          if(event.key==='Tab'&&!event.shiftKey&&layer){
            const text=layer.querySelector<HTMLElement>('[data-line-note="'+CSS.escape(id)+'"] .edge-label-text');
            if(text){event.preventDefault();text.focus({preventScroll:true})}
          }
          activation.onKeyDown(event);
        }}>
        <title>{title}</title>
        <path className="edge-focus-outline" d={path} fill="none"/>
        <path className="edge-visible" ref={line} d={path} fill="none" stroke={edge.paint??color}
          style={ctx.view.palette==='miami-night'?{color}:undefined}
          strokeWidth={comparison?1.9:view.palette==='pets'?5:2.5} strokeLinecap="round"
          strokeDasharray={comparison&&direction==='undirected'?'5 4':undefined}
          markerEnd={comparison&&direction==='directed'?'url(#'+ctx.prefix+'-compare)':undefined}/>
        {!comparison&&view.palette==='pets'&&<path d={path} fill="none" stroke="#fff6e0" strokeDasharray="3 6"
          strokeWidth={1.4} strokeLinecap="round" pointerEvents="none"/>}
        <path className="edge-hit" d={path} fill="none" stroke="transparent" strokeWidth={12/Math.max(1,ctx.zoom)}/>
      </g>
    </g>
    {layer&&(editing||!blank(value))&&createPortal(<g data-line-note={id} data-link-label={id} onContextMenu={context}>
      <EdgeLabel id={id} pathKey={path} path={line} layout={layout} obstacles={obstacles}
        selected={selected} editing={editing} readOnly={!editable} value={value} onSelect={select}
        onEdit={edit} onChange={change} onFinish={finish}
        onComposition={(active,v)=>{
          composing.current=active;compose(active?v:undefined);
          if(!active)change(v);
        }}
        onReveal={()=>layer.querySelector('[data-line-note="'+CSS.escape(id)+'"] .edge-label-host')?.scrollIntoView({block:'nearest',inline:'nearest'})}/>
    </g>,layer)}
    {menu&&editable&&createPortal(<ContextMenu x={menu.x} y={menu.y} target={{kind:'edge',id}} expanded={false}
      canCopy={false} chart={{noun:comparison?'比较线':'折线段',name:caption,editable,lineEdge:kind,
        impact:comparison?'删除比较线会同时移除该线笔记。':'清除笔记会保留折线和数值。'}}
      direction={comparison?{value:direction,ends:[edge.from,edge.to]}:undefined}
      onClose={()=>showMenu(undefined)} onAction={a=>{
        if(a.kind==='edit')edit();
        if(a.kind==='delete')remove();
        if(a.kind==='direction'&&comparison){
          const lines=view.lineEdges!.map(e=>{
            if(e.id!==id)return e;
            if(a.choice==='reverse')return {...e,source:e.target,target:e.source,direction:'directed' as const};
            return {...e,direction:a.choice==='undirected'?'undirected' as const:'directed' as const};
          });
          ctx.onEdit([],{lineEdges:lines});
        }
      }}/>,menu.host)}
  </>;
}
