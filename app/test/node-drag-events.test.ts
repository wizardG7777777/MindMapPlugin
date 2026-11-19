import test from 'node:test';
import assert from 'node:assert/strict';
import { bindNodeDrag } from '../src/node-drag.ts';

class ElementStub extends EventTarget {
  dataset: { nodeId?: string } = {};
  attributes = new Set<string>();
  captures = new Set<number>();
  parentElement: ElementStub | null = null;
  isConnected = true;
  isContentEditable = false;
  control = false;
  tagName = 'DIV';
  offsetWidth = 360; clientWidth = 360; offsetHeight = 300; clientHeight = 300;
  closest(selector: string): ElementStub | null {
    if (!selector.includes('data-node-id')) {
      const tags = selector.split(',').map(part => part.trim().split(/[\[:]/)[0]);
      return this.control && tags.includes(this.tagName.toLowerCase()) ? this : null;
    }
    return this.dataset.nodeId ? this : this.parentElement?.closest(selector) ?? null;
  }
  contains(target: ElementStub): boolean { return target === this || !!target.parentElement && this.contains(target.parentElement); }
  getBoundingClientRect() { return { left: 100, top: 100, right: 460, bottom: 400, width: 360, height: 300 }; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  setAttribute(name: string) { this.attributes.add(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  setPointerCapture(id: number) { assert.equal(id, 1); this.captures.add(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); }
}

function fixture() {
  let now = 0, token = 0;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  const win = Object.assign(new EventTarget(), { Element: ElementStub, HTMLElement: ElementStub,
    performance: { now: () => now }, getSelection: () => ({ removeAllRanges() {} }),
    setTimeout(fn: () => void, ms: number) { tasks.set(++token, { at: now + ms, fn }); return token; },
    clearTimeout(id: number) { tasks.delete(id); },
  });
  const doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false, visibilityState: 'visible' });
  const canvas = Object.assign(new ElementStub(), { ownerDocument: doc });
  const node = new ElementStub(); node.dataset.nodeId = 'a'; node.parentElement = canvas;
  const input = new ElementStub(); input.tagName = 'INPUT'; input.control = true; input.parentElement = node;
  const textarea = new ElementStub(); textarea.tagName = 'TEXTAREA'; textarea.control = true; textarea.parentElement = node;
  const calls: unknown[] = [];
  const holdChanges: unknown[] = [];
  const binding = bindNodeDrag(canvas as unknown as HTMLElement, {
    enabled: () => true,
    hold: point => { holdChanges.push(point); },
    begin: (id, point) => { calls.push(['begin', id, point]); return true; },
    move: point => { calls.push(['move', point]); }, end: cancel => { calls.push(['end', cancel]); },
  });
  const advance = (ms: number) => {
    now += ms;
    for (const [id, task] of [...tasks]) if (task.at <= now) { tasks.delete(id); task.fn(); }
  };
  const send = (destination: EventTarget, type: string, fields: object = {}, target: EventTarget = node) => {
    const event = new Event(type, { cancelable: true });
    for (const [name, value] of Object.entries({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 120, clientY: 120, ...fields, target })) {
      Object.defineProperty(event, name, { value });
    }
    destination.dispatchEvent(event); return event;
  };
  return { win, doc, canvas, node, input, textarea, calls, holdChanges, binding, advance, send, tasks };
}

test('real binding keeps native text/image drag from cancelling an activated node move', t => {
  t.mock.method(console, 'info', () => {});
  const f = fixture();
  f.send(f.canvas, 'pointerdown'); f.advance(499);
  assert.equal(f.binding.dragging(), false);
  f.advance(1);
  assert.equal(f.binding.dragging(), true);
  assert.equal(f.canvas.hasPointerCapture(1), true);
  assert.equal(f.node.hasAttribute('data-node-dragging'), true);
  assert.equal(f.send(f.canvas, 'dragstart').defaultPrevented, true);
  assert.equal(f.binding.dragging(), true);
  f.send(f.win, 'pointermove', { clientX: 200, clientY: 160 });
  f.send(f.win, 'pointerup', { buttons: 0, clientX: 220, clientY: 180 });
  assert.deepEqual(f.calls, [['begin', 'a', { x: 120, y: 120 }], ['move', { x: 200, y: 160 }],
    ['move', { x: 220, y: 180 }], ['end', false]]);
  assert.equal(f.binding.dragging(), false);
  assert.equal(f.canvas.hasPointerCapture(1), false);
  assert.equal(f.send(f.canvas, 'click', { detail: 1 }).defaultPrevented, true);
  f.binding.destroy();
});

test('binding rejects other controls and canvas-pan gestures; abort paths clear timers and active capture', t => {
  t.mock.method(console, 'info', () => {});
  const f = fixture();
  f.send(f.canvas, 'pointerdown', {}, f.input); f.advance(1500);
  assert.deepEqual(f.calls, []);
  f.canvas.setAttribute('data-pan-ready'); f.send(f.canvas, 'pointerdown'); f.advance(1500);
  assert.deepEqual(f.calls, []); f.canvas.removeAttribute('data-pan-ready');
  assert.deepEqual(f.holdChanges, []);
  f.send(f.canvas, 'pointerdown'); f.send(f.canvas, 'dragstart'); f.advance(1500);
  assert.deepEqual(f.calls, []);
  f.send(f.canvas, 'pointerdown'); f.send(f.canvas, 'wheel'); f.advance(1500);
  assert.deepEqual(f.calls, []);
  f.send(f.canvas, 'pointerdown'); f.advance(500);
  f.send(f.win, 'pointermove', { clientX: 200 });
  f.send(f.win, 'blur');
  assert.deepEqual(f.calls.at(-1), ['end', true]);
  assert.equal(f.canvas.hasPointerCapture(1), false);
  assert.equal(f.binding.dragging(), false);
  f.send(f.canvas, 'pointerdown'); f.binding.destroy(); f.advance(1500);
  assert.equal(f.tasks.size, 0);
  assert.equal(f.calls.length, 3);
});

test('an editing node textarea supports the same 500ms hold, progress and move lifecycle', t => {
  t.mock.method(console, 'info', () => {});
  const f = fixture();
  const down = f.send(f.canvas, 'pointerdown', {}, f.textarea);
  assert.equal(down.defaultPrevented, false);
  assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }]);
  f.advance(499); assert.equal(f.binding.dragging(), false);
  f.advance(1); assert.equal(f.binding.dragging(), true);
  f.send(f.win, 'pointermove', { clientX: 220, clientY: 160 }, f.textarea);
  f.send(f.win, 'pointerup', { clientX: 220, clientY: 160, buttons: 0 }, f.textarea);
  assert.deepEqual(f.calls, [['begin', 'a', { x: 120, y: 120 }], ['move', { x: 220, y: 160 }],
    ['move', { x: 220, y: 160 }], ['end', false]]);
  assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }, null]);
  assert.equal(f.send(f.canvas, 'click', { detail: 1 }, f.textarea).defaultPrevented, true);
  f.binding.destroy();
});

