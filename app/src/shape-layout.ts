import type { Shape } from './model.ts';

export type ReadingShape = 'diamond' | 'circle' | 'parallelogram';
interface Region { x: number; y: number; width: number; height: number; insetLeft?: number; insetRight?: number }
export interface ShapeLayout { cap: number; title: Region; body: Region; button: { x: number; y: number }; centered: boolean }

/** Regions are fractions of the unscaled card; fixed insets keep text clear of sloping sides. */
export const SHAPE_LAYOUTS: Record<ReadingShape, ShapeLayout> = {
  diamond: {
    cap: .36, title: { x: .34, y: .20, width: .32, height: .14 },
    body: { x: .27, y: .41, width: .46, height: .30 }, button: { x: .79, y: .38 }, centered: true,
  },
  circle: {
    cap: .38, title: { x: .18, y: .18, width: .64, height: .20, insetLeft: 16, insetRight: 16 },
    body: { x: .15, y: .43, width: .70, height: .35, insetLeft: 16, insetRight: 16 }, button: { x: .84, y: .28 }, centered: true,
  },
  parallelogram: {
    cap: .32, title: { x: .21, y: .06, width: .56, height: .20, insetLeft: 16 },
    body: { x: .12, y: .36, width: .71, height: .54, insetLeft: 16, insetRight: 16 }, button: { x: .87, y: .16 }, centered: false,
  },
};
export function shapeLayout(shape: Shape): ShapeLayout | undefined {
  return SHAPE_LAYOUTS[shape as ReadingShape];
}
export function shapeLayoutStyle(shape: Shape): Record<string, string> {
  const layout = shapeLayout(shape);
  if (!layout) return {};
  const percent = (value: number) => `${Number((value * 100).toFixed(6))}%`;
  const region = (name: string, r: Region) => ({
    [`--shape-${name}-top`]: percent(r.y), [`--shape-${name}-height`]: percent(r.height),
    [`--shape-${name}-left`]: `calc(${percent(r.x)} + ${r.insetLeft ?? 0}px)`,
    [`--shape-${name}-right`]: `calc(${percent(1 - r.x - r.width)} + ${r.insetRight ?? 0}px)`,
  });
  return { ...region('title', layout.title), ...region('body', layout.body),
    '--shape-title-align': layout.centered ? 'center' : 'left',
    '--shape-button-x': percent(layout.button.x), '--shape-button-y': percent(layout.button.y) };
}
