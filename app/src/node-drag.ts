export const NODE_DRAG_HOLD_MS = 500;
export const NODE_DRAG_SLOP_PX = 6;
export interface ScreenPoint { x: number; y: number }
export interface DragClock { set(callback: () => void, milliseconds: number): unknown; clear(token: unknown): void }
interface DragHost {
  hold?(point: ScreenPoint | null): void;
  begin(id: string, point: ScreenPoint): boolean;
  move(point: ScreenPoint): void;
  end(cancel: boolean): void;
}

/** Waiting and active dragging are distinct; stale timers cannot start a new gesture. */
export class NodeDragGesture {
  private pending: { id: string; pointerId: number; origin: ScreenPoint; point: ScreenPoint; token?: unknown } | null = null;
  private activePointer: number | null = null;
  private host: DragHost;
  private clock: DragClock;
  constructor(host: DragHost, clock: DragClock) { this.host = host; this.clock = clock; }
  get dragging() { return this.activePointer !== null; }
  get waiting() { return this.pending !== null; }
  get pointerId() { return this.activePointer ?? this.pending?.pointerId ?? null; }
  start(id: string, pointerId: number, point: ScreenPoint) {
    if (this.pointerId !== null) return false;
    const pending = { id, pointerId, origin: { ...point }, point: { ...point }, token: undefined as unknown };
    this.pending = pending;
    this.host.hold?.({ ...point });
    pending.token = this.clock.set(() => {
      if (this.pending !== pending) return;
      this.pending = null;
      this.host.hold?.(null);
      this.activePointer = pointerId;
      if (!this.host.begin(id, pending.point)) this.activePointer = null;
    }, NODE_DRAG_HOLD_MS);
    return true;
  }
  move(pointerId: number, point: ScreenPoint) {
    if (pointerId !== this.pointerId) return false;
    if (this.dragging) { this.host.move(point); return true; }
    const pending = this.pending!;
    if (Math.hypot(point.x - pending.origin.x, point.y - pending.origin.y) > NODE_DRAG_SLOP_PX) this.finish(true);
    else pending.point = { ...point };
    return false;
  }
  finish(cancel = false) {
    const hadGesture = this.pointerId !== null;
    if (this.pending) { this.clock.clear(this.pending.token); this.pending = null; this.host.hold?.(null); }
    if (this.dragging) { this.activePointer = null; this.host.end(cancel); }
    return hadGesture;
  }
}

