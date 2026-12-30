import React, { useLayoutEffect, useRef, useState } from 'react';
import { guardDrag } from './node-marquee.ts';
import { RESIZE_HANDLES, resizeNode, type NodeFrame, type NodeSize, type ResizeHandle } from './node-size.ts';
import type { GraphNode } from './model.ts';
import type { Size } from './node-position.ts';

type HandleEvent = React.PointerEvent<HTMLButtonElement>;
interface Gesture {
  node: GraphNode; start: NodeSize; handle: ResizeHandle; scale: number;
  button: HTMLButtonElement; pointer: number; clientX: number; clientY: number;
  next?: NodeFrame;
}
type ResizeHost = {
  enabled(): boolean;
  measure(id: string): Size | undefined;
  commit(node: GraphNode, frame: NodeFrame): void;
};

/** Only the preview moves during a gesture. Saving, history and collision
 * handling see a single final rectangle, even when the pointer crosses a peer. */
export function useNodeResize(host: ResizeHost) {
  const active = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<(NodeFrame & { id: string }) | null>(null);
  function finish(cancel = false) {
    const drag = active.current;
    if (!drag) return;
    active.current = null;
    if (drag.button.hasPointerCapture(drag.pointer)) drag.button.releasePointerCapture(drag.pointer);
    setPreview(null);
    if (!cancel && drag.next) host.commit(drag.node, drag.next);
  }
  const cancel = () => finish(true);
  useLayoutEffect(() => {
    const unbind = guardDrag(() => !!active.current, cancel);
    const hide = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', hide);
    return () => { unbind(); document.removeEventListener('visibilitychange', hide); cancel(); };
  }, []);
  const update = (drag: Gesture, event: HandleEvent) => {
    const x = event.clientX - drag.clientX, y = event.clientY - drag.clientY;
    const frame = resizeNode(drag.node, drag.start, drag.handle, { x: x / drag.scale, y: y / drag.scale });
    const moved = Math.hypot(x, y) >= 2 && (Math.abs(frame.size.width - drag.start.width) > .001 ||
      Math.abs(frame.size.height - drag.start.height) > .001);
    drag.next = moved ? frame : undefined;
    setPreview(moved ? { id: drag.node.id, ...frame } : null);
  };
  const lost = (event: HandleEvent) => { if (active.current?.pointer === event.pointerId) cancel(); };
  const controls = (node: GraphNode, scale: number) => {
    const current = preview?.id === node.id ? preview.size : undefined;
    const unit = 1 / Math.max(.45, scale);
    return <div className="node-resize" style={{ '--grip-scale': unit } as React.CSSProperties}>
      {(Object.keys(RESIZE_HANDLES) as ResizeHandle[]).map(handle =>
        <button key={handle} data-resize-handle={handle} type="button" tabIndex={-1}
          title={`拖动${RESIZE_HANDLES[handle]}调整大小${node.size?.ratio ? ' · ' + node.size.ratio : ''}`}
          onPointerDown={event => {
            if (active.current || event.button !== 0 || !event.isPrimary || event.ctrlKey || event.metaKey ||
                !host.enabled() || node.size?.locked) return;
            const start = node.size ?? host.measure(node.id);
            if (!start) return;
            event.preventDefault(); event.stopPropagation();
            const button = event.currentTarget;
            button.setPointerCapture(event.pointerId);
            active.current = { button, node, start, handle, scale, pointer: event.pointerId,
              clientX: event.clientX, clientY: event.clientY };
          }}
          onPointerMove={event => {
            const drag = active.current;
            if (!drag || drag.pointer !== event.pointerId) return;
            if (!(event.buttons & 1)) { cancel(); return; }
            update(drag, event);
          }}
          onPointerUp={event => {
            const drag = active.current;
            if (!drag || drag.pointer !== event.pointerId || event.button !== 0) return;
            update(drag, event); finish();
          }}
          onPointerCancel={lost} onLostPointerCapture={lost} onClick={event => event.stopPropagation()} />)}
      {current && <span className="node-size-label">{Math.round(current.width)} × {Math.round(current.height)}
        {current.ratio && ' · ' + current.ratio}</span>}
    </div>;
  };
  return { controls, preview, active: () => !!active.current, cancel, finish };
}
