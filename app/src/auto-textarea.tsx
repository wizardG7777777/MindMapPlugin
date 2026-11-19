import React, { useLayoutEffect, useRef } from 'react';

/** Grow inside the card's scroll region; the editor never defines the outer card size. */
export function AutoTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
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
  }, [props.value]);
  return <textarea {...props} ref={ref} rows={1} />;
}