interface NodeDragHost extends DragHost { enabled(): boolean }
export function bindNodeDrag(canvas: HTMLElement, host: NodeDragHost) {
  const doc = canvas.ownerDocument, win = doc.defaultView!;
  let node: HTMLElement | null = null, suppressClick = false, moved = false, startedAt = 0, composing = false;
  const trace = (event: string, details: object = {}) => console.info('[mindmap-node-drag]', JSON.stringify({ event, ...details }));
  const consume = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  const gesture = new NodeDragGesture({
    hold: point => host.hold?.(point),
    begin(id, point) {
      if (!host.enabled() || !node?.isConnected || canvas.hasAttribute('data-pan-ready') || canvas.hasAttribute('data-panning')) return false;
      const pointerId = gesture.pointerId!;
      try { canvas.setPointerCapture(pointerId); } catch { return false; }
      if (!host.begin(id, point)) { canvas.releasePointerCapture(pointerId); return false; }
      suppressClick = true;
      moved = false;
      node.setAttribute('data-node-dragging', ''); canvas.setAttribute('data-node-dragging', '');
      win.getSelection()?.removeAllRanges();
      trace('activated', { id, pointerId });
      return true;
    },
    move: point => host.move(point),
    end(cancel) { host.end(cancel); },
  }, { set: (fn, ms) => win.setTimeout(fn, ms), clear: token => win.clearTimeout(token as number) });
  const finish = (cancel = false, reason = 'finished') => {
    const pointerId = gesture.pointerId;
    const active = gesture.dragging;
    const hadGesture = gesture.finish(cancel);
    if (hadGesture) trace('ended', { cancel, reason, active, moved, heldMs: Math.round(win.performance.now() - startedAt) });
    node?.removeAttribute('data-node-dragging'); canvas.removeAttribute('data-node-dragging');
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    node = null;
    return hadGesture;
  };
  const down = (event: PointerEvent) => {
    if (event.defaultPrevented) { if (gesture.waiting) finish(true); return; }
    if (gesture.pointerId !== null) return;
    suppressClick = false;
    if (!host.enabled() || composing || event.button !== 0 || event.pointerType !== 'mouse' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (canvas.hasAttribute('data-pan-ready') || canvas.hasAttribute('data-panning')) return;
    const target = event.target;
    if (!(target instanceof win.Element) || (target instanceof win.HTMLElement && target.isContentEditable) || target.closest('input, select, button, a[href], [role="textbox"]:not(textarea)')) return;
    // Node textareas remain a hold surface while editing. Native caret placement and
    // selection are left alone unless the stationary hold actually reaches its threshold.
    const candidate = target.closest<HTMLElement>('[data-node-id]');
    if (!candidate || !canvas.contains(candidate)) return;
    // Native scrollbars belong to their scroll container, not to the drag surface.
    for (let element: HTMLElement | null = target instanceof win.HTMLElement ? target : target.parentElement; element && element !== candidate; element = element.parentElement) {
      const box = element.getBoundingClientRect();
      if (element.offsetWidth && element.offsetWidth - element.clientWidth > 4 && event.clientX >= box.left + element.clientWidth * box.width / element.offsetWidth) return;
      if (element.offsetHeight && element.offsetHeight - element.clientHeight > 4 && event.clientY >= box.top + element.clientHeight * box.height / element.offsetHeight) return;
    }
    node = candidate;
    startedAt = win.performance.now();
    trace('waiting', { id: candidate.dataset.nodeId, pointerId: event.pointerId, visibility: doc.visibilityState });
    gesture.start(candidate.dataset.nodeId!, event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== gesture.pointerId) return;
    if (!host.enabled() || !(event.buttons & 1)) { finish(true, 'inactive-or-button-released'); return; }
    if (gesture.waiting && node) {
      const box = node.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
        finish(true, 'left-node-before-hold'); return;
      }
    }
    if (gesture.dragging) {
      consume(event);
      if (!moved) { moved = true; trace('moving', { pointerId: event.pointerId, buttons: event.buttons }); }
    }
    const wasWaiting = gesture.waiting;
    gesture.move(event.pointerId, { x: event.clientX, y: event.clientY });
    if (wasWaiting && !gesture.waiting) {
      trace('waiting-motion-cancelled', { heldMs: Math.round(win.performance.now() - startedAt) });
      suppressClick = true; node = null;
    }
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== gesture.pointerId || event.button !== 0) return;
    if (gesture.dragging) { consume(event); gesture.move(event.pointerId, { x: event.clientX, y: event.clientY }); }
    finish();
  };
  const cancelPointer = (event: PointerEvent) => { if (event.pointerId === gesture.pointerId) finish(true, event.type); };
  const keyDown = (event: KeyboardEvent) => {
    if (event.isComposing) { if (gesture.waiting) finish(true, 'text-composition'); return; }
    if (event.key === 'Escape' && gesture.pointerId !== null) { consume(event); finish(true); }
    if (event.code === 'Space' && gesture.waiting) finish(true);
    if (gesture.waiting && event.target instanceof win.Element && event.target.closest('textarea')) finish(true, 'text-key');
  };
  const editing = () => { if (gesture.pointerId !== null) finish(true, 'text-input'); };
  const compositionStart = () => { composing = true; editing(); };
  const compositionEnd = () => { composing = false; };
  const blur = () => { composing = false; finish(true, 'window-blur'); };
  const visibility = () => { if (doc.hidden) finish(true); };
  const scroll = () => { if (gesture.waiting) finish(true); };
  const click = (event: MouseEvent) => { if (suppressClick && event.detail > 0) { consume(event); suppressClick = false; } };
  const nativeDrag = (event: DragEvent) => {
    if (gesture.pointerId === null) return;
    // Suppress the browser's text/image drag without cancelling an already activated node move.
    consume(event);
    if (gesture.waiting) finish(true, 'native-drag-before-hold');
    else trace('native-drag-suppressed');
    suppressClick = true;
  };
  canvas.addEventListener('pointerdown', down, true);
  win.addEventListener('pointermove', move, true);
  win.addEventListener('pointerup', up, true);
  win.addEventListener('pointercancel', cancelPointer, true);
  canvas.addEventListener('lostpointercapture', cancelPointer, true);
  canvas.addEventListener('click', click, true);
  canvas.addEventListener('dragstart', nativeDrag, true);
  canvas.addEventListener('wheel', scroll, { passive: true, capture: true });
  canvas.addEventListener('scroll', scroll, true);
  canvas.addEventListener('input', editing, true);
  canvas.addEventListener('compositionstart', compositionStart, true);
  canvas.addEventListener('compositionend', compositionEnd, true);
  win.addEventListener('keydown', keyDown);
  win.addEventListener('blur', blur);
  doc.addEventListener('visibilitychange', visibility);
  return {
    dragging: () => gesture.dragging,
    cancel: () => finish(true),
    finish: () => finish(),
    destroy() {
      finish(true);
      canvas.removeEventListener('pointerdown', down, true);
      win.removeEventListener('pointermove', move, true);
      win.removeEventListener('pointerup', up, true);
      win.removeEventListener('pointercancel', cancelPointer, true);
      canvas.removeEventListener('lostpointercapture', cancelPointer, true);
      canvas.removeEventListener('click', click, true);
      canvas.removeEventListener('dragstart', nativeDrag, true);
      canvas.removeEventListener('wheel', scroll, true);
      canvas.removeEventListener('scroll', scroll, true);
      canvas.removeEventListener('input', editing, true);
      canvas.removeEventListener('compositionstart', compositionStart, true);
      canvas.removeEventListener('compositionend', compositionEnd, true);
      win.removeEventListener('keydown', keyDown);
      win.removeEventListener('blur', blur);
      doc.removeEventListener('visibilitychange', visibility);
    },
  };
}
