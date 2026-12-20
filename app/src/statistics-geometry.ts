/** Scales map source values to local SVG coordinates. The stored data never contains screen positions. */
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clean = (value: number) => Number(value.toPrecision(13));

export function extent(values: number[]): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const n of values) if (Number.isFinite(n)) {
    min = Math.min(min, n); max = Math.max(max, n);
  }
  return min === Infinity ? [0, 1] : [min, max];
}

function niceStep(range: number, count: number) {
  const raw = range / count || range;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw))) || raw;
  const step = [1, 2, 2.5, 5, 10].find(t => magnitude * t >= raw) ?? 10;
  return step * magnitude;
}

export function linear(values: number[], start: number, end: number, zero: boolean, count = 5) {
  let [lo, hi] = extent(values);
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (lo === hi) {
    if (zero) hi = 1;
    else { const pad = Math.abs(lo) * .1 || 1; lo -= pad; hi += pad; }
  }
  const step = niceStep(hi - lo, count);
  const first = Math.floor(lo / step), last = Math.ceil(hi / step);
  const min = first * step, max = last * step;
  if (!Number.isFinite(max - min) || min >= max || Math.abs(first) > Number.MAX_SAFE_INTEGER ||
    last-first>1024 || clean(lo)===clean(hi))
    throw new Error('数值范围超出坐标精度，请调整数据单位。');
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => clean((first + i) * step));
  const map = (value: number) => start + (value - min) / (max - min) * (end - start);
  const invert = (px: number) => clean(min + (px - start) / (end - start) * (max - min));
  return { map, invert, ticks, min, max, step };
}

export type Scale = ReturnType<typeof linear>;

export function boxSummary(samples: number[]) {
  const values = [...samples].sort((a, b) => a - b);
  if (!values.length) throw new Error('箱线图缺少样本。');
  const at = (p: number) => {
    const t = (values.length - 1) * p;
    return values[Math.floor(t)] + (t % 1) * (values[Math.ceil(t)] - values[Math.floor(t)]);
  };
  const q1 = at(.25), median = at(.5), q3 = at(.75), fringe = 1.5 * (q3 - q1);
  const regular = values.filter(n => n >= q1 - fringe && n <= q3 + fringe);
  return { q1, median, q3, lo: regular[0], hi: regular[regular.length - 1] };
}

export const TAU = 2 * Math.PI;
export function sectorPath(cx: number, cy: number, r: number, from: number, to: number, inner=0) {
  const point = (angle: number, radius=r) => [cx + Math.sin(angle) * radius, cy - Math.cos(angle) * radius].join(' ');
  if (to <= from || !r) return '';
  const arc = (angle:number, large:number, radius=r, sweep=1) =>
    ' A ' + radius + ' ' + radius + ' 0 ' + large + ' ' + sweep + ' ' + point(angle,radius);
  if (to-from>=TAU) {
    const disk='M '+point(from)+arc(from+Math.PI,0)+arc(from,0)+' Z';
    return inner ? disk+' M '+point(from,inner)+arc(from+Math.PI,0,inner,0)+arc(from,0,inner,0)+' Z' : disk;
  }
  const large=to-from>Math.PI?1:0;
  const outer=point(from)+arc(to,large);
  if(inner)return 'M '+outer+' L '+point(to,inner)+arc(from,large,inner,0)+' Z';
  return 'M ' + cx + ' ' + cy + ' L ' + outer + ' Z';
}
