import { changeNodeShape } from './object-commands.ts';
import type { Graph, GraphNode, Shape } from './model.ts';
import type { Position, Size } from './node-position.ts';

export const NODE_SHAPES: { value: Shape; label: string }[] = [
  { value: 'round-rect', label: '圆角矩形' }, { value: 'rect', label: '直角矩形' },
  { value: 'diamond', label: '菱形' }, { value: 'parallelogram', label: '平行四边形' },
  { value: 'circle', label: '圆形' },
];
export type SubmenuState = 'closed' | 'hover' | 'pinned';
export type SubmenuEvent = 'enter' | 'leave' | 'click' | 'pin' | 'dismiss';
export function submenuState(state: SubmenuState, event: SubmenuEvent): SubmenuState {
  if (event === 'dismiss') return 'closed';
  if (event === 'pin') return 'pinned';
  if (event === 'click') return state === 'pinned' ? 'closed' : 'pinned';
  if (event === 'enter') return state === 'closed' ? 'hover' : state;
  return state === 'hover' ? 'closed' : state;
}
export interface ToolbarMenuState { tool: 'node' | 'edge' | null; mode: SubmenuState }
export function toolbarMenuState(state: ToolbarMenuState, action: { tool: 'node' | 'edge'; event: SubmenuEvent }): ToolbarMenuState {
  if (state.tool !== action.tool) {
    if (action.event === 'leave' || action.event === 'dismiss' || (action.event === 'enter' && state.mode === 'pinned')) return state;
    return { tool: action.tool, mode: submenuState('closed', action.event) };
  }
  const mode = submenuState(state.mode, action.event);
  return { tool: mode === 'closed' ? null : action.tool, mode };
}

export function nodeSidePort(size: Size, shape: Shape, right: boolean, expanded: boolean): Position {
  const inset = expanded || shape === 'rect' || shape === 'round-rect' ? 0 : shape === 'parallelogram' ? 0.1 : 0.01;
  return { x: size.width * (right ? 1 - inset : inset), y: size.height / 2 };
}

/** A shape choice either changes the focused node or creates an independent node. */
export function chooseNodeShape(graph: Graph, focused: string | null, shape: Shape, position: Position, id: () => string):
  { kind: 'shape'; node: GraphNode; previous: Shape } | { kind: 'create'; node: GraphNode } | null {
  const node = graph.nodes.find(n => n.id === focused);
  if (node) {
    const previous = changeNodeShape(graph, node.id, shape);
    if (!previous) return null;
    return { kind: 'shape', node, previous };
  }
  return { kind: 'create', node: createNode(graph, shape, position, id) };
}

/** Explicit creation never dispatches through the editing focus or creates incidental edges. */
export function createNode(graph: Graph, shape: Shape, position: Position, id: () => string): GraphNode {
  const next: GraphNode = { id: id(), classes: ['basic'], shape, ...position, title: '新节点', card: '', notes: '', edges: [] };
  if (graph.nodes.some(n => n.id === next.id || n.edges.some(e => e.id === next.id))) throw new Error('节点标识重复。');
  graph.nodes.push(next);
  return next;
}
