import type { Edge, Field, Graph, GraphNode, Shape } from './model.ts';

export type ObjectTarget = { kind: 'node' | 'edge'; id: string };
/** The same object accelerators inside cards, inline chart editors and the canvas. */
export function objectShortcut(event:Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'>) {
  if(event.key==='Delete')return 'delete';
  if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='d')return 'copy';
}

/** Copy incident edges once. An internal connection follows both duplicated endpoints. */
export function copiedEnds(source:string,target:string,copies:ReadonlyMap<string,string>){
  if(copies.has(source)||copies.has(target))return {source:copies.get(source)??source,target:copies.get(target)??target};
}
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
  const batch = deleteNodes(graph, new Set(target.kind === 'node' ? [target.id] : []), target.kind === 'edge' ? target.id : undefined);
  return { target, node: batch.nodes[0], edges: batch.edges };
}

export interface DeletedNodes {
  nodes: { index: number; value: GraphNode }[];
  edges: RemovedEdge[];
}

export function deleteNodes(graph: Graph, selected: ReadonlySet<string>, edgeId?: string): DeletedNodes {
  const nodes = graph.nodes.flatMap((n, index) => selected.has(n.id)
    ? [{ index, value: clone({ ...n, edges: [] }) }] : []);
  const edges: RemovedEdge[] = [];
  for (const source of graph.nodes) {
    source.edges = source.edges.filter((edge, index) => {
      if (!selected.has(source.id) && !selected.has(edge.target) && edge.id !== edgeId) return true;
      edges.push({ sourceId: source.id, index, edge: clone(edge) });
      return false;
    });
  }
  graph.nodes = graph.nodes.filter(n => !selected.has(n.id));
  return { nodes, edges };
}

export function restoreDeletedObject(graph: Graph, removed: DeletedObject, tombstones: ReadonlySet<string>): boolean {
  return restoreDeletedNodes(graph, { nodes: removed.node ? [removed.node] : [], edges: removed.edges }, tombstones);
}

/** Validate all nodes and endpoints before committing the inverse, in source order. */
export function restoreDeletedNodes(graph: Graph, removed: DeletedNodes, tombstones: ReadonlySet<string>): boolean {
  const ids = new Set(graph.nodes.flatMap(n => [n.id, ...n.edges.map(e => e.id)]));
  const restoring = [...removed.nodes.map(n => n.value.id), ...removed.edges.map(e => e.edge.id)];
  if (restoring.some(id => ids.has(id) || tombstones.has(id))) return false;
  const nodes = new Set([...graph.nodes.map(n => n.id), ...removed.nodes.map(n => n.value.id)]);
  if (removed.edges.some(e => !nodes.has(e.sourceId) || !nodes.has(e.edge.target)
    || tombstones.has(e.sourceId) || tombstones.has(e.edge.target))) return false;
  for (const saved of removed.nodes) graph.nodes.splice(saved.index, 0, clone(saved.value));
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
  const copies = copyNodes(graph, new Set([id]), freshId, new Map([[id, draft]]));
  return copies && { nodeId: copies.byOriginal.get(id)!, edgeIds: copies.edgeIds };
}

export function copyNodes(graph: Graph, selected: ReadonlySet<string>, freshId: (kind: 'node' | 'edge') => string,
  drafts?: ReadonlyMap<string, NodeDraft | null | undefined>) {
  const originals = graph.nodes.filter(n => selected.has(n.id));
  if (!originals.length || originals.length !== selected.size) return null;
  const ids = new Set(graph.nodes.flatMap(n => [n.id, ...n.edges.map(e => e.id)]));
  const allocate = (kind: 'node' | 'edge') => {
    const next = freshId(kind);
    if (!next || /\s/.test(next) || ids.has(next)) throw new Error('副本标识无效或重复。');
    ids.add(next); return next;
  };
  const copies = new Map<string, GraphNode>();
  for (const node of originals) {
    const content = copyContent(node, drafts?.get(node.id));
    if (!content) return null;
    copies.set(node.id, { ...clone(node), ...content, id: allocate('node'), edges: [] });
  }
  const byOriginal=new Map([...copies].map(([id,node])=>[id,node.id]));
  const additions = graph.nodes.flatMap(source => source.edges.flatMap(edge => {
    const ends=copiedEnds(source.id,edge.target,byOriginal);
    return ends ? [{source:copies.get(source.id)??source,original:edge.id,
      edge:{...clone(edge),id:allocate('edge'),target:ends.target}}]:[];
  }));
  graph.nodes.push(...copies.values());
  for (const addition of additions) addition.source.edges.push(addition.edge);
  return { byOriginal, edgeIds: additions.map(a => a.edge.id),
    edgeSources: new Map(additions.map(a => [a.edge.id,a.original])) };
}

export function undoCopy(graph: Graph, copy: CopiedNode, tombstones: ReadonlySet<string>): boolean {
  if (tombstones.has(copy.nodeId) || !graph.nodes.some(n => n.id === copy.nodeId)) return false;
  deleteObject(graph, { kind: 'node', id: copy.nodeId });
  return true;
}
