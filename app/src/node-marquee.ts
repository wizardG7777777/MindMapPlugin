import type { Bounds, Position } from './node-position.ts';

interface MarqueeHost {
  enabled(): boolean;
  begin(): void;
  preview(box: Bounds | null): void;
  commit(ids: Set<string>): void;
}

/** Hit-test the visible cards in viewport pixels, including floating readers and zoom. */
export function bindNodeMarquee(canvas: HTMLElement, host: MarqueeHost) {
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
    if (drag || event.target !== canvas || event.defaultPrevented || event.pointerType !== 'mouse' ||
        event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey ||
        canvas.matches('[data-pan-ready],[data-panning]') || !host.enabled()) return;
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
    const box = rect(event), ids = new Set<string>();
    if (box) for (const node of canvas.querySelectorAll<HTMLElement>('article[data-node-id]')) {
      const card = node.getBoundingClientRect();
      if (card.left < box.x + box.width && card.right > box.x && card.top < box.y + box.height && card.bottom > box.y)
        ids.add(node.dataset.nodeId!);
    }
    cancel();
    host.commit(ids);
  };
  const lost = (event: PointerEvent) => { if (event.pointerId === drag?.pointerId) cancel(); };
  const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && cancel()) event.preventDefault(); };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', lost);
  canvas.addEventListener('lostpointercapture', lost);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', escape);
  return { cancel, destroy() {
    cancel();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', lost);
    canvas.removeEventListener('lostpointercapture', lost);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', escape);
  } };
}
