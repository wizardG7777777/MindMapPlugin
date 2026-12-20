import React, {useId, useLayoutEffect, useRef, useState} from 'react';
import type { ChartProps, Relation } from './document.ts';
import { edgeActivation, useEndpointDrag } from './edge-interaction.ts';
import type { EdgeEnd } from './edge-tools.ts';
import type { Position } from './node-position.ts';
import { title } from './statistics-data.ts';
import { linkNames } from './link-presentation.tsx';
import './chart-relations.css';

export function relationActivation(props:ChartProps,id:string,edit:Parameters<typeof edgeActivation>[1]){
  const select=()=>props.onRelation?.(id);
  const editable=!!props.view.editable&&props.view.editPolicy!=='readonly';
  return {
    ...edgeActivation(select,editable?edit:select),
    tabIndex:0,role:'button',
    'aria-pressed':props.selectedRelation===id,
    'aria-keyshortcuts':editable?'F2':undefined,
  };
}

type Port=Position & {id:string; name:string;center?:Position;zoom?:number};
type Ends={start:Position;end:Position};
type Move={fixed:Position;from:string;side?:EdgeEnd};
type Preview={from:Position;to:Position;directed:boolean;move:Move;choosePoint?:boolean;target?:{id:string;from:Position;to:Position}};

// Point labels, task bars, tree cards and network vertices may all be drop targets.
// Only elements backed by an explicit participant in the *same* chart are eligible.
function findTarget(chart:Element,x:number,y:number,move:Move,edge?:Relation,choose?:(id:string)=>void){
  for(const hit of document.elementsFromPoint(x,y)){
    const item=hit.closest('[data-chart-node]');
    if(!item&&hit.closest('.pt-folder'))return;
    if(!item||!chart.contains(item))continue;
    const id=item.getAttribute('data-chart-node')!;
    if(id===move.from || (move.side && (id===edge?.source||id===edge?.target)))return;
    // Never attach to the topmost member just because it happens to be painted last.
    if(item.closest('[data-ambiguous]')){
      choose?.(id);
      return;
    }
    const body=item.matches('[data-chart-connector]')?
      chart.querySelector('[data-chart-node="'+CSS.escape(id)+'"]:not([data-chart-connector])'):null;
    return {id,box:(body??item).getBoundingClientRect()};
  }
}

// Read actual path ends so wire routing, labels and controls cannot drift apart.
// A Sankey band is closed. Use the centre of each end, not the closing point.
function measureEnds(layer:SVGGElement,edge:Relation):Ends|undefined{
  const chart=layer.closest('.mm-chart');
  const id=CSS.escape(edge.id);
  const path=chart?.querySelector<SVGPathElement>('[data-link-id="'+id+'"] path, [data-plan-link="'+id+'"] path');
  const local=layer.getScreenCTM()?.inverse(), screen=path?.getScreenCTM();
  if(!path||!local||!screen)return;
  const height=Number(path.dataset.bandHeight??0);
  const length=path.getTotalLength();
  if(!length)return;
  const at=(distance:number)=>path.getPointAtLength(distance).matrixTransform(screen).matrixTransform(local);
  return height?{start:at(length-height/2),end:at(length/2-height/2)}:{start:at(0),end:at(length)};
}

