import React, {useEffect, useMemo, useRef, useState} from 'react';
import { isMiami, isNature } from './chart-palettes.ts';
import { skyGradientStops } from './miami-paint.tsx';
import { PetHead } from './pet-shapes.tsx';
import {EdgeLabelLayout} from './edge-label.ts';
import {linePointKey,linePairKey} from './line-edges.ts';
import {lineValues} from './line-values.ts';
import {LineStroke,type Stroke} from './line-notes.tsx';
import type {Bounds,Position} from './node-position.ts';
import {partition,sourceIDs,type Group} from './statistics-data.ts';
import type {Drag,PlotInput} from './statistics-plot.tsx';
import './line-plot.css';

export interface Sample extends Position {
  group:Group; series:string; fill:string; stroke:string; text:string; description:string;
  drag?:Drag; edit?:(el:SVGGElement)=>void; pet?:number;
}
type Point=Sample & {ids:string[];id:string;key:string;column:number;label:Bounds;compact?:boolean};
const compareColor='var(--mi-compare,#556889)';
const rect=(p:Position,r:number)=>({x:p.x-r,y:p.y-r,width:2*r,height:2*r});
const caption=(p:Point)=>p.group.key+(p.series?' · '+p.series:'');

function prepare(samples:Sample[],area:Bounds){
  const values=lineValues(samples,{left:area.x,top:area.y,right:area.x+area.width,bottom:area.y+area.height});
  const points:Point[]=samples.map((s,i)=>{
    const ids=sourceIDs(s.group.rows),{x,y,width,height}=values[i];
    return {...s,ids,id:ids[0],key:linePointKey(ids),column:1,label:{x:x-width/2,y:y-height/2,width,height}};
  });
  const columns=partition(points,p=>p.group.key);
  for(const column of columns.values())for(const p of column)p.column=column.length;
  // Closely spaced vertices use smaller silhouettes to keep their true positions visible.
  if(points.some(p=>p.pet!==undefined))for(const column of columns.values()){
    const ordered=[...column].sort((a,b)=>a.y-b.y);
    for(let i=1;i<ordered.length;i++)if(ordered[i].y-ordered[i-1].y<22){
      ordered[i].compact=ordered[i-1].compact=true;
    }
  }
  const obstacles=points.flatMap(p=>[rect(p,p.pet===undefined||p.compact?6:11),p.label]);
  return {points,columns,obstacles};
}

// A comparison skipping a middle series bends around it. Two equal values
// still have an operable path, separate from the zero-length vertical chord.
function comparisonPath(a:Point,b:Point,column:Point[],area:Bounds){
  const dx=area.x+area.width-a.x<a.x-area.x?-1:1;
  const distance=Math.abs(b.y-a.y);
  const dir=Math.sign(b.y-a.y)||1;
  const middle=column.filter(p=>p!==a&&p!==b&&(p.y-a.y)*dir>0&&(b.y-p.y)*dir>0);
  if(distance<32){
    const r=dx*Math.min(50,Math.max(23,Math.max(a.x-area.x,area.x+area.width-a.x)-5));
    return 'M '+(a.x+dx*6)+' '+(a.y-dir*3)+' C '+(a.x+r)+' '+(a.y-dir*31)+' '+(b.x+r)+' '+(b.y+dir*31)+' '+(b.x+dx*6)+' '+(b.y+dir*3);
  }
  const start=a.y+dir*7,end=b.y-dir*7;
  if(!middle.length)return 'M '+a.x+' '+start+' L '+b.x+' '+end;
  const lane=dx*Math.min(26+middle.length*12,Math.max(a.x-area.x,area.x+area.width-a.x)-6);
  return 'M '+a.x+' '+start+' C '+(a.x+lane)+' '+start+' '+(b.x+lane)+' '+end+' '+b.x+' '+end;
}

