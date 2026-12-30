import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Edge, Shape } from './model.ts';
import type { ContextTarget } from './context-target.ts';
import { NODE_SHAPES } from './node-tools.ts';
import { NODE_RATIOS, type NodeRatio, type NodeSize } from './node-size.ts';
import { LINE_KINDS, type DirectionChoice } from './edge-tools.ts';
import { ShapeIcon, LineIcon, DirectionPicker, type DirectionOptions } from './toolbar.tsx';
import { LinkSample, linkNames } from './link-presentation.tsx';

const objectColors={'恢复默认颜色':'','青色':'#177a76','橙色':'#d47536','蓝色':'#426bb1','紫色':'#8a5aa0','金色':'#b49a2b','红色':'#a94c64','绿色':'#377954'};
export const allocationPolicies={direct:'直接调整',adjacent:'保持总额，相邻分摊',proportional:'保持总额，按比例分摊'};
type Branch='shape'|'ratio'|'line'|'color'|'link'|'policy';
export type ContextAction =
  | {kind:'size-lock'|'size-auto'}
  | {kind:'ratio';value?:NodeRatio}
  | {kind:'connect';directed:boolean}
  | {kind:'column'}
  | {kind:'reconnect';end:'source'|'target'}
  | {kind:'color';value:string}
  | {kind:'policy';value:keyof typeof allocationPolicies}
  | { kind: 'edit'|'restore'|'search'|'home'|'delete' | 'hide' | 'copy' | 'expand' | 'extend' } | { kind: 'shape' | 'create'; shape: Shape } | { kind: 'direction'; choice: DirectionChoice } | { kind: 'line'; line: Edge['kind'] };
export { contextTarget, type ContextTarget } from './context-target.ts';
function ActionIcon({ kind }: { kind: 'copy' | 'delete' | 'expand' }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={kind === 'copy'
    ? 'M8 8h12v12H8ZM4 16V4h12' : kind === 'delete' ? 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7'
    : 'M4 20 20 4M12 4h8v8M4 12v8h8'} /></svg>;
}
interface Props {
  direction?: DirectionOptions; target: ContextTarget; x: number; y: number; shape?: Shape; line?: Edge['kind']; expanded: boolean; canCopy: boolean;
  color?:string|null;
  size?:NodeSize;
  nodeGraph?:{hidden:boolean};
  chart?:{
    noun:string;name:string;impact?:string;editable:boolean;group?:number;create?:string;
    policy?:string;link?:'both'|'task'|'child'|'directed';reverse?:boolean;
    restore?:boolean; column?:boolean;lineEdge?:'segment'|'comparison';
  };
  onAction(action: ContextAction): void; onClose(): void;
}

