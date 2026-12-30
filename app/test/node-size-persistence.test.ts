import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode, starterChart } from '../scripts/chart-file.ts';
import { checkSource } from '../src/check-source.ts';
import { fromGraph, parseDocument, serializeDocument, syncNodeGraph, toGraph } from '../src/document-codec.ts';
import { activeView, arrangeNodeGraph, DocumentHistory, removeRows } from '../src/document-engine.ts';
import { LEGACY_CARD_SIZE_RELEASES, LEGACY_GRAPH_VIEW_RELEASES, parseGraph, RELEASE, serializeGraph } from '../src/model.ts';
import { copyNode } from '../src/object-commands.ts';
import { duplicateObjects, duplicateView, styleObjects } from '../src/visual-actions.ts';

const chart = () => starterChart('节点尺寸', {
  scripts: [`runtime/${RELEASE}/app.js`], css: [`runtime/${RELEASE}/app.css`],
});
const fixed = { width: 320, height: 240, ratio: '4:3', locked: true } as const;

test('classic files round-trip optional sizes, locks and ratios without changing automatic nodes', () => {
  for (const legacy of [true, false]) {
    const doc = chart(), graph = toGraph(doc, doc.active, legacy);
    const before = serializeGraph(graph);
    assert.doesNotMatch(before, /data-(width|height|ratio|size-locked)/);
    assert.equal(encode(decode(before)), before);
    const node = graph.nodes[0];
    node.shape = 'circle';
    for (const size of [fixed, { width: 330.25, height: 251.5 }, { width: 270, height: 480, ratio: '9:16' }] as const) {
      node.size = size;
      const html = serializeGraph(graph);
      assert.equal(checkSource(html).valid, true);
      assert.deepEqual(decode(html), graph);
      const upgraded = fromGraph(graph);
      assert.deepEqual(toGraph(parseDocument(serializeDocument(upgraded)), upgraded.active, legacy), graph);
    }
  }
});

test('malformed classic size attributes are diagnosed without discarding the node', () => {
  const graph = toGraph(chart());
  graph.nodes[0].size = fixed;
  const html = serializeGraph(graph);
  for (const invalid of [
    html.replace('data-width="320"', ''), html.replace('data-height="240"', 'data-height="-1"'),
    html.replace('data-ratio="4:3"', 'data-ratio="1:1"'), html.replace('data-size-locked="true"', 'data-size-locked="no"'),
  ]) {
    assert.equal(checkSource(invalid).valid, false);
    assert.throws(() => decode(invalid), /节点尺寸/);
    const parsed = parseGraph(invalid);
    assert.equal(parsed.diagnostics[0].field, 'size');
    assert.equal(parsed.graph!.nodes[0].size, undefined);
  }
});

test('graph sizes stay view-local across copy, hiding, arrangement, automatic sizing and undo', () => {
  const doc = chart(), first = activeView(doc);
  const id = 'node-1';
  first.layout!.cards[id].size = fixed;
  duplicateView(doc);
  const second = activeView(doc), graph = toGraph(doc);
  const size = { width: 320, height: 180, ratio: '16:9' } as const;
  graph.nodes[0].size = size;
  assert.deepEqual(second.layout!.cards[id].size, fixed);
  const copy = copyNode(graph, id, () => 'copy')!;
  const duplicate = graph.nodes[1];
  assert.deepEqual(duplicate.size, size);
  assert.notEqual(duplicate.size, graph.nodes[0].size);
  duplicate.x += 400;
  delete duplicate.size;
  syncNodeGraph(doc, second, graph, new Map([[copy.nodeId,id]]));
  assert.equal(second.layout!.cards.copy.size, undefined);
  assert.deepEqual(first.layout!.cards.copy.size, fixed);
  assert.notEqual(first.layout!.cards.copy.size, first.layout!.cards[id].size);
  assert.deepEqual(first.layout!.cards[id].size, fixed);
  assert.deepEqual(second.layout!.cards[id].size, size);
  styleObjects(second, [id], 'hide');
  syncNodeGraph(doc, second, toGraph(doc));
  assert.deepEqual(second.layout!.cards[id].size, size);
  delete second.exclude;
  const book = new DocumentHistory(doc);
  for (const mode of ['grid', 'network', 'free']) {
    book.apply(d => arrangeNodeGraph(d, activeView(d), mode));
    assert.deepEqual(toGraph(book.current).nodes[0].size, size);
    assert.deepEqual(book.current.datasets, doc.datasets);
    assert.deepEqual(book.current.relations, doc.relations);
  }
  const saved = parseDocument(serializeDocument(book.current));
  assert.deepEqual(saved, book.current);
  book.apply(d => removeRows(d, first.dataset, new Set([id])));
  assert.ok(book.current.views.every(v => !v.layout!.cards[id]));
  assert.ok(book.undo());
  assert.deepEqual(book.current, saved);
  const [other] = duplicateObjects(saved, activeView(saved), [id]);
  assert.deepEqual(activeView(saved).layout!.cards[other].size, size);
});

