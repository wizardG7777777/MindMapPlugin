import type { Edge, Graph, Point, Shape } from './model.ts';
import { fixedOutlinePort, nearestNodePort } from './edge-tools.ts';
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
    // An undirected record has a storage owner, but it is never a return trip.
    if (edge.direction === 'undirected' || edge.target === node.id || edge.kind === 'straight') continue;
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

type Attachment = { peer: NodeGeometry; edge: Edge; end: 'start' | 'end'; pair: PortPair };

const PORT_GAP = 24;

const faceNormals: Point[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const MIN_APPROACH_ANGLE = Math.PI / 8;

function contourSide([x, y]: Point) {
  return Math.abs(x - .5) > Math.abs(y - .5) ? (x > .5 ? 1 : 3) : (y > .5 ? 2 : 0);
}

/** Coordinate distinct incoming sources before spacing individual arrows on each face. */
function chooseIncomingFaces(box: NodeGeometry, ends: Attachment[]) {
  if (ends.length < 2) return;
  const byFace = faceNormals.map(() => new Map<NodeGeometry, Attachment[]>());
  const occupied = new Set<number>();
  for (const item of ends) {
    const side = contourSide(item.pair[item.end]);
    occupied.add(side);
    if (item.edge.direction === 'undirected' || item.end !== 'end' || item.peer === box) continue;
    const sources = byFace[side];
    const group = sources.get(item.peer) ?? [];
    group.push(item);
    sources.set(item.peer, group);
  }
  const ports = cardinalPorts(box.shape);
  for (const [side, sources] of byFace.entries()) {
    if (sources.size < 2) continue;
    const [nx, ny] = faceNormals[side];
    const approaches = Array.from(sources, ([source, items]) => {
      const dx = source.x + source.width / 2 - box.x - box.width / 2;
      const dy = source.y + source.height / 2 - box.y - box.height / 2;
      const angle = Math.atan2(nx * dy - ny * dx, nx * dx + ny * dy);
      const locked = items.some(({ edge, pair }) => edge.fixedEnd || pair.outsideLane);
      return { items, source, angle, locked };
    });
    // Preserve existing pins and return lanes, then give the most direct arrival
    // its original face. Source coordinates break angle ties independently of DOM order.
    approaches.sort((a, b) => Number(b.locked) - Number(a.locked) || Math.abs(a.angle) - Math.abs(b.angle)
      || a.source.x - b.source.x || a.source.y - b.source.y);
    const direct = approaches[0];
    for (const approach of approaches.slice(1)) {
      const { angle, items, locked } = approach;
      if (locked || Math.abs(angle) < MIN_APPROACH_ANGLE || Math.abs(angle - direct.angle) < MIN_APPROACH_ANGLE) continue;
      const adjacent = (side + Math.sign(angle) + 4) % 4;
      if (occupied.has(adjacent)) continue;
      const [ax, ay] = faceNormals[adjacent], end = ports[adjacent];
      // A candidate must be reachable from outside its face with the existing start.
      const facesSource = items.every(({ pair, peer: source }) =>
        ax * (source.x + pair.start[0] * source.width - box.x - end[0] * box.width) +
        ay * (source.y + pair.start[1] * source.height - box.y - end[1] * box.height) > 0);
      if (!facesSource) continue;
      for (const item of items) item.pair.end = end;
      occupied.add(adjacent);
    }
  }
}

/** Sample in graph units, projecting the bounding rectangle onto the actual outline.
 * Convex card shapes include sloped sides, rounded corners and circular arcs. */
function outlineCandidates(box: NodeGeometry, count: number): Point[] {
  const points: Point[] = [];
  const corners: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let side = 0; side < 4; side++) {
    const a = corners[side], b = corners[(side + 1) % 4];
    const steps = Math.max(Math.ceil((side % 2 ? box.height : box.width) / 4), count);
    for (let i = 0; i < steps; i++) {
      const x = (a[0] + (b[0] - a[0]) * i / steps) * box.width;
      const y = (a[1] + (b[1] - a[1]) * i / steps) * box.height;
      points.push(nearestNodePort(box, box.shape, { x, y }));
    }
  }
  return points;
}

export type OutlineAttachment = Pick<Attachment,'end'|'pair'> & {edge:Pick<Edge,'id'|'fixedStart'|'fixedEnd'>};

