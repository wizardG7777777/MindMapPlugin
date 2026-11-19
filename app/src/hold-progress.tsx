import React, { useEffect, useState } from 'react';
import { NODE_DRAG_HOLD_MS, type ScreenPoint } from './node-drag.ts';

export interface HoldProgressState { point: ScreenPoint; startedAt: number }

/** A screen-space overlay: it never participates in graph geometry or pointer hit testing. */
export function HoldProgress({ point, startedAt }: HoldProgressState) {
  const [elapsed, setElapsed] = useState(() => Math.max(0, performance.now() - startedAt));
  useEffect(() => {
    let frame = 0, disposed = false;
    const tick = () => {
      if (disposed) return;
      const next = Math.max(0, performance.now() - startedAt);
      setElapsed(next);
      if (next < NODE_DRAG_HOLD_MS) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => { disposed = true; cancelAnimationFrame(frame); };
  }, [startedAt]);
  const progress = Math.min(1, elapsed / NODE_DRAG_HOLD_MS);
  const left = Math.max(20, Math.min(point.x, window.innerWidth - 20));
  const top = Math.max(20, Math.min(point.y, window.innerHeight - 20));
  return <div className="hold-progress" role="progressbar" aria-label="长按拖拽进度"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} style={{ left, top }}>
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <circle className="hold-progress-outline" cx="18" cy="18" r="13" />
      <circle className="hold-progress-track" cx="18" cy="18" r="13" />
      <circle className="hold-progress-value" cx="18" cy="18" r="13" pathLength="100"
        strokeDasharray="100" strokeDashoffset={100 * (1 - progress)} />
    </svg>
  </div>;
}
