import test from 'node:test';
import assert from 'node:assert/strict';
import { screenToGraph, positionAtCenter } from '../src/node-position.ts';
import { createNode, NODE_SHAPES } from '../src/node-tools.ts';
import { parseGraph, serializeGraph, type Graph } from '../src/model.ts';

const fixture = (): Graph => ({ title: 'Canvas create', lang: 'zh-CN', classes: ['map','default'], resources: { css: [], scripts: [] }, nodes: [
  { id: 'focused', title: 'Existing editor', card: 'keep draft contents', notes: 'hidden note', shape: 'diamond', classes: ['basic'], x: -20, y: 30,
    edges: [{ id: 'existing', target: 'focused', label: 'self loop', kind: 'bezier' }] },
] });

test('right-click point survives pan, fractional zoom and a non-zero canvas origin, independently of popup placement', () => {
  for (const scale of [.25, .578512, 1, 2.5]) {
    const view = { x: -240.5, y: 133.75, scale }, origin = { x: 39, y: 57 }, click = { x: 1234, y: 679 };
    const captured = screenToGraph(click, origin, view), saved = { ...captured };
    assert.ok(Math.abs(captured.x * scale + view.x + origin.x - click.x) < 1e-9);
    assert.ok(Math.abs(captured.y * scale + view.y + origin.y - click.y) < 1e-9);
    // Repositioning the menu or changing the mutable view cannot rewrite the captured graph point.
    click.x -= 240; view.x += 100; view.scale = 1;
    assert.deepEqual(captured, saved);
  }
  assert.throws(() => screenToGraph({x:0,y:0},{x:0,y:0},{x:0,y:0,scale:0}));
});

test('each shared shape creates an independent valid node without changing the existing editor node or adding edges', () => {
  for (const shape of NODE_SHAPES) {
    const graph = fixture(), before = structuredClone(graph.nodes);
    const node = createNode(graph, shape.value, { x: 825.25, y: -66.5 }, () => `new-${shape.value}`);
    assert.deepEqual(graph.nodes.slice(0,1), before);
    assert.deepEqual(node, {id:`new-${shape.value}`,shape:shape.value,classes:['basic'],x:825.25,y:-66.5,title:'新节点',card:'',notes:'',edges:[]});
    assert.deepEqual(parseGraph(serializeGraph(graph)).graph, graph);
    assert.throws(() => createNode(graph,shape.value,{x:0,y:0},()=> 'existing'));
    assert.equal(graph.nodes.length,2);
  }
});

test('measured card center stays on the click in free space and moves only as needed to avoid existing cards', () => {
  const center={x:300,y:200}, size={width:200,height:150};
  assert.deepEqual(positionAtCenter(center,size,[]),{x:200,y:125});
  // The point is outside the old card, but the new card footprint would overlap it.
  const obstacles=[{x:100,y:150,width:150,height:150}];
  const before=structuredClone(obstacles), placed=positionAtCenter(center,size,obstacles);
  assert.deepEqual(placed,{x:262,y:125});
  assert.ok(placed.x>=obstacles[0].x+obstacles[0].width+12);
  assert.deepEqual(obstacles,before);
});
