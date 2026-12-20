import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EdgeLabelLayout } from '../src/edge-label.ts';
import { edgeColor, petEdgeColor } from '../src/edge-crossings.ts';

// Compile the real TSX component for this Node render test; no browser or test page is launched.
const code = buildSync({ entryPoints: [fileURLToPath(new URL('../src/edge-view.tsx', import.meta.url))],
  bundle: true, packages: 'external', platform: 'node', format: 'cjs', write: false }).outputFiles[0].text;
const compiled = { exports: {} as { EdgeView: React.ComponentType<Record<string, unknown>> } };
new Function('require', 'module', 'exports', code)(createRequire(import.meta.url), compiled, compiled.exports);

test('nonempty edge text is readable without selection or editing, and only edit mode mounts an input', () => {
  const props = { id: 'ab', kind: 'bezier', path: 'M0,0 C30,0 70,80 100,80', title: '连线 A → B',
    scale: .5, color: 0, selected: false, editing: false, value: '**原样** <b>文字</b>\n$x$', layout: new EdgeLabelLayout(), obstacles: [],
    onSelect() {}, onEdit() {}, onChange() {}, onComposition() {}, onReveal() {} };
  const render = (extra = {}) => renderToStaticMarkup(React.createElement('svg', null, React.createElement(compiled.exports.EdgeView, { ...props, ...extra })));
  assert.ok(render().includes(`stroke="${edgeColor(0)}"`));
  assert.ok(render({edgeInk:petEdgeColor}).includes(`stroke="${petEdgeColor(0)}"`));
  for (const selected of [false, true]) {
    const output = render({ selected });
    assert.doesNotMatch(output, /textarea/);
    assert.match(output, /class="edge-label-text"/);
    assert.match(output, /\*\*原样\*\* &lt;b&gt;文字&lt;\/b&gt;/);
    assert.match(output, /\$x\$/);
    assert.doesNotMatch(output, /<b>|<strong>/);
    assert.match(output, /data-edge-id="ab"/);
  }
  const editing = render({ selected: true, editing: true });
  assert.match(editing, /<foreignObject[^>]*class="edge-label-host"/);
  assert.match(editing, /<textarea[^>]*aria-label="连线说明"/);
  assert.match(editing, /\*\*原样\*\* &lt;b&gt;文字&lt;\/b&gt;/);
  assert.doesNotMatch(editing, /<b>|<strong>/);
  assert.match(render({ editing: true, value: '' }), /placeholder="输入连线说明（可换行）"/);
  for (const value of ['', ' \n ']) assert.doesNotMatch(render({ value }), /foreignObject|textarea/);
  assert.doesNotMatch(render({ value: '重新查看', editing: false }), /textarea/);
  assert.match(render({ value: '重新查看', editing: false }), /重新查看/);
});
