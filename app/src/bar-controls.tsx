import React from 'react';
import type { ChartView, DataRow } from './document.ts';
import { resizeBar, type BarFrame, type BarSide } from './bar-geometry.ts';
import type { Drag } from './statistics-plot.tsx';

/** Neither the original values nor other projections are part of a width edit. */
export function widthDrags(view:ChartView,rows:DataRow[],frame:BarFrame) {
  if(!view.editable||view.editPolicy==='readonly')return;
  const drag=(side:BarSide):Drag=>(p,start)=>{
    const {bounds,width,changed}=resizeBar(frame,side,p.x-start.x);
    const caption='柱宽 '+Math.round(width)+' px';
    if(!changed)return {changes:[],caption};
    const barBounds={...view.barBounds};
    for(const row of rows)barBounds[row.id]=[...bounds];
    return {changes:[],patch:{barBounds},caption};
  };
  return {left:drag('left'),right:drag('right')};
}

/** The painted grips stay small, but the entire edge accepts a drag.
 * Reserve the middle of the value edge even for a bar at zero. */
export function BarControls({frame,origin,end,vertical,zoom}:{
  frame:BarFrame;origin:number;end:number;vertical:boolean;zoom:number;
}){
  const {left,right}=frame,width=right-left,center=(left+right)/2;
  const unit=1/Math.max(1,zoom);
  const inset=Math.min(5*unit,width*.22);
  const height=Math.abs(end-origin),mid=(origin+end)/2;
  const halfHit=Math.max(7*unit,height/2),halfGrip=Math.min(7*unit,Math.max(3*unit,height*.21));
  const halfTop=Math.min(7*unit,width*.24);
  return <>
    {(['left','right'] as const).map(side=>{
      const x=side==='left'?left:right;
      return <g key={side} className="st-bar-edge" data-bar-edge={side}>
        <title>左右拖动调整柱宽</title>
        <rect x={x-(side==='left'?2*unit:inset)} y={mid-halfHit}
          width={inset+2*unit} height={2*halfHit} fill="transparent"/>
        <path className="st-bar-rule" d={'M'+x+' '+origin+'V'+end}/>
        <rect className="st-bar-grip" x={x-2.5*unit} y={mid-halfGrip} width={5*unit} height={halfGrip*2} rx={2*unit}/>
      </g>;
    })}
    {vertical&&<g className="st-bar-edge" data-bar-edge="value">
      <title>上下拖动调整数值</title>
      <rect x={left+inset} y={end-6*unit} width={width-2*inset} height={12*unit} fill="transparent"/>
      <path className="st-bar-rule" d={'M'+left+' '+end+'H'+right}/>
      <rect className="st-bar-grip" x={center-halfTop} y={end-2.5*unit} width={halfTop*2} height={5*unit} rx={2*unit}/>
    </g>}
  </>;
}
