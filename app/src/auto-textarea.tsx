import React, { useLayoutEffect, useRef } from 'react';

import { attachTextCaret } from './text-caret.ts';

/** Grow inside the card's scroll region; the editor never defines the outer card size. */
export function AutoTextarea({ expanded, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { expanded?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    const resize = () => {
      const region = element.closest<HTMLElement>('.node-body, .node-heading') ?? element.parentElement;
      const top = region?.scrollTop ?? 0, left = region?.scrollLeft ?? 0;
      element.style.height = '0px';
      element.style.height = `${element.scrollHeight}px`;
      if (region) { region.scrollTop = top; region.scrollLeft = left; }
    };
    resize();
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) { width = element.clientWidth; resize(); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [props.value, expanded]);
  const caret = useRef<HTMLSpanElement>(null);
  const painter = useRef<ReturnType<typeof attachTextCaret> | null>(null);
  useLayoutEffect(() => {
    painter.current = attachTextCaret(ref.current!, caret.current!);
    return () => { painter.current?.dispose(); painter.current = null; };
  }, []);
  useLayoutEffect(() => { painter.current?.update(); });
  // Native caret scrolling happens before the controlled textarea grows.
  // Reveal the new line in the card only, leaving the canvas where it was.
  useLayoutEffect(() => {
    const mark = caret.current!, input = ref.current!;
    const region = input.closest<HTMLElement>('.node-body, .node-heading');
    if (!region || mark.hidden || region.scrollHeight <= region.clientHeight) return;
    const box = region.getBoundingClientRect(), line = mark.getBoundingClientRect();
    const scale = box.height / parseFloat(getComputedStyle(region).height);
    if (!(scale > 0)) return;
    const margin = Math.min(4 * scale, Math.max(0, (box.height - line.height) / 2));
    if (line.bottom > box.bottom - margin) region.scrollTop += Math.ceil((line.bottom - box.bottom + margin) / scale);
    else if (line.top < box.top + margin) region.scrollTop -= Math.ceil((box.top + margin - line.top) / scale);
  }, [props.value]);
  return <span className="text-input"><textarea {...props} ref={ref} rows={1} />
    <span ref={caret} className="text-caret" aria-hidden="true" hidden /></span>;
}
