import type { Cell, ChartView, DataRow, Field, RowChange } from './document.ts';
import { clamp, extent } from './statistics-geometry.ts';

/** Keep a reverse index into the input even when many rows collapse into one mark. */
export type Group = { key: string; series: string; value: number; rows: DataRow[] };
export type Balance = Group & { positive: DataRow[]; negative: DataRow[] };
export type Bin = { start: number; end: number; rows: DataRow[] };
export type Measurement = (row: DataRow) => number | undefined;

export function finite(value:number) {
  if (!Number.isFinite(value)) throw new Error('计算结果超出数值范围，请调整数据单位。');
  return value;
}

export const read = (row: DataRow, field?: string) => field && Object.hasOwn(row.values, field) ? row.values[field] : null;
export function numeric(row: DataRow, field?: string) {
  const cell = read(row, field);
  return typeof cell === 'number' && Number.isFinite(cell) ? cell : undefined;
}
export const category = (cell: Cell) => cell === null || cell === '' ? '（缺失）' : String(cell);
export const title = (row: DataRow, field?: string) => String(read(row, field) ?? row.id) || row.id;
export const sourceIDs = (rows: DataRow[]) => rows.map(r => r.id);
export const distinct = <T,>(items: T[]) => Array.from(new Set(items));
const ascending = new Intl.Collator('zh-CN', { numeric: true });
export const ordered = (items: string[]) => distinct(items).sort(ascending.compare);

export function partition<T>(items: T[], group: (item: T) => string) {
  const byKey = new Map<string,T[]>();
  for (const item of items) {
    const key = group(item), existing = byKey.get(key);
    if (existing) existing.push(item); else byKey.set(key, [item]);
  }
  return byKey;
}

export function aggregate(rows: DataRow[], measure: Measurement, method: ChartView['aggregate'] = 'sum') {
  if (method === 'count') return rows.length;
  const vals = rows.map(measure).filter(v => v !== undefined);
  if (!vals.length) return undefined;
  if (method === 'min') return extent(vals)[0];
  if (method === 'max') return extent(vals)[1];
  const sum = vals.reduce((n, value) => n + value, 0);
  return finite(method === 'mean' ? sum / vals.length : sum);
}

export function groupValues(rows: DataRow[], key: string | undefined, series: string | undefined, value: string | undefined, method?: ChartView['aggregate']) {
  const result: Group[] = [];
  for (const [name, members] of partition(rows, r => key ? category(read(r, key)) : r.id)) {
    for (const [group, matches] of partition(members, r => series ? category(read(r, series)) : '')) {
      const valid = method === 'count' ? matches : matches.filter(r => numeric(r, value) !== undefined);
      const n = aggregate(valid, r => numeric(r, value), method);
      if (n !== undefined) result.push({ key: name, series: group, value: n, rows: valid });
    }
  }
  return result;
}

/** Require both flows. Missing observations cannot silently become zero. */
export function balances(rows: DataRow[], view: ChartView) {
  const { x, y, series } = view.encoding;
  if (!view.positive || !view.negative || view.positive === view.negative)
    throw new Error('请选择两个不同的差额系列。');
  const result: Balance[] = [];
  const missing: string[] = [];
  for (const [key, members] of partition(rows, row => category(read(row, x)))) {
    const flow = (label: string) => members.filter(r => read(r, series) != null && String(read(r, series)) === label && numeric(r, y) !== undefined);
    const positive = flow(view.positive), negative = flow(view.negative);
    if (!positive.length || !negative.length) { missing.push(key); continue; }
    const get = (r: DataRow) => numeric(r, y);
    result.push({ key, series: '', positive, negative, rows: [...positive, ...negative],
      value: finite(aggregate(positive, get)! - aggregate(negative, get)!) });
  }
  return { result, missing };
}

/** Bin intervals are left closed and right open; the last interval includes the maximum. */
export function histogram(rows: DataRow[], field: string, count: number): Bin[] {
  const valid = rows.filter(row => numeric(row, field) !== undefined);
  if (!valid.length) return [];
  const [min, max] = extent(valid.map(row => numeric(row, field)!));
  if (min === max) return [{ start: min, end: max, rows: valid }];
  if (!Number.isInteger(count) || count < 1 || count > 512) throw new Error('分箱数量须在 1 至 512 之间。');
  const width = (max - min) / count;
  if (!Number.isFinite(width) || width <= 0 || min + width === min) throw new Error('分箱超出数值精度。');
  const bins: Bin[] = Array.from({ length: count }, (_, i) => ({
    start: min + i * width, end: i === count - 1 ? max : min + (i + 1) * width, rows: [],
  }));
  for (const row of valid) {
    const t = (numeric(row, field)! - min) / width;
    // Input decimals can land one ulp below an interior boundary.
    const index = Math.floor(t + 4 * Number.EPSILON * Math.max(1, t));
    bins[Math.min(count - 1, index)].rows.push(row);
  }
  return bins;
}

export function stack(groups: Group[]) {
  const totals = new Map<string,{ plus:number; minus:number }>();
  return groups.map(group => {
    const previous = totals.get(group.key) ?? { plus: 0, minus: 0 };
    const sign = group.value >= 0 ? 'plus' : 'minus';
    const start = previous[sign];
    const end = finite(start + group.value);
    previous[sign] = end; totals.set(group.key, previous);
    return { group, start, end };
  });
}

export function snap(value: number, field: Field, step: number) {
  if (field.step) step = field.step;
  else if (field.type === 'duration') step = Math.max(1, step);
  const rounded = finite(Number((Math.round(value / step) * step).toPrecision(12)));
  return clamp(rounded, field.min ?? -Infinity, field.max ?? Infinity);
}