test('invalid sizes cannot be committed or serialized in any format', () => {
  const book = new DocumentHistory(chart()), graph = toGraph(book.current);
  for (const size of [null, [], '320x240', { width: 320 }, { ...fixed, height: Infinity }, { ...fixed, width: 0 },
    { ...fixed, height: '240' }, { ...fixed, ratio: '2:1' }, { ...fixed, ratio: '1:1' }, { ...fixed, locked: false },
    { ...fixed, extra: true }]) {
    assert.throws(() => book.apply(d => Object.assign(activeView(d).layout!.cards['node-1'], { size })), /节点尺寸/);
    Object.assign(graph.nodes[0], { size });
    assert.throws(() => serializeGraph(graph), /节点尺寸/);
  }
  assert.equal(book.canUndo, false);
});

test('older v3 runtimes keep their strict card keys while sizes round-trip by view and upgrade', () => {
  const doc = chart(), current = doc.resources;
  duplicateView(doc);
  const automatic = serializeDocument(doc);
  const manual = structuredClone(doc);
  const card = manual.views[0].layout!.cards['node-1'];
  card.size = fixed;
  const latest = serializeDocument(manual);
  assert.doesNotMatch(latest, /"nodeSizes"/);
  assert.match(latest, /"size": \{/);
  const sized = latest.replaceAll('runtime/' + RELEASE + '/', 'runtime/1.0.4/');
  assert.equal(serializeDocument(parseDocument(sized)), sized);
  for (const version of LEGACY_CARD_SIZE_RELEASES) {
    doc.resources = manual.resources = { scripts: [`runtime/${version}/app.js`], css: [`runtime/${version}/app.css`] };
    const old = automatic.replaceAll('runtime/' + RELEASE + '/', 'runtime/' + version + '/');
    const baseline = LEGACY_GRAPH_VIEW_RELEASES.includes(version) ? old.replaceAll('"nodeGraph"', '"free"') : old;
    assert.equal(serializeDocument(doc), baseline);
    const html = serializeDocument(manual);
    assert.equal(card.size, fixed);
    const { views } = JSON.parse(html.split('id="mindmap-data">')[1].split('</script>')[0]);
    assert.deepEqual(Object.keys(views[0].layout.cards['node-1']).sort(), ['classes', 'shape', 'x', 'y']);
    assert.deepEqual(views[0].nodeSizes, {'node-1': fixed});
    assert.equal(views[1].nodeSizes, undefined);
    const parsed = parseDocument(html);
    assert.deepEqual(parsed, manual);
    assert.equal(serializeDocument(parsed), html);
    const upgraded = parseDocument(html, {upgrade:true});
    upgraded.resources = current;
    assert.doesNotMatch(serializeDocument(upgraded), /"nodeSizes"/);
    assert.deepEqual(toGraph(upgraded, upgraded.views[0].id).nodes[0].size, fixed);
    assert.equal(toGraph(upgraded, upgraded.views[1].id).nodes[0].size, undefined);
  }
});

test('legacy view sizes cannot override explicit sizes, target missing cards or leak into new files', () => {
  const doc = chart();
  doc.resources = {scripts:['runtime/1.0.3/app.js'],css:['runtime/1.0.3/app.css']};
  doc.views[0].layout!.cards['node-1'].size = fixed;
  const html = serializeDocument(doc);
  for (const invalid of [
    html.replace('"nodeSizes": {', '"nodeSizes": {"missing": {},'),
    html.replace('"width": 320', '"width": 0'),
    html.replace('"shape": "round-rect"', '"size": {"width":300,"height":300}, "shape": "round-rect"'),
    html.replace('"kind": "nodeGraph"', '"kind": "scatter"'),
    html.replaceAll('runtime/1.0.3/', `runtime/${RELEASE}/`),
  ]) assert.throws(() => parseDocument(invalid), /节点尺寸/);
  Object.assign(doc.views[0], {nodeSizes:{'node-1':fixed}});
  assert.throws(() => serializeDocument(doc), /节点尺寸/);
});
