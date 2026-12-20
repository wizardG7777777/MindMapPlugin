import React from 'react';
import type { Relation } from './document.ts';
import type { Dot } from './point-annotations.tsx';
import type { PointGroup } from './point-groups.ts';
import type { folderLayout } from './point-folder-layout.ts';
import { fieldLabel, number, truncate, type PlotInput, type Position } from './statistics-plot.tsx';
import { numeric, title } from './statistics-data.ts';
import './point-folder.css';
import { PetHead } from './pet-shapes.tsx';

export type FolderEdge={r:Relation;description:string;ends:string;hue:string};
type Layout=ReturnType<typeof folderLayout>;
type Props={
  ctx:PlotInput;group:PointGroup<Dot>;layout:Layout;active?:Dot;name?:string;
  links:FolderEdge[];current?:FolderEdge;
  tag:(dot:Dot,part:'name'|'size',at:Position,w:number,text:string)=>React.ReactNode;
};

export function action(activate:()=>void,keyboard=activate) {
  return {
    role:'button', tabIndex:0,
    onClick:(e:React.MouseEvent)=>{e.stopPropagation();activate()},
    onKeyDown:(e:React.KeyboardEvent)=>{
      if(e.key==='Enter'||e.key===' '){e.stopPropagation();e.preventDefault();keyboard()}
    },
  };
}

export const groupTitle=(g:PointGroup<Dot>)=>g.dots.length+
  (g.kind==='exact'?' 点重合':g.kind==='near'?' 点相邻':' 点相邻，含重合');

export function openFolder(ctx:PlotInput,g:PointGroup<Dot>,offset=0,focus=false){
  ctx.showPoints(g.key,offset);
  if(focus){
    const id=ctx.prefix+'-member-'+g.dots[offset].row.id;
    requestAnimationFrame(()=>document.getElementById(id)?.querySelector<SVGGElement>('.pt-member-icon')?.focus({preventScroll:true}));
  }
}

/** The preview is a UI glyph at the shared center. It never becomes a data point. */
export function folderIcon(ctx:PlotInput,g:PointGroup<Dot>){
  const dots=g.dots.slice(0,4),origin=dots[0],scale=1/Math.max(ctx.zoom,1);
  const positions=dots.length===2?[[-4.6,0],[4.6,0]]:dots.length===3?[[0,-4.6],[-4.5,3.6],[4.5,3.6]]:
    [[-4,-4],[4,-4],[-4,4],[4,4]];
  const open=()=>openFolder(ctx,g);
  return <g key={'icon-'+g.key} className="pt-folder-icon" aria-label={'展开合集 · '+groupTitle(g)}
    aria-expanded={false} {...action(open,()=>openFolder(ctx,g,0,true))}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation();open()}}
    transform={'translate('+origin.x+' '+origin.y+') scale('+scale+')'}>
    <title>{groupTitle(g)+' · 点击展开'}</title>
    <circle r={11.5} className="pt-folder-shell"/>
    {dots.map((d,i)=>d.pet!==undefined
      ? <PetHead key={d.row.id} x={positions[i][0]} y={positions[i][1]} size={dots.length===2?9:8} index={d.pet} color={d.fill}/>
      : <circle key={d.row.id} cx={positions[i][0]} cy={positions[i][1]}
      r={dots.length===2?4:3.4} fill={d.fill}/>)}
  </g>;
}

function button(x:number,y:number,label:string,run:()=>void,path:string,keyboard=run){
  return <g transform={'translate('+x+' '+y+')'} aria-label={label} className="pt-folder-action"
    {...action(run,keyboard)}>
    <title>{label}</title>
    <rect x={-12} y={-12} width={24} height={24} rx={8}/>
    <path d={path} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"/>
  </g>;
}

const previous='M2 -4 L-2 0 2 4',next='M-2 -4 L2 0 -2 4';
function stepLink(ctx:PlotInput,links:FolderEdge[],current:FolderEdge,delta:number){
  ctx.previewLink(links[(links.indexOf(current)+links.length+delta)%links.length].r.id);
}

// On small plots the full endpoint names won't fit between the paging buttons.
export function linkFooter(ctx:PlotInput,links:FolderEdge[],current:FolderEdge,compact:boolean){
  const step=(delta:number)=>stepLink(ctx,links,current,delta);
  return <span data-folder-links="">
    {compact&&links.length>1&&<button aria-label="上一条连线" onClick={()=>step(-1)}>‹</button>}
    <span title={current.description}>{'连线 '+(links.indexOf(current)+1)+' / '+links.length+' · '+current.description}</span>
    {compact&&links.length>1&&<button aria-label="下一条连线" onClick={()=>step(1)}>›</button>}
  </span>;
}

