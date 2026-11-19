import test from 'node:test';
import assert from 'node:assert/strict';
import { changeEdgeLabel, pasteEdgeLabel, placeEdgeLabel, EdgeLabelLayout, type LabelBox, type PathMeasure } from '../src/edge-label.ts';
import { findEdge } from '../src/edge-tools.ts';
import { deleteObject, restoreDeletedObject } from '../src/object-commands.ts';
import { length, parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const graph = (): Graph => ({ lang: 'zh-CN', title: '边文字', classes: ['map', 'default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'a', shape: 'diamond', classes: ['basic'], x: 0, y: 0, title: '起点', card: '正文', notes: '笔记', edges: [
    { id: 'ab', target: 'b', kind: 'bezier', label: '', start: [1, .5], end: [0, .5] },
    { id: 'ab2', target: 'b', kind: 'orthogonal', label: '另一条边' }, { id: 'aa', target: 'a', kind: 'straight', label: '自环' },
  ] },
  { id: 'b', shape: 'circle', classes: ['basic'], x: 500, y: 0, title: '终点', card: '', notes: '', edges: [
    { id: 'ba', target: 'a', kind: 'bezier', label: '返回' },
  ] },
] });

test('empty and existing labels can be edited on every line kind, without changing any relation or node', () => {
  for (const id of ['ab', 'ab2', 'aa', 'ba']) {
    const model = graph(), before = structuredClone(model), original = findEdge(model, id)!.edge.label;
    const previous = changeEdgeLabel(model, id, '新的关系说明\r\n第二行');
    assert.equal(previous, original);
    assert.equal(findEdge(model, id)!.edge.label, '新的关系说明\n第二行');
    changeEdgeLabel(model, id, previous!); // Same inverse used by the shared undo history.
    assert.deepEqual(model, before);
  }
});

test('Unicode limits count code points; invalid and stale edits do not replace valid text', () => {
  const model = graph();
  assert.equal(changeEdgeLabel(model, 'ab', '😀'.repeat(1024)), '');
  assert.equal(length(findEdge(model, 'ab')!.edge.label), 1024);
  const before = structuredClone(model);
  assert.equal(changeEdgeLabel(model, 'ab', '😀'.repeat(1025)), null);
  assert.equal(changeEdgeLabel(model, 'missing', '说明'), null);
  assert.deepEqual(model, before);
  findEdge(model, 'ab')!.edge.label += 'x';
  assert.throws(() => serializeGraph(model), /ab.*label.*超限/);
});

test('pasting truncates only inserted text, preserves the unselected suffix and returns UTF-16 caret positions', () => {
  const original = '😀'.repeat(1022) + '甲乙';
  const result = pasteEdgeLabel(original, 2044, 2045, '新😀文字');
  assert.equal(result.value, '😀'.repeat(1022) + '新乙');
  assert.equal(result.caret, 2045);
  assert.deepEqual(pasteEdgeLabel('前后', 1, 1, '😀\r\n'), { value: '前😀\n后', caret: 4 });
  assert.deepEqual(pasteEdgeLabel('x'.repeat(1024), 1, 1, '新'), { value: 'x'.repeat(1024), caret: 1 });
});

test('clearing text keeps the edge; deleting and restoring its endpoint keeps the last accepted label', () => {
  const model = graph();
  changeEdgeLabel(model, 'ab', '已编辑');
  const previous = changeEdgeLabel(model, 'ab', '');
  assert.equal(previous, '已编辑'); assert.ok(findEdge(model, 'ab'));
  changeEdgeLabel(model, 'ab', previous!);
  const removed = deleteObject(model, { kind: 'node', id: 'a' })!;
  assert.equal(findEdge(model, 'ab'), undefined);
  assert.equal(restoreDeletedObject(model, removed, new Set()), true);
  assert.equal(findEdge(model, 'ab')!.edge.label, '已编辑');
});

test('literal Markdown, formulas, HTML characters and multiline labels survive save/reopen without UI markup', () => {
  const model = graph(), text = '**不加粗** $x^2$ <script>alert(1)</script> & "\n第二行 😀';
  changeEdgeLabel(model, 'ab', text);
  const source = serializeGraph(model), parsed = parseGraph(source);
  assert.deepEqual(parsed.diagnostics, []); assert.deepEqual(parsed.graph, model);
  assert.match(source, /&lt;script&gt;/); assert.doesNotMatch(source, /<textarea|<foreignObject|edge-label-host/);
});

// L-shaped path: length 400, geometric endpoint average (50, 150) is not on it.
const bent: PathMeasure = { getTotalLength: () => 400, getPointAtLength: distance => distance <= 100 ? { x: distance, y: 0 } : { x: 100, y: distance - 100 } };
test('label center follows arc length, not the average endpoint coordinates', () => {
  const placed = placeEdgeLabel(bent, { width: 60, height: 30 }, []);
  assert.equal(placed.fraction, .5);
  assert.deepEqual({ x: placed.x + 30, y: placed.y + 15 }, { x: 100, y: 100 });
  assert.equal(placed.overlaps, false);
});

