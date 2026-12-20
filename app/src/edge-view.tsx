import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Direction } from './model.ts';
import { edgeColor } from './edge-crossings.ts';
import { edgeActivation } from './edge-interaction.ts';
import { AutoTextarea } from './auto-textarea.tsx';
import { pasteEdgeLabel, type EdgeLabelLayout } from './edge-label.ts';
import { blank, length } from './model.ts';
import type { Bounds } from './node-position.ts';

export function EdgeLabel({ id, layout, pathKey, path, value, selected, editing, obstacles, onSelect, onEdit, onChange, onComposition, onReveal, onFinish, readOnly }: {
  id: string; layout: EdgeLabelLayout; pathKey: string; path: React.RefObject<SVGPathElement | null>;
  value: string; selected: boolean; editing: boolean; obstacles: Bounds[]; onSelect(): void; onEdit(): void;
  onChange(value: string): void; onComposition(active: boolean, value: string): void;
  onReveal(bounds: Bounds): void;
  onFinish?():void; readOnly?:boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Bounds & {ready:boolean;leaderX?:number;leaderY?:number}>({ x: 0, y: 0, width: 256, height: 52, ready: false });
  const lastRevealed = useRef('');
  useLayoutEffect(() => {
    const element = box.current!, line = path.current!;
    const measure = () => {
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      layout.update(id, pathKey, line, size, obstacles, box => {
        const next = { x: box.x, y: box.y, width: box.width, height: box.height, ready: true,
          leaderX:box.leaderX,leaderY:box.leaderY };
        setPlacement(old => Object.keys(next).every(key => old[key as keyof typeof old] === next[key as keyof typeof next]) ? old : next);
      });
    };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  });
  useLayoutEffect(() => () => layout.remove(id), [id, layout]);
  useLayoutEffect(() => {
    if (!editing || !placement.ready) return;
    const input = box.current!.querySelector('textarea')!;
    input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length);
  }, [editing, placement.ready]);
  useLayoutEffect(() => {
    if (!editing) { lastRevealed.current = ''; return; }
    if (!placement.ready) return;
    const key = `${placement.x},${placement.y},${placement.width},${placement.height}`;
    if (key !== lastRevealed.current) { lastRevealed.current = key; onReveal(placement); }
  });
  const normalWidth=Math.max(160,Math.min(320,Math.ceil(Math.sqrt(length(value))*24+32)));
  const width=layout.area?Math.min(layout.area.width,editing?Math.max(218,normalWidth):
    Math.min(normalWidth,Math.max(60,...value.split('\n').map(line=>length(line)*17+34)))):normalWidth;
  const maxHeight=layout.area?Math.min(layout.area.height,selected||editing?248:148):undefined;
  return <>
    {placement.leaderX!==undefined&&<line x1={placement.leaderX} y1={placement.leaderY}
      x2={placement.x+placement.width/2} y2={placement.y+placement.height/2} stroke="#7c91a9" strokeDasharray="3 3" pointerEvents="none"/>}
    <foreignObject className="edge-label-host" x={placement.x} y={placement.y} width={placement.width} height={placement.height}
    visibility={placement.ready ? 'visible' : 'hidden'}>
    <div ref={box} className={`edge-label ${selected ? 'selected' : ''} ${editing ? 'editing' : 'preview'}`}
      style={{width,maxHeight,overflowY:layout.area?'auto':undefined}}
      onClick={event => { event.stopPropagation(); if (!editing && event.button === 0 && !event.ctrlKey) onSelect(); }}
      onDoubleClick={event => { event.stopPropagation(); if (!editing && event.button === 0 && !event.ctrlKey) onEdit(); }}>
      {editing ? <AutoTextarea aria-label="连线说明" placeholder="输入连线说明（可换行）" value={value}
        onBlur={onFinish}
        onChange={event => onChange(event.target.value)}
        onCompositionStart={event => onComposition(true, event.currentTarget.value)}
        onCompositionEnd={event => onComposition(false, event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onPaste={event => {
          event.preventDefault(); const input = event.currentTarget;
          const next = pasteEdgeLabel(input.value, input.selectionStart, input.selectionEnd, event.clipboardData.getData('text/plain'));
          onChange(next.value);
          requestAnimationFrame(() => { if (input.isConnected) input.setSelectionRange(next.caret, next.caret); });
        }} /> : <div className="edge-label-text" role="button" tabIndex={-1} aria-label={readOnly?value:`连线说明：${value}；双击或按 F2 编辑`}
          onKeyDown={event => {
            // Labels paint above every path. Resume native tab order at their own line.
            if (event.key === 'Tab' && path.current) {
              if (event.shiftKey) event.preventDefault();
              path.current.closest<SVGGElement>('g[role="button"]')?.focus({ preventScroll: true });
              return;
            }
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelect(); }
            if (event.key === 'F2') { event.preventDefault(); event.stopPropagation(); onEdit(); }
          }}>{value}</div>}
    </div>
  </foreignObject></>;
}

export function EdgeView({ id, direction = 'directed', labelLayer, kind, path, color, edgeInk=edgeColor, title, scale, selected, located, editing, value, layout, obstacles, onSelect, onEdit, onChange, onComposition, onReveal }: {
  edgeInk?:(index:number)=>string;
  id: string; direction?: Direction; labelLayer?: SVGGElement | null; kind: string; path: string; color: number; title: string; scale: number; selected: boolean; located?: boolean; editing: boolean;
  value: string; layout: EdgeLabelLayout; obstacles: Bounds[]; onSelect(): void; onEdit(): void; onChange(value: string): void;
  onComposition(active: boolean, value: string): void; onReveal(bounds: Bounds): void;
}) {
  const line = useRef<SVGPathElement>(null);
  const activate=edgeActivation(onSelect,onEdit);
  const label = (editing || !blank(value)) && <EdgeLabel id={id} layout={layout} pathKey={path} path={line} value={value} selected={selected} editing={editing}
    obstacles={obstacles} onSelect={onSelect} onEdit={onEdit} onChange={onChange} onComposition={onComposition} onReveal={onReveal} />;
  return <g data-direction={direction} className={`edge ${selected ? 'selected' : ''}`} data-edge-id={id} data-edge-kind={kind} data-located={located ? '' : undefined}>
    <g tabIndex={0} role="button" aria-label={title} aria-pressed={selected}
      {...activate}
      onKeyDown={event => {
        if (event.key === 'Tab' && !event.shiftKey && labelLayer) {
          const text = labelLayer.querySelector<HTMLElement>(`[data-edge-id="${CSS.escape(id)}"] .edge-label-text`);
          if (text) { event.preventDefault(); text.focus({ preventScroll: true }); }
        }
        activate.onKeyDown(event);
      }}>
      <path className="edge-focus-outline" d={path} fill="none" aria-hidden="true" />
      <path ref={line} className="edge-visible" d={path} fill="none" stroke={edgeInk(color)} strokeWidth={2}
        markerEnd={direction === 'undirected' ? undefined : `url(#mm-arrow-${color})`} />
      <path className="edge-hit" d={path} fill="none" stroke="transparent" strokeWidth={12 / scale} />
    </g>
    {label && labelLayer ? createPortal(<g data-edge-id={id} data-located={located ? '' : undefined}>{label}</g>, labelLayer) : label}
  </g>;
}
