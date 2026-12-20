import type { ChartView, DataRow } from './document.ts';
import { clamp } from './statistics-geometry.ts';

type Edges=[number,number];
export type BarSide='left'|'right';

/** Each series owns its own strip of a category. Store fractions of the strip
 * so a resize survives a narrower window or the introduction of a second chart. */
export function barFrame(view:ChartView,rows:DataRow[],center:number,stride:number,span:number,index:number){
  const step=Math.min(stride*.86/span,118);
  const available=step-Math.min(4,step*.10);
  const midpoint=center+(index-(span-1)/2)*step;
  const origin=midpoint-available/2;
  const minWidth=Math.min(16,available*.48);
  const initial=Math.min(64*.92,step*.70);
  const defaults:Edges=[(available-initial)/(2*available),(available+initial)/(2*available)];
  const stored=rows.map(r=>view.barBounds?.[r.id]).find(Boolean);
  const edges=stored??defaults;
  // A very narrow bar saved on a wide display still needs distinct hit targets.
  const width=Math.max(minWidth,(edges[1]-edges[0])*available);
  const left=clamp((edges[0]+edges[1])*available/2-width/2,0,available-width);
  return {origin,available,minWidth,left:origin+left,right:origin+left+width,midpoint,step};
}

export type BarFrame=ReturnType<typeof barFrame>;

export function resizeBar(frame:BarFrame,side:BarSide,delta:number) {
  const {origin,available,minWidth}=frame;
  const left=side==='left'?clamp(frame.left+delta,origin,frame.right-minWidth):frame.left;
  const right=side==='right'?clamp(frame.right+delta,frame.left+minWidth,origin+available):frame.right;
  const ratio=(x:number)=>x>=origin+available?1:Math.max(0,(x-origin)/available);
  const bounds:Edges=[ratio(left),ratio(right)];
  return {bounds,width:right-left,changed:Math.abs((right-left)-(frame.right-frame.left))>1e-6};
}
