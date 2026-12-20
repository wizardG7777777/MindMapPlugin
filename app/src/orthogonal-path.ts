import type { Bounds, Position } from './node-position.ts';

const normals = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const distance = (a: Position, b: Position) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const inside = (p: Position, box: Bounds) => p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;

/** Remove redundant straight-through vertices, never hide a reversal by erasing it. */
export function simplifyOrthogonal(points: Position[]): Position[] {
  const result: Position[] = [];
  for (const point of points) {
    if (result.length && distance(result.at(-1)!, point) < 1e-9) continue;
    while (result.length > 1) {
      const a = result.at(-2)!, b = result.at(-1)!;
      const straight = (a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y);
      const forward = (b.x - a.x) * (point.x - b.x) + (b.y - a.y) * (point.y - b.y) > 0;
      if (!straight || !forward) break;
      result.pop();
    }
    result.push(point);
  }
  return result;
}

function crossesBox(a: Position, b: Position, box: Bounds): boolean {
  return a.x === b.x
    ? a.x > box.x && a.x < box.x + box.width && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height
    : a.y > box.y && a.y < box.y + box.height && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width;
}

/** A small visibility grid around the two endpoint cards, with direction-aware routing.
 * Fixed exit stubs plus an averaged bend can retrace themselves. Here each consecutive
 * segment must go forward or turn 90 degrees, including the final approach to the port.
 * This is endpoint routing, not avoidance of unrelated cards elsewhere in the graph.
 */
export function orthogonalPoints(start: Position, end: Position, source: Bounds, target: Bounds, sourceSide: number, targetSide: number, avoid:Bounds[]=[]): Position[] {
  const separation = Math.max(target.x - source.x - source.width, source.x - target.x - target.width,
    target.y - source.y - source.height, source.y - target.y - target.height);
  const gap = separation > 0 ? Math.min(32, separation / 3) : 32;
  const exit = (p: Position, box: Bounds, side: number) => [
    { x: p.x, y: box.y - gap }, { x: box.x + box.width + gap, y: p.y },
    { x: p.x, y: box.y + box.height + gap }, { x: box.x - gap, y: p.y },
  ][side];
  const a = exit(start, source, sourceSide), b = exit(end, target, targetSide);
  const sorted = (values: number[]) => [...new Set(values)].sort((x, y) => x - y);
  // Quantitative plots can supply nearby marks as additional obstacles.
  // Bound grid growth on dense plots and leave the original card grid unchanged.
  const extra=avoid.filter(box=>!inside(a,box)&&!inside(b,box)&&
    box.x<=Math.max(a.x,b.x)+gap&&box.x+box.width>=Math.min(a.x,b.x)-gap&&
    box.y<=Math.max(a.y,b.y)+gap&&box.y+box.height>=Math.min(a.y,b.y)-gap).slice(0,8);
  const xs = sorted([a.x, b.x, (a.x + b.x) / 2, source.x - gap, source.x + source.width + gap, target.x - gap, target.x + target.width + gap,...extra.flatMap(s=>[s.x,s.x+s.width])]);
  const ys = sorted([a.y, b.y, (a.y + b.y) / 2, source.y - gap, source.y + source.height + gap, target.y - gap, target.y + target.height + gap,...extra.flatMap(s=>[s.y,s.y+s.height])]);
  const points = ys.flatMap(y => xs.map(x => ({ x, y })));
  // A floating expanded card can cover an endpoint. Its covered connection may run
  // underneath it, while ordinary disjoint endpoint cards remain obstacles.
  const obstacles = [source, target,...extra].filter(box => !inside(a, box) && !inside(b, box));
  const adjacency = points.map((point, index) => normals.map((_, direction) => {
    const x = index % xs.length, y = Math.floor(index / xs.length);
    const nx = x + normals[direction].x, ny = y + normals[direction].y;
    if (nx < 0 || nx >= xs.length || ny < 0 || ny >= ys.length) return -1;
    const next = ny * xs.length + nx;
    return obstacles.some(box => crossesBox(point, points[next], box)) ? -1 : next;
  }));
  const indexOf = (p: Position) => ys.indexOf(p.y) * xs.length + xs.indexOf(p.x);
  const first = indexOf(a) * 4 + sourceSide, last = indexOf(b), arrival = (targetSide + 2) % 4;
  const costs = Array(points.length * 4).fill(Infinity) as number[];
  const previous = Array(points.length * 4).fill(-1) as number[];
  const pending = new Set<number>([first]);
  costs[first] = 0;
  let best = -1, bestCost = Infinity;
  while (pending.size) {
    let current = -1;
    for (const candidate of pending) if (current < 0 || costs[candidate] < costs[current]) current = candidate;
    pending.delete(current);
    if (costs[current] >= bestCost) continue;
    const index = Math.floor(current / 4), heading = current % 4;
    if (index === last && heading !== targetSide) {
      const total = costs[current] + (heading === arrival ? 0 : 24);
      if (total < bestCost) { best = current; bestCost = total; }
    }
    for (let direction = 0; direction < 4; direction++) {
      if (direction === (heading + 2) % 4) continue;
      const next = adjacency[index][direction];
      if (next < 0) continue;
      const state = next * 4 + direction;
      const cost = costs[current] + distance(points[index], points[next]) + (direction === heading ? 0 : 24);
      if (cost >= costs[state]) continue;
      costs[state] = cost; previous[state] = current; pending.add(state);
    }
  }
  if (best < 0 && extra.length) return orthogonalPoints(start,end,source,target,sourceSide,targetSide);
  if (best < 0) throw new Error('无法规划端点折线路径。');
  const route: Position[] = [];
  for (let current = best; current >= 0; current = previous[current]) route.push(points[Math.floor(current / 4)]);
  return simplifyOrthogonal([start, ...route.reverse(), end]);
}
