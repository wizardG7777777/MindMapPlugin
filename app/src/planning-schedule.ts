// Day numbers in UTC keep calendar-day arithmetic independent of local DST and time zones.
// Every interval is [start, end). A successor can begin on its predecessor's end day.
const DAY_MS = 86_400_000;
export function dayNumber(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const instant = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === date ? instant / DAY_MS : NaN;
}
export function isoDay(day: number): string {
  const instant = new Date(day * DAY_MS);
  if (!Number.isInteger(day) || !Number.isFinite(instant.getTime()) || instant.getUTCFullYear() < 0 || instant.getUTCFullYear() > 9999) {
    throw Error('任务日期超出可用范围。');
  }
  return instant.toISOString().slice(0, 10);
}

export interface Dependency { from: string; to: string }
export interface Task {
  id: string;
  start: number;
  days: number;
  resource?: string;
}
export interface Conflict extends Dependency { kind: 'dependency' | 'resource' }
export interface ScheduledTask extends Task {
  end: number;
  earliest: number;
  slack: number;
}

/** Stable topological order. Only call on an explicitly selected dependency or hierarchy relation.
 * Displaying an arbitrary network (including cycles and self-links) never requires a DAG. */
export function precedence(ids: string[], links: Dependency[]) {
  const parents = new Map(ids.map(id => [id, new Set<string>()]));
  const children = new Map(ids.map(id => [id, new Set<string>()]));
  for (const {from, to} of links) {
    if (!parents.has(from) || !parents.has(to)) throw Error('关系引用了不存在的对象。');
    parents.get(to)!.add(from); children.get(from)!.add(to);
  }
  const pending = new Map([...parents].map(([id, sources]) => [id, sources.size]));
  const order = ids.filter(id => !pending.get(id));
  for (const id of order) {
    for (const next of children.get(id)!) {
      const remaining = pending.get(next)! - 1;
      pending.set(next, remaining);
      if (remaining === 0) order.push(next);
    }
  }
  if (order.length !== ids.length) throw Error('此视图的依赖或层级存在回路，请检查关系。');
  return { order, parents, children };
}

export function planTasks(tasks: Task[], links: Dependency[], auto: boolean, level = false) {
  const tasksById = new Map(tasks.map(task => [task.id, task]));
  if (tasksById.size !== tasks.length) throw Error('任务编号不能重复。');
  const ids = tasks.map(t => t.id);
  for (const t of tasks) {
    if (!Number.isInteger(t.days) || t.days < 1) throw Error('工期应为正整数天。');
    isoDay(t.start); isoDay(t.start + t.days - 1);
  }
  const {order, parents, children} = precedence(ids, links);
  const planned = new Map<string, ScheduledTask>();
  const resources = new Map<string, ScheduledTask[]>();
  const conflicts: Conflict[] = [];
  // Earliest dates respect user-supplied release dates. Resource leveling reserves
  // the first open gap in topological order. This is deterministic, not an optimizer.
  let finish = -Infinity;
  for (const id of order) {
    const task = tasksById.get(id)!;
    let earliest = task.start;
    for (const source of parents.get(id)!) {
      const prev = planned.get(source)!;
      earliest = Math.max(earliest, prev.earliest + prev.days);
      if (!auto && prev.end > task.start) conflicts.push({kind:'dependency',from:source,to:id});
    }
    const bookings = task.resource ? (resources.get(task.resource) ?? []) : [];
    if (level && auto) for (const prev of bookings) {
      if (prev.start >= earliest + task.days) break;
      if (prev.end > earliest) earliest = prev.end;
    }
    const start = auto ? earliest : task.start;
    isoDay(earliest + task.days - 1);
    const entry = {...task, start, earliest, end:start + task.days, slack:0};
    planned.set(id, entry);
    if (task.resource) {
      for (const prev of bookings) {
        if (start < prev.end && entry.end > prev.start) conflicts.push({kind:'resource',from:prev.id,to:id});
      }
      const index = bookings.findIndex(b=>b.start > start);
      bookings.splice(index < 0 ? bookings.length : index, 0, entry);
      resources.set(task.resource, bookings);
    }
    finish = Math.max(finish, earliest + task.days);
  }
  // A leveled schedule also inherits ordering constraints for each exclusive resource.
  if (level && auto) for (const bookings of resources.values()) {
    for (let i = 1; i < bookings.length; i++) children.get(bookings[i-1].id)!.add(bookings[i].id);
  }
  const latest = new Map<string, number>();
  const backwards = [...planned.values()].sort((a,b) => b.earliest - a.earliest);
  for (const task of backwards) {
    let end = finish;
    for (const child of children.get(task.id)!) end = Math.min(end,latest.get(child)!);
    latest.set(task.id,end-task.days);
    task.slack = end-task.days-task.earliest;
  }
  return {tasks:ids.map(id=>planned.get(id)!), conflicts, finish:tasks.length ? finish : null};
}
