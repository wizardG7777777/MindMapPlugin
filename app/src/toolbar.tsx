import React, { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { Direction, Edge, Shape } from './model.ts';
import { NODE_SHAPES, toolbarMenuState, type SubmenuState, type SubmenuEvent } from './node-tools.ts';
import { LINE_KINDS, type DirectionChoice } from './edge-tools.ts';
import { shapeLayout } from './shape-layout.ts';
import { LinkSample, linkNames } from './link-presentation.tsx';

export function ShapeIcon({ shape }: { shape: Shape }) {
  return <svg viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    {shape === 'circle' ? <circle cx="14" cy="14" r="10" />
      : shape === 'diamond' ? <path d="M14 3 25 14 14 25 3 14Z" />
      : shape === 'parallelogram' ? <path d="M8 5H25L20 23H3Z" />
      : <rect x="3" y="5" width="22" height="18" rx={shape === 'round-rect' ? 4 : 0} />}
  </svg>;
}

export function LineIcon({ kind, direction }: { kind: Edge['kind']; direction?: Direction }) {
  return <svg viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <path d={kind === 'bezier' ? 'M4 22C4 10 14 7 24 7' : kind === 'orthogonal' ? 'M4 22H13V7H24' : 'M3 23 25 5'} />
    {direction !== 'undirected' && <path d={kind === 'straight' ? 'M19 3 25 5 23 11' : 'M20 3 24 7 20 11'} />}
  </svg>;
}

export interface DirectionOptions { value: Direction; ends?: [string, string] }
export function DirectionPicker({ options: { value, ends }, onChoose, chart=false }: {
  options: DirectionOptions; onChoose(choice: DirectionChoice): void; chart?:boolean;
}) {
  const option = (choice: DirectionChoice, title: string) => {
    if(chart&&ends){
      const name=choice==='reverse'?'反向连接':linkNames[choice].change;
      const caption=choice==='undirected'?ends.join(' — '):title;
      return <button role="menuitemradio" aria-checked={value===choice} title={name+' · '+caption}
        aria-label={choice==='reverse'?caption:name} aria-description={choice==='reverse'?name:caption} onClick={()=>onChoose(choice)}>
        <LinkSample direction={choice==='undirected'?'undirected':'directed'}/>
        <span className="mm-link-text">{name}<small>{caption}</small></span>
        {choice===value&&<span aria-hidden="true">✓</span>}
      </button>;
    }
    return <button role="menuitemradio" aria-checked={value === choice} title={title} onClick={() => onChoose(choice)}>
      <span>{title}</span>{choice === value && <span aria-hidden="true">✓</span>}
    </button>;
  };
  return <div role="group" aria-label={ends ? '连线方向' : '新连线默认方向'} className="direction-options">
    {option('undirected', '无向')}
    {option('directed', ends ? `${ends[0]} → ${ends[1]}` : '有向')}
    {ends && option('reverse', ends[0] === ends[1] ? '反向连接（交换端点）' : `${ends[1]} → ${ends[0]}`)}
  </div>;
}

function ToolMenu({ extra, enabled, label, heading, context, selected, options, icon, stage, active, menu, dispatch, onChoose }: {
  extra?: React.ReactNode; enabled: boolean; label: string; heading: string; context: string; selected?: string;
  options: { value: string; label: string; icon: React.ReactNode }[]; icon: React.ReactNode; stage?: string; active?: boolean;
  menu: SubmenuState; dispatch: (event: SubmenuEvent) => void; onChoose: (value: string) => void;
}) {
  const [top, setTop] = useState(0);
  const region = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const keyboardEntry = useRef(false), menuId = useId();
  const open = menu !== 'closed';
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!region.current?.contains(event.target as Node)) dispatch('dismiss'); };
    const blur = () => dispatch('dismiss');
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', blur);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('blur', blur); };
  }, [dispatch]);
  useEffect(() => { if (!enabled) dispatch('dismiss'); }, [enabled]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = region.current!.getBoundingClientRect();
      const height = panel.current!.getBoundingClientRect().height;
      setTop(Math.max(12, Math.min(anchor.top, window.innerHeight - height - 12)) - anchor.top);
    };
    place(); window.addEventListener('resize', place);
    if (keyboardEntry.current) { keyboardEntry.current = false; panel.current?.querySelector<HTMLButtonElement>('button')?.focus(); }
    return () => window.removeEventListener('resize', place);
  }, [open, context]);
  const dismiss = () => { dispatch('dismiss'); trigger.current?.focus(); };
  return <div ref={region} className="node-tool" onPointerEnter={event => { if (enabled && event.pointerType !== 'touch') dispatch('enter'); }}
      onPointerLeave={() => dispatch('leave')}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dispatch('dismiss'); }}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); dismiss(); } }}>
      <button ref={trigger} className={`tool-button ${open || active ? 'active' : ''}`} aria-label={label} aria-haspopup="menu"
        aria-expanded={open} aria-controls={open ? menuId : undefined} disabled={!enabled}
        onClick={() => dispatch('click')} onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
            event.preventDefault(); keyboardEntry.current = true; dispatch('pin');
            if (open) { keyboardEntry.current = false; panel.current?.querySelector<HTMLButtonElement>('button')?.focus(); }
          }
        }}>{icon}<span>{label}</span>{stage && <span className="tool-stage">{stage}</span>}<span className="submenu-chevron" aria-hidden="true">›</span></button>
      {open && <div className="node-submenu-shell" style={{ top }}>
        <div ref={panel} className="node-submenu" data-menu-mode={menu}>
          <div className="node-menu-heading">{heading}</div>
          <div className="node-menu-context">{context}</div>
          <div id={menuId} role="menu" aria-label={heading} onKeyDown={event => {
            const items = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            let next: number | undefined;
            if (event.key === 'ArrowDown') next = (index + 1) % items.length;
            if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
            if (event.key === 'Home') next = 0;
            if (event.key === 'End') next = items.length - 1;
            if (next !== undefined) { event.preventDefault(); items[next]?.focus(); }
          }}>
            {extra}
            {options.map(option => <button key={option.value} role="menuitemradio" aria-checked={selected === option.value}
              onClick={() => onChoose(option.value)}>{option.icon}<span>{option.label}</span>
              {selected === option.value && <span className="shape-check" aria-hidden="true">✓</span>}</button>)}
          </div>
        </div>
      </div>}
    </div>;
}

