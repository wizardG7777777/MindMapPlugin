import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EdgeEnd } from './edge-tools.ts';
import type { Position } from './node-position.ts';

interface Drag {
  pointerId: number;
  end: EdgeEnd;
  handle: SVGCircleElement;
  clientX: number;
  clientY: number;
}

export function EdgeEndpoints({ canvas, edgeId, start, end, undirected, onDrop }: {
  canvas: HTMLElement; undirected?: boolean; edgeId: string; start: Position; end: Position;
  onDrop(end: EdgeEnd, nodeId: string): void;
}) {
  const drag = useRef<Drag | null>(null);
  const [pointer, setPointer] = useState<Position | null>(null);
  const cancel = () => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    canvas.removeAttribute('data-reconnecting');
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
    setPointer(null);
  };
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!drag.current) return;
      if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')) {
        event.preventDefault(); event.stopPropagation(); cancel();
      }
    };
    document.addEventListener('keydown', key, true);
    window.addEventListener('blur', cancel);
    return () => {
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [canvas]);

  const down = (event: React.PointerEvent<SVGCircleElement>, side: EdgeEnd) => {
    if (drag.current || event.button !== 0 || !event.isPrimary || event.ctrlKey || canvas.hasAttribute('data-panning')) return;
    event.preventDefault(); event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    drag.current = { end: side, pointerId: event.pointerId, handle, clientX: event.clientX, clientY: event.clientY };
    canvas.setAttribute('data-reconnecting', '');
  };
  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerId !== drag.current?.pointerId) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (matrix) setPointer(new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()));
  };
  const up = (event: React.PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId || event.button !== 0) return;
    // Pointer capture delivers the release to the handle. Hit-test the actual surface underneath.
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('article[data-node-id]');
    cancel();
    if (target?.dataset.nodeId && canvas.contains(target) &&
      Math.hypot(event.clientX - active.clientX, event.clientY - active.clientY) >= 3) onDrop(active.end, target.dataset.nodeId);
  };
  const near = Math.hypot(start.x - end.x, start.y - end.y) < 20;
  const handle = (side: EdgeEnd, point: Position) => {
    // Even a legacy loop with coincident ports needs two separately draggable controls.
    const x = near ? point.x + (side === 'start' ? -10 : 10) : point.x;
    return <circle className="edge-endpoint" data-end={side} cx={x} cy={point.y} r={7}
      onPointerDown={e => down(e, side)}><title>{undirected ? (side === 'start' ? '拖动改接端点一' : '拖动改接端点二') : side === 'start' ? '拖动改接起点' : '拖动改接终点'}</title></circle>;
  };
  const fixed = drag.current?.end === 'start' ? end : start;
  return createPortal(<svg className="edge-controls" data-edge-id={edgeId}
    onPointerMove={move} onPointerUp={up}
    onPointerCancel={e => { if (e.pointerId === drag.current?.pointerId) cancel(); }}
    onLostPointerCapture={e => { if (e.pointerId === drag.current?.pointerId) cancel(); }}
    onClick={e => e.stopPropagation()}>
    {pointer && <line x1={fixed.x} y1={fixed.y} x2={pointer.x} y2={pointer.y} stroke="#2878e8" strokeWidth={2} />}
    {handle('start', start)}{handle('end', end)}
  </svg>, canvas.querySelector('.world')!);
}
