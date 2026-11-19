import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCanvasPan, PanGesture, type View } from '../src/canvas-pan.ts';

test('only Space + left or middle starts a pan; another pointer cannot replace it', () => {
  const pan = new PanGesture(), view = { x: 20, y: -10, scale: 0.5 };
  assert.equal(pan.begin(1, 0, false, 100, 200, view), false);
  assert.equal(pan.begin(1, 2, true, 100, 200, view), false);
  assert.equal(pan.begin(1, 0, true, 100, 200, view), true);
  assert.equal(pan.begin(2, 1, false, 0, 0, view), false);
  assert.equal(pan.move(2, 500, 500), null);
  assert.deepEqual(pan.finish()?.view, view);
  assert.equal(pan.begin(2, 1, false, 0, 0, view), true);
});

test('screen movement remains one-to-one at different zooms, including negative coordinates', () => {
  for (const scale of [0.25, 1, 2]) {
    const pan = new PanGesture(), view = { x: 40, y: -20, scale };
    pan.begin(3, 0, true, 300, 200, view);
    assert.deepEqual(pan.move(3, 180, 280), { x: -80, y: 60, scale });
    assert.deepEqual(pan.move(3, 200, 250), { x: -60, y: 30, scale });
    assert.deepEqual(view, { x: 40, y: -20, scale });
    const result = pan.finish()!;
    assert.equal(result.changed, true);
    assert.deepEqual(result.previous, view);
    assert.equal(pan.finish(), null);
    assert.equal(pan.move(3, 999, 999), null);
  }
});

test('clicks and drags returning to the starting view produce no undo operation', () => {
  const pan = new PanGesture(), view = { x: 30, y: 40, scale: 1 };
  pan.begin(1, 0, true, 5, 6, view);
  assert.equal(pan.finish()?.changed, false);
  pan.begin(1, 1, false, 5, 6, view);
  pan.move(1, 50, 60); pan.move(1, 5, 6);
  assert.equal(pan.finish()?.changed, false);
});

test('cancellation restores the starting viewport and ignores late pointer events', () => {
  const pan = new PanGesture(), view = { x: 30, y: 40, scale: 0.75 };
  pan.begin(1, 1, false, 5, 6, view); pan.move(1, 50, 60);
  const result = pan.finish(true)!;
  assert.deepEqual(result.view, view);
  assert.equal(result.changed, false);
  assert.equal(pan.move(1, 100, 100), null);
  pan.begin(2, 1, false, 50, 60, view);
  assert.equal(pan.move(1, 999, 999), null);
  assert.deepEqual(pan.move(2, 55, 70), { x: 35, y: 50, scale: 0.75 });
});

// Event wiring tests run without a browser or permissions. Real mouse behavior is checked separately.
class TestElement extends EventTarget {
  attributes = new Set<string>();
  captures = new Set<number>();
  isContentEditable = false;
  control = false;
  closest() { return this.control ? this : null; }
  toggleAttribute(name: string, value: boolean) { if (value) this.attributes.add(name); else this.attributes.delete(name); }
  setAttribute(name: string) { this.attributes.add(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  setPointerCapture(id: number) { this.captures.add(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); }
}
function setupBinding() {
  const win = Object.assign(new EventTarget(), { HTMLElement: TestElement });
  const doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false });
  const canvas = Object.assign(new TestElement(), { ownerDocument: doc });
  let view: View = { x: 20, y: 40, scale: 0.5 };
  const history: View[] = [];
  const binding = bindCanvasPan(canvas as unknown as HTMLElement, {
    enabled: () => true, readView: () => view,
    renderView: next => { view = next; }, recordPan: previous => { history.push(previous); },
  });
  const send = (destination: EventTarget, type: string, fields: Record<string, unknown> = {}, target: EventTarget = destination) => {
    const event = new Event(type, { cancelable: true });
    for (const [name, value] of Object.entries({ ...fields, target })) Object.defineProperty(event, name, { value });
    destination.dispatchEvent(event);
    return event;
  };
  const key = (type: string, target?: EventTarget) => send(win, type, { code: 'Space', key: ' ' }, target);
  const pointer = (type: string, fields: Record<string, unknown> = {}) => send(canvas, type,
    { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 100, clientY: 200, ...fields });
  return { win, doc, canvas, binding, send, key, pointer, history, view: () => view };
}