function pinned({edge, end}: OutlineAttachment) {
  return end === 'start' ? edge.fixedStart : edge.fixedEnd;
}

/** On a small circle, displacing just the last crowded end can send a
 * return lane to the opposite side. Preserve angular order and share
 * displacement between neighbours, including across the -π / π seam. */
function spreadRing(box:NodeGeometry,ends:OutlineAttachment[],gap:number){
  const turn=2*Math.PI;
  const radius=box.width*.49;
  const spacing=Math.min(turn/ends.length,2*Math.asin(Math.min(1,gap/(2*radius))));
  const ring=ends.map(item=>{
    const [x,y]=item.pair[item.end];
    return {item,angle:Math.atan2(y-.5,x-.5)};
  }).sort((a,b)=>a.angle-b.angle||(a.item.edge.id<b.item.edge.id?-1:1));
  // Cut in the widest unoccupied interval, then fit ordered angles by
  // pooling adjacent conflicts. Subtract the minimum gap before fitting.
  let cut=0,widest=ring[0].angle+turn-ring.at(-1)!.angle;
  for(let i=1;i<ring.length;i++){
    const space=ring[i].angle-ring[i-1].angle;
    if(space>widest){cut=i;widest=space}
  }
  const blocks:{sum:number;count:number}[]=[];
  for(let i=0;i<ring.length;i++){
    const index=i+cut;
    const part={sum:ring[index%ring.length].angle+(index>=ring.length?turn:0)-i*spacing,count:1};
    while(blocks.length){
      const prev=blocks.at(-1)!;
      if(prev.sum/prev.count<=part.sum/part.count)break;
      part.sum+=prev.sum;part.count+=prev.count;blocks.pop();
    }
    blocks.push(part);
  }
  const first=blocks[0],last=blocks.at(-1)!;
  const center=(first.sum/first.count+last.sum/last.count)/2;
  const half=Math.max(0,(turn-ring.length*spacing)/2);
  let i=0;
  for(const block of blocks){
    const start=Math.max(center-half,Math.min(center+half,block.sum/block.count));
    for(let j=0;j<block.count;j++,i++){
      const {item}=ring[(i+cut)%ring.length],theta=start+i*spacing;
      item.pair[item.end]=[.5+.49*Math.cos(theta),.5+.49*Math.sin(theta)];
    }
  }
}

/** The caller supplies a symbol-sized spacing for charts with small circular marks. */
export function spreadAttachments(box: NodeGeometry, ends: OutlineAttachment[], gap=PORT_GAP,radial=false) {
  if (ends.length < 2) return;
  const occupied: Point[] = [], automatic: OutlineAttachment[] = [], crowded: OutlineAttachment[] = [];
  for (const item of ends) {
    if (pinned(item)) occupied.push(item.pair[item.end]);
    else automatic.push(item);
  }
  if(radial&&box.shape==='circle'&&box.width===box.height&&!occupied.length)return spreadRing(box,automatic,gap);
  const distance = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * box.width, (a[1] - b[1]) * box.height);
  automatic.sort((a, b) => a.edge.id < b.edge.id ? -1 : a.edge.id > b.edge.id ? 1 : 0);
  for (const item of automatic) {
    const port = item.pair[item.end];
    if (occupied.some(p => distance(p, port) < gap)) crowded.push(item);
    else occupied.push(port);
  }
  if (!crowded.length) return;
  const slots = outlineCandidates(box, ends.length).map(point => ({
    point, clearance: occupied.reduce((min, p) => Math.min(min, distance(p, point)), Infinity),
  }));
  for (const item of crowded) {
    const origin = item.pair[item.end];
    let best = slots[0], bestCost = Infinity, bestClearance = -1;
    for (const slot of slots) {
      const clearance = Math.min(gap, slot.clearance), cost = distance(origin, slot.point);
      // Use the same world-facing tie break at both ends of parallel edges so their
      // displaced paths do not cross merely because opposite sides run in reverse.
      const tied = Math.abs(cost - bestCost) < 1e-7;
      const first = slot.point[1] < best.point[1] || (slot.point[1] === best.point[1] && slot.point[0] > best.point[0]);
      if (clearance > bestClearance || (clearance === bestClearance && (tied ? first : cost < bestCost))) {
        best = slot; bestCost = cost; bestClearance = clearance;
      }
    }
    item.pair[item.end] = best.point;
    for (const slot of slots) slot.clearance = Math.min(slot.clearance, distance(best.point, slot.point));
  }
}

