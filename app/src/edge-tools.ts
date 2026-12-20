import type { Direction, Edge, Graph, GraphNode, Point, Shape } from './model.ts';
import type { Bounds, Position, Size } from './node-position.ts';
import { orthogonalPoints } from './orthogonal-path.ts';
import { separatedBezier } from './bezier-routing.ts';

export const ARROW_SIZE = 16;
export const LINE_KINDS: { value: Edge['kind']; label: string }[] = [
  { value: 'bezier', label: '贝塞尔曲线' }, { value: 'orthogonal', label: '折线' }, { value: 'straight', label: '直线' },
];
export interface Endpoint { nodeId: string; point: Point }
export interface ConnectionDraft { direction?: Direction; kind: Edge['kind']; start: Endpoint | null }
export function findEdge(graph: Graph, id: string | null): { source: GraphNode; edge: Edge } | undefined {
  for (const source of graph.nodes) {
    const edge = source.edges.find(e => e.id === id);
    if (edge) return { source, edge };
  }
}
export function changeEdgeKind(graph: Graph, id: string, kind: Edge['kind']): Edge['kind'] | null {
  const found = findEdge(graph, id);
  if (!found || found.edge.kind === kind) return null;
  const previous = found.edge.kind; found.edge.kind = kind; return previous;
}
/** Storage ownership determines endpoint order, not reachability. Yield loops once. */
export function* connectionsFrom(graph: Graph, id: string) {
  for (const source of graph.nodes) for (const edge of source.edges) {
    if (source.id === id) yield { edge, neighbor: edge.target };
    else if (edge.direction === 'undirected' && edge.target === id) yield { edge, neighbor: source.id };
  }
}

export type DirectionChoice = Direction | 'reverse';
export interface DirectionChange { previous: Direction; index: number; reversed: boolean }

function flip(source: GraphNode, target: GraphNode, edge: Edge, index: number) {
  if (source !== target) {
    source.edges.splice(source.edges.indexOf(edge), 1);
    target.edges.splice(index, 0, edge);
    edge.target = source.id;
  }
  const { start, end, fixedStart, fixedEnd } = edge;
  if (fixedEnd) edge.fixedStart = true; else delete edge.fixedStart;
  if (fixedStart) edge.fixedEnd = true; else delete edge.fixedEnd;
  if (end) edge.start = end; else delete edge.start;
  if (start) edge.end = start; else delete edge.end;
}

export function changeDirection(graph: Graph, id: string, choice: DirectionChoice): DirectionChange | null {
  const found = findEdge(graph, id);
  if (!graph.format || !found || !found.edge.direction || found.edge.direction === choice) return null;
  const { source, edge } = found;
  const target = graph.nodes.find(n => n.id === edge.target);
  if (!target) return null;
  const change = { previous: found.edge.direction, index: source.edges.indexOf(edge), reversed: choice === 'reverse' };
  if (change.reversed) flip(source, target, edge, target.edges.length);
  edge.direction = choice === 'undirected' ? 'undirected' : 'directed';
  return change;
}

export function undoDirection(graph: Graph, id: string, change: DirectionChange): boolean {
  const found = findEdge(graph, id);
  if (!found) return false;
  const { source, edge } = found;
  const target = graph.nodes.find(n => n.id === edge.target);
  if (!target) return false;
  if (change.reversed) flip(source, target, edge, change.index);
  edge.direction = change.previous;
  return true;
}

