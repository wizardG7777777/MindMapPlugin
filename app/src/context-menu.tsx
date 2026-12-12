import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Edge, Shape } from './model.ts';
import type { ContextTarget } from './context-target.ts';
import { NODE_SHAPES } from './node-tools.ts';
import { LINE_KINDS, type DirectionChoice } from './edge-tools.ts';
import { ShapeIcon, LineIcon, DirectionPicker, type DirectionOptions } from './toolbar.tsx';

export type ContextAction = { kind: 'delete' | 'copy' | 'expand' | 'extend' } | { kind: 'shape' | 'create'; shape: Shape } | { kind: 'direction'; choice: DirectionChoice } | { kind: 'line'; line: Edge['kind'] };
export { contextTarget, type ContextTarget } from './context-target.ts';
function ActionIcon({ kind }: { kind: 'copy' | 'delete' | 'expand' }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={kind === 'copy'
    ? 'M8 8h12v12H8ZM4 16V4h12' : kind === 'delete' ? 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7'
    : 'M4 20 20 4M12 4h8v8M4 12v8h8'} /></svg>;
}
interface Props {
  direction?: DirectionOptions; target: ContextTarget; x: number; y: number; shape?: Shape; line?: Edge['kind']; expanded: boolean; canCopy: boolean;
  onAction(action: ContextAction): void; onClose(): void;
}

/** A view-only shell: menu focus never selects an object in the graph. */
export function ContextMenu({ direction, target, x, y, shape, line, expanded, canCopy, onAction, onClose }: Props) {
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
  const [submenu, setSubmenu] = useState(false);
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
      if ((saved.element instanceof HTMLTextAreaElement || saved.element instanceof HTMLInputElement) && saved.start !== undefined) {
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
    restore.current = action.kind !== 'create' && action.kind !== 'extend';
    onAction(action); dismiss(restore.current);
  };
  const openChild = (keyboard: boolean) => {
    keyboardChild.current = keyboard; setSubmenu(true);
    if (keyboard && submenu) focusFirst(child.current);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
    const inChild = child.current?.contains(event.target as Node);
    if (event.key === 'ArrowLeft' && inChild) { event.preventDefault(); event.stopPropagation(); setSubmenu(false); trigger.current?.focus(); return; }
    if (event.key === 'ArrowRight' && event.target === trigger.current) { event.preventDefault(); event.stopPropagation(); openChild(true); return; }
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
  return <div ref={root} className="mm-context-root" onKeyDown={onKeyDown} onClick={event => event.stopPropagation()}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} onWheel={event => event.stopPropagation()}>
    <div ref={main} className="mm-context-menu" style={{ left: position.x, top: position.y }}>
      <div className="mm-context-heading">MindMap <span>· {target.kind === 'node' ? '节点' : target.kind === 'edge' ? '连线' : '画布'}</span></div>
      <div role="menu" id={menuId} tabIndex={-1} aria-label={target.kind === 'node' ? '节点右键菜单' : target.kind === 'edge' ? '连线右键菜单' : '画布右键菜单'}>
        {target.kind === 'canvas' ? <button ref={trigger} role="menuitem" aria-haspopup="menu" aria-expanded={submenu} aria-controls={submenu ? childId : undefined}
          onPointerEnter={() => openChild(false)} onClick={event => openChild(event.detail === 0)}>
          <ShapeIcon shape="round-rect" /><span>新建节点</span><span className="mm-context-end" aria-hidden="true">›</span>
        </button> : <>
        {target.kind === 'edge' && direction && <DirectionPicker options={direction} onChoose={choice => execute({ kind: 'direction', choice })} />}
        {target.kind === 'node' && <>
          <button role="menuitem" onPointerEnter={() => setSubmenu(false)} onClick={() => execute({ kind: 'extend' })}>
            <ShapeIcon shape="round-rect" /><span>新建</span>
          </button>
          <button role="menuitem" disabled={!canCopy} onPointerEnter={() => setSubmenu(false)} onClick={() => execute({ kind: 'copy' })}><ActionIcon kind="copy" /><span>复制节点</span></button>
          <button role="menuitem" onPointerEnter={() => setSubmenu(false)} onClick={() => execute({ kind: 'expand' })}><ActionIcon kind="expand" /><span>{expanded ? '收起节点' : '展开节点'}</span></button>
        </>}
        <button ref={trigger} role="menuitem" aria-haspopup="menu" aria-expanded={submenu} aria-controls={submenu ? childId : undefined}
          onPointerEnter={() => openChild(false)} onClick={event => openChild(event.detail === 0)}>
          {target.kind === 'node' ? <ShapeIcon shape={shape ?? 'round-rect'} /> : <LineIcon direction={direction?.value} kind={line ?? 'bezier'} />}
          <span>{target.kind === 'node' ? '修改节点形状' : '修改连线线型'}</span><span className="mm-context-end" aria-hidden="true">›</span>
        </button>
        <div role="separator" className="mm-context-divider" />
        <button role="menuitem" className="mm-context-delete" onPointerEnter={() => setSubmenu(false)} onClick={() => execute({ kind: 'delete' })}>
          <ActionIcon kind="delete" /><span>{target.kind === 'node' ? '删除节点' : '删除连线'}</span>
        </button>
        </>}
      </div>
    </div>
    {submenu && <div ref={child} id={childId} className="mm-context-menu mm-context-submenu" role="menu"
      aria-label={target.kind === 'canvas' ? '新建节点形状' : target.kind === 'node' ? '修改节点形状' : '修改连线线型'} style={{ left: childPosition.x, top: childPosition.y }}>
      {target.kind !== 'edge' ? NODE_SHAPES.map(option => <button key={option.value} role={target.kind === 'canvas' ? 'menuitem' : 'menuitemradio'} aria-checked={target.kind === 'node' ? shape === option.value : undefined}
        onClick={() => execute({ kind: target.kind === 'canvas' ? 'create' : 'shape', shape: option.value })}><ShapeIcon shape={option.value} /><span>{option.label}</span>{shape === option.value && <span className="mm-context-end" aria-hidden="true">✓</span>}</button>)
        : LINE_KINDS.map(option => <button key={option.value} role="menuitemradio" aria-checked={line === option.value}
          onClick={() => execute({ kind: 'line', line: option.value })}><LineIcon direction={direction?.value} kind={option.value} /><span>{option.label}</span>{line === option.value && <span className="mm-context-end" aria-hidden="true">✓</span>}</button>)}
    </div>}
  </div>;
}
