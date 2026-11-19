import type { Edge, Field, Graph, GraphNode, Shape } from './model.ts';

export type ObjectTarget = { kind: 'node' | 'edge'; id: string };
export type NodeDraft = Pick<GraphNode, Field>;
export interface RemovedEdge { sourceId: string; index: number; edge: Edge }
export interface DeletedObject {
  target: ObjectTarget;
  node?: { index: number; value: GraphNode };
  edges: RemovedEdge[];
}
export interface CopiedNode { nodeId: string; edgeIds: string[] }
const clone = <T>(value: T): T => structuredClone(value);
export function objectExists(graph: Graph, target: ObjectTarget) {
  return target.kind === 'node' ? graph.nodes.some(n => n.id === target.id)
    : graph.nodes.some(n => n.edges.some(e => e.id === target.id));
}

/** Both active deletion and automatic empty-title cleanup use this exact data operation. */
export function deleteObject(graph: Graph, target: ObjectTarget): DeletedObject | null {
  if (!objectExists(graph, target)) return null;
  const nodeIndex = target.kind === 'node' ? graph.nodes.findIndex(n => n.id === target.id) : -1;
  const edges = graph.nodes.flatMap(source => source.edges.flatMap((edge, index) =>
    (target.kind === 'node' ? source.id === target.id || edge.target === target.id : edge.id === target.id)
      ? [{ sourceId: source.id, index, edge: clone(edge) }] : []));
  const removed: DeletedObject = { target: { ...target }, edges };
  if (nodeIndex >= 0) removed.node = { index: nodeIndex, value: { ...clone(graph.nodes[nodeIndex]), edges: [] } };
  const ids = new Set(edges.map(e => e.edge.id));
  if (nodeIndex >= 0) graph.nodes.splice(nodeIndex, 1);
  for (const node of graph.nodes) node.edges = node.edges.filter(e => !ids.has(e.id));
  return removed;
}

/** Validate the entire inverse before applying it; never revive an automatically removed endpoint. */
export function restoreDeletedObject(graph: Graph, removed: DeletedObject, tombstones: ReadonlySet<string>): boolean {
  const ids = new Set(graph.nodes.flatMap(n => [n.id, ...n.edges.map(e => e.id)]));
  const restoring = [...(removed.node ? [removed.node.value.id] : []), ...removed.edges.map(e => e.edge.id)];
  if (restoring.some(id => ids.has(id) || tombstones.has(id))) return false;
  const nodes = new Set(graph.nodes.map(n => n.id));
  if (removed.node) nodes.add(removed.node.value.id);
  if (removed.edges.some(e => !nodes.has(e.sourceId) || !nodes.has(e.edge.target)
    || tombstones.has(e.sourceId) || tombstones.has(e.edge.target))) return false;
  if (removed.node) graph.nodes.splice(Math.min(removed.node.index, graph.nodes.length), 0, clone(removed.node.value));
  // Retain unaffected current objects and insert affected edges at their original source positions.
  for (const saved of removed.edges) {
    const source = graph.nodes.find(n => n.id === saved.sourceId)!;
    source.edges.splice(Math.min(saved.index, source.edges.length), 0, clone(saved.edge));
  }
  return true;
}

export function changeNodeShape(graph: Graph, id: string, shape: Shape): Shape | null {
  const node = graph.nodes.find(n => n.id === id);
  if (!node || node.shape === shape) return null;
  const previous = node.shape; node.shape = shape; return previous;
}

/** A read-only, valid source for duplication; empty drafts must not finalize the original. */
export function copyContent(node: GraphNode, draft?: NodeDraft | null): NodeDraft | null {
  let { title, card, notes } = draft ?? node;
  if (!title.trim() && card.trim()) [title, card] = [card, title];
  return title.trim() ? { title, card, notes } : null;
}

export function copyNode(graph: Graph, id: string, freshId: (kind: 'node' | 'edge') => string, draft?: NodeDraft | null): CopiedNode | null {
  const original = graph.nodes.find(n => n.id === id);
  if (!original) return null;
  const content = copyContent(original, draft);
  if (!content) return null;
  const ids = new Set(graph.nodes.flatMap(n => [n.id, ...n.edges.map(e => e.id)]));
  const allocate = (kind: 'node' | 'edge') => {
    const next = freshId(kind);
    if (!next || /\s/.test(next) || ids.has(next)) throw new Error('副本标识无效或重复。');
    ids.add(next); return next;
  };
  const nodeId = allocate('node');
  const node: GraphNode = { ...clone(original), ...content, id: nodeId, edges: [] };
  // Freeze the original edge set before inserting any copies, including self loops and external incoming edges.
  const additions = graph.nodes.flatMap(source => source.edges.flatMap(edge =>
    source.id === id || edge.target === id ? [{ sourceId: source.id === id ? nodeId : source.id,
      edge: { ...clone(edge), id: allocate('edge'), target: edge.target === id ? nodeId : edge.target } }] : []));
  graph.nodes.push(node);
  for (const addition of additions) graph.nodes.find(n => n.id === addition.sourceId)!.edges.push(addition.edge);
  return { nodeId, edgeIds: additions.map(a => a.edge.id) };
}

export function undoCopy(graph: Graph, copy: CopiedNode, tombstones: ReadonlySet<string>): boolean {
  if (tombstones.has(copy.nodeId) || !graph.nodes.some(n => n.id === copy.nodeId)) return false;
  deleteObject(graph, { kind: 'node', id: copy.nodeId });
  return true;
}