export type EdgeEnd = 'start' | 'end';
export interface Reconnection {
  end: EdgeEnd;
  previousNode: string;
  previousIndex: number;
  start?: Point;
  finish?: Point;
  fixedStart?: true;
  fixedEnd?: true;
}
/** A drop on the same node moves just the attachment; a different node reconnects the edge. */
export function reconnectEdge(graph: Graph, id: string, end: EdgeEnd, nodeId: string, point?: Point): Reconnection | null {
  const found = findEdge(graph, id), node = graph.nodes.find(item => item.id === nodeId);
  if (!found || !node) return null;
  const { source, edge } = found;
  const previousNode = end === 'start' ? source.id : edge.target;
  const fixed = end === 'start' ? 'fixedStart' : 'fixedEnd';
  if (previousNode === nodeId && (!point || (edge[fixed] && edge[end]?.every((v, i) => Math.abs(v - point[i]) < 1e-7)))) return null;
  const previousIndex = source.edges.indexOf(edge);
  const previous = { end, previousNode, previousIndex, start: edge.start, finish: edge.end, fixedStart: edge.fixedStart, fixedEnd: edge.fixedEnd };
  if (end === 'start' && previousNode !== nodeId) {
    source.edges.splice(previousIndex, 1);
    node.edges.push(edge);
  } else if (end === 'end') {
    edge.target = nodeId;
  }
  if (!edge.fixedStart) delete edge.start;
  if (!edge.fixedEnd) delete edge.end;
  if (point) { edge[end] = [...point]; edge[fixed] = true; }
  else { delete edge[end]; delete edge[fixed]; }
  return previous;
}
export function undoReconnect(graph: Graph, id: string, change: Reconnection): boolean {
  const found = findEdge(graph, id), previous = graph.nodes.find(n => n.id === change.previousNode);
  if (!found || !previous) return false;
  const { source, edge } = found;
  if (change.end === 'start' && source !== previous) {
    source.edges.splice(source.edges.indexOf(edge), 1);
    previous.edges.splice(change.previousIndex, 0, edge);
  } else if (change.end === 'end') {
    edge.target = previous.id;
  }
  if (change.fixedStart) edge.fixedStart = true; else delete edge.fixedStart;
  if (change.fixedEnd) edge.fixedEnd = true; else delete edge.fixedEnd;
  if (change.start) edge.start = change.start; else delete edge.start;
  if (change.finish) edge.end = change.finish; else delete edge.end;
  return true;
}
export function connectEndpoint(graph: Graph, draft: ConnectionDraft, endpoint: Endpoint, id: () => string):
  { draft: ConnectionDraft | null; created?: { source: GraphNode; edge: Edge } } {
  const valid = (end: Endpoint) => graph.nodes.some(n => n.id === end.nodeId)
    && end.point.length === 2 && end.point.every(value => Number.isFinite(value) && value >= 0 && value <= 1);
  if (!valid(endpoint) || (draft.start && !valid(draft.start))) return { draft: null };
  if (!draft.start) return { draft: { ...draft, start: { nodeId: endpoint.nodeId, point: [...endpoint.point] } } };
  const source = graph.nodes.find(n => n.id === draft.start!.nodeId)!;
  const edge: Edge = { id: id(), target: endpoint.nodeId, kind: draft.kind, label: '', start: [...draft.start.point], end: [...endpoint.point] };
  if (graph.format) edge.direction = draft.direction ?? graph.defaultDirection ?? 'directed';
  if (graph.nodes.some(n => n.id === edge.id || n.edges.some(e => e.id === edge.id))) throw new Error('连线标识重复。');
  source.edges.push(edge);
  return { draft: null, created: { source, edge } };
}

const distance2 = (a: Position, b: Position) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
function nearestSegment(point: Position, a: Position, b: Position): Position {
  const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
  const t = squared ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared)) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}
