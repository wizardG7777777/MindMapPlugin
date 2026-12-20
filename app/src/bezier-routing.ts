import type { Edge, Graph } from './model.ts';
import type { Position } from './node-position.ts';

/** Lane values are relative to travel direction, so reciprocal positive lanes occupy
 * opposite sides. Stable edge IDs prevent a redraw or source reorder from swapping arcs.
 */
export function bezierLanes(graph: Graph): Map<string, number> {
  return bezierLayout(graph).lanes;
}

export function bezierLayout(graph: Graph) {
  return connectionLanes(graph.nodes.flatMap(source=>source.edges
    .filter(e=>e.kind==='bezier').map(edge=>({...edge,source:source.id}))));
}

type Link=Pick<Edge,'id'|'target'|'direction'> & {source:string};
/** Both card and quantitative charts reserve the centre for neutral links. */
export function connectionLanes(links:readonly Link[]) {
  const mixed = new Set<string>();
  const groups = new Map<string, { forward: Link[]; reverse: Link[]; neutral: { edge: Link; sign: number }[] }>();
  for (const edge of links) {
    if (edge.target === edge.source) continue;
    const forward = edge.source < edge.target;
    const key = JSON.stringify(forward ? [edge.source, edge.target] : [edge.target, edge.source]);
    let group = groups.get(key);
    if (!group) { group = { forward: [], reverse: [], neutral: [] }; groups.set(key, group); }
    if (edge.direction === 'undirected') group.neutral.push({ edge, sign: forward ? 1 : -1 });
    else group[forward ? 'forward' : 'reverse'].push(edge);
  }
  const lanes = new Map<string, number>();
  for (const group of groups.values()) {
    // Center undirected lanes in canonical node order. Convert to path-relative signs
    // only after allocation, so swapping endpoints never moves another curve.
    const count = group.neutral.length;
    group.neutral.sort((a, b) => a.edge.id < b.edge.id ? -1 : a.edge.id > b.edge.id ? 1 : 0);
    group.neutral.forEach(({ edge, sign }, i) => lanes.set(edge.id, (i - (count - 1) / 2) * sign || 0));
    const reciprocal = !!group.forward.length && !!group.reverse.length;
    for (const edges of [group.forward, group.reverse]) {
      edges.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      edges.forEach((edge, index) => {
        if (count) mixed.add(edge.id);
        lanes.set(edge.id, count ? index + (count + 1) / 2 : reciprocal ? index + 1 : index - (edges.length - 1) / 2);
      });
    }
  }
  return { lanes, mixed };
}

const middle = (a: Position, b: Position): Position => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const coord = (p: Position) => `${p.x},${p.y}`;

/** Split the cubic at its midpoint. Mixed groups splay directed curves at
 * the shared ports so arrows do not appear to belong to the neutral line. */
export function separatedBezier(start: Position, first: Position, second: Position, end: Position, lane: number, splay = false): string {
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
  const handle = (port: Position, control: Position) => {
    if (!splay) return control;
    const reach = Math.hypot(control.x - port.x, control.y - port.y);
    const delta = Math.sign(offset) * Math.min(reach, Math.abs(offset) * .85);
    // Slide parallel to the side, preserving the outward component.
    return control.x === port.x ? { x: control.x + normal.x * delta, y: control.y }
      : { x: control.x, y: control.y + normal.y * delta };
  };
  return `M${coord(start)} C${coord(handle(start, a))} ${coord(shift(d))} ${coord(center)} C${coord(shift(e))} ${coord(handle(end, c))} ${coord(end)}`;
}
