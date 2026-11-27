import type { Graph } from './model.ts';
import type { ObjectTarget } from './object-commands.ts';

export interface SearchQuery { text: string; nodes: boolean; edges: boolean }
export const emptyQuery: SearchQuery = { text: '', nodes: false, edges: false };

export function searchGraph(graph: Graph | null, query: SearchQuery | null): ObjectTarget[] {
  if (!graph || !query || !query.text.trim()) return [];
  const needle = query.text.toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const results: ObjectTarget[] = [];
  for (const node of graph.nodes) {
    if ((query.nodes || !query.edges) && [node.title, node.card, node.notes].some(matches)) {
      results.push({ kind: 'node', id: node.id });
    }
    if (query.edges || !query.nodes) {
      for (const edge of node.edges) if (matches(edge.label)) results.push({ kind: 'edge', id: edge.id });
    }
  }
  return results;
}

export function nextResult(results: ObjectTarget[], current: string | null, step: -1 | 1) {
  const index = results.findIndex(hit => hit.id === current);
  if (index < 0) return step === 1 ? results[0] : results.at(-1);
  return results[(index + step + results.length) % results.length];
}
