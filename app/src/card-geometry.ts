import { nearestFreePosition, type Bounds, type Position, type Size } from './node-position.ts';
import type { View } from './canvas-pan.ts';

export interface LocatedNode extends Position { id: string }
export interface Relocation { id: string; before: Position; after: Position }
const samePosition = (a: Position, b: Position) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

const CARD_RATIO = 4 / 3;
const EXPANDED_VIEWPORT_AREA = 0.52;
const VIEWPORT_MARGIN = 16;

/** Convert screen-space reading bounds to graph units, including a zoomed-out canvas. */
export function expandedWidthRange(viewport: Size, scale: number, topClearance = VIEWPORT_MARGIN): { min: number; max: number } {
  const max = Math.max(1, Math.min(viewport.width - VIEWPORT_MARGIN * 2,
    (viewport.height - Math.max(VIEWPORT_MARGIN, topClearance) - VIEWPORT_MARGIN) * CARD_RATIO));
  const target = Math.sqrt(Math.max(1, viewport.width * viewport.height) * EXPANDED_VIEWPORT_AREA * CARD_RATIO);
  // Extreme aspect ratios cannot both fit a 4:3 card and cover half the window.
  return { min: Math.min(target, max) / scale, max: max / scale };
}

/** Temporary reading position: never changes the saved node or background view. */
export function floatingCardPosition(size: Size, viewport: Size, view: View, topClearance = 0, offset: Position = { x: 0, y: 0 }): Position {
  const width = size.width * view.scale, height = size.height * view.scale;
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - VIEWPORT_MARGIN - width);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - VIEWPORT_MARGIN - height);
  const minTop = Math.min(maxTop, Math.max(VIEWPORT_MARGIN, topClearance));
  const left = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, (viewport.width - width) / 2 + offset.x));
  const top = Math.max(minTop, Math.min(maxTop, (viewport.height - height) / 2 + offset.y));
  return { x: (left - view.x) / view.scale, y: (top - view.y) / view.scale };
}

/** Expanded reading surfaces reserve their collapsed footprint in the graph. */
export function layoutNodeSizes(measured: Map<string, Size>, footprints: Map<string, Size>): Map<string, Size> {
  return new Map([...measured].map(([id, size]) => [id, footprints.get(id) ?? size]));
}

/** Used CSS sizes include the border and are independent of the canvas transform. */
export function measureNodeSizes(canvas: HTMLElement): Map<string, Size> {
  const result = new Map<string, Size>();
  for (const element of canvas.querySelectorAll<HTMLElement>('article[data-node-id]')) {
    const style = getComputedStyle(element);
    const width = Number.parseFloat(style.width), height = Number.parseFloat(style.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      result.set(element.dataset.nodeId!, { width, height });
    }
  }
  return result;
}

export function sameSizes(a: Map<string, Size>, b: Map<string, Size>): boolean {
  return a.size === b.size && [...a].every(([id, size]) => {
    const next = b.get(id);
    return next && Math.abs(size.width - next.width) < 0.01 && Math.abs(size.height - next.height) < 0.01;
  });
}

/** Only actual conflicts move nodes; an active editor/expanded card keeps its anchor. */
export function resolveMeasuredLayout(nodes: LocatedNode[], sizes: Map<string, Size>, anchor?: string | null): Relocation[] {
  const ordered = anchor ? [...nodes.filter(n => n.id === anchor), ...nodes.filter(n => n.id !== anchor)] : nodes;
  const accepted: Bounds[] = [], changes: Relocation[] = [];
  for (const node of ordered) {
    const size = sizes.get(node.id);
    if (!size) continue;
    const before = { x: node.x, y: node.y };
    const after = nearestFreePosition(before, size, accepted);
    if (!samePosition(before, after)) changes.push({ id: node.id, before, after });
    accepted.push({ ...after, ...size });
  }
  return changes;
}

export function mergeRelocations(previous: Relocation[], next: Relocation[]): Relocation[] {
  const result = new Map(previous.map(p => [p.id, { ...p }]));
  for (const change of next) {
    const existing = result.get(change.id);
    result.set(change.id, { ...change, before: existing?.before ?? change.before });
  }
  return [...result.values()].filter(change => !samePosition(change.before, change.after));
}

/** Do not undo a later independent position change or resurrect a removed node. */
export function restoreRelocations(nodes: LocatedNode[], changes: Relocation[]): void {
  const byId = new Map(nodes.map(node => [node.id, node]));
  for (const change of changes) {
    const node = byId.get(change.id);
    if (node && samePosition(node, change.after)) Object.assign(node, change.before);
  }
}

export function fitMeasuredNodes(nodes: LocatedNode[], sizes: Map<string, Size>, viewport: Size): View {
  const boxes = nodes.flatMap(node => {
    const size = sizes.get(node.id);
    return size ? [{ ...node, ...size }] : [];
  });
  if (!boxes.length) return { x: viewport.width / 2, y: viewport.height / 2, scale: 1 };
  const minX = Math.min(...boxes.map(b => b.x)), minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.width)), maxY = Math.max(...boxes.map(b => b.y + b.height));
  const scale = Math.min(1, Math.max(1, viewport.width - 180) / Math.max(1, maxX - minX), Math.max(1, viewport.height - 160) / Math.max(1, maxY - minY));
  return { scale, x: (viewport.width + 80 - (maxX + minX) * scale) / 2, y: (viewport.height + 80 - (maxY + minY) * scale) / 2 };
}
