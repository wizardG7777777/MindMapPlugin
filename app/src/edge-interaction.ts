import { useLayoutEffect, useRef, type KeyboardEvent as Key, type MouseEvent as Mouse, type PointerEvent as Pointer } from 'react';
import { guardDrag } from './node-marquee.ts';

/** Selection, label editing and keyboard activation are independent of edge geometry. */
export function edgeActivation(select:()=>void, edit:(target:Element, event?:Mouse)=>void) {
  return {
    onClick(event:Mouse) {
      if (event.ctrlKey || event.metaKey || event.button !== 0) return;
      event.stopPropagation();
      select();
    },
    onDoubleClick(event:Mouse) {
      if (event.ctrlKey || event.metaKey || event.button !== 0) return;
      event.stopPropagation();
      edit(event.currentTarget,event);
    },
    onKeyDown(event:Key) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); select(); }
      if (event.key === 'F2') { event.preventDefault(); event.stopPropagation(); edit(event.currentTarget); }
    },
  };
}

type HandleEvent=Pointer<SVGGraphicsElement>;
type Drag<T>={pointerId:number;value:T;handle:SVGGraphicsElement;canvas:Element;clientX:number;clientY:number;moved:boolean};

/** Both card edges and plotted relations keep pointer capture on their handle.
 * A cancelled session never reaches a drop callback, including after lost focus. */
export function useEndpointDrag<T>(key:unknown, callbacks:{
  preview:(value:T,e:HandleEvent)=>void;
  shift?:(value:T,held:boolean)=>void;
  clear:()=>void;
  drop:(value:T,e:HandleEvent,moved:boolean)=>void;
}) {
  const drag=useRef<Drag<T>|null>(null);
  function cancel() {
    const active=drag.current;
    if (!active) return;
    drag.current=null;
    active.canvas.removeAttribute('data-reconnecting');
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
    callbacks.clear();
  }
  useLayoutEffect(()=>{
    const unbind=guardDrag(()=>!!drag.current,cancel);
    const shift=(event:KeyboardEvent)=>{
      if(drag.current&&event.key==='Shift')callbacks.shift?.(drag.current.value,event.shiftKey);
    };
    document.addEventListener('keydown',shift,true);
    document.addEventListener('keyup',shift,true);
    return ()=>{
      unbind();
      document.removeEventListener('keydown',shift,true);
      document.removeEventListener('keyup',shift,true);
      cancel();
    };
  },[key]);
  const lost=(event:HandleEvent)=>{if (event.pointerId===drag.current?.pointerId)cancel()};
  return (value:T)=>({
    onPointerDown(event:HandleEvent) {
      const handle=event.currentTarget;
      const canvas=handle.closest('.canvas,.mm-chart');
      if (!canvas || drag.current || event.button!==0 || !event.isPrimary || event.ctrlKey || event.metaKey ||
          canvas.hasAttribute('data-panning') || canvas.hasAttribute('data-reconnecting')) return;
      event.preventDefault(); event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      drag.current={value,canvas,handle,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,moved:false};
      canvas.setAttribute('data-reconnecting','');
    },
    onPointerMove(event:HandleEvent) {
      const active=drag.current;
      if(!active||active.pointerId!==event.pointerId)return;
      active.moved ||= Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)>=3;
      if(active.moved)callbacks.preview(active.value,event);
    },
    onPointerUp(event:HandleEvent) {
      const active=drag.current;
      if (!active || active.pointerId!==event.pointerId || event.button!==0) return;
      const moved=Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)>=3;
      // Keep the handles transparent to elementFromPoint until the drop is resolved.
      try { if(moved||!active.moved)callbacks.drop(active.value,event,moved); }
      finally { cancel(); }
    },
    onLostPointerCapture:lost,
    onPointerCancel:lost,
    onClick:(event:Mouse)=>event.stopPropagation()
  });
}
