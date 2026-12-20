import test from 'node:test';
import assert from 'node:assert/strict';
import { chartObject, chartTarget, contextTarget } from '../src/context-target.ts';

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

test('chart commands use the same identity on the shape, its label and an explicit edge including a loop',()=>{
  const hit=(attrs:Record<string,string>)=>chartTarget(new ElementFixture('path',{},new ElementFixture('g',attrs)).element());
  const node=chartObject(['a']),edge=chartObject(['a','b'],'ab');
  assert.deepEqual(node,{kind:'node',id:'a'});
  assert.deepEqual(edge,{kind:'edge',id:'ab'});
  assert.deepEqual(chartObject(['a'],'ab'),edge);
  assert.deepEqual(hit({'data-source':'["a"]','data-mark':'pie'}),node);
  assert.deepEqual(hit({'data-point':'a'}),node);
  for(const attr of ['data-link-label','data-link-id','data-plan-link']){
    assert.deepEqual(hit({[attr]:'ab','data-source':'["a"]'}),edge);
  }
  for(const kind of ['boundary','bin-width','link'])assert.equal(hit({'data-mark':kind,'data-source':'["a"]'}),null);
  assert.equal(hit({'data-source':'["a","b"]'}),null);
  assert.equal(hit({'data-source':'[]'}),null);
  assert.equal(hit({'data-group':'true','data-source':'["a"]'}),null);
});
