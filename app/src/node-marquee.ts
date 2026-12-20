import type { Bounds, Position } from './node-position.ts';

interface MarqueeHost {
  enabled(): boolean;
  begin(): void;
  preview(box: Bounds | null): void;
  commit(ids: Set<string>): void;
}

export function isSelectionToggle(e:Pick<MouseEvent,'shiftKey'|'ctrlKey'|'metaKey'>) {
  return e.shiftKey || e.ctrlKey || e.metaKey;
}

export function toggleSelection(ids:Iterable<string>,id:string) {
  const next=new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Cancel the provisional drag before a selection or document undo command
 * can consume the same keystroke. */
export function guardDrag(active:()=>boolean,cancel:()=>void) {
  const key = (event: KeyboardEvent) => {
    if (!active() || event.isComposing) return;
    const command=(event.ctrlKey||event.metaKey)&&event.key.toLowerCase();
    if(event.key==='Escape'||command==='z')cancel();
    else if(event.key!=='Delete'&&command!=='d')return;
    event.preventDefault(); event.stopPropagation();
  };
  const blur=()=>{if(active())cancel()};
  window.addEventListener('blur',blur);
  window.addEventListener('keydown', key, true);
  return ()=>{
    window.removeEventListener('blur',blur);
    window.removeEventListener('keydown',key,true);
  };
}

/** The canvas owns hit testing. Capture, threshold, cancellation and commit
 * are the same for a card surface and a measured statistical plot. */
export function bindMarquee(canvas: HTMLElement, host: MarqueeHost & {
  accepts(event:PointerEvent):boolean;
  hitTest(box:Bounds):Set<string>;
}) {
  let drag: { pointerId: number; start: Position } | null = null;
  const rect = (event: PointerEvent): Bounds | null => {
    const start = drag!.start;
    const width = Math.abs(event.clientX - start.x), height = Math.abs(event.clientY - start.y);
    if (Math.max(width, height) < 3) return null;
    return { x: Math.min(start.x, event.clientX), y: Math.min(start.y, event.clientY), width, height };
  };
  const cancel = () => {
    if (!drag) return false;
    const id = drag.pointerId;
    drag = null;
    canvas.removeAttribute('data-marquee');
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    host.preview(null);
    return true;
  };
  const down = (event: PointerEvent) => {
    if (drag || event.defaultPrevented || event.pointerType !== 'mouse' ||
        event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey ||
        canvas.matches('[data-pan-ready],[data-panning]') || !host.enabled() || !host.accepts(event)) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY } };
    canvas.setAttribute('data-marquee', '');
    host.begin();
  };
  const move = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    if (!(event.buttons & 1)) { cancel(); return; }
    host.preview(rect(event));
  };
  const up = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId || event.button !== 0) return;
    const box = rect(event);
    cancel();
    host.commit(box?host.hitTest(box):new Set());
  };
  const lost = (event: PointerEvent) => { if (event.pointerId === drag?.pointerId) cancel(); };
  const unguard=guardDrag(()=>!!drag,cancel);
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', lost);
  canvas.addEventListener('lostpointercapture', lost);
  return { cancel, destroy() {
    cancel();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', lost);
    canvas.removeEventListener('lostpointercapture', lost);
    unguard();
  } };
}

/** Hit-test the visible cards in viewport pixels, including floating readers and zoom. */
export function bindNodeMarquee(canvas: HTMLElement, host: MarqueeHost) {
  return bindMarquee(canvas,{
    ...host,
    accepts:event=>event.target===canvas,
    hitTest(box) {
      const ids=new Set<string>();
      for (const node of canvas.querySelectorAll<HTMLElement>('article[data-node-id]')) {
        const card = node.getBoundingClientRect();
        if (card.left < box.x + box.width && card.right > box.x && card.top < box.y + box.height && card.bottom > box.y)
          ids.add(node.dataset.nodeId!);
      }
      return ids;
    },
  });
}
