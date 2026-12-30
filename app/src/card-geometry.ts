import { nearestFreePosition, type Bounds, type Position, type Size } from './node-position.ts';
import type { View } from './canvas-pan.ts';

export interface LocatedNode extends Position { id: string }
export interface Relocation { id: string; before: Position; after: Position }
const samePosition = (a: Position, b: Position) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

const VIEWPORT_MARGIN = 16;

type ReadingViewport = Size & { leftClearance?: number; topClearance?: number };

/** Start from a viewport-based 4:3 reading area. Short content uses less height. */
export function readerLimits(viewport: ReadingViewport, scale: number) {
  const availableWidth = Math.max(1, viewport.width - (viewport.leftClearance ?? VIEWPORT_MARGIN) - VIEWPORT_MARGIN);
  const availableHeight = Math.max(1, viewport.height - Math.max(VIEWPORT_MARGIN, viewport.topClearance ?? 0) - VIEWPORT_MARGIN);
  const target = Math.sqrt(viewport.width * viewport.height * 0.52 * 4 / 3);
  const width = Math.max(1, Math.min(availableWidth, target, 800));
  return { width: width / scale, maxHeight: Math.min(availableHeight, width * 3 / 4) / scale };
}

// A reader larger than the viewport can be dragged between its two extremes.
function floatingAxis(length: number, available: number, start: number, offset: number): number {
  const end = available - VIEWPORT_MARGIN - length;
  const initial = Math.max(start, (available - length) / 2);
  return Math.max(Math.min(start, end), Math.min(Math.max(start, end), initial + offset));
}

/** Temporary reading position: never changes the saved node or background view. */
export function floatingCardPosition(size: Size, viewport: ReadingViewport, view: View, topClearance = 0, offset: Position = { x: 0, y: 0 }): Position {
  const width = size.width * view.scale, height = size.height * view.scale;
  const left = floatingAxis(width, viewport.width, viewport.leftClearance ?? VIEWPORT_MARGIN, offset.x);
  const top = floatingAxis(height, viewport.height, Math.max(VIEWPORT_MARGIN, topClearance), offset.y);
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

/** Classic maps restore an exact zoom. In the workspace the saved zoom is a
 * preference for a new screen, until the user explicitly changes it here. */
export function fitMeasuredNodes(nodes: LocatedNode[], sizes: Map<string, Size>, viewport: ReadingViewport,
  savedScale?: number, manual = false): View {
  const boxes = nodes.flatMap(node => {
    const size = sizes.get(node.id);
    return size ? [{ ...node, ...size }] : [];
  });
  if (!boxes.length) return { x: viewport.width / 2, y: viewport.height / 2, scale: savedScale ?? 1 };
  const minX = Math.min(...boxes.map(b => b.x)), minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.width)), maxY = Math.max(...boxes.map(b => b.y + b.height));
  const workspace = viewport.leftClearance !== undefined && viewport.topClearance !== undefined;
  const left = viewport.leftClearance ?? 0, top = viewport.topClearance ?? 0;
  const offsetX = workspace ? left - VIEWPORT_MARGIN : Math.min(80, viewport.width / 4);
  const offsetY = workspace ? top - VIEWPORT_MARGIN : Math.min(80, viewport.height / 4);
  // Preserve the breathing room of auto-fit examples. An explicit preference
  // can use all of the clear space before we have to reduce its scale.
  const padX = savedScale === undefined ? Math.min(180, viewport.width / 2) : 0;
  const padY = savedScale === undefined ? Math.min(160, viewport.height / 2) : 0;
  const availableWidth = viewport.width - Math.max(padX, left + VIEWPORT_MARGIN);
  const availableHeight = viewport.height - Math.max(padY, top + VIEWPORT_MARGIN);
  const scale = savedScale !== undefined && (!workspace || manual) ? savedScale :
    Math.min(savedScale ?? 1, Math.max(1, availableWidth) / Math.max(1, maxX - minX),
      Math.max(1, availableHeight) / Math.max(1, maxY - minY));
  return { scale, x: (viewport.width + offsetX - (maxX + minX) * scale) / 2,
    y: (viewport.height + offsetY - (maxY + minY) * scale) / 2 };
}
