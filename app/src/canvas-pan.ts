export interface View { x: number; y: number; scale: number }
interface Drag { pointerId: number; button: number; x: number; y: number; previous: View; current: View }

/** A gesture changes the viewport in screen pixels, never graph coordinates. */
export class PanGesture {
  active: Drag | null = null;

  begin(pointerId: number, button: number, space: boolean, x: number, y: number, view: View): boolean {
    if (this.active || (button !== 1 && !(button === 0 && space))) return false;
    this.active = { pointerId, button, x, y, previous: { ...view }, current: { ...view } };
    return true;
  }

  move(pointerId: number, x: number, y: number): View | null {
    const drag = this.active;
    if (!drag || drag.pointerId !== pointerId) return null;
    drag.current = { ...drag.previous, x: drag.previous.x + x - drag.x, y: drag.previous.y + y - drag.y };
    return { ...drag.current };
  }

  finish(cancel = false) {
    const drag = this.active;
    this.active = null;
    if (!drag) return null;
    const changed = !cancel && (drag.previous.x !== drag.current.x || drag.previous.y !== drag.current.y);
    return { pointerId: drag.pointerId, previous: drag.previous, view: cancel ? drag.previous : drag.current, changed };
  }
}

interface PanHost {
  enabled(): boolean;
  readView(): View;
  renderView(view: View): void;
  recordPan(previous: View): void;
}

/** Capture precedes node editing; native pointer capture also covers leaving the canvas. */
export function bindCanvasPan(canvas: HTMLElement, host: PanHost) {
  const doc = canvas.ownerDocument, win = doc.defaultView!;
  const gesture = new PanGesture();
  let space = false, suppressClick = false;
  const consume = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  const setSpace = (held: boolean) => {
    space = held;
    canvas.toggleAttribute('data-pan-ready', held);
  };
  const finish = (cancel = false) => {
    const result = gesture.finish(cancel);
    if (!result) return false;
    canvas.removeAttribute('data-panning');
    if (canvas.hasPointerCapture(result.pointerId)) canvas.releasePointerCapture(result.pointerId);
    host.renderView(result.view);
    if (result.changed) host.recordPan(result.previous);
    return true;
  };
  const reset = () => { setSpace(false); finish(true); suppressClick = false; };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && gesture.active) { consume(event); finish(true); return; }
    if (event.code !== 'Space' || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || !host.enabled()) return;
    const target = event.target;
    // Spaces in editors and keyboard activation of controls retain their normal meaning.
    if (target instanceof win.HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, button, a[href], [role="textbox"], [role="button"]'))) return;
    consume(event); setSpace(true);
  };
  const keyUp = (event: KeyboardEvent) => {
    if (event.code !== 'Space') return;
    if (space) consume(event);
    setSpace(false);
    if (gesture.active?.button === 0) finish();
  };
  const blur = () => { setSpace(false); finish(); };
  const visibility = () => { if (doc.hidden) blur(); };
  const down = (event: PointerEvent) => {
    if (gesture.active) return;
    suppressClick = false;
    if (!host.enabled() || event.pointerType !== 'mouse') return;
    if (!gesture.begin(event.pointerId, event.button, space, event.clientX, event.clientY, host.readView())) return;
    consume(event); suppressClick = true;
    try { canvas.setPointerCapture(event.pointerId); }
    catch { finish(true); return; }
    canvas.setAttribute('data-panning', '');
  };
  const move = (event: PointerEvent) => {
    const drag = gesture.active;
    if (!drag || drag.pointerId !== event.pointerId) return;
    consume(event);
    if (!host.enabled()) { reset(); return; }
    // A lost mouse-up must never leave the viewport attached to an idle pointer.
    if (!(event.buttons & (drag.button === 0 ? 1 : 4))) { finish(); return; }
    const view = gesture.move(event.pointerId, event.clientX, event.clientY);
    if (view) host.renderView(view);
  };
  const up = (event: PointerEvent) => {
    const drag = gesture.active;
    if (!drag || drag.pointerId !== event.pointerId || event.button !== drag.button) return;
    consume(event);
    gesture.move(event.pointerId, event.clientX, event.clientY);
    finish();
  };
  const cancel = (event: PointerEvent) => {
    if (gesture.active?.pointerId === event.pointerId) finish(true);
  };
  const lostCapture = (event: PointerEvent) => {
    if (gesture.active?.pointerId === event.pointerId) finish();
  };
  const click = (event: MouseEvent) => {
    if (suppressClick && event.detail > 0) { consume(event); suppressClick = false; }
  };
  const dragStart = (event: DragEvent) => { if (space || gesture.active) consume(event); };
  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', move, true);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener('pointercancel', cancel, true);
  canvas.addEventListener('lostpointercapture', lostCapture, true);
  canvas.addEventListener('click', click, true);
  canvas.addEventListener('auxclick', click, true);
  canvas.addEventListener('dragstart', dragStart, true);
  win.addEventListener('keydown', keyDown);
  win.addEventListener('keyup', keyUp);
  win.addEventListener('blur', blur);
  doc.addEventListener('visibilitychange', visibility);
  return {
    reset,
    cancel: () => finish(true),
    finish: () => finish(),
    destroy() {
      // The editor is being discarded: do not create history or render into its replacement.
      gesture.finish(true); setSpace(false); canvas.removeAttribute('data-panning');
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', move, true);
      canvas.removeEventListener('pointerup', up, true);
      canvas.removeEventListener('pointercancel', cancel, true);
      canvas.removeEventListener('lostpointercapture', lostCapture, true);
      canvas.removeEventListener('click', click, true);
      canvas.removeEventListener('auxclick', click, true);
      canvas.removeEventListener('dragstart', dragStart, true);
      win.removeEventListener('keydown', keyDown);
      win.removeEventListener('keyup', keyUp);
      win.removeEventListener('blur', blur);
      doc.removeEventListener('visibilitychange', visibility);
    },
  };
}
