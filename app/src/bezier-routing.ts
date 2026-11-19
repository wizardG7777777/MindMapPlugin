import type { Edge, Graph } from './model.ts';
import type { Position } from './node-position.ts';

/** Lane values are relative to travel direction, so reciprocal positive lanes occupy
 * opposite sides. Stable edge IDs prevent a redraw or source reorder from swapping arcs.
 */
export function bezierLanes(graph: Graph): Map<string, number> {
  const groups = new Map<string, { forward: Edge[]; reverse: Edge[] }>();
  for (const source of graph.nodes) for (const edge of source.edges) {
    if (edge.kind !== 'bezier' || edge.target === source.id) continue;
    const forward = source.id < edge.target;
    const key = JSON.stringify(forward ? [source.id, edge.target] : [edge.target, source.id]);
    let group = groups.get(key);
    if (!group) { group = { forward: [], reverse: [] }; groups.set(key, group); }
    group[forward ? 'forward' : 'reverse'].push(edge);
  }
  const lanes = new Map<string, number>();
  for (const group of groups.values()) {
    const reciprocal = !!group.forward.length && !!group.reverse.length;
    for (const edges of [group.forward, group.reverse]) {
      edges.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      edges.forEach((edge, index) => lanes.set(edge.id, reciprocal ? index + 1 : index - (edges.length - 1) / 2));
    }
  }
  return lanes;
}

const middle = (a: Position, b: Position): Position => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const coord = (p: Position) => `${p.x},${p.y}`;

/** Split the original cubic at its midpoint, bow the middle outward, and retain
 * the original endpoint tangents. Both halves share a tangent at their junction.
 */
export function separatedBezier(start: Position, first: Position, second: Position, end: Position, lane: number): string {
  if (!lane) return `M${coord(start)} C${coord(first)} ${coord(second)} ${coord(end)}`;
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const dx = distance > .001 ? end.x - start.x : second.x - first.x;
  const dy = distance > .001 ? end.y - start.y : second.y - first.y;
  const length = Math.hypot(dx, dy);
  const normal = length > .001 ? { x: -dy / length, y: dx / length } : { x: 0, y: 1 };
  const offset = Math.max(24, Math.min(88, distance * .15)) * lane;
  const shift = (point: Position) => ({ x: point.x + normal.x * offset, y: point.y + normal.y * offset });
  const a = middle(start, first), b = middle(first, second), c = middle(second, end);
  const d = middle(a, b), e = middle(b, c), center = shift(middle(d, e));
  return `M${coord(start)} C${coord(a)} ${coord(shift(d))} ${coord(center)} C${coord(shift(e))} ${coord(c)} ${coord(end)}`;
}