export function ChartRelationControls({chart,ports=[],onCaption,onGroupTarget}:{
  chart:ChartProps;ports?:Port[];onCaption?:(text:string)=>void;onGroupTarget?:(id:string)=>void
}){
  const layer=useRef<SVGGElement>(null);
  const marker=useId();
  const [ends,setEnds]=useState<Ends>();
  const [preview,setPreview]=useState<Preview>();
  const points=chart.view.kind==='scatter'||chart.view.kind==='bubble';
  const edge=chart.focused!==false&&!chart.batch&&chart.onReconnect&&(!points||chart.view.overlay)?
    chart.relations.find(r=>r.id===chart.selectedRelation):undefined;
  useLayoutEffect(()=>{
    const next=edge&&layer.current?measureEnds(layer.current,edge):undefined;
    if(!next||!ends){if(next!==ends)setEnds(next);return}
    if((['start','end'] as const).some(k=>Math.hypot(next[k].x-ends[k].x,next[k].y-ends[k].y)>.01))setEnds(next);
  });
  const directed=(shift:boolean)=>!shift||(!points&&chart.view.kind!=='network');
  const drag=useEndpointDrag<Move>(chart.view,{
    clear:()=>setPreview(undefined),
    shift(move,held){
      if(!move.side)setPreview(p=>p?{...p,directed:directed(held)}:p);
    },
    preview(move,e){
      const local=layer.current?.getScreenCTM()?.inverse();
      if(!local)return;
      let choosePoint=false;
      const hit=findTarget(e.currentTarget.closest('.mm-chart')!,e.clientX,e.clientY,move,edge,id=>{
        choosePoint=true;
        onGroupTarget?.(id);
      });
      const point=(x:number,y:number)=>new DOMPoint(x,y).matrixTransform(local);
      let p:Position=point(e.clientX,e.clientY);
      const target=hit&&{id:hit.id,from:point(hit.box.left,hit.box.top),to:point(hit.box.right,hit.box.bottom)};
      if(target&&(points||chart.view.kind==='network')){
        const {from,to}=target;
        const x=(from.x+to.x)/2,y=(from.y+to.y)/2;
        const angle=Math.atan2(move.fixed.y-y,move.fixed.x-x);
        p={x:x+Math.cos(angle)*((to.x-from.x)/2+4),y:y+Math.sin(angle)*((to.y-from.y)/2+4)};
      }
      setPreview({
        move,target,choosePoint,
        from:move.side==='start'?p:move.fixed,to:move.side==='start'?move.fixed:p,
        directed:move.side?edge?.direction==='directed':directed(e.shiftKey),
      });
    },
    drop(move,e,moved){
      if(!moved){
        if(!move.side)chart.onConnect?.(move.from,undefined,directed(e.shiftKey));
        return;
      }
      const hit=findTarget(e.currentTarget.closest('.mm-chart')!,e.clientX,e.clientY,move,edge);
      if(!hit)return;
      if(move.side){
        if(edge)chart.onReconnect?.(edge.id,move.side==='start'?'source':'target',hit.id);
      }else chart.onConnect?.(move.from,hit.id,directed(e.shiftKey));
    }
  });
  const target=preview?.target;
  const name=(id:string)=>{
    const row=chart.rows.find(r=>r.id===id);
    return row?title(row,chart.view.encoding.label??'title'):id;
  };
  const add=linkNames[preview?.directed?'directed':'undirected'].add;
  const change=preview?.directed?'按住 Shift '+linkNames.undirected.change:'松开 Shift '+linkNames.directed.change;
  const caption=preview&&onCaption?(preview.choosePoint?'拖到要连接的名称上松开':target?
    (preview.move.side?'松开改接到 '+name(target.id):add+' · '+name(preview.move.from)+(preview.directed?' → ':' — ')+name(target.id)+' · 松开连接'):
    (preview.move.side?'拖到另一个点改接 · Esc 取消':add+' · '+change+' · Esc 取消')):'';
  useLayoutEffect(()=>{
    if(!onCaption)return;
    onCaption(caption);
    return ()=>onCaption('');
  },[onCaption,caption]);
  if(!chart.view.editable||chart.view.editPolicy==='readonly'||chart.batch)return null;
  return <g ref={layer} className="chart-relation-controls">
    {chart.onConnect&&ports.map(port=>{
      const start=(shift:boolean)=>chart.onConnect?.(port.id,undefined,directed(shift));
      const label=port.name+' · '+(chart.view.kind==='gantt'?'拖到后续任务':chart.view.kind==='hierarchy'?'拖到直属下级':
        chart.view.kind==='sankey'?'拖到另一节点添加流量':'拖到目标点'+linkNames.directed.add+'，按住 Shift '+linkNames.undirected.add);
      const action={
        ...drag({fixed:port,from:port.id}),
        'data-chart-node':port.id,'data-chart-connector':port.id,role:'button',tabIndex:0,'aria-label':label,
        onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();start(e.shiftKey)}}
      };
      return points?<g key={port.id} {...action} data-mark="connector" data-key={'connector-'+port.id}
        data-source={JSON.stringify([port.id])} className="st-mark" data-editable="true" style={{cursor:'crosshair',touchAction:'none'}}>
        <title>{label}</title>
        {port.center&&<line x1={port.center.x} y1={port.center.y} x2={port.x} y2={port.y} stroke="currentColor" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
        <circle cx={port.x} cy={port.y} r={8/(port.zoom??1)} fill="transparent"/>
        <circle className="st-handle pt-connector" cx={port.x} cy={port.y} r={5.5/(port.zoom??1)}
          style={port.zoom&&port.zoom>1?{strokeWidth:2.5/port.zoom}:undefined}/>
      </g>:<circle key={port.id} className="chart-connector" {...action} cx={port.x} cy={port.y} r={5.5}>
        <title>{label}</title>
      </circle>;
    })}
    {edge&&ends&&<g data-reconnect={edge.id}>
      {(['start','end'] as const).map(side=>{
        const p=ends[side], near=Math.hypot(ends.start.x-ends.end.x,ends.start.y-ends.end.y)<17;
        const first=side==='start';
        return <circle key={side} className="edge-endpoint" data-end={side} cx={p.x+(near?(first?-9:9):0)} cy={p.y} r={6}
          {...drag({fixed:first?ends.end:ends.start,from:first?edge.source:edge.target,side})}>
          <title>{edge.direction==='directed'?(first?'拖动改接起点':'拖动改接终点'):(first?'拖动改接端点一':'拖动改接端点二')}</title>
        </circle>;
      })}
    </g>}
    {preview&&<g className={'chart-wire-preview'+(points?' pt-wire':'')} pointerEvents="none" data-link-target={target?.id} aria-hidden="true">
      <defs><marker id={marker} markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0 10 5 0 10 2.5 5Z" fill="currentColor"/>
      </marker></defs>
      {target&&<rect x={target.from.x-3} y={target.from.y-3} width={target.to.x-target.from.x+6} height={target.to.y-target.from.y+6}
        stroke="currentColor" strokeWidth={2.5} fill="currentColor" fillOpacity=".12" rx={['network','bubble','scatter'].includes(chart.view.kind)?100:8}/>}
      <line x1={preview.from.x} y1={preview.from.y} x2={preview.to.x} y2={preview.to.y} stroke="white" strokeWidth={5}/>
      <line x1={preview.from.x} y1={preview.from.y} x2={preview.to.x} y2={preview.to.y} stroke="currentColor" strokeWidth={2.2}
        strokeDasharray={preview.directed?undefined:'5 4'} markerEnd={preview.directed?'url(#'+marker+')':undefined}/>
      {!preview.move.side&&<circle cx={preview.from.x} cy={preview.from.y} r={5.5} fill="currentColor" stroke="white" strokeWidth={2}/>}
    </g>}
  </g>;
}