/** Keep every spaced slot on its face. Match left/right slots by world Y and
 * top/bottom slots by world X, regardless of which node owns the edge. */
function orderFacePorts(box: NodeGeometry, ends: Attachment[]) {
  if (ends.length < 2) return;
  const faces = faceNormals.map(() => [] as Attachment[]);
  for (const item of ends) {
    if (pinned(item) || item.peer === box || item.pair.outsideLane) continue;
    faces[contourSide(item.pair[item.end])].push(item);
  }
  for (const [side, group] of faces.entries()) {
    if (group.length < 2) continue;
    const axis = side % 2;
    const position = ({peer, edge, end, pair}: Attachment) => {
      // Use a fixed opposite endpoint when present. Depending on the peer's
      // automatic slot here would make the result sensitive to traversal order.
      const fixed = end === 'start' ? edge.fixedEnd && pair.end : edge.fixedStart && pair.start;
      const fraction = fixed?.[axis] ?? .5;
      return axis === 1 ? peer.y + peer.height * fraction : peer.x + peer.width * fraction;
    };
    // Stable ties preserve the existing order of parallel edges at both ends.
    group.sort((a, b) => a.pair[a.end][axis] - b.pair[b.end][axis]);
    const slots = group.map(item => item.pair[item.end]);
    group.sort((a, b) => position(a) - position(b));
    group.forEach((item, i) => { item.pair[item.end] = slots[i]; });
  }
}

function allocatePorts(graph: Graph, geometry: Map<string, NodeGeometry>, previous: PortSnapshot): PortSnapshot {
  const pairs: PortSnapshot = new Map(), lanes = returnLanes(graph);
  const endsByNode = new Map<string, Attachment[]>();
  for (const source of graph.nodes) for (const edge of source.edges) {
    const a = geometry.get(source.id), b = geometry.get(edge.target);
    if (!a || !b) continue;
    const preferred = previous.get(edge.id) ?? (edge.start && edge.end ? { start: edge.start, end: edge.end } : undefined);
    const loopPort = (end: 'start' | 'end') => {
      const point = edge[end];
      if (!point) return cardinalPorts(a.shape)[end === 'start' ? 1 : 3];
      if (end === 'start' ? edge.fixedStart : edge.fixedEnd) return fixedOutlinePort(a, a.shape, point);
      return nearestNodePort(a, a.shape, { x: a.width * point[0], y: a.height * point[1] });
    };
    const pair = source.id === edge.target
      ? { start: loopPort('start'), end: loopPort('end') }
      : choosePorts(edge, a, b, lanes.get(edge.id), preferred);
    pairs.set(edge.id, pair);
    for (const end of ['start', 'end'] as const) {
      const id = end === 'start' ? source.id : edge.target;
      const ends = endsByNode.get(id) ?? [];
      ends.push({ peer: end === 'start' ? b : a, edge, end, pair });
      endsByNode.set(id, ends);
    }
  }
  for (const [id, ends] of endsByNode) chooseIncomingFaces(geometry.get(id)!, ends);
  for (const [id, ends] of endsByNode) {
    const box = geometry.get(id)!;
    spreadAttachments(box, ends);
    orderFacePorts(box, ends);
  }
  return pairs;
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
    const next = allocatePorts(graph, geometry, this.pairs);
    const changed = next.size !== this.pairs.size || [...next].some(([id, pair]) => !this.pairs.has(id) || !samePair(pair, this.pairs.get(id)!));
    this.pairs = next;
    return changed;
  }
}

/** Save the settled base layout, never temporary expanded-card positions or sizes. */
export function graphWithAutomaticPorts(graph: Graph, geometry: Map<string, NodeGeometry>, preferred: PortSnapshot): Graph {
  const pairs = allocatePorts(graph, geometry, preferred);
  return { ...graph, nodes: graph.nodes.map(source => ({ ...source, edges: source.edges.map(edge => {
    const pair = pairs.get(edge.id);
    // Self-loop coordinates are the original candidate positions. Reopen derives the
    // same spacing from them, even when the source is a legacy loop with explicit ports.
    if (!pair || source.id === edge.target) return { ...edge };
    return { ...edge, start: [...pair.start], end: [...pair.end] };
  }) })) };
}
