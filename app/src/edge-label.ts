import { findEdge } from './edge-tools.ts';
import { LIMITS, length, normalize, truncate, type Graph } from './model.ts';
import type { Bounds, Position, Size } from './node-position.ts';

/** Empty text is valid. A label edit never replaces the edge or changes its endpoints. */
export function changeEdgeLabel(graph: Graph, id: string, value: string): string | null {
  const found = findEdge(graph, id), next = normalize(value);
  if (!found || length(next) > LIMITS.label || found.edge.label === next) return null;
  const previous = found.edge.label;
  found.edge.label = next;
  return previous;
}

export function pasteEdgeLabel(value: string, start: number, end: number, pasted: string) {
  const before = value.slice(0, start), after = value.slice(end);
  const insertion = truncate(pasted, Math.max(0, LIMITS.label - length(before + after)));
  return { value: before + insertion + after, caret: before.length + insertion.length };
}

export interface PathMeasure {
  getTotalLength(): number;
  getPointAtLength(distance: number): Position;
}
export interface LabelPlacement extends Position { fraction: number; overlaps: boolean }
export interface LabelBox extends LabelPlacement, Size { leaderX?:number;leaderY?:number }

/** Try the middle of the measured path first. Both cards and data points
 * use the same alternating arc-length samples, never the chord midpoint. */
export function* edgeLabelFractions(total:number) {
  const steps = Math.max(32,Math.min(512,Math.ceil(total/8)));
  yield .5;
  for(let i=1;i<=steps;i++){
    yield .5-i/(2*steps);
    yield .5+i/(2*steps);
  }
}

/** Use the rendered path's arc length, including reciprocal curves, bends and self loops. */
export function placeEdgeLabel(path: PathMeasure, size: Size, obstacles: Bounds[], previous?: number): LabelPlacement {
  const total = path.getTotalLength();
  const at = (fraction: number) => {
    const point = path.getPointAtLength(total * fraction);
    const x = point.x - size.width / 2, y = point.y - size.height / 2;
    const overlap = obstacles.reduce((sum, box) => sum
      + Math.max(0, Math.min(x + size.width + 8, box.x + box.width) - Math.max(x - 8, box.x))
      * Math.max(0, Math.min(y + size.height + 8, box.y + box.height) - Math.max(y - 8, box.y)), 0);
    return { x, y, fraction, overlap };
  };
  if (previous !== undefined) {
    const retained = at(previous);
    if (!retained.overlap) return { x: retained.x, y: retained.y, fraction: retained.fraction, overlaps: false };
  }
  let best:ReturnType<typeof at>|undefined;
  for(const fraction of edgeLabelFractions(total)){
    const candidate = at(fraction);
    if (!best||candidate.overlap < best.overlap) best = candidate;
    if(!best.overlap)break;
  }
  // When the whole path is obstructed, keep all text and the center-on-path invariant.
  const {x,y,fraction,overlap}=best!;
  return {x,y,fraction,overlaps:overlap>0};
}

/** All visible labels share one deterministic layout, independently of editing focus. */
export class EdgeLabelLayout {
  readonly area?:Bounds;
  constructor(area?:Bounds){this.area=area}
  private entries = new Map<string, { key: string; path: PathMeasure; size: Size; nodes: Bounds[]; notify(box: LabelBox): void }>();
  private boxes = new Map<string, LabelBox>();

  update(id: string, pathKey: string, path: PathMeasure, size: Size, nodes: Bounds[], notify: (box: LabelBox) => void) {
    const key = JSON.stringify([pathKey, size.width, size.height, nodes.map(({ x, y, width, height }) => [x, y, width, height])]);
    const previous = this.entries.get(id);
    this.entries.set(id, { key, path, size, nodes, notify });
    if (previous?.key !== key) this.reflow();
  }

  remove(id: string) {
    if (!this.entries.delete(id)) return;
    this.boxes.delete(id); this.reflow();
  }

  clear() { this.entries.clear(); this.boxes.clear(); }

  private reflow() {
    const placed: Bounds[] = [];
    for (const id of [...this.entries.keys()].sort()) {
      const entry = this.entries.get(id)!, previous = this.boxes.get(id);
      const obstacles=[...entry.nodes,...placed];
      const next:LabelBox = { ...placeEdgeLabel(entry.path, entry.size, obstacles, previous?.fraction), ...entry.size };
      if(this.area)fitInPlot(next,this.area,obstacles);
      this.boxes.set(id, next); placed.push(next);
      if (!previous || previous.leaderX!==next.leaderX || (Object.keys(next) as (keyof LabelBox)[]).some(key => next[key] !== previous[key])) entry.notify(next);
    }
  }
}

// A chart has a finite viewport. If a note would hide a value or leave the
// plot, use the nearest clear position and keep a leader to its original segment.
function fitInPlot(box:LabelBox,area:Bounds,obstacles:Bounds[]){
  const {x,y,width:w,height:h}=box;
  const center={x:x+w/2,y:y+h/2};
  let score=Infinity;
  const consider=(left:number,top:number)=>{
    left=Math.max(area.x,Math.min(left,area.x+area.width-w));
    top=Math.max(area.y,Math.min(top,area.y+area.height-h));
    let cost=Math.hypot(x-left,y-top);
    if(cost>=score)return;
    for(const r of obstacles){
      cost+=Math.max(0,Math.min(left+w+3,r.x+r.width)-Math.max(left-3,r.x))*
        Math.max(0,Math.min(top+h+3,r.y+r.height)-Math.max(top-3,r.y))*20;
      if(cost>=score)return;
    }
    score=cost;box.x=left;box.y=top;
  };
  consider(x,y);
  if(!score)return;
  for(const d of [16,32,48,68,96,140,196,260]){
    for(const i of [-1,0,1])for(const j of [-1,0,1])if(i||j)consider(x+i*d,y+j*d);
    if(score<d)break;
  }
  if(center.x<box.x||center.x>box.x+w||center.y<box.y||center.y>box.y+h){
    box.leaderX=center.x;box.leaderY=center.y;
  }
}
