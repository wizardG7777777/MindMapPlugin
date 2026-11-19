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
export interface LabelBox extends LabelPlacement, Size {}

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
  let best = at(.5);
  // Search outwards from the midpoint so a small change does not jump to an endpoint.
  const steps = Math.max(32, Math.min(512, Math.ceil(total / 8)));
  for (let i = 0; i <= steps && best.overlap; i++) {
    for (const fraction of [.5 - i / (2 * steps), .5 + i / (2 * steps)]) {
      const candidate = at(fraction);
      if (candidate.overlap < best.overlap) best = candidate;
    }
  }
  // When the whole path is obstructed, keep all text and the center-on-path invariant.
  return { x: best.x, y: best.y, fraction: best.fraction, overlaps: best.overlap > 0 };
}

/** All visible labels share one deterministic layout, independently of editing focus. */
export class EdgeLabelLayout {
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
      const next = { ...placeEdgeLabel(entry.path, entry.size, [...entry.nodes, ...placed], previous?.fraction), ...entry.size };
      this.boxes.set(id, next); placed.push(next);
      if (!previous || (Object.keys(next) as (keyof LabelBox)[]).some(key => next[key] !== previous[key])) entry.notify(next);
    }
  }
}
