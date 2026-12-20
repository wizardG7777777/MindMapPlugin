import React, { useState } from 'react';
import { useEndpointDrag } from './edge-interaction.ts';
import { createPortal } from 'react-dom';
import { nearestNodePort, outlineContains, type Endpoint, type EdgeEnd } from './edge-tools.ts';
import type { Shape, Point } from './model.ts';
import type { Position } from './node-position.ts';

export interface EndpointPreview extends Endpoint { side: EdgeEnd; edgeId: string }

/** Accept drops inside the visible shape and a small screen-space band around its outline. */
function dropTarget(canvas: HTMLElement, x: number, y: number): Endpoint | null {
  const hit = document.elementFromPoint(x, y);
  if (!hit || !canvas.contains(hit)) return null;
  if (hit.closest('article.expanded')) return null;
  const anchors = 'article[data-node-id]:not(.expanded), [data-footprint-id]';
  const direct = hit.closest<HTMLElement>(anchors);
  const cards = canvas.querySelectorAll<HTMLElement>(anchors);
  let best: Endpoint | null = null, bestDistance = 10;
  for (const el of direct ? [direct, ...Array.from(cards).filter(card => card !== direct)] : cards) {
    const box = el.getBoundingClientRect();
    if (x < box.left - 10 || x > box.right + 10 || y < box.top - 10 || y > box.bottom + 10) continue;
    const local: Point = [(x - box.left) / box.width, (y - box.top) / box.height];
    const shape = el.dataset.shape as Shape;
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const point = nearestNodePort(size, shape, { x: local[0] * size.width, y: local[1] * size.height });
    const candidate = { nodeId: (el.dataset.footprintId ?? el.dataset.nodeId)!, point };
    if (outlineContains(size, shape, local)) return candidate;
    const distance = Math.hypot((point[0] - local[0]) * box.width, (point[1] - local[1]) * box.height);
    if (distance <= bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best;
}

export function EdgeEndpoints({ canvas, edgeId, start, end, undirected, onPreview, onDrop }: {
  canvas: HTMLElement; undirected?: boolean; edgeId: string; start: Position; end: Position;
  onDrop(end: EdgeEnd, target: Endpoint): void;
  onPreview(value: EndpointPreview | null): void;
}) {
  const [pointer,setPointer]=useState<{x:number;y:number;side:EdgeEnd}|null>(null);
  const drag=useEndpointDrag<EdgeEnd>(canvas,{
    preview(side,event){
      const target=dropTarget(canvas,event.clientX,event.clientY);
      onPreview(target?{...target,edgeId,side}:null);
      const matrix=event.currentTarget.ownerSVGElement?.getScreenCTM();
      if(!matrix || target)return setPointer(null);
      const {x,y}=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      setPointer({x,y,side});
    },
    clear(){setPointer(null);onPreview(null)},
    drop(side,event,moved){
      if(!moved)return;
      const target=dropTarget(canvas,event.clientX,event.clientY);
      if(target)onDrop(side,target);
    },
  });
  const near = Math.hypot(start.x - end.x, start.y - end.y) < 20;
  const handle = (side: EdgeEnd, point: Position) => {
    // Even a legacy loop with coincident ports needs two separately draggable controls.
    const x = near ? point.x + (side === 'start' ? -10 : 10) : point.x;
    return <circle className="edge-endpoint" data-end={side} cx={x} cy={point.y} r={7}
      {...drag(side)}><title>{undirected ? (side === 'start' ? '拖动调整或改接端点一' : '拖动调整或改接端点二') : side === 'start' ? '拖动调整或改接起点' : '拖动调整或改接终点'}</title></circle>;
  };
  const fixed = pointer?.side === 'start' ? end : start;
  return createPortal(<svg className="edge-controls" data-edge-id={edgeId}
    onClick={e => e.stopPropagation()}>
    {pointer && <line x1={fixed.x} y1={fixed.y} x2={pointer.x} y2={pointer.y} stroke="#2878e8" strokeWidth={2} />}
    {handle('start', start)}{handle('end', end)}
  </svg>, canvas.querySelector('.world')!);
}