function linkBar(ctx:PlotInput,layout:Layout,links:FolderEdge[],current:FolderEdge){
  const {width,height}=layout;
  const step=(delta:number)=>stepLink(ctx,links,current,delta);
  const many=links.length>1;
  const available=width-(many?56:16);
  const note=current.r.label||current.r.semantic;
  const ends=current.ends.replace(/ (→|—) /,'$1');
  const text=ends+(note?' · '+note:'');
  const wrap=!!note&&truncate(text,available)!==text;
  const choose=()=>ctx.onRelation?.(current.r.id);
  return <g className="pt-folder-links" transform={'translate(0 '+(height-21)+')'}>
    <path d={'M12 -16H'+(width-12)} stroke="var(--mm-rule)"/>
    {many&&button(14,0,'上一条连线',()=>step(-1),previous)}
    <g className="pt-folder-link" {...action(choose)} aria-label={'选中连线 '+current.description}>
      <title>{current.description}</title>
      <rect x={(width-available)/2} y={-13} width={available} height={26} rx={6}/>
      <text textAnchor="middle" x={width/2} y={wrap?-1:4} style={{fill:current.hue}}>
        {wrap?<><tspan>{truncate(ends,available+7)}</tspan>
          <tspan x={width/2} dy={13}>{truncate(note,available)}</tspan></>:text}
      </text>
    </g>
    {many&&button(width-14,0,'下一条连线',()=>step(1),next)}
  </g>;
}

export function PointFolder({ctx,group,layout,name,active,tag,links,current}:Props){
  const {x,y,width,height,cols,pageSize,scale,linkHeight}=layout;
  const {dots,key}=group;
  const rows=Math.ceil(pageSize/cols),pages=Math.ceil(dots.length/pageSize);
  const selected=active?dots.indexOf(active):-1;
  const page=selected>=0?Math.floor(selected/pageSize):
    Math.min(pages-1,Math.floor((ctx.openPoints?.key===key?ctx.openPoints.offset:0)/pageSize));
  const start=page*pageSize,items=dots.slice(start,start+pageSize);
  const w=(width-16)/cols,h=(height-42-(pages>1?26:0)-linkHeight)/rows;
  const size=ctx.view.kind==='bubble'?ctx.view.encoding.size:undefined;
  const anchor=dots[0];
  const move=(step:number,focus=false)=>openFolder(ctx,group,((page+pages+step)%pages)*pageSize,focus);
  const close=()=>ctx.showPoints();
  const heading=groupTitle(group);
  const yPage=height-linkHeight-18;
  const origin={transformOrigin:((anchor.x-x)/scale)+'px '+((anchor.y-y)/scale)+'px'};
  return <g className="pt-folder" role="group" aria-label={'合集 · '+heading}
    transform={'translate('+x+' '+y+') scale('+scale+')'} onContextMenu={e=>{
      if(!(e.target as Element).closest('[data-member]')){e.stopPropagation();e.preventDefault()}
    }}>
    <rect className="pt-folder-bg" x={0} y={0} width={width} height={height} rx={19} style={origin}/>
    <g className="pt-folder-contents">
      <text className="pt-folder-title" x={13} y={22}>{width<100?dots.length+' 点':truncate(heading,width-43)}</text>
      {button(width-18,17,'收起合集',close,'M-4 -4L4 4M4 -4L-4 4',()=>{
        close();
        requestAnimationFrame(()=>document.getElementById(ctx.prefix+'-group-'+anchor.row.id)?.focus({preventScroll:true}));
      })}
      {items.map((dot,i)=>{
        const {row,fill}=dot,label=title(row,name);
        const sx=8+(i%cols+.5)*w,sy=34+Math.floor(i/cols)*h;
        const iconY=Math.max(10,(h-42)/2);
        const iconRadius=Math.min(14,iconY-2);
        const select=()=>ctx.onSelect([row.id],label);
        const amount=size?number(numeric(row,size)!):'';
        const summary=[label,dot.series,size?fieldLabel(ctx,size)+' '+amount:''].filter(Boolean).join(' · ');
        return <g key={row.id} data-member={row.id} data-point={row.id} data-chart-node={row.id}
          className="pt-member" id={ctx.prefix+'-member-'+row.id} data-selected={dot===active?'true':undefined}
          transform={'translate('+sx+' '+sy+')'} onClick={select}>
          <title>{summary}</title>
          <rect className="pt-member-bg" x={-w/2+2} y={0} width={w-4} height={h-2} rx={13}/>
          <g className="pt-member-icon" aria-label={'选中 '+summary} {...action(select)} aria-pressed={dot===active}>
            <rect x={-w/2+4} width={w-8} height={h-43} fill="transparent"/>
            {dot.pet===undefined?<circle cy={iconY} r={Math.max(5,iconRadius)} fill={fill}/>:
              <PetHead x={0} y={iconY} size={iconRadius*2} index={dot.pet} color={fill}/>}
            {dot===active&&<path d={'M-5 '+iconY+'l3.5 3.5 7-7'} stroke="white" strokeWidth={2}
              fill="none" strokeLinecap="round" strokeLinejoin="round"/>}
          </g>
          {tag(dot,'name',{x:0,y:h-32},w-10,truncate(label,w-12))}
          {size?tag(dot,'size',{x:0,y:h-12},w-10,truncate(amount,w-12)):
            <text textAnchor="middle" className="pt-category" y={h-8}>{truncate(dot.series,w-10)}</text>}
        </g>;
      })}
      {pages>1&&<g>
        {button(16,yPage,'上一页',()=>move(-1),previous,()=>move(-1,true))}
        <text textAnchor="middle" x={width/2} y={yPage+4} className="pt-category">
          {width>=126?'第 '+(page+1)+' 页，共 '+pages+' 页':(page+1)+'/'+pages}
        </text>
        {button(width-16,yPage,'下一页',()=>move(1),next,()=>move(1,true))}
      </g>}
      {linkHeight>0&&current&&linkBar(ctx,layout,links,current)}
    </g>
  </g>;
}
