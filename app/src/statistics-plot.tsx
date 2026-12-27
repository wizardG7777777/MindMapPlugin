import React from 'react';
import type { ChartProps, ChartView, DataRow, Field, RowChange } from './document.ts';
import type { Scale } from './statistics-geometry.ts';
import { linear, logarithmic } from './statistics-geometry.ts';
import { chartPalettes } from './chart-palettes.ts';
import type { BubbleLayout } from './chart-line.ts';
import type { Bounds } from './point-layout.ts';
import type { BarSide } from './bar-geometry.ts';

export interface Position { x:number; y:number }
export type Preview = {
  changes:RowChange[]; patch?: Partial<ChartView>; caption:string;
};
export type Drag = (current:Position, origin:Position) => Preview;
type Legend = { label:string; color:string; rowId?:string; seriesIds?:string[]; edit?:(anchor: Element)=>void };
export interface Plot {
  width:number; height:number; marks:React.ReactNode;
  legend?: Legend[]; hint?:React.ReactNode; detail?:string; linkLegend?:string;
}
type Marks = (key:string, rows:DataRow[], title:string, body:React.ReactNode, drag?:Drag,
  cursor?: 'ns-resize'|'ew-resize'|'nwse-resize'|'crosshair'|'move', role?:string, customActivate?:(anchor:SVGGElement)=>void,
  sides?:Record<BarSide,Drag>) => React.ReactNode;

export interface PlotInput extends ChartProps {
  bubbleLayout:BubbleLayout;
  zoom:number;
  openPoints?:{key:string;offset:number};
  showPoints:(key?:string,offset?:number,keepSelection?:boolean)=>void;
  folderLink?:string;
  folderViewport?:Bounds;
  previewLink:(id?:string)=>void;
  width:number; height:number; prefix:string;
  mark: Marks;
  connectionCaption:(text:string)=>void;
  inspect:(anchor:Element, rows:DataRow[], field:string, summary:string)=>void;
  scale:(name:string, values:number[], start:number, end:number, zero:boolean, count?:number) => Scale;
  radius:(top:number) => number;
  color:(n:number) => string;
  field:(id?:string) => Field | undefined;
  editable:(id?:string) => boolean;
}

export const swatch = (view: ChartView & {seriesColors?:readonly string[]}, n:number) => {
  const colors = view.seriesColors ?? chartPalettes[view.palette ?? 'ocean'].colors;
  return colors[n] ?? 'hsl(' + ((n*137.508)%360) + (view.palette==='miami-night'?' 100% 59%)':' 53% 44%)');
};

/** A group never takes the individual color of an arbitrary member. */
export function markColor(view:ChartView,rows:DataRow[],fallback:string) {
  return view.colors?markIdsColor(view,rows.map(row=>row.id),fallback):fallback;
}

export function markIdsColor(view:ChartView,ids:string[],fallback:string) {
  const color=ids.length?view.colors?.[ids[0]]:undefined;
  return color&&ids.every(id=>view.colors?.[id]===color)?color:fallback;
}

/** Pick a contrasting label when users tint a filled object. */
export function labelInk(color:string,dark='#101822') {
  if(!/^#[\da-f]{6}$/i.test(color))return '#fff';
  const [r,g,b]=[1,3,5].map(i=>{
    const c=parseInt(color.slice(i,i+2),16)/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b>.18?dark:'#fff';
}

/** Freeze the chart's measurement scale through pointer capture to avoid zooming under the cursor. */
export function dimensions(logX=false) {
  const scales = new Map<string, Scale>();
  let radiusLimit: number | undefined;
  const scale:PlotInput['scale'] = (name, ...params) => {
    if (!scales.has(name)) scales.set(name,logX&&name==='x'
      ?logarithmic(params[0],params[1],params[2],params[4]):linear(...params));
    return scales.get(name)!;
  };
  return { scale, radius: (top:number) => radiusLimit ??= top };
}

export function number(value:number) {
  const n = Math.abs(value);
  return n && (n < .001 || n >= 1000000) ? value.toExponential(2) : Number(value.toPrecision(7)).toString();
}

export function truncate(label:string, pixels:number) {
  let width=0, out='';
  for (const ch of label) {
    width += ch.charCodeAt(0)>255 ? 13 : 8;
    if (width > pixels) return out.slice(0,-1)+'…';
    out+=ch;
  }
  return out;
}

export function fieldLabel(ctx:PlotInput, id?:string) {
  const field = ctx.field(id);
  return field ? field.name + (field.unit ? ' · ' + field.unit : '') : id || '';
}

export function titleAt(x:number, y:number, label:string, pixels:number, anchor:'start'|'middle'|'end'='middle') {
  return <text x={x} y={y} textAnchor={anchor}>{truncate(label,pixels)}<title>{label}</title></text>;
}

export function axisTitle(ctx:PlotInput, id:string|undefined, content:React.ReactNode){
  if(!id || !ctx.view.editable || ctx.view.editPolicy==='readonly')return content;
  const edit=(el:SVGGElement)=>ctx.onInline({axisTitle:id,anchor:el});
  return <g className="st-axis-title" data-axis={id} role="button" aria-label={'修改轴标题 '+ctx.field(id)?.name}
    tabIndex={0} onClick={e=>edit(e.currentTarget)} onKeyDown={e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();edit(e.currentTarget)}
    }}>{content}</g>;
}
export function yAxis(scale:Scale, left:number, right:number, label:string,ctx?:PlotInput) {
  const caption=titleAt(10,21,label,right-12,'start');
  return <g className="st-axis">
    {ctx?axisTitle(ctx,ctx.view.encoding.y,caption):caption}
    {scale.ticks.map(tick=><g key={tick}>
      <line x1={left} x2={right} y1={scale.map(tick)} y2={scale.map(tick)} className={tick===0?'st-base':''}/>
      <text textAnchor="end" y={scale.map(tick)+4} x={left-9}>{number(tick)}</text>
    </g>)}
  </g>;
}
export const stepSize = (scale:Scale) => 10 ** (Math.floor(Math.log10(scale.step)) - 1);
export const axisWidth = (scale:Scale) => Math.max(40, ...scale.ticks.map(t=>number(t).length*8+18));
export const noData = '当前筛选下没有可绘制的有效数值。';