/** Project each click onto the visible outline rather than replacing it with a side midpoint. */
export function nearestNodePort(size: Size, shape: Shape, point: Position, expanded = false): Point {
  const { width: w, height: h } = size;
  if (expanded) shape = 'round-rect';
  let candidates: Position[] = [];
  const polygon = (points: Position[]) => points.map((a, i) => nearestSegment(point, a, points[(i + 1) % points.length]));
  if (shape === 'circle') {
    const dx = point.x - w / 2, dy = point.y - h / 2, angle = dx || dy ? Math.atan2(dy / h, dx / w) : 0;
    candidates = [{ x: w / 2 + Math.cos(angle) * w * .49, y: h / 2 + Math.sin(angle) * h * .49 }];
  } else if (shape === 'diamond') candidates = polygon([{ x: w / 2, y: h * .01 }, { x: w * .99, y: h / 2 }, { x: w / 2, y: h * .99 }, { x: w * .01, y: h / 2 }]);
  else if (shape === 'parallelogram') candidates = polygon([{ x: w * .19, y: h * .01 }, { x: w * .99, y: h * .01 }, { x: w * .81, y: h * .99 }, { x: w * .01, y: h * .99 }]);
  else if (shape === 'rect') candidates = polygon([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]);
  else {
    const r = Math.min(14, w / 2, h / 2);
    candidates = [
      nearestSegment(point, { x: r, y: 0 }, { x: w - r, y: 0 }),
      nearestSegment(point, { x: w, y: r }, { x: w, y: h - r }),
      nearestSegment(point, { x: w - r, y: h }, { x: r, y: h }),
      nearestSegment(point, { x: 0, y: h - r }, { x: 0, y: r }),
    ];
    for (const [x, y, min] of [[w - r, r, -Math.PI / 2], [w - r, h - r, 0], [r, h - r, Math.PI / 2], [r, r, Math.PI]]) {
      let angle = Math.atan2(point.y - y, point.x - x);
      if (min >= Math.PI / 2 && angle < 0) angle += Math.PI * 2;
      angle = Math.max(min, Math.min(min + Math.PI / 2, angle));
      candidates.push({ x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r });
    }
  }
  const nearest = candidates.reduce((best, next) => distance2(point, next) < distance2(point, best) ? next : best);
  return [Math.max(0, Math.min(1, nearest.x / w)), Math.max(0, Math.min(1, nearest.y / h))];
}

export function outlineContains(size: Size, shape: Shape, [u, v]: Point): boolean {
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  const x = u - .5, y = v - .5;
  if (shape === 'circle') return x * x + y * y <= .49 ** 2;
  if (shape === 'diamond') return Math.abs(x) + Math.abs(y) <= .49;
  if (shape === 'parallelogram') return Math.abs(y) <= .49 && Math.abs(x + y * .18 / .98) <= .4;
  if (shape === 'rect') return true;
  const r = Math.min(14, size.width / 2, size.height / 2);
  const dx = Math.max(0, Math.abs(x) * size.width - (size.width / 2 - r));
  const dy = Math.max(0, Math.abs(y) * size.height - (size.height / 2 - r));
  return dx * dx + dy * dy <= r * r;
}

/** Preserve the bearing in local proportions when a fixed anchor's outline changes. */
export function fixedOutlinePort(size: Size, shape: Shape, point: Point): Point {
  const projected = nearestNodePort(size, shape, { x: point[0] * size.width, y: point[1] * size.height });
  if (point.every((v, i) => Math.abs(v - projected[i]) < 1e-7)) return point;
  const dx = point[0] - .5, dy = point[1] - .5, radius = Math.max(Math.abs(dx), Math.abs(dy));
  if (!radius) return projected;
  let lo = 0, hi = .5 / radius;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (outlineContains(size, shape, [.5 + dx * mid, .5 + dy * mid])) lo = mid;
    else hi = mid;
  }
  return [.5 + dx * lo, .5 + dy * lo];
}

