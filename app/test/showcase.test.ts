import test from 'node:test';
import assert from 'node:assert/strict';
import { logarithmic } from '../src/statistics-geometry.ts';
import { parseDocument, serializeDocument, validateDocument } from '../src/document-codec.ts';
import { viewKinds } from '../src/document.ts';
import { showcaseDocument, descriptions } from '../scripts/showcase-data.ts';
import { applyRows, DocumentHistory } from '../src/document-engine.ts';

test('the showcase uses an editable native document and all real view kinds', () => {
  const original = showcaseDocument(),
    doc = parseDocument(serializeDocument(original));
  assert.deepEqual(doc, original);
  assert.deepEqual(new Set(doc.views.map((v) => v.kind)), new Set(viewKinds));
  assert.deepEqual(
    Object.keys(descriptions),
    doc.views.map((v) => v.id)
  );
  assert.ok(doc.views.every((v) => v.editable && v.editPolicy !== 'readonly'));
  const book = new DocumentHistory(doc);
  const source = doc.views.find((v) => v.kind === 'sankey')!;
  const related = doc.views.find((v) => v.kind === 'network')!;
  assert.equal(source.dataset, related.dataset);
  const rows = () => book.current.datasets.find((d) => d.id === related.dataset)!.rows;
  book.apply((d) => applyRows(d, source.dataset, [{ id: rows()[0].id, values: { count: 42 } }]));
  assert.equal(rows()[0].values.count, 42);
  book.undo();
  assert.equal(rows()[0].values.count, 26);
});
test('point and scheduling options reject invalid values and incompatible views', () => {
  for (const key of ['timeUnit', 'xScale', 'bubbleLabels'] as const) {
    const doc = showcaseDocument();
    const owner = doc.views.find((v) => v[key])!;
    Object.assign(doc.views[0], { [key]: owner[key] });
    assert.throws(() => validateDocument(doc), /视图配置无效/);
    delete doc.views[0][key];
    Object.assign(owner, { [key]: 'invalid' });
    assert.throws(() => validateDocument(doc), /视图配置无效/);
  }
});
test('logarithmic display retains original values, bounds and reversible drag coordinates', () => {
  for (const [a, b] of [
    [70, 450],
    [450, 70],
  ]) {
    const scale = logarithmic([2, 3.2, 4.8, 6, 7.2, 100], a, b, 7);
    assert.equal(scale.map(2), a);
    assert.equal(scale.map(100), b);
    assert.ok(Math.abs(scale.map(Math.sqrt(200)) - (a + b) / 2) < 1e-8);
    assert.equal(scale.ticks[0], 2);
    assert.equal(scale.ticks.at(-1), 100);
    for (const v of [2, 3.2, 4.8, 6, 7.2, 100]) {
      assert.equal(scale.invert(scale.map(v)), v);
    }
  }
  for (const vals of [
    [0, 1],
    [-1, 10],
    [4, 4],
  ]) {
    const scale = logarithmic(vals, 20, 500);
    assert.ok(vals.every((n) => Number.isFinite(scale.map(n)) && scale.invert(scale.map(n)) === n));
  }
});