/** Apply a single translation on each writable axis. Constrain the delta,
 * not each individual value, so the first point at a limit stops the group. */
export function movePoints(rows:DataRow[],axes:{field:Field;delta:number;step:number}[]):RowChange[] {
  if(!rows.length)return [];
  const changes:RowChange[]=rows.map(row=>({id:row.id,values:{}}));
  let moved=false;
  for(const {field,delta,step} of axes){
    if(field.readonly||!delta)continue;
    const values=rows.map(row=>numeric(row,field.id));
    if(!values.every((v):v is number=>v!==undefined))return [];
    const [min,max]=extent(values);
    const unit=field.step??(field.type==='duration'?Math.max(1,step):step);
    // Quantized positions can be a fraction of an ulp outside a decimal step.
    const lower=field.min===undefined?-Infinity:Math.ceil((field.min-min)/unit-1e-9);
    const upper=field.max===undefined?Infinity:Math.floor((field.max-max)/unit+1e-9);
    const units=clamp(Math.round(delta/unit),lower,upper);
    if(!units)continue;
    moved=true;
    for(const [i,value] of values.entries()){
      const next=field.step?(Math.round(value/unit)+units)*unit:value+units*unit;
      changes[i].values[field.id]=finite(Number(next.toPrecision(15)));
    }
  }
  return moved?changes:[];
}

/** No arbitrary disaggregation. For a net result a side and a unique adjustable input are mandatory. */
export function adjustBalance(group: Balance, field: Field, target: number, policy: ChartView['editPolicy']): RowChange[] {
  const sign = policy === 'positive' ? 1 : policy === 'negative' ? -1 : 0;
  const rows = sign === 1 ? group.positive : group.negative;
  if (!sign || field.readonly || rows.length !== 1) return [];
  const raw = numeric(rows[0], field.id)! + (target - group.value) * sign;
  const n = field.step ? snap(raw,field,field.step) : raw;
  return [{ id: rows[0].id, values: { [field.id]: clamp(Number(n.toPrecision(13)), field.min ?? -Infinity, field.max ?? Infinity) } }];
}

/** For circular boundaries and stacked bars, preserve the group total in a single transaction. */
export function distribute(groups: Group[], index: number, field: Field, target: number, policy: ChartView['editPolicy']): RowChange[] {
  if (field.readonly || groups.length < 2 || groups.some(g => g.value < 0 || g.rows.length !== 1)) return [];
  if (policy !== 'adjacent' && policy !== 'proportional') return [];
  const rest = policy === 'adjacent' ? [groups[(index + 1) % groups.length]] : groups.filter((_, i) => i !== index);
  const sum = rest.reduce((n,g) => n + g.value, 0);
  const selected = groups[index];
  const total = selected.value + sum;
  const rounded=field.step?snap(target,field,field.step):target;
  const next = clamp(Number(rounded.toPrecision(13)), 0, total);
  const change = (g: Group, n: number) => ({ id: g.rows[0].id, values: { [field.id]: n } });
  const edits: RowChange[] = [change(selected, next)];
  let remaining = total - next;
  if (field.step) {
    // Largest remainders assign whole units deterministically, without changing the fixed total.
    const step=field.step, units=Math.round(remaining/step);
    const quotas=rest.map(g=>units*(sum?g.value/sum:1/rest.length));
    const allocation=quotas.map(Math.floor);
    const unallocated=units-allocation.reduce((n,value)=>n+value,0);
    const order=quotas.map((q,i)=>({i,fraction:q-allocation[i]})).sort((a,b)=>b.fraction-a.fraction);
    for (const {i} of order.slice(0,unallocated)) allocation[i]++;
    return [...edits,...rest.map((g,i)=>change(g,Number((allocation[i]*step).toPrecision(14))))];
  }
  rest.forEach((g, i) => {
    const raw = (total - next) * (sum ? g.value / sum : 1 / rest.length);
    const value = i === rest.length - 1 ? remaining : Math.min(remaining, Number(raw.toPrecision(14)));
    edits.push(change(g, Number(value.toPrecision(14)))); remaining -= value;
  });
  return edits;
}

/** Invert the cumulative angle of one pie boundary, not the area of an individual sector.
 * In direct mode the denominator changes. In proportional mode earlier sectors change too. */
export function pieBoundary(groups: Group[], index: number, field: Field, fraction: number,
  policy: ChartView['editPolicy'] = 'direct'): RowChange[] {
  const group=groups[index];
  if (field.readonly || !group || group.rows.length!==1 || index===groups.length-1) return [];
  const total=groups.reduce((n,g)=>n+g.value,0);
  const prefix=groups.slice(0,index).reduce((n,g)=>n+g.value,0);
  const other=total-group.value;
  if (total<=0) return [];
  const step=field.step??10**(Math.floor(Math.log10(total))-3);
  if (policy==='direct') {
    if (other<=prefix) return [];
    const t=clamp(fraction,0,.9999);
    const value=snap(Math.max(0,(t*other-prefix)/(1-t)),field,step);
    return [{id:group.rows[0].id,values:{[field.id]:value}}];
  }
  const ratio=policy==='proportional'&&other>0?prefix/other:0;
  if (ratio>=1) return [];
  const target=ratio>0?(fraction-ratio)*total/(1-ratio):fraction*total-prefix;
  return distribute(groups,index,field,Math.round(target/step)*step,policy);
}
