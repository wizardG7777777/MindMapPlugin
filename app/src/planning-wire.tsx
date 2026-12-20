import React, {useRef} from 'react';
import type { ChartProps } from './document.ts';
import { relationActivation } from './chart-relations.tsx';

/** The thin connector is selectable across a wider stroke. Anchor the caret to the
 * clicked point on a bent wire (its bounding box center can be inside another card). */
export function RelationWire({chart,relationId,d,stroke,markerEnd,warning}:{
  chart:ChartProps; relationId?:string; d:string; stroke:string; markerEnd?:string; warning?:boolean;
}) {
  const anchor=useRef<SVGCircleElement>(null);
  const wire=useRef<SVGPathElement>(null);
  const rel=relationId ? chart.relations.find(r=>r.id===relationId) : undefined;
  const visible=<path d={d} fill="none" className="plan-wire-visible" pointerEvents="none" stroke={stroke}
    strokeWidth={1.5} markerEnd={markerEnd} strokeDasharray={warning?'4 3':undefined}/>;
  if (!rel) return visible;
  const ids=[rel.source,rel.target], label=rel.label || '连线说明';
  const open=(event?:React.MouseEvent)=>{
    if (!chart.view.editable||chart.view.editPolicy==='readonly') return chart.onSelect(ids,label);
    const dot=anchor.current!, path=wire.current!;
    const point=event && event.detail
      ? new DOMPoint(event.clientX,event.clientY).matrixTransform(path.getScreenCTM()!.inverse())
      : path.getPointAtLength(path.getTotalLength()/2);
    dot.setAttribute('cx',String(point.x)); dot.setAttribute('cy',String(point.y));
    chart.onInline({anchor:dot,relation:rel!.id,property:'label',ids});
  };
  return <g data-plan-link={rel.id} aria-label={label}
    {...relationActivation(chart,rel.id,(_,e)=>open(e))}>
    <title>{label}{chart.onReconnect&&' · 双击或按 F2 编辑说明'}</title>
    {visible}
    <path ref={wire} className="plan-wire-hit" d={d} fill="none" stroke="transparent" strokeWidth={13} pointerEvents="stroke"/>
    <circle ref={anchor} r={1} fill="none" pointerEvents="none"/>
  </g>;
}