test('placement avoids whole node rectangles and retains a valid location when the path changes', () => {
  const size = { width: 60, height: 30 }, obstacles = [{ x: 60, y: 60, width: 80, height: 80 }];
  const placed = placeEdgeLabel(bent, size, obstacles);
  assert.equal(placed.overlaps, false);
  assert.ok(placed.y + size.height + 8 <= 60 || placed.y - 8 >= 140);
  assert.equal(placeEdgeLabel(bent, size, [], placed.fraction).fraction, placed.fraction);
  const next = placeEdgeLabel(bent, size, [{ x: placed.x - 10, y: placed.y - 10, width: 80, height: 50 }], placed.fraction);
  assert.equal(next.overlaps, false); assert.notEqual(next.fraction, placed.fraction);
});

test('loop paths have their own midpoints; impossible and zero-length layouts remain finite and keep all text geometry', () => {
  const loop: PathMeasure = { getTotalLength: () => 2 * Math.PI * 100,
    getPointAtLength: distance => ({ x: Math.cos(distance / 100) * 100, y: Math.sin(distance / 100) * 100 }) };
  const placed = placeEdgeLabel(loop, { width: 60, height: 30 }, []);
  assert.ok(Math.abs(placed.x + 30 + 100) < 1e-8);
  assert.ok(Math.abs(placed.y + 15) < 1e-8);
  const point: PathMeasure = { getTotalLength: () => 0, getPointAtLength: () => ({ x: 10, y: 20 }) };
  const blocked = placeEdgeLabel(point, { width: 256, height: 1000 }, [{ x: -1000, y: -1000, width: 2000, height: 2000 }]);
  assert.equal(blocked.overlaps, true);
  assert.equal(blocked.x + 128, 10); assert.equal(blocked.y + 500, 20);
});

test('multiple visible labels avoid each other, independently of registration order and editing focus', () => {
  const run = (ids: string[]) => {
    const layout = new EdgeLabelLayout(), boxes = new Map<string, LabelBox>();
    const line = { getTotalLength: () => 1200, getPointAtLength: (x: number) => ({ x, y: 0 }) };
    for (const id of ids) layout.update(id, 'line', line, { width: 160, height: 52 }, [], box => boxes.set(id, box));
    for (const box of boxes.values()) assert.equal(box.overlaps, false);
    for (const [id, a] of boxes) for (const [other, b] of boxes) if (id !== other) {
      assert.ok(a.x + a.width + 8 <= b.x || b.x + b.width + 8 <= a.x);
    }
    return boxes;
  };
  assert.deepEqual([...run(['a', 'b', 'c'])].sort(), [...run(['c', 'b', 'a'])].sort());
});

test('label growth, hiding, deletion and restoring reflow only display geometry', () => {
  const layout = new EdgeLabelLayout(), boxes = new Map<string, LabelBox>();
  const line = { getTotalLength: () => 1600, getPointAtLength: (x: number) => ({ x, y: 0 }) };
  const update = (id: string, width = 160) => layout.update(id, 'line', line, { width, height: 52 }, [], box => boxes.set(id, box));
  update('a'); update('b'); const originalB = { ...boxes.get('b')! };
  update('a', 320);
  assert.equal(boxes.get('a')!.overlaps, false); assert.equal(boxes.get('b')!.overlaps, false);
  assert.notEqual(boxes.get('b')!.x, originalB.x);
  layout.remove('a'); const retained = { ...boxes.get('b')! }; update('b');
  assert.deepEqual(boxes.get('b'), retained);
  layout.clear(); update('b'); assert.equal(boxes.get('b')!.fraction, .5);
  update('a'); assert.equal(boxes.get('b')!.overlaps, false);
});

test('unchanged measurements do not keep triggering renders, while moved paths and node obstacles refresh positions', () => {
  const layout = new EdgeLabelLayout(); let updates = 0, last: LabelBox | undefined;
  let y = 0;
  const line = { getTotalLength: () => 1000, getPointAtLength: (x: number) => ({ x, y }) };
  const notify = (box: LabelBox) => { updates++; last = box; };
  layout.update('a', 'y=0', line, { width: 160, height: 52 }, [], notify);
  for (let i = 0; i < 10; i++) layout.update('a', 'y=0', line, { width: 160, height: 52 }, [], notify);
  assert.equal(updates, 1);
  y = 120; layout.update('a', 'y=120', line, { width: 160, height: 52 }, [], notify);
  assert.equal(last!.y + 26, 120);
  layout.update('a', 'y=120', line, { width: 160, height: 52 }, [{ x: 420, y: 100, width: 160, height: 52 }], notify);
  assert.equal(last!.overlaps, false); assert.notEqual(last!.fraction, .5);
});
