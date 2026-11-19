import test from 'node:test';
import assert from 'node:assert/strict';
import { contextTarget } from '../src/context-target.ts';

// A minimal parent-chain fixture for Element.closest; actual hit testing is also checked in the browser.
class ElementFixture {
  readonly tag: string;
  readonly attrs: Record<string,string>;
  readonly parent: ElementFixture | null;
  constructor(tag: string, attrs: Record<string,string> = {}, parent: ElementFixture | null = null) {
    this.tag = tag; this.attrs = attrs; this.parent = parent;
  }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
  matches(selector: string): boolean {
    if (selector === '.canvas') return (this.attrs.class ?? '').split(' ').includes('canvas');
    if (selector === '[contenteditable]:not([contenteditable="false"])') return 'contenteditable' in this.attrs && this.attrs.contenteditable !== 'false';
    const attribute = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(selector);
    if (attribute) return attribute[1] in this.attrs && (attribute[2] === undefined || this.attrs[attribute[1]] === attribute[2]);
    return this.tag === selector;
  }
  closest(selectors: string): ElementFixture | null {
    for (let el: ElementFixture | null = this; el; el = el.parent) {
      if (selectors.split(',').some(selector => el!.matches(selector.trim()))) return el;
    }
    return null;
  }
  element() { return this as unknown as Element; }
}

test('a node preview replaced by title/body/notes editors keeps the same right-click owner', () => {
  const canvas = new ElementFixture('section',{class:'canvas'});
  const node = new ElementFixture('article',{'data-node-id':'a'},canvas);
  const preview = new ElementFixture('p',{},node);
  assert.deepEqual(contextTarget(preview.element()),{kind:'node',id:'a'});
  for (const field of ['title','card','notes']) {
    const input = new ElementFixture('textarea',{'aria-label':`a ${field}`},node);
    assert.deepEqual(contextTarget(input.element()),{kind:'node',id:'a'},field);
  }
  const rich = new ElementFixture('div',{contenteditable:'true',role:'textbox'},node);
  assert.deepEqual(contextTarget(new ElementFixture('span',{},rich).element()),{kind:'node',id:'a'});
});

test('an edge-owned editor routes to that edge without using a focused node', () => {
  const canvas = new ElementFixture('section',{class:'canvas'});
  const edge = new ElementFixture('div',{'data-edge-id':'ab'},canvas);
  assert.deepEqual(contextTarget(new ElementFixture('textarea',{},edge).element()),{kind:'edge',id:'ab'});
});

test('blank canvas is distinct from unrelated text controls and shell content', () => {
  const shell = new ElementFixture('main');
  const canvas = new ElementFixture('section',{class:'canvas'},shell);
  assert.deepEqual(contextTarget(new ElementFixture('div',{},canvas).element()),{kind:'canvas'});
  for (const tag of ['input','textarea','select']) assert.equal(contextTarget(new ElementFixture(tag,{},canvas).element()),null);
  const search = new ElementFixture('div',{role:'textbox'},canvas);
  assert.equal(contextTarget(new ElementFixture('span',{},search).element()),null);
  assert.equal(contextTarget(new ElementFixture('article',{'data-node-id':'outside'},shell).element()),null);
  assert.equal(contextTarget(null),null);
});