test('binding captures Space-drag, records one undo, and suppresses its following node click', () => {
  const f = setupBinding();
  assert.equal(f.key('keydown').defaultPrevented, true);
  assert.equal(f.pointer('pointerdown').defaultPrevented, true);
  assert.equal(f.canvas.hasPointerCapture(1), true);
  f.pointer('pointermove', { clientX: 160, clientY: 230 });
  f.pointer('pointerup', { buttons: 0, clientX: 170, clientY: 240 });
  assert.deepEqual(f.view(), { x: 90, y: 80, scale: 0.5 });
  assert.deepEqual(f.history, [{ x: 20, y: 40, scale: 0.5 }]);
  assert.equal(f.canvas.hasPointerCapture(1), false);
  f.pointer('lostpointercapture');
  assert.equal(f.history.length, 1);
  assert.equal(f.send(f.canvas, 'click', { detail: 1 }).defaultPrevented, true);
  f.key('keyup');
  assert.equal(f.canvas.attributes.has('data-pan-ready'), false);
  assert.equal(f.pointer('pointerdown').defaultPrevented, false);
  assert.equal(f.send(f.canvas, 'click', { detail: 1 }).defaultPrevented, false);
  f.binding.destroy();
});

test('typing spaces and keyboard control activation are not captured; middle drag needs no Space', () => {
  const f = setupBinding(), input = new TestElement(); input.control = true;
  assert.equal(f.key('keydown', input).defaultPrevented, false);
  assert.equal(f.pointer('pointerdown').defaultPrevented, false);
  assert.equal(f.canvas.attributes.has('data-pan-ready'), false);
  input.control = false; input.isContentEditable = true;
  assert.equal(f.key('keydown', input).defaultPrevented, false);
  assert.equal(f.pointer('pointerdown', { button: 1, buttons: 4 }).defaultPrevented, true);
  f.pointer('pointermove', { button: -1, buttons: 4, clientX: 120, clientY: 210 });
  f.key('keyup'); // Space release must not stop a middle-button gesture.
  assert.equal(f.canvas.attributes.has('data-panning'), true);
  f.pointer('pointerup', { button: 1, buttons: 0, clientX: 130, clientY: 220 });
  assert.deepEqual(f.view(), { x: 50, y: 60, scale: 0.5 });
  assert.equal(f.send(f.canvas, 'auxclick', { detail: 1 }).defaultPrevented, true);
  assert.equal(f.send(f.canvas, 'click', { detail: 0 }).defaultPrevented, false);
  f.binding.destroy();
});

test('Space release, window blur, hidden document and missing mouse-up cannot leave a stuck drag', () => {
  for (const stop of ['space', 'blur', 'hidden', 'buttons', 'capture']) {
    const f = setupBinding();
    f.key('keydown'); f.pointer('pointerdown'); f.pointer('pointermove', { clientX: 140 });
    if (stop === 'space') f.key('keyup');
    if (stop === 'blur') f.send(f.win, 'blur');
    if (stop === 'hidden') { f.doc.hidden = true; f.send(f.doc, 'visibilitychange'); }
    if (stop === 'buttons') f.pointer('pointermove', { buttons: 0, clientX: 999 });
    if (stop === 'capture') f.pointer('lostpointercapture');
    assert.equal(f.canvas.attributes.has('data-panning'), false, stop);
    assert.deepEqual(f.view(), { x: 60, y: 40, scale: 0.5 }, stop);
    assert.equal(f.history.length, 1, stop);
    f.pointer('pointermove', { clientX: 500 });
    assert.equal(f.view().x, 60, stop);
    f.binding.destroy();
  }
});

test('Escape, pointer cancellation and document reset discard the in-flight pan without history', () => {
  for (const stop of ['escape', 'cancel', 'reset']) {
    const f = setupBinding();
    f.key('keydown'); f.pointer('pointerdown'); f.pointer('pointermove', { clientX: 160 });
    if (stop === 'escape') f.send(f.win, 'keydown', { key: 'Escape', code: 'Escape' });
    if (stop === 'cancel') f.pointer('pointercancel');
    if (stop === 'reset') f.binding.reset();
    assert.deepEqual(f.view(), { x: 20, y: 40, scale: 0.5 }, stop);
    assert.equal(f.history.length, 0, stop);
    assert.equal(f.canvas.hasPointerCapture(1), false, stop);
    f.pointer('pointerup', { buttons: 0, clientX: 160 });
    assert.equal(f.history.length, 0, stop);
    f.binding.destroy();
  }
});
