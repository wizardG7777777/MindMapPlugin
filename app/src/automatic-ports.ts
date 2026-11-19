import type { Graph, Point, Shape } from './model.ts';
import type { Bounds } from './node-position.ts';

export interface NodeGeometry extends Bounds { shape: Shape; expanded?: boolean }
export interface PortPair { start: Point; end: Point }
export type PortSnapshot = Map<string, PortPair>;

/** Top, right, bottom, left: intersections of the outline with its center axes. */
export function cardinalPorts(shape: Shape, expanded = false): Point[] {
  if (expanded || shape === 'rect' || shape === 'round-rect') return [[.5, 0], [1, .5], [.5, 1], [0, .5]];
  return [[.5, .01], [shape === 'parallelogram' ? .9 : .99, .5], [.5, .99], [shape === 'parallelogram' ? .1 : .01, .5]];
}
const samePoint = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
const samePair = (a: PortPair, b: PortPair) => samePoint(a.start, b.start) && samePoint(a.end, b.end);

/** Compare all 16 pairs in graph coordinates; retain a prior minimum on a tie. */
export function closestPorts(source: NodeGeometry, target: NodeGeometry, preferred?: PortPair): PortPair {
  const distance = ({ start, end }: PortPair) => (source.x + start[0] * source.width - target.x - end[0] * target.width) ** 2
    + (source.y + start[1] * source.height - target.y - end[1] * target.height) ** 2;
  const candidates = cardinalPorts(source.shape, source.expanded).flatMap(start =>
    cardinalPorts(target.shape, target.expanded).map(end => ({ start, end })));
  const best = candidates.reduce((a, b) => distance(b) < distance(a) ? b : a);
  const prior = preferred && candidates.find(pair => samePair(pair, preferred));
  return prior && distance(prior) <= distance(best) + Math.max(1, distance(best)) * 1e-10 ? prior : best;
}

/** Display attachments are frozen throughout a node gesture. Coordinates still follow
 * the nodes; only the choice of sides waits for the final measured, collision-free layout.
 * Floating reading geometry is intentionally kept outside the source document.
 */
export class AutomaticPorts {
  private pairs: PortSnapshot = new Map();
  get(id: string) { return this.pairs.get(id); }
  snapshot(): PortSnapshot { return structuredClone(this.pairs); }
  restore(snapshot: PortSnapshot) { this.pairs = structuredClone(snapshot); }
  sync(graph: Graph, geometry: Map<string, NodeGeometry>, dragging = false): boolean {
    if (dragging) return false;
    const next: PortSnapshot = new Map();
    for (const source of graph.nodes) for (const edge of source.edges) {
      // A self-loop has no relative node direction. Keep its explicit ports and outside route.
      if (source.id === edge.target) continue;
      const a = geometry.get(source.id), b = geometry.get(edge.target);
      if (!a || !b) continue;
      const preferred = this.pairs.get(edge.id) ?? (edge.start && edge.end ? { start: edge.start, end: edge.end } : undefined);
      next.set(edge.id, closestPorts(a, b, preferred));
    }
    const changed = next.size !== this.pairs.size || [...next].some(([id, pair]) => !this.pairs.has(id) || !samePair(pair, this.pairs.get(id)!));
    this.pairs = next;
    return changed;
  }
}

/** Save the settled base layout, never temporary expanded-card positions or sizes. */
export function graphWithAutomaticPorts(graph: Graph, geometry: Map<string, NodeGeometry>, preferred: PortSnapshot): Graph {
  return { ...graph, nodes: graph.nodes.map(source => ({ ...source, edges: source.edges.map(edge => {
    const a = geometry.get(source.id), b = geometry.get(edge.target);
    if (!a || !b || source.id === edge.target) return { ...edge };
    const pair = closestPorts(a, b, preferred.get(edge.id) ?? (edge.start && edge.end ? { start: edge.start, end: edge.end } : undefined));
    return { ...edge, start: [...pair.start], end: [...pair.end] };
  }) })) };
}
