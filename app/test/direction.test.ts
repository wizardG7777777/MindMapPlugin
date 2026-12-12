import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSource } from '../src/check-source.ts';
import { FORMAT, parseGraph, serializeGraph, type Direction, type Graph } from '../src/model.ts';
import { changeDirection, connectionsFrom, connectEndpoint, findEdge, undoDirection } from '../src/edge-tools.ts';
import { AutomaticPorts, connectionGeometry } from '../src/automatic-ports.ts';
import { bezierLayout } from '../src/bezier-routing.ts';

const fixture = (name = 'mixed') => readFileSync(new URL('../../verification/undirected-edges/' + name + '.html', import.meta.url), 'utf8');
const mixed = () => parseGraph(fixture()).graph!;

test('both v2 review maps are canonical and cover every line style', () => {
  for (const [name, total, directed] of [['mixed', 9, 6], ['undirected', 8, 0]] as const) {
    const html = fixture(name).replaceAll('\r\n', '\n');
    const parsed = parseGraph(html, false);
    assert.deepEqual(parsed.diagnostics, []);
    assert.equal(parsed.graph?.format, FORMAT);
    assert.equal(checkSource(html).valid, true);
    const edges = parsed.graph!.nodes.flatMap(node => node.edges);
    assert.equal(edges.length, total);
    assert.equal(edges.filter(e => e.direction === 'directed').length, directed);
    assert.equal(new Set(edges.map(e => e.kind)).size, 3);
    assert.equal(serializeGraph(parsed.graph!), html);
  }
});

test('missing, invalid or version-incompatible direction never degrades to a directed edge', () => {
  const text = fixture();
  for (const broken of [
    text.replace(' data-direction="undirected"', ''),
    text.replace('data-direction="directed"', 'data-direction="both"'),
    text.replace('data-default-direction="directed"', 'data-default-direction="none"'),
    text.replace('mindmap/2', 'mindmap/1'),
  ]) {
    assert.equal(checkSource(broken).valid, false);
    assert.equal(parseGraph(broken).graph, null);
  }
  const graph = mixed();
  delete graph.nodes[0].edges[0].direction;
  assert.throws(() => serializeGraph(graph), /方向/);
});

test('outbound traversal is symmetric only for undirected edges, including a self-loop once', () => {
  const graph = mixed();
  graph.nodes[2].edges.push({ id: 'u-loop', target: 'dev', kind: 'straight', label: '', direction: 'undirected' });
  const from = (id: string, other: string) => [...connectionsFrom(graph, id)].filter(c => c.neighbor === other).map(c => c.edge.id).sort();
  assert.deepEqual(from('dev', 'qa'), ['joint', 'submit']);
  assert.deepEqual(from('qa', 'dev'), ['joint', 'return']);
  assert.deepEqual(from('dev', 'dev'), ['u-loop']);
});

test('reversal preserves ID, label and style and undo restores exact source order and port ownership', () => {
  const graph = mixed();
  const edge = findEdge(graph, 'joint')!.edge;
  edge.start = [1, .5]; edge.end = [.5, 0]; edge.fixedStart = true;
  const original = structuredClone(graph);
  const change = changeDirection(graph, edge.id, 'reverse')!;
  const flipped = findEdge(graph, edge.id)!;
  assert.equal(flipped.source.id, 'qa');
  const previous = structuredClone(findEdge(original, edge.id)!.edge);
  delete previous.fixedStart;
  assert.deepEqual(flipped.edge, { ...previous, direction: 'directed', fixedEnd: true,
    target: 'dev', start: [.5, 0], end: [1, .5] });
  assert.deepEqual(parseGraph(serializeGraph(graph)).graph, graph);
  assert.equal(undoDirection(graph, edge.id, change), true);
  assert.deepEqual(graph, original);
  const directed = changeDirection(graph, 'joint', 'directed')!;
  assert.equal(changeDirection(graph, 'joint', 'directed'), null);
  assert.ok(undoDirection(graph, 'joint', directed));
  assert.deepEqual(graph, original);
});

test('new connections keep their chosen direction through both clicks and a save', () => {
  const graph = mixed();
  const click = (nodeId: string) => ({ nodeId, point: [.5, 0] as [number, number] });
  for (const direction of ['directed', 'undirected'] as Direction[]) {
    const first = connectEndpoint(graph, { direction, kind: 'straight', start: null }, click('qa'), () => 'unused');
    const result = connectEndpoint(graph, first.draft!, click('dev'), () => direction);
    assert.equal(result.created?.edge.direction, direction);
  }
  assert.deepEqual(parseGraph(serializeGraph(graph)).graph, graph);
});

test('undirected storage order cannot create return lanes or redirect incoming arrows', () => {
  const graph = mixed();
  const dev = graph.nodes.find(n => n.id === 'dev')!;
  Object.assign(dev, { x: -470, y: 280 });
  const ports = new AutomaticPorts();
  const route = (model: Graph) => {
    const sizes = new Map(model.nodes.map(n => [n.id, { width: 192, height: 118 }]));
    ports.sync(model, connectionGeometry(model, sizes));
    return ports.snapshot();
  };
  const initial = route(graph);
  assert.equal(initial.get('joint')!.outsideLane, undefined);
  assert.equal(initial.get('submit')!.outsideLane, 1);
  assert.equal(initial.get('return')!.outsideLane, 1);
  changeDirection(graph, 'joint', 'reverse');
  changeDirection(graph, 'joint', 'undirected');
  const next = route(graph);
  const joint = initial.get('joint')!;
  initial.set('joint', { start: joint.end, end: joint.start });
  assert.deepEqual(next, initial);
  const pure = route(parseGraph(fixture('undirected')).graph!);
  assert.ok([...pure.values()].every(p => p.outsideLane === undefined));
});

test('mixed lane positions do not depend on the record owner or node order', () => {
  const graph = mixed();
  const layout = (model: Graph) => {
    const { lanes } = bezierLayout(model);
    return [...lanes].map(([id, lane]) => {
      const { source, edge } = findEdge(model, id)!;
      return [id, (source.id < edge.target ? lane : -lane) || 0];
    }).sort();
  };
  graph.nodes[2].edges.push({ ...findEdge(graph, 'joint')!.edge, id: 'parallel' });
  const before = layout(graph);
  const { lanes, mixed: angled } = bezierLayout(graph);
  assert.deepEqual(angled, new Set(['submit', 'return']));
  assert.equal(new Set([lanes.get('submit'), -lanes.get('return')!, lanes.get('joint'), lanes.get('parallel')]).size, 4);
  changeDirection(graph, 'parallel', 'reverse');
  changeDirection(graph, 'parallel', 'undirected');
  graph.nodes.reverse();
  assert.deepEqual(layout(graph), before);
});
