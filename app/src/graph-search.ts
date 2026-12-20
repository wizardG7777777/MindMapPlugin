import type { Graph } from './model.ts';
import type { ObjectTarget } from './object-commands.ts';

export interface SearchQuery { text: string; nodes: boolean; edges: boolean }
export const emptyQuery: SearchQuery = { text: '', nodes: false, edges: false };

/** Both the node graph and chart marks use literal, case-insensitive search.
 * No checked types means every type, as does checking them both. */
export function searchMatcher(query:SearchQuery|null) {
  if (!query || !query.text.trim()) return null;
  const needle = query.text.toLowerCase();
  return (kind:ObjectTarget['kind'],texts:string[])=>
    (kind==='node'?query.nodes||!query.edges:query.edges||!query.nodes) &&
    texts.some(text=>text.toLowerCase().includes(needle));
}

export function searchGraph(graph: Graph | null, query: SearchQuery | null): ObjectTarget[] {
  const matches=searchMatcher(query);
  if(!graph||!matches)return [];
  const results: ObjectTarget[] = [];
  for (const node of graph.nodes) {
    if (matches('node',[node.title, node.card, node.notes])) {
      results.push({ kind: 'node', id: node.id });
    }
    for (const edge of node.edges) if (matches('edge',[edge.label])) results.push({ kind: 'edge', id: edge.id });
  }
  return results;
}

export function nextResult(results: ObjectTarget[], current: string | null, step: -1 | 1) {
  const index = results.findIndex(hit => hit.id === current);
  if (index < 0) return step === 1 ? results[0] : results.at(-1);
  return results[(index + step + results.length) % results.length];
}