export function Toolbar({ direction, onDirection, enabled, saveLocked, download, contextMenuOpen = false, selectedShape, selectedLine, drawingLine, onShape, onLine, onOpen, onSave, onExport }: {
  download?: boolean;
  direction?: DirectionOptions; onDirection(choice: DirectionChoice): void;
  enabled: boolean; saveLocked?:boolean; contextMenuOpen?: boolean; selectedShape?: Shape; selectedLine?: Edge['kind']; drawingLine?: { kind: Edge['kind']; hasStart: boolean };
  onShape: (shape: Shape) => void; onLine: (kind: Edge['kind']) => void; onOpen: () => void; onSave: () => void; onExport?: () => void;
}) {
  const [menu, dispatch] = useReducer(toolbarMenuState, { tool: null, mode: 'closed' });
  useEffect(() => { if (contextMenuOpen && menu.tool) dispatch({ tool: menu.tool, event: 'dismiss' }); }, [contextMenuOpen, menu.tool]);
  const neutral = direction?.value === 'undirected';
  return <nav className="toolbar" aria-label="图工具栏">
    <button className="tool-button" aria-label="打开其他图" onClick={onOpen}>
      <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 22V6h8l3 3h10v4M3 22l4-9h19l-4 9Z" /></svg><span>打开</span>
    </button>
    <button className="tool-button" aria-label="保存" title={download?'下载 HTML 副本（Ctrl+S），不会自动写回原文件':undefined} onClick={onSave} disabled={!enabled||saveLocked}>
      <svg viewBox="0 0 28 28" aria-hidden="true"><path d={download?'M14 3v15m-6-6 6 6 6-6M4 17v7h20v-7':'M5 3h16l4 4v18H3V3Zm3 0v8h12V3M8 25V16h12v9'} /></svg><span>{download?'下载保存':'保存'}</span>
    </button>
    {onExport&&<button className="tool-button" aria-label="导出独立 HTML" title="导出独立 HTML" onClick={onExport} disabled={!enabled}>
      <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 3v15m-6-6 6 6 6-6M4 17v7h20v-7"/></svg><span>导出</span>
    </button>}
    <div className="tool-divider" />
    <ToolMenu enabled={enabled && !contextMenuOpen} label="节点" heading="节点形状" context={selectedShape ? '更改选中节点' : '新增节点'}
      selected={selectedShape} icon={<ShapeIcon shape={selectedShape ?? 'round-rect'} />}
      options={NODE_SHAPES.map(shape => ({ ...shape, icon: <ShapeIcon shape={shape.value} /> }))}
      menu={menu.tool === 'node' ? menu.mode : 'closed'} dispatch={event => dispatch({ tool: 'node', event })} onChoose={value => onShape(value as Shape)} />
    <ToolMenu enabled={enabled && !contextMenuOpen} label="连线" heading={selectedLine ? '修改连线' : '新建连线'}
      extra={direction && <DirectionPicker options={direction} onChoose={onDirection} />}
      context={selectedLine ? '分别选择方向和线型' : drawingLine?.hasStart ? (neutral ? '选择另一个节点' : '选择终点') : direction ? '选择默认方向，再点线型开始' : '选择线型，再依次点击起点和终点'}
      selected={selectedLine ?? drawingLine?.kind} icon={<LineIcon direction={direction?.value} kind={selectedLine ?? drawingLine?.kind ?? 'bezier'} />}
      active={!!drawingLine || !!selectedLine} stage={drawingLine ? (neutral ? (drawingLine.hasStart ? '选另一端' : '选一端') : drawingLine.hasStart ? '选终点' : '选起点') : undefined}
      options={LINE_KINDS.map(kind => ({ ...kind, icon: <LineIcon direction={direction?.value} kind={kind.value} /> }))}
      menu={menu.tool === 'edge' ? menu.mode : 'closed'} dispatch={event => dispatch({ tool: 'edge', event })} onChoose={value => {
        onLine(value as Edge['kind']); dispatch({ tool: 'edge', event: 'dismiss' });
      }} />
  </nav>;
}

export function NodeOutline({ shape }: { shape: Shape }) {
  const clipId = useId();
  const contour = shape === 'circle' ? <circle cx="50" cy="50" r="49" />
    : shape === 'diamond' ? <path d="M50 1 99 50 50 99 1 50Z" />
    : <path d="M19 1H99L81 99H1Z" />;
  return <svg className="node-outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs><clipPath id={clipId}>{contour}</clipPath></defs>
    <g clipPath={`url(#${clipId})`}>
      <rect className="node-surface" width="100" height="100" />
      <rect className="node-title-cap" width="100" height={(shapeLayout(shape)?.cap ?? 0) * 100} />
    </g>
    <g className="node-contour">{contour}</g>
  </svg>;
}
