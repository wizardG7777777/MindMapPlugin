export interface Position { x: number; y: number }
export interface Size { width: number; height: number }
export interface Bounds extends Position, Size {}

/** Closest point outside the union of the obstacles' expanded rectangles. */
export function nearestFreePosition(desired: Position, size: Size, obstacles: Bounds[], gap = 12): Position {
  const blocked = obstacles.map(r => ({ left: r.x - size.width - gap, right: r.x + r.width + gap,
    top: r.y - size.height - gap, bottom: r.y + r.height + gap }));
  if (!blocked.some(r => desired.x > r.left && desired.x < r.right && desired.y > r.top && desired.y < r.bottom)) return { ...desired };
  const xs = [desired.x, ...new Set(blocked.flatMap(r => [r.left, r.right]))];
  let best = { ...desired }, distance = Infinity;
  for (const x of xs) {
    const dx2 = (x - desired.x) ** 2;
    if (dx2 >= distance) continue;
    const intervals = blocked.filter(r => x > r.left && x < r.right)
      .map(r => [r.top, r.bottom]).sort((a, b) => a[0] - b[0]);
    const merged: number[][] = [];
    for (const interval of intervals) {
      const last = merged.at(-1);
      if (last && interval[0] < last[1]) last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    const containing = merged.find(([top, bottom]) => desired.y > top && desired.y < bottom);
    const ys = containing ?? [desired.y];
    for (const y of ys) {
      const d = dx2 + (y - desired.y) ** 2;
      if (d < distance) { best = { x, y }; distance = d; }
    }
    if (distance === 0) break;
  }
  return best;
}

/** Capture the graph point before the popup is clamped or a submenu is clicked. */
export function screenToGraph(point: Position, canvasOrigin: Position, view: Position & { scale: number }): Position {
  if (!Number.isFinite(view.scale) || view.scale <= 0) throw new Error('画布缩放比例无效。');
  return { x: (point.x - canvasOrigin.x - view.x) / view.scale, y: (point.y - canvasOrigin.y - view.y) / view.scale };
}

export function positionAtCenter(center: Position, size: Size, obstacles: Bounds[]): Position {
  return nearestFreePosition({ x: center.x - size.width / 2, y: center.y - size.height / 2 }, size, obstacles);
}

// In translation space each member/obstacle pair excludes a rectangle of displacements.
// Keep the spaces between members available, even when an obstacle sits inside the group.
export function freeGroupDelta(desired: Position, members: Bounds[], obstacles: Bounds[]): Position {
  const conflicts = members.flatMap(member => obstacles.map(other => ({
    x: other.x - member.x - member.width, y: other.y - member.y - member.height,
    width: other.width + member.width, height: other.height + member.height,
  })));
  return nearestFreePosition(desired, { width: 0, height: 0 }, conflicts);
}