function strokes(ctx:PlotInput,points:Point[],columns:Map<string,Point[]>,area:Bounds,paints:Map<string,string>){
  const lines:Stroke[]=[];
  const saved=ctx.view.lineEdges??[];
  const segments=new Map(saved.filter(e=>e.kind==='segment').map(e=>[linePairKey(e.source,e.target),e]));
  const index=new Map(points.map(p=>[p.key,p]));
  for(const edge of saved){
    if(edge.kind!=='comparison')continue;
    const a=index.get(linePointKey(edge.source)),b=index.get(linePointKey(edge.target));
    if(!a||!b||a.group.key!==b.group.key||a.series===b.series)continue;
    const path=comparisonPath(a,b,columns.get(a.group.key)!,area);
    lines.push({...edge,path,color:compareColor,from:caption(a),to:caption(b),
      caption:a.group.key+' · '+a.series+(edge.direction==='directed'?' → ':' — ')+b.series});
  }
  const last=new Map<string,Point>();
  for(const b of points){
    const a=last.get(b.series);
    last.set(b.series,b);
    if(!a)continue;
    const pair=linePairKey(a.ids,b.ids);
    lines.push({id:'series:'+pair,kind:'segment',direction:'undirected',source:a.ids,target:b.ids,
      label:segments.get(pair)?.label??'',color:b.stroke,paint:paints.get(b.series),path:'M '+a.x+' '+a.y+' L '+b.x+' '+b.y,
      from:caption(a),to:caption(b),caption:(a.series?a.series+' · ':'')+a.group.key+' — '+b.group.key});
  }
  return lines;
}

/** Use plot coordinates so flat segments remain visible and the colors
 * continue through every joint, including gaps in a series. */
function seriesPaint(ctx:PlotInput,points:Point[],bottom:number){
  const paints=new Map<string,string>();
  if(!isMiami(ctx.view.palette)&&!isNature(ctx.view.palette)&&ctx.view.palette!=='pets')return {paints,wash:null};
  const groups=partition(points,p=>p.series);
  const wash=<g pointerEvents="none" aria-hidden="true">{Array.from(groups,([key,line],i)=>{
    if(line.length<2)return null;
    const id=ctx.prefix+'-wash-'+i, color=line[0].stroke;
    const manual=line.every(p=>p.ids.every(row=>ctx.view.colors?.[row]===color));
    const stops=!manual&&skyGradientStops(ctx.view,color,'stroke');
    if(stops)paints.set(key,'url(#'+id+'-stroke)');
    const d='M'+line.map(p=>p.x+' '+p.y).join('L')+'V'+bottom+'H'+line[0].x+'Z';
    return <g key={key}>
      <defs>
        {stops&&<linearGradient id={id+'-stroke'} data-sky={color} gradientUnits="userSpaceOnUse"
          x1={line[0].x} x2={line[line.length-1].x} y1="0" y2="0">{stops}</linearGradient>}
        <linearGradient id={id} x2="0" y2="1">
          {stops?skyGradientStops(ctx.view,color,'wash'):<>
            <stop stopColor={color} stopOpacity=".29"/>
            <stop offset="1" stopColor={color} stopOpacity=".015"/>
          </>}
        </linearGradient>
      </defs>
      <path d={d} fill={'url(#'+id+')'}/>
    </g>;
  })}</g>;
  return {paints,wash};
}

