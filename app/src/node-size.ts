import type { Position, Size } from './node-position.ts';

export const NODE_RATIOS = ['4:3', '16:9', '1:1', '3:4', '9:16'] as const;
export type NodeRatio = typeof NODE_RATIOS[number];
export interface NodeSize extends Size { ratio?: NodeRatio; locked?: true }
export interface NodeFrame extends Position { size?: NodeSize }
export const RESIZE_HANDLES = { nw: '左上', n: '上', ne: '右上', e: '右', se: '右下', s: '下', sw: '左下', w: '左' };
export type ResizeHandle = keyof typeof RESIZE_HANDLES;

// Graph units. Leave space for both scroll regions and the expand control.
const MIN_WIDTH = 128, MIN_HEIGHT = 80, MAX_SIDE = 4096;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const parts = (ratio: NodeRatio) => ratio.split(':').map(Number);

export function validNodeSize(value: unknown): value is NodeSize {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      !Object.keys(value).every(k => ['width', 'height', 'ratio', 'locked'].includes(k))) return false;
  const { width, height, ratio, locked } = value as NodeSize;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < MIN_WIDTH || height < MIN_HEIGHT ||
      width > MAX_SIDE || height > MAX_SIDE || ('locked' in value && locked !== true)) return false;
  if (!('ratio' in value)) return true;
  if (!ratio || !NODE_RATIOS.includes(ratio)) return false;
  const [w, h] = parts(ratio);
  return Math.abs(width * h - height * w) < 1e-6;
}

function proportional(ratio: NodeRatio, units: number): NodeSize {
  const [w, h] = parts(ratio);
  const scale = clamp(units, Math.max(MIN_WIDTH / w, MIN_HEIGHT / h), MAX_SIDE / Math.max(w, h));
  return { width: w * scale, height: h * scale, ratio };
}

export function fixedSize({width, height}: Size): NodeSize {
  return { width: clamp(width, MIN_WIDTH, MAX_SIDE), height: clamp(height, MIN_HEIGHT, MAX_SIDE) };
}

/** Switching presets keeps the center and, within the limits, the area. */
export function fitNodeRatio(origin: Position, size: Size, ratio: NodeRatio): Required<NodeFrame> {
  const [w, h] = parts(ratio);
  const next = proportional(ratio, Math.sqrt(size.width * size.height / (w * h)));
  return { x: origin.x + (size.width - next.width) / 2, y: origin.y + (size.height - next.height) / 2, size: next };
}

/** Anchor the opposite corner or side midpoint. For a constrained corner,
 * project the pointer onto the diagonal, so either axis can drive the drag. */
export function resizeNode(origin: Position, start: NodeSize, handle: ResizeHandle, delta: Position): Required<NodeFrame> {
  const dx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const dy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const width = start.width + dx * delta.x, height = start.height + dy * delta.y;
  let size: NodeSize;
  if (start.ratio) {
    const [w, h] = parts(start.ratio);
    const units = !dx ? height / h : !dy ? width / w : (width * w + height * h) / (w * w + h * h);
    size = proportional(start.ratio, units);
  } else size = fixedSize({width, height});
  return { x: origin.x + (start.width - size.width) * (1 - dx) / 2,
    y: origin.y + (start.height - size.height) * (1 - dy) / 2, size };
}