test('short clicks, selection motion, typing and IME cancel the hold without consuming editing events', t => {
  t.mock.method(console, 'info', () => {});
  for (const action of ['click', 'selection', 'key', 'input', 'compositionstart']) {
    const f = fixture();
    assert.equal(f.send(f.canvas, 'pointerdown', {}, f.textarea).defaultPrevented, false);
    f.advance(100);
    let event: Event;
    if (action === 'click') event = f.send(f.win, 'pointerup', { buttons: 0 }, f.textarea);
    else if (action === 'selection') event = f.send(f.win, 'pointermove', { clientX: 160 }, f.textarea);
    else if (action === 'key') event = f.send(f.win, 'keydown', { key: 'a', code: 'KeyA' }, f.textarea);
    else event = f.send(f.canvas, action, {}, f.textarea);
    assert.equal(event.defaultPrevented, false, action);
    f.advance(1000);
    assert.equal(f.binding.dragging(), false, action);
    assert.deepEqual(f.calls, [], action);
    assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }, null], action);
    f.binding.destroy();
  }
});

test('a composition already in progress blocks a new hold until it ends', t => {
  t.mock.method(console, 'info', () => {});
  const f = fixture();
  f.send(f.canvas, 'compositionstart', {}, f.textarea);
  f.send(f.canvas, 'pointerdown', {}, f.textarea); f.advance(1000);
  assert.deepEqual(f.calls, []); assert.deepEqual(f.holdChanges, []);
  f.send(f.canvas, 'compositionend', {}, f.textarea);
  f.send(f.canvas, 'pointerdown', {}, f.textarea); f.advance(500);
  assert.equal(f.binding.dragging(), true);
  f.binding.destroy();
});

