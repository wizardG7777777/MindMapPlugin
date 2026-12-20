import React from 'react';
import type { Direction } from './model.ts';
import './link-presentation.css';

export const linkNames={
  directed:{label:'有向连线',add:'添加有向连线',change:'改为有向连线'},
  undirected:{label:'无向连线',add:'添加无向连线',change:'改为无向连线'},
} as const;

/** Shared visual key. The tip is local so multiple charts need no global marker IDs. */
export function LinkSample({direction}:{direction:Direction}){
  const arrow=direction==='directed';
  return <svg className="mm-link-sample" data-link-sample={direction} aria-hidden="true" focusable="false"
    width="30" height="14" viewBox="0 0 30 14">
    <line x1="1" y1="7" x2={arrow?23:29} y2="7" stroke="currentColor" strokeWidth="1.8"
      strokeDasharray={arrow?undefined:'5 3'}/>
    {arrow&&<path fill="currentColor" stroke="none" d="M21 2.5 30 7 21 11.5Z"/>}
  </svg>;
}

export function LinkLegend({color}:{color:string}){
  return <span className="mm-link-legend" role="group" aria-label="连线图例" title="颜色帮助区分交叉和并行的连线，箭头表示方向" style={{'--link-color':color} as React.CSSProperties}>
    {(['directed','undirected'] as const).map(direction=>
      <span key={direction}><LinkSample direction={direction}/>{linkNames[direction].label}</span>)}
  </span>;
}