/** A view-only shell: menu focus never selects an object in the graph. */
export function ContextMenu({ direction, target, x, y, shape, line, expanded, canCopy, color, size, chart, nodeGraph, onAction, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null), main = useRef<HTMLDivElement>(null), child = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null), keyboardChild = useRef(false), restore = useRef(true);
  const latestClose = useRef(onClose); latestClose.current = onClose;
  const previous = useRef<{ element: HTMLElement | null; start?: number; end?: number; direction?: 'forward' | 'backward' | 'none' } | null>(null);
  if (!previous.current) {
    const element = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previous.current = { element, ...(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
      ? { start: element.selectionStart ?? undefined, end: element.selectionEnd ?? undefined, direction: element.selectionDirection ?? undefined } : {}) };
  }
  const menuId = useId(), childId = useId();
  const [submenu, setSubmenu] = useState<Branch|null>(null);
  const [position, setPosition] = useState({ x, y });
  const [childPosition, setChildPosition] = useState({ x, y });
  const dismiss = (restoreInput = true) => { restore.current = restoreInput; latestClose.current(); };
  const focusFirst = (element: HTMLElement | null) => (element?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    ?? element?.querySelector<HTMLElement>('[role="menu"]'))?.focus({ preventScroll: true });
  useLayoutEffect(() => {
    const box = main.current!.getBoundingClientRect();
    setPosition({ x: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
    focusFirst(main.current);
    return () => {
      const saved = previous.current!;
      if (!restore.current || !saved.element?.isConnected) return;
      // Outside left clicks must be free to focus their own destination.
      if (document.activeElement !== document.body && !root.current?.contains(document.activeElement)) return;
      saved.element.focus({ preventScroll: true });
      if ((saved.element instanceof HTMLTextAreaElement || saved.element instanceof HTMLInputElement) && typeof saved.start==='number') {
        saved.element.setSelectionRange(saved.start, saved.end ?? saved.start, saved.direction);
      }
    };
  }, []);
  useLayoutEffect(() => {
    if (!submenu || !child.current || !trigger.current) return;
    const anchor = trigger.current.getBoundingClientRect(), menu = main.current!.getBoundingClientRect(), box = child.current.getBoundingClientRect();
    const right = menu.right + 5, left = menu.left - box.width - 5;
    setChildPosition({ x: Math.max(8, Math.min(right + box.width <= window.innerWidth - 8 ? right : left, window.innerWidth - box.width - 8)),
      y: Math.max(8, Math.min(anchor.top - 6, window.innerHeight - box.height - 8)) });
    if (keyboardChild.current) { keyboardChild.current = false; focusFirst(child.current); }
  }, [submenu, position]);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) dismiss(event.button !== 0); };
    const blur = () => dismiss(false);
    const resize = () => dismiss();
    const scroll = (event: Event) => { if (!root.current?.contains(event.target as Node)) dismiss(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize); window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('pointerdown', outside, true); document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize); window.removeEventListener('blur', blur);
    };
  }, []);
  const execute = (action: ContextAction) => {
    restore.current = !['create','extend','edit','search'].includes(action.kind);
    onAction(action); dismiss(restore.current);
  };
  const openChild = (button:HTMLButtonElement,keyboard:boolean) => {
    const kind=button.dataset.branch as Branch;
    trigger.current=button;
    keyboardChild.current=keyboard;
    if(submenu===kind&&keyboard)focusFirst(child.current);
    else setSubmenu(kind);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
    const inChild = child.current?.contains(event.target as Node);
    if (event.key === 'ArrowLeft' && inChild) { event.preventDefault(); event.stopPropagation(); setSubmenu(null); trigger.current?.focus(); return; }
    if (event.key === 'ArrowRight' && event.target instanceof HTMLButtonElement && event.target.dataset.branch) { event.preventDefault(); event.stopPropagation(); openChild(event.target,true); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const panel = inChild ? child.current : main.current;
      const items = Array.from(panel?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      if (!items.length) return;
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      items[next]?.focus(); return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd')) {
      event.preventDefault(); event.stopPropagation();
    }
  };
  const noun=chart?.noun??(target.kind==='node'?'节点':target.kind==='edge'?'连线':'画布');
  const node=target.kind==='node',edge=target.kind==='edge',blank=target.kind==='canvas'&&!chart?.group;
  const command=(label:string,action:ContextAction,icon:React.ReactNode,key?:string,disabled=false)=>
    <button role="menuitem" disabled={disabled} onPointerMove={e=>{
      if(submenu&&main.current?.contains(e.currentTarget))setSubmenu(null);
    }}
      className={action.kind==='delete'?'mm-context-delete':undefined} onClick={()=>execute(action)}>
      {icon}<span>{label}</span>{key&&<kbd aria-hidden="true">{key}</kbd>}
    </button>;
  const branch=(kind:Branch,label:string,icon:React.ReactNode,disabledReason?:string)=>
    <button role="menuitem" aria-haspopup="menu" data-branch={kind} aria-expanded={submenu===kind} aria-controls={submenu===kind?childId:undefined}
      disabled={!!disabledReason} title={disabledReason}
      onPointerMove={e=>{
        if(disabledReason){setSubmenu(null);return;}
        if(submenu!==kind&&e.pointerType==='mouse'&&(Math.abs(e.clientX-x)>2||Math.abs(e.clientY-y)>2))openChild(e.currentTarget,false);
      }} onClick={e=>openChild(e.currentTarget,e.detail===0)}>
      {icon}<span>{label}</span><span className="mm-context-end" aria-hidden="true">›</span>
    </button>;
  const icon=(d:string)=><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d}/></svg>;
  const divider=<div role="separator" className="mm-context-divider"/>;
  const shapeLabel=blank?'新建节点形状':'修改节点形状';
  const subtitles={shape:shapeLabel,ratio:'锁定比例',line:'修改连线线型',color:'修改颜色',link:'添加关系',policy:'数值调整方式'};
  return <div ref={root} className="mm-context-root" onKeyDown={onKeyDown} onClick={event => event.stopPropagation()}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} onWheel={event => event.stopPropagation()}>
    <div ref={main} className="mm-context-menu" style={{ left: position.x, top: position.y }}>
      <div className="mm-context-heading">{chart?.name||'MindMap'} <span>· {noun}</span></div>
      <div role="menu" id={menuId} tabIndex={-1} aria-label={noun+'右键菜单'}>
        {blank&&!chart&&branch('shape','新建节点',<ShapeIcon shape="round-rect"/>)}
        {edge&&direction&&<DirectionPicker chart={!!chart} options={direction} onChoose={choice=>execute({kind:'direction',choice})}/>}
        {(node&&!chart||chart?.create)&&command(chart?.create??'新建',{kind:'extend'},icon('M12 4v16M4 12h16'))}
        {node&&(!chart||canCopy)&&command('复制'+noun,{kind:'copy'},<ActionIcon kind="copy"/>,'Ctrl+D',!canCopy)}
        {(node||chart?.group)&&command(chart?(expanded?'收起详情':chart.group?'查看来源（'+chart.group+' 项）':'展开详情')
          :(expanded?'收起节点':'展开节点'),{kind:'expand'},<ActionIcon kind="expand"/>)}
        {node&&!chart&&branch('shape',shapeLabel,<ShapeIcon shape={shape??'round-rect'}/>)}
        {node&&!chart&&command(size?.locked?'解锁大小':'锁定大小',{kind:'size-lock'},
          icon('M5 10h14v11H5ZM12 14v3M8 10V7a4 4 0 0 1 8 0'+(size?.locked?'':'v3')))}
        {node&&!chart&&branch('ratio',subtitles.ratio,icon('M3 5h18v14H3ZM7 15l10-6M13 9h4v4'),
          size?.locked?'请先解锁大小':expanded?'请先收起节点':undefined)}
        {color!==undefined&&branch('color',subtitles.color,icon('M12 3a9 9 0 1 0 0 18c4 0-2-6 3-6h3c6 0 3-12-6-12ZM6 11h2m1-4h2m3 1h2m1 3h2'))}
        {chart?.policy&&branch('policy',subtitles.policy,icon('M3 6h18M3 12h18M3 18h18M7 4v4m9 2v4m-6 2v4'))}
        {(chart?.link||nodeGraph&&node)&&branch('link',subtitles.link,<LineIcon kind="straight"/>)}
        {edge&&chart?.editable&&<>
          {command(chart.lineEdge?'编辑笔记':'编辑连线说明',{kind:'edit'},icon('M4 16 16 4l4 4L8 20H4zM13 7l4 4'),'F2')}
          {!chart.lineEdge&&command('改接起点',{kind:'reconnect',end:'source'},icon('M6 12h15M6 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8'))}
          {!chart.lineEdge&&command('改接终点',{kind:'reconnect',end:'target'},icon('M3 12h15M18 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8'))}
          {!direction&&chart.reverse&&command('反向',{kind:'direction',choice:'reverse'},icon('M3 8h18l-4-4M21 16H3l4 4'))}
        </>}
        {edge&&(!chart||line)&&branch('line',subtitles.line,<LineIcon direction={direction?.value} kind={line??'bezier'}/>)}
        {blank&&(chart?.restore||nodeGraph?.hidden)&&command('显示隐藏对象',{kind:'restore'},icon('M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0'))}
        {blank&&chart&&<>
          {command('查找',{kind:'search'},icon('M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0'))}
          {command('回到原点',{kind:'home'},icon('M5 10V4m0 6h6M5 10a8 8 0 1 1 0 6'))}
        </>}
        {!blank&&(!chart||chart.editable)&&<>
          {divider}
          {((node&&(chart||nodeGraph))||chart?.group)&&command('仅在此图隐藏',{kind:'hide'},
            icon('M3 3l18 18M9 5.5Q16 3 22 12q-1 2-4 4M6 7q-2 1-4 5 6 9 14 6M9 9a4 4 0 0 0 6 6'))}
          {!chart?.group&&command(chart?.lineEdge==='segment'?'清除笔记':'删除'+noun,{kind:'delete'},<ActionIcon kind="delete"/>,'Delete')}
        </>}
        {chart?.impact&&<div className="mm-context-impact">{chart.impact}</div>}
      </div>
    </div>
    {submenu&&<div ref={child} id={childId} className="mm-context-menu mm-context-submenu" role="menu"
      aria-label={subtitles[submenu]} style={{left:childPosition.x,top:childPosition.y}}>
      {submenu==='ratio'&&<>
        <button role="menuitemradio" aria-checked={!size?.ratio} onClick={()=>execute({kind:'ratio'})}>
          {icon('M12 3v18M3 12h18M9 6l3-3 3 3M6 9l-3 3 3 3M9 18l3 3 3-3M18 9l3 3-3 3')}自由拖拽
        </button>
        {NODE_RATIOS.map(value=>{
          const [w,h]=value.split(':').map(Number), unit=18/Math.max(w,h);
          return <button key={value} role="menuitemradio" aria-checked={size?.ratio===value}
            onClick={()=>execute({kind:'ratio',value})}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x={12-w*unit/2} y={12-h*unit/2} width={w*unit} height={h*unit} rx="1.5"/></svg>
            <span>{value}</span>{size?.ratio===value&&<span className="mm-context-end" aria-hidden="true">✓</span>}
          </button>;
        })}
        {divider}
        {command('自动适应内容',{kind:'size-auto'},icon('M3 7V4h4M17 4h4v3M3 17v3h4M17 20h4v-3M7 10h10M7 14h7'),undefined,!size)}
      </>}
      {submenu==='shape'&&NODE_SHAPES.map(option=><button key={option.value} role={blank?'menuitem':'menuitemradio'} aria-checked={node?shape===option.value:undefined}
        onClick={()=>execute({kind:blank?'create':'shape',shape:option.value})}><ShapeIcon shape={option.value}/><span>{option.label}</span></button>)}
      {submenu==='line'&&LINE_KINDS.map(option=><button key={option.value} role="menuitemradio" aria-checked={line===option.value}
        onClick={()=>execute({kind:'line',line:option.value})}><LineIcon direction={direction?.value} kind={option.value}/><span>{option.label}</span></button>)}
      {submenu==='color'&&Object.entries(objectColors).map(([label,value])=>
        <button key={label} role="menuitemradio" aria-checked={(color??'').toLowerCase()===value} onClick={()=>execute({kind:'color',value})}>
          <i className="mm-color-sample" style={{backgroundColor:value||undefined}}/>{label}
        </button>)}
      {submenu==='link'&&<>
        {command(chart?.link==='task'?'连接后续任务':chart?.link==='child'?'连接直属下级':linkNames.directed.add,
          {kind:'connect',directed:true},<LinkSample direction="directed"/>)}
        {(nodeGraph||chart?.link==='both')&&command(linkNames.undirected.add,{kind:'connect',directed:false},<LinkSample direction="undirected"/>)}
        {chart?.column&&divider}
        {chart?.column&&command('连接本列全部数据点',{kind:'column'},icon('M12 5v14M9 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0'))}
      </>}
      {submenu==='policy'&&Object.entries(allocationPolicies).map(([value,label])=>
        <button key={value} role="menuitemradio" aria-checked={chart?.policy===value}
          onClick={()=>execute({kind:'policy',value:value as keyof typeof allocationPolicies})}>{label}</button>)}
    </div>}
  </div>;
}
