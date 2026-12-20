import React from 'react';
import type { Field } from './document.ts';
import type { Dot } from './point-annotations.tsx';
import { snap } from './statistics-data.ts';
import { fieldLabel, number, type Drag, type PlotInput, type Position } from './statistics-plot.tsx';

const distance=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.y-b.y);

// Keep the connector clear of existing arrowheads, the centre drag target and the resize corner.
export function connectorPosition(dot:Position&{radius:number;ports:number[]},dots:(Position&{radius:number})[],zoom=1):Position {
  const r=Math.max(11/zoom,dot.radius);
  const angles=[0,Math.PI,-Math.PI/2,Math.PI/2,-Math.PI/4,-3*Math.PI/4,3*Math.PI/4];
  const positions=angles.map(a=>({x:dot.x+r*Math.cos(a),y:dot.y+r*Math.sin(a)}));
  const free=positions.filter(p=>dots.every(d=>d===dot||distance(p,d)>d.radius+8/zoom));
  return free.find(p=>{
    const angle=Math.atan2(p.y-dot.y,p.x-dot.x);
    return dot.ports.every(b=>2*r*Math.abs(Math.sin((angle-b)/2))>11/zoom);
  })??free[0]??positions[0];
}

export function resizeCorner(dot:Dot,zoom=1) {
  const offset=Math.max(15/zoom,dot.radius+4/zoom);
  return {x:dot.x+offset,y:dot.y+offset};
}

export function resizeControl(ctx:PlotInput,dot:Dot,field:Field,reference:number,referenceRadius:number,edit:()=>void) {
  const {row,x,y,radius}=dot;
  const zoom=Math.max(1,ctx.zoom),corner=resizeCorner(dot,zoom),side=2*(corner.x-x);
  const drag:Drag=(p,start)=>{
    // Project onto the diagonal. Pulling past the centre must not grow the bubble again.
    const next=Math.max(0,radius+((p.x-start.x)+(p.y-start.y))/2);
    if (Math.abs(next-radius)<.001)return {changes:[],caption:fieldLabel(ctx,field.id)+' '+number(row.values[field.id] as number)};
    const amount=snap((next/referenceRadius)**2*reference,field,10**(Math.floor(Math.log10(reference))-2));
    const caption=fieldLabel(ctx,field.id)+' '+number(amount);
    if(amount===row.values[field.id])return {changes:[],caption};
    return {changes:[{id:row.id,values:{[field.id]:amount}}],patch:{sizeReference:reference},caption};
  };
  return <>
    <rect className="pt-frame" x={x-side/2} y={y-side/2} width={side} height={side} pointerEvents="none" vectorEffect="non-scaling-stroke"/>
    {ctx.mark('area-'+row.id,[row],'拖动方块缩放气泡 · '+fieldLabel(ctx,field.id),
      <g transform={'translate('+corner.x+' '+corner.y+') scale('+1/zoom+')'}>
        <rect x={-9} y={-9} width={18} height={18} fill="transparent"/>
        <rect className="pt-resize" x={-7.5} y={-7.5} width={15} height={15} rx={3}/>
        <path d="M-4 0V-4H0 M-4-4 4 4 M0 4H4V0" stroke="white" strokeWidth={1.6} fill="none" pointerEvents="none"/>
      </g>,drag,'nwse-resize','area',edit)}
  </>;
}