function side(point: Position, box: Bounds): number {
  const dx = (point.x - box.x - box.width / 2) / box.width;
  const dy = (point.y - box.y - box.height / 2) / box.height;
  return Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0;
}
const normals = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const add = (point: Position, normal: Position, length: number): Position => ({ x: point.x + normal.x * length, y: point.y + normal.y * length });
const coord = (p: Position) => `${p.x},${p.y}`;
export function polyline(points: Position[], rounded: boolean, maxRadius=24): string {
  const clean = points.filter((p, i) => !i || distance2(p, points[i - 1]) > .0001);
  let path = `M${coord(clean[0])}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const before = clean[i - 1], corner = clean[i], after = clean[i + 1];
    if (!rounded) { path += ` L${coord(corner)}`; continue; }
    const a = Math.sqrt(distance2(before, corner)), b = Math.sqrt(distance2(after, corner)), r = Math.min(maxRadius, a / 3, b / 3);
    const entry = { x: corner.x + (before.x - corner.x) * r / a, y: corner.y + (before.y - corner.y) * r / a };
    const exit = { x: corner.x + (after.x - corner.x) * r / b, y: corner.y + (after.y - corner.y) * r / b };
    path += ` L${coord(entry)} Q${coord(corner)} ${coord(exit)}`;
  }
  return `${path} L${coord(clean.at(-1)!)}`;
}
/** A single wide cubic turns almost entirely inside the arrowhead. Keep
 * a short normal approach at both ports and join two arcs on the outer rail.
 * S mirrors the first shoulder through the midpoint for a smooth join. */
function exteriorBezier(start: Position, end: Position, a: Position, b: Position, normal: Position) {
  const from = add(start, normal, ARROW_SIZE), to = add(end, normal, ARROW_SIZE);
  const lerp = (p: Position, q: Position, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  // Bound the bend length on long spans. Leave some rise for the middle of the arch.
  const shoulder = lerp(a, b, Math.min(.25, 64 / Math.sqrt(distance2(a, b))));
  const center = lerp(a, b, .5);
  const first = lerp(from, a, 2 / 3), last = lerp(to, b, 2 / 3);
  return joinedBezier(start,from,first,shoulder,center,last,to,end);
}

/** Two smooth shoulders with straight exit and arrival stubs. The stubs carry
 * the arrowhead and can follow different normals on circular endpoints. */
export function joinedBezier(start:Position,from:Position,first:Position,shoulder:Position,center:Position,last:Position,to:Position,end:Position) {
  return `M${coord(start)} L${coord(from)} C${coord(first)} ${coord(shoulder)} ${coord(center)} S${coord(last)} ${coord(to)} L${coord(end)}`;
}

export function edgePath(kind: Edge['kind'], start: Position, end: Position, source: Bounds, target: Bounds, self: boolean, lane = 0, outsideLane = 0, splay = false, avoid:Bounds[]=[]): string {
  const sourceSide = side(start, source), targetSide = side(end, target);
  if (self) {
    // A same-node connection must leave the card to stay visible, including the straight preset.
    const gap = 48, left = source.x - gap, right = source.x + source.width + gap, top = source.y - gap, bottom = source.y + source.height + gap;
    const exits = (p: Position) => [{ x: p.x, y: top }, { x: right, y: p.y }, { x: p.x, y: bottom }, { x: left, y: p.y }];
    const corners = [{ x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }];
    const points = [start, exits(start)[sourceSide]];
    let current = sourceSide;
    do { points.push(corners[current]); current = (current + 1) % 4; } while (current !== targetSide);
    points.push(exits(end)[targetSide], end);
    return polyline(points, kind === 'bezier');
  }
  if (kind === 'straight') return `M${coord(start)} L${coord(end)}`;
  if (outsideLane && sourceSide === targetSide) {
    // The split curve reaches its rail, unlike the old cubic whose peak fell short.
    const gap = (kind === 'bezier' ? 56 : 64) + (outsideLane - 1) * 32;
    const rail = [Math.min(source.y, target.y) - gap,
      Math.max(source.x + source.width, target.x + target.width) + gap,
      Math.max(source.y + source.height, target.y + target.height) + gap, Math.min(source.x, target.x) - gap][sourceSide];
    const outside = (p: Position) => sourceSide % 2 ? { x: rail, y: p.y } : { x: p.x, y: rail };
    const a = outside(start), b = outside(end);
    if (distance2(a, b) > 1) {
      if (kind === 'bezier') return exteriorBezier(start, end, a, b, normals[sourceSide]);
      return polyline([start, a, b, end], true);
    }
  }
  if (kind === 'orthogonal') return polyline(orthogonalPoints(start, end, source, target, sourceSide, targetSide, avoid), false);
  const distance = Math.sqrt(distance2(start, end));
  const reach = lane ? Math.min(120, Math.max(1, distance / 3)) : Math.max(32, Math.min(120, distance / 3));
  const a = add(start, normals[sourceSide], reach), b = add(end, normals[targetSide], reach);
  return separatedBezier(start, a, b, end, lane, splay);
}