test('hold indicator exists only during the wait and disappears before node movement', t => {
  t.mock.method(console, 'info', () => {});
  const f = fixture();
  f.send(f.canvas, 'pointerdown');
  assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }]);
  f.advance(250); f.send(f.win, 'pointermove', { clientX: 122, clientY: 121 });
  f.advance(249);
  assert.equal(f.holdChanges.length, 1);
  assert.equal(f.binding.dragging(), false);
  f.advance(1);
  assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }, null]);
  assert.equal(f.binding.dragging(), true);
  f.send(f.win, 'pointermove', { clientX: 200 });
  f.send(f.win, 'pointerup', { clientX: 200, buttons: 0 });
  assert.equal(f.holdChanges.length, 2);
  f.binding.destroy();
});

test('all waiting cancellation paths remove the indicator and stale timers cannot revive it', t => {
  t.mock.method(console, 'info', () => {});
  for (const reason of ['release', 'motion', 'leave', 'wheel', 'scroll', 'space', 'escape', 'blur', 'hidden', 'pointercancel', 'deleted', 'reset', 'destroy']) {
    const f = fixture();
    f.send(f.canvas, 'pointerdown'); f.advance(100);
    if (reason === 'release') f.send(f.win, 'pointerup', { buttons: 0 });
    if (reason === 'motion') f.send(f.win, 'pointermove', { clientX: 150 });
    if (reason === 'leave') f.send(f.win, 'pointermove', { clientX: 900 });
    if (reason === 'wheel' || reason === 'scroll') f.send(f.canvas, reason);
    if (reason === 'space') f.send(f.win, 'keydown', { code: 'Space', key: ' ' });
    if (reason === 'escape') f.send(f.win, 'keydown', { code: 'Escape', key: 'Escape' });
    if (reason === 'blur') f.send(f.win, 'blur');
    if (reason === 'hidden') { f.doc.hidden = true; f.send(f.doc, 'visibilitychange'); }
    if (reason === 'pointercancel') f.send(f.win, 'pointercancel');
    if (reason === 'deleted') f.node.isConnected = false;
    if (reason === 'reset') f.binding.cancel();
    if (reason === 'destroy') f.binding.destroy();
    f.advance(1000);
    assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }, null], reason);
    assert.equal(f.binding.dragging(), false, reason);
    assert.equal(f.calls.length, 0, reason);
    f.binding.destroy();
  }
});

test('release before 500ms followed immediately by right click leaves no hold timer or stale drag capture', t => {
  t.mock.method(console, 'info', () => {});
  for (const heldMs of [0, 250, 499]) {
    const f = fixture();
    f.send(f.canvas, 'pointerdown', {}, f.textarea); f.advance(heldMs);
    f.send(f.win, 'pointerup', { buttons: 0 }, f.textarea);
    assert.equal(f.send(f.canvas, 'click', { detail: 1 }, f.textarea).defaultPrevented, false);
    f.send(f.canvas, 'pointerdown', { button: 2, buttons: 2 }, f.textarea);
    f.send(f.win, 'pointerup', { button: 2, buttons: 0 }, f.textarea);
    f.advance(1000);
    assert.equal(f.tasks.size, 0);
    assert.equal(f.binding.dragging(), false);
    assert.equal(f.canvas.hasPointerCapture(1), false);
    assert.equal(f.canvas.hasAttribute('data-node-dragging'), false);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.holdChanges, [{ x: 120, y: 120 }, null]);
    f.binding.destroy();
  }
});
