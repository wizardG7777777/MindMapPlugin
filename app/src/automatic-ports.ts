import type { Edge, Graph, Point, Shape } from './model.ts';
import { fixedOutlinePort } from './edge-tools.ts';
import type { Bounds, Size } from './node-position.ts';

export interface NodeGeometry extends Bounds { shape: Shape }
export interface PortPair { start: Point; end: Point; outsideLane?: number }
export type PortSnapshot = Map<string, PortPair>;

/** All routing geometry is in graph space, including while a separate reader is open. */
export function connectionGeometry(graph: Graph, baseSizes: Map<string, Size>): Map<string, NodeGeometry> {
  return new Map(graph.nodes.flatMap(node => {
    const size = baseSizes.get(node.id);
    return size ? [[node.id, { width: size.width, height: size.height, x: node.x, y: node.y, shape: node.shape }]] : [];
  }));
}

/** Top, right, bottom, left: intersections of the outline with its center axes. */
export function cardinalPorts(shape: Shape): Point[] {
  if (shape === 'rect' || shape === 'round-rect') return [[.5, 0], [1, .5], [.5, 1], [0, .5]];
  return [[.5, .01], [shape === 'parallelogram' ? .9 : .99, .5], [.5, .99], [shape === 'parallelogram' ? .1 : .01, .5]];
}
const samePoint = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
const samePair = (a: PortPair, b: PortPair) => samePoint(a.start, b.start) && samePoint(a.end, b.end) && a.outsideLane === b.outsideLane;

/** Compare all 16 pairs in graph coordinates; retain a prior minimum on a tie. */
export function closestPorts(source: NodeGeometry, target: NodeGeometry, preferred?: PortPair, fixed: Partial<PortPair> = {}): PortPair {
  const distance = ({ start, end }: PortPair) => (source.x + start[0] * source.width - target.x - end[0] * target.width) ** 2
    + (source.y + start[1] * source.height - target.y - end[1] * target.height) ** 2;
  const starts = fixed.start ? [fixed.start] : cardinalPorts(source.shape);
  const ends = fixed.end ? [fixed.end] : cardinalPorts(target.shape);
  const candidates = starts.flatMap(start => ends.map(end => ({ start, end })));
  const best = candidates.reduce((a, b) => distance(b) < distance(a) ? b : a);
  const prior = preferred && candidates.find(pair => samePair(pair, preferred));
  return prior && distance(prior) <= distance(best) + Math.max(1, distance(best)) * 1e-10 ? prior : best;
}

/** Only routable edges take exterior lanes. Straight lines retain their declared geometry. */
function returnLanes(graph: Graph): Map<string, number> {
  const groups = new Map<string, { reverse: string; edges: Edge[] }>();
  const key = (source: string, target: string) => JSON.stringify([source, target]);
  for (const node of graph.nodes) for (const edge of node.edges) {
    if (edge.target === node.id || edge.kind === 'straight') continue;
    const direction = key(node.id, edge.target);
    const group = groups.get(direction);
    if (group) group.edges.push(edge);
    else groups.set(direction, { reverse: key(edge.target, node.id), edges: [edge] });
  }
  const lanes = new Map<string, number>();
  for (const { reverse, edges } of groups.values()) {
    if (!groups.has(reverse)) continue;
    edges.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    edges.forEach((edge, index) => lanes.set(edge.id, index + 1));
  }
  return lanes;
}

function choosePorts(edge: Edge, a: NodeGeometry, b: NodeGeometry, outsideLane?: number, preferred?: PortPair): PortPair {
  const fixed: Partial<PortPair> = {};
  if (edge.fixedStart && edge.start) fixed.start = fixedOutlinePort(a, a.shape, edge.start);
  if (edge.fixedEnd && edge.end) fixed.end = fixedOutlinePort(b, b.shape, edge.end);
  if (!outsideLane) return closestPorts(a, b, preferred, fixed);
  const dx = b.x + b.width / 2 - a.x - a.width / 2, dy = b.y + b.height / 2 - a.y - a.height / 2;
  const side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 2 : 0) : (dy > 0 ? 3 : 1);
  return { start: fixed.start ?? cardinalPorts(a.shape)[side],
    end: fixed.end ?? cardinalPorts(b.shape)[side], outsideLane };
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
    const next: PortSnapshot = new Map(), lanes = returnLanes(graph);
    for (const source of graph.nodes) for (const edge of source.edges) {
      // A self-loop has no relative node direction. Keep its explicit ports and outside route.
      if (source.id === edge.target) continue;
      const a = geometry.get(source.id), b = geometry.get(edge.target);
      if (!a || !b) continue;
      const preferred = this.pairs.get(edge.id) ?? (edge.start && edge.end ? { start: edge.start, end: edge.end } : undefined);
      next.set(edge.id, choosePorts(edge, a, b, lanes.get(edge.id), preferred));
    }
    const changed = next.size !== this.pairs.size || [...next].some(([id, pair]) => !this.pairs.has(id) || !samePair(pair, this.pairs.get(id)!));
    this.pairs = next;
    return changed;
  }
}

/** Save the settled base layout, never temporary expanded-card positions or sizes. */
export function graphWithAutomaticPorts(graph: Graph, geometry: Map<string, NodeGeometry>, preferred: PortSnapshot): Graph {
  const lanes = returnLanes(graph);
  return { ...graph, nodes: graph.nodes.map(source => ({ ...source, edges: source.edges.map(edge => {
    const a = geometry.get(source.id), b = geometry.get(edge.target);
    if (!a || !b || source.id === edge.target) return { ...edge };
    const pair = choosePorts(edge, a, b, lanes.get(edge.id), preferred.get(edge.id) ?? (edge.start && edge.end ? { start: edge.start, end: edge.end } : undefined));
    return { ...edge, start: [...pair.start], end: [...pair.end] };
  }) })) };
}
