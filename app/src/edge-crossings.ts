import type { Position } from './node-position.ts';
import type { PathMeasure } from './edge-label.ts';
import { chartPalettes, natureThemes, type NaturePalette } from './chart-palettes.ts';

const palette = ['#627ba5', '#b05018', '#067768', '#8551a1', '#996a08', '#286d99', '#a13c63'];
const petEdges = ['#98563e','#297c78','#ad456d','#7160ab','#98661e','#346592','#648335'];
export const petEdgeColor = (index:number) => petEdges[index] ?? edgeColor(index);
const nightPalette = ['#ff54bd','#ffb336','#bf89ff','#ff574c','#f5ed3f','#9c8aff','#ff8ee9'];
export const edgeColor = (index: number) => palette[index] ?? `hsl(${(index * 137.508) % 360} 58% 36%)`;
export const nightEdgeColor = (index:number) => nightPalette[index] ?? `hsl(${(index * 137.508) % 360} 100% 65%)`;

// Use the same ink for the path, its arrowhead and the relationship legend.
// Thin lines need a little more contrast than a filled chart mark.
export function natureEdgeColor(theme:NaturePalette, index:number) {
  const color=chartPalettes[theme].colors[index] ?? edgeColor(index);
  return `color-mix(in srgb, ${color} 78%, ${natureThemes[theme].shade})`;
}

interface Box { left: number; right: number; top: number; bottom: number }
interface Trace { points: Position[]; box: Box }
interface CachedTrace extends Trace { path: string; bundle?:string; conflicts: Set<string> }
interface RenderedLine { id: string; path: string; measure: PathMeasure; bundle?:string }

const bounds = (a: Position, b: Position): Box => ({
  left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y),
});
const disjoint = (a: Box, b: Box) => a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom;
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);

/** A subarc of length L lies inside the ellipse with its endpoints as foci.
 * Its semi-minor axis bounds the chord error, including for S curves and loops. */
function tracePath(path: PathMeasure): Trace {
  const total = path.getTotalLength(), first = path.getPointAtLength(0);
  const points: Position[] = [first], box = bounds(first, first);
  function trace(from: number, a: Position, to: number, b: Position, depth: number) {
    const length = to - from, chord = distance(a, b);
    if (depth < 16 && (length - chord) * (length + chord) > 4 * .25 ** 2) {
      const mid = (from + to) / 2, p = path.getPointAtLength(mid);
      trace(from, a, mid, p, depth + 1);
      trace(mid, p, to, b, depth + 1);
    } else {
      points.push(b);
      box.left = Math.min(box.left, b.x); box.right = Math.max(box.right, b.x);
      box.top = Math.min(box.top, b.y); box.bottom = Math.max(box.bottom, b.y);
    }
  }
  trace(0, first, total, path.getPointAtLength(total), 0);
  return { points, box };
}

const cross = (a: Position, b: Position, c: Position) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const sign = (value: number) => Math.abs(value) < 1e-7 ? 0 : Math.sign(value);

function intersect(a: Trace, b: Trace): boolean {
  if (disjoint(a.box, b.box)) return false;
  for (let i = 1; i < a.points.length; i++) {
    const p = a.points[i - 1], q = a.points[i], box = bounds(p, q);
    for (let j = 1; j < b.points.length; j++) {
      const r = b.points[j - 1], s = b.points[j], other = bounds(r, s);
      if (disjoint(box, other)) continue;
      const rSide = sign(cross(p, q, r)), sSide = sign(cross(p, q, s));
      if (rSide * sSide > 0 || sign(cross(r, s, p)) * sign(cross(r, s, q)) > 0) continue;
      // A common attachment alone is not a crossing. A shared run beyond it is.
      if (!rSide && !sSide && (Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1e-6 ||
          Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1e-6)) return true;
      const touchesEnd = (p: Position) => (j === 1 && distance(p, r) < 1e-6) ||
        (j === b.points.length - 1 && distance(p, s) < 1e-6);
      const endContact = (i === 1 && touchesEnd(p)) || (i === a.points.length - 1 && touchesEnd(q));
      if (!endContact) return true;
    }
  }
  return false;
}

/** Cache in graph space: zoom, focus, and edits that keep the same path need no resampling. */
export class EdgeCrossings {
  private routes = new Map<string, CachedTrace>();
  private colors = new Map<string, number>();

  update(lines: RenderedLine[]): Map<string, number> {
    const dirty = new Set<string>(), next = new Map<string, CachedTrace>();
    for (const line of lines) {
      const prior = this.routes.get(line.id);
      if (prior && prior.path === line.path && prior.bundle===line.bundle) next.set(line.id, prior);
      else {
        next.set(line.id, { ...tracePath(line.measure), path: line.path, bundle:line.bundle, conflicts: new Set() });
        dirty.add(line.id);
      }
    }
    if (!dirty.size && next.size === this.routes.size) return this.colors;
    for (const route of next.values()) for (const id of route.conflicts) {
      if (dirty.has(id) || !next.has(id)) route.conflicts.delete(id);
    }
    for (const id of dirty) {
      const route = next.get(id)!;
      for (const [other, candidate] of next) {
        if (other === id || (dirty.has(other) && other < id)) continue;
        // On small symbols, reciprocal and parallel edges approach the same
        // two outlines. Distinguish their lanes as well as literal crossings.
        if ((route.bundle!==undefined&&route.bundle===candidate.bundle)||intersect(route, candidate)) {
          route.conflicts.add(other); candidate.conflicts.add(id);
        }
      }
    }
    this.routes = next;
    const colors = new Map<string, number>();
    const ids = [...next.keys()].sort();
    const available = (id: string, color: number) => {
      for (const other of next.get(id)!.conflicts) if (colors.get(other) === color) return false;
      return true;
    };
    for (const id of ids) {
      const prior = this.colors.get(id);
      if (!next.get(id)!.conflicts.size) colors.set(id, 0);
      else if (prior !== undefined && available(id, prior)) colors.set(id, prior);
    }
    for (const id of ids) if (!colors.has(id)) {
      let color = 0;
      while (!available(id, color)) color++;
      colors.set(id, color);
    }
    if (colors.size === this.colors.size && ids.every(id => colors.get(id) === this.colors.get(id))) return this.colors;
    this.colors = colors;
    return colors;
  }
}
