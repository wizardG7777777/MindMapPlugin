import type { Shape } from './model.ts';
import type { Size } from './node-position.ts';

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
export function shapeLayoutStyle(shape: Shape, size?: Size): Record<string, string> {
  const layout = shapeLayout(shape);
  if (!layout) return {};
  const percent = (value: number) => `${Number((value * 100).toFixed(6))}%`;
  const inset = (n = 0) => size ? Math.min(n, size.width * .06) : n;
  const region = (name: string, r: Region) => ({
    [`--shape-${name}-top`]: percent(r.y), [`--shape-${name}-height`]: percent(r.height),
    [`--shape-${name}-left`]: `calc(${percent(r.x)} + ${inset(r.insetLeft)}px)`,
    [`--shape-${name}-right`]: `calc(${percent(1 - r.x - r.width)} + ${inset(r.insetRight)}px)`,
  });
  // A shallow outline still needs a whole title line. The diamond has less
  // clearance than the other shapes at the expand button's position.
  const title = size && size.height < 200 && shape === 'diamond'
    ? { ...layout.title, y: .17, height: .18 } : layout.title;
  const style: Record<string, string> = { ...region('title', title), ...region('body', layout.body),
    '--shape-title-align': layout.centered ? 'center' : 'left',
    '--shape-button-x': percent(layout.button.x), '--shape-button-y': percent(layout.button.y) };
  if (size) {
    const {width, height} = size;
    const radius = shape === 'diamond' ? Math.min(.06 * width, .08 / Math.hypot(1/width, 1/height))
      : Math.min(width, height) * .08;
    style['--shape-button-size'] = Math.min(26, 2 * radius) + 'px';
    style['--card-title-size'] = Math.min(20, height * title.height / 1.4) + 'px';
    style['--card-text-size'] = Math.min(16, height * layout.body.height / 1.7) + 'px';
    // Keep the last visible line intact at rest, including on narrow portrait cards.
    for (const [name, box, line] of [['title', title, 28], ['body', layout.body, 27.2]] as const) {
      const available = height * box.height;
      if (available <= line) continue;
      const used = Math.floor(available / line) * line;
      style[`--shape-${name}-height`] = used + 'px';
      if (name === 'title') style['--shape-title-top'] = (height * box.y + (available - used) / 2) + 'px';
    }
  }
  return style;
}