export function LinePlot({ctx,samples,area,bottom}:{ctx:PlotInput;samples:Sample[];area:Bounds;bottom:number}){
  const miami=isMiami(ctx.view.palette);
  const pets=ctx.view.palette==='pets';
  const {points,columns,obstacles}=prepare(samples,area);
  const {paints,wash}=seriesPaint(ctx,points,bottom);
  const lines=strokes(ctx,points,columns,area,paints);
  const compared=new Set(pets?lines.filter(e=>e.kind==='comparison').flatMap(e=>[linePointKey(e.source),linePointKey(e.target)]):[]);
  const [layer,setLayer]=useState<SVGGElement|null>(null);
  const layout=useMemo(()=>new EdgeLabelLayout(area),[area.x,area.y,area.width,area.height]);
  const link=ctx.lineStart;
  const start=link&&points.find(d=>d.ids.includes(link.from));
  const targets=new Map<string,Point>();
  if(start)for(const p of columns.get(start.group.key)!)
    if(link.targets.has(p.key))targets.set(p.id,p);
  const arrow=ctx.prefix+'-compare';
  return <g className="ln-plot">
    <defs><marker id={arrow} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0 0L8 4 0 8 2 4Z" fill={compareColor}/>
    </marker></defs>
    {wash}
    {lines.map(edge=><LineStroke key={edge.id} ctx={ctx} edge={edge} layout={layout} layer={layer} obstacles={obstacles}/>)}
    {start&&<LinePreview source={start} targets={targets} column={columns.get(start.group.key)!}
      area={area} directed={link.directed} arrow={arrow}/>}
    {points.map(p=>{
      const {x,y,label,group}=p;
      const cx=label.x+label.width/2,cy=label.y+label.height/2;
      const guide=Math.abs(cx-x)>11||Math.abs(cy-y)>30;
      const state=!start?undefined:p===start?'source':targets.has(p.id)?'target':'muted';
      const portrait=p.pet!==undefined;
      const radius=portrait&&!p.compact&&!start&&!compared.has(p.key)?11:miami||pets?6:5;
      return <g key={p.key} data-line-point={p.id} data-line-column={p.column} data-link-state={state}>
        {guide&&<line x1={x} y1={y} x2={cx} y2={cy} stroke={p.fill} strokeOpacity=".6" pointerEvents="none"/>}
        {(state==='source'||state==='target')&&<circle className="ln-halo" cx={x} cy={y} r={10}
          stroke="var(--mm-accent)" strokeWidth={2} strokeDasharray={state==='target'?'3 2':undefined}
          fill="var(--mm-accent)" fillOpacity=".12" pointerEvents="none"/>}
        {ctx.mark(p.key,group.rows,p.description,<>
          <circle cx={x} cy={y} r={10} fill="transparent"/>
          <circle cx={x} cy={y} opacity={portrait?0:undefined} r={radius} fill={p.fill===p.stroke&&!p.ids.every(id=>ctx.view.colors?.[id]===p.fill)?(paints.get(p.series)??p.fill):p.fill}
            stroke="var(--mi-divider,#fff)" strokeWidth={miami?2:1.6}/>
          {portrait&&<PetHead x={x} y={y} size={2*radius} color={p.fill} index={p.pet!}/>}
          {(miami||pets)&&<g pointerEvents="none">
            <rect {...label} rx={label.height/2} fill="var(--mi-badge,#fff)" fillOpacity=".93" stroke={p.fill} strokeOpacity=".72"/>
          </g>}
          <rect {...label} rx={4} fill="transparent"/>
          <text data-st-value="" className="ln-value" style={pets?{stroke:'none'}:undefined} x={cx} y={cy+4} textAnchor="middle">{p.text}</text>
        </>,ctx.lineStart?undefined:p.drag,undefined,'line',ctx.lineStart?undefined:p.edit)}
      </g>;
    })}
    <g ref={setLayer} className="ln-notes"/>
  </g>;
}

// Track the whole plot (including blank space) without laying out labels again on each move.
function LinePreview({source,targets,column,area,directed,arrow}:{
  source:Point;targets:Map<string,Point>;column:Point[];area:Bounds;directed:boolean;arrow:string;
}){
  const path=useRef<SVGPathElement>(null);
  const [d,setPath]=useState('');
  useEffect(()=>{
    const svg=path.current!.ownerSVGElement!;
    const move=(event:PointerEvent)=>{
      const id=event.target instanceof Element&&event.target.closest('[data-line-point]')?.getAttribute('data-line-point');
      const target=id&&targets.get(id);
      if(target){setPath(comparisonPath(source,target,column,area));return}
      const matrix=svg.getScreenCTM();
      if(!matrix)return;
      const cursor=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
      const dx=cursor.x-source.x,dy=cursor.y-source.y,len=Math.hypot(dx,dy);
      setPath(len<15?'':'M '+(source.x+dx*10/len)+' '+(source.y+dy*10/len)+' L '+cursor.x+' '+cursor.y);
    };
    const leave=()=>setPath('');
    svg.addEventListener('pointermove',move);
    svg.addEventListener('pointerleave',leave);
    return ()=>{
      svg.removeEventListener('pointermove',move);
      svg.removeEventListener('pointerleave',leave);
    };
  },[source,targets,column,area]);
  return <path ref={path} className="ln-preview" d={d} pointerEvents="none" fill="none" aria-hidden="true"
    stroke={compareColor} strokeWidth={2} strokeDasharray={directed?undefined:'5 4'}
    markerEnd={directed?'url(#'+arrow+')':undefined}/>;
}
