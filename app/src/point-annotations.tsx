import React from 'react';
import type { DataRow, InlineRequest, Relation } from './document.ts';
import { title, numeric, distinct } from './statistics-data.ts';
import { clamp, type Scale } from './statistics-geometry.ts';
import { axisTitle, fieldLabel, labelInk, number, titleAt, truncate, type PlotInput, type Position } from './statistics-plot.tsx';
import { pointLabels, textWidth, type Bounds, type TracePoint } from './point-layout.ts';
import type { PointGroup } from './point-groups.ts';
import { action, PointFolder, folderIcon, groupTitle, linkFooter, openFolder, type FolderEdge } from './point-folder.tsx';
import { folderLayout } from './point-folder-layout.ts';
import { relationActivation } from './chart-relations.tsx';
import './point-labels.css';

export type Dot = Position & {row:DataRow;radius:number;ports:number[];fill:string;series:string;pet?:number};
type Part = 'name' | 'x' | 'y' | 'size';
let ruler:CanvasRenderingContext2D|null|undefined;
function labelWidth(text:string) {
  if(typeof document==='undefined')return textWidth(text);
  if(ruler===undefined){
    ruler=document.createElement('canvas').getContext('2d');
    if(ruler)ruler.font='650 12px system-ui,"Microsoft YaHei",sans-serif';
  }
  return ruler?Math.ceil(ruler.measureText(text).width):textWidth(text);
}

export function pointName(ctx:PlotInput) {
  return ctx.view.encoding.label ?? ctx.field('title')?.id ?? ctx.dataset.fields.find(f=>f.type==='text')?.id;
}

/** Inline anchors are local to the chart so a paired view may expose the same row without stealing focus. */
export function annotate(ctx:PlotInput, dots:Dot[], groups:PointGroup<Dot>[], area:Bounds, sx:Scale, sy:Scale, curves:TracePoint[],
  controls:Bounds[],resizing:boolean,links:FolderEdge[]) {
  const {view,focused,selected}=ctx;
  const {left,right,bottom}=area;
  const {x,y}=view.encoding;
  const name=pointName(ctx), size=view.kind==='bubble'?view.encoding.size:undefined;
  const channels={name,x,y,size};
  const fields=distinct(Object.values(channels).filter((key):key is string=>!!key&&ctx.editable(key)));
  const active=focused!==false && !ctx.batch && !ctx.selectedRelation && selected.length===1?dots.find(d=>d.row.id===selected[0]):undefined;
  const lookup=(row:DataRow,field:string)=>ctx.prefix+'-point-'+JSON.stringify([row.id,field]);
  const compact=ctx.width<470;
  // The top gutter is usable except where the actual vertical axis title sits.
  // Keep the lower gutter free for projected coordinates and scale tick text.
  const titleWidth=textWidth(fieldLabel(ctx,y))+14;
  const labelScale=1/Math.max(1,ctx.zoom);

  function edit(row:DataRow,key?:string) {
    const field=key??fields[0];
    if(!field||!fields.includes(field)){
      ctx.onSelect([row.id],title(row,name));return;
    }
    const request=(field:string):InlineRequest=>({
      row:row.id,field,ids:[row.id],anchor:()=>document.getElementById(lookup(row,field)),
      tab(backwards) {
        if (fields.length>1) return request(fields[(fields.indexOf(field)+(backwards?-1:1)+fields.length)%fields.length]);
      },
    });
    ctx.onInline(request(field));
  }

  function tag(dot:Dot,part:Part,at:Position,w:number,text:string,inlineX=false) {
    const field=channels[part], row=dot.row, writable=ctx.editable(field);
    const label=(field?fieldLabel(ctx,field):'记录')+' '+(part==='name'?title(row,name):text);
    const guide=!inlineX&&(part==='x'||part==='y');
    // Duplicate encodings may point at one field. Keep one keyboard stop for that source value.
    const owner=field&&Object.keys(channels).find(k=>channels[k as Part]===field)===part;
    return <g id={owner&&!inlineX?lookup(row,field):undefined}
      className={'pt-tag pt-'+part} data-point={row.id} data-field={field} data-point-part={part}
      data-st-edit={writable?'true':undefined} data-active={dot===active?'true':undefined}
      aria-label={label+(writable?'':' · 只读')} {...action(()=>edit(row,field))}>
      <title>{label+(writable?' · 单击编辑':' · 只读')}</title>
      <rect x={at.x-w/2} y={at.y-11} width={w} height={22} rx={4} className={guide?'pt-readout':'pt-hit'}/>
      <text x={at.x} y={at.y+4} textAnchor="middle">{text}</text>
    </g>;
  }

  const names:React.ReactNode[]=[];
  const centered=new Set<string>();
  const opened=groups.find(g=>g.kind!=='single'&&ctx.openPoints?.key===g.key)
    ??groups.find(g=>g.kind!=='single'&&!!active&&g.dots.includes(active));
  const expanded=(g:PointGroup<Dot>)=>g===opened;
  const members=new Set(opened?.dots.map(d=>d.row.id));
  const member=active&&members.has(active.row.id)?active:undefined;
  const incident=links.filter(({r})=>members.has(r.source)||members.has(r.target));
  const related=member?incident.filter(({r})=>r.source===member.row.id||r.target===member.row.id):incident;
  const current=related.find(({r})=>r.id===ctx.folderLink)??related[0];
  const bounds={...area,top:3,left:left-4,right:ctx.width-4};
  const stops=[...controls,{left:0,top:0,right:titleWidth,bottom:30}];
  let folder:React.ReactNode,folderHint:React.ReactNode;
  if(opened){
    const origin=opened.dots[0];
    const radius=opened.dots.reduce((r,d)=>Math.max(r,d.radius+Math.hypot(d.x-origin.x,d.y-origin.y)),11*labelScale);
    const panelStops=stops.slice();
    // Reserve the largest possible grip before selection so changing the active member
    // doesn't move the folder out from under the pointer.
    if(resizing){
      const corner=radius+4*labelScale;
      panelStops.push({left:origin.x+corner-10*labelScale,top:origin.y+corner-10*labelScale,
        right:origin.x+corner+10*labelScale,bottom:origin.y+corner+10*labelScale});
    }
    const layout=folderLayout(ctx.folderViewport??bounds,{...origin,radius},opened.dots.length,dots,curves,panelStops,ctx.zoom,!!incident.length);
    const {x:left,y:top,width,height,scale}=layout;
    stops.push({left:left-3,top:top-3,right:left+width*scale+3,bottom:top+height*scale+3});
    folder=<PointFolder key={opened.key} ctx={ctx} group={opened} layout={layout} active={member} name={name}
      tag={tag} links={related} current={current}/>;
    folderHint=current?linkFooter(ctx,related,current,!layout.linkHeight):
      member?title(member.row,name)+' · '+fieldLabel(ctx,x)+' '+number(numeric(member.row,x)!)+' · '+fieldLabel(ctx,y)+' '+number(numeric(member.row,y)!):
      view.editable?'点图标选中成员，点名称编辑 · 点击空白收起':'点击图标查看成员 · 点击空白收起';
  }
  const placement=pointLabels(bounds,dots,curves,stops,labelScale);

  for(const group of groups){
    if(group.kind==='single'||expanded(group))continue;
    const caption=groupTitle(group),w=textWidth(caption)+32,h=24;
    const anchor=group.dots[0],distance=Math.max(anchor.radius,11*labelScale)+19*labelScale;
    const side=distance+(w/2-10)*labelScale;
    const at=placement.reserve([{x:anchor.x,y:anchor.y+distance},{x:anchor.x,y:anchor.y-distance},
      {x:anchor.x-side,y:anchor.y},{x:anchor.x+side,y:anchor.y},
      {x:anchor.x-side,y:anchor.y+distance},{x:anchor.x+side,y:anchor.y+distance},
      {x:anchor.x-side,y:anchor.y-distance},{x:anchor.x+side,y:anchor.y-distance},
      {x:anchor.x,y:anchor.y+distance+38*labelScale},{x:anchor.x,y:anchor.y-distance-38*labelScale}],
      (w+6)*labelScale,(h+4)*labelScale)??placement.point(anchor,w*labelScale,true)!;
    const toggle=()=>openFolder(ctx,group);
    if(group.kind==='exact')names.push(folderIcon(ctx,group));
    names.push(<g key={'badge-'+group.key} className="pt-group" data-point-group={group.kind}
      id={ctx.prefix+'-group-'+anchor.row.id} aria-label={caption+'，展开合集'} aria-expanded={false}
      {...action(toggle,()=>openFolder(ctx,group,0,true))}
      onContextMenu={e=>{e.stopPropagation();e.preventDefault();toggle()}}
      transform={'translate('+at.x+' '+at.y+') scale('+labelScale+')'}>
      <rect x={-w/2} y={-h/2} width={w} height={h} rx={7}/>
      <text textAnchor="middle" x={-6} y={4}>{caption}</text>
      <path d={'M '+(w/2-16)+' -2 l4 4 4 -4'} stroke="currentColor" strokeWidth={1.6} fill="none"/>
    </g>);
  }
  for(const group of groups) {
    if(group.kind!=='single')continue;
    const dot=group.dots[0];
    if(dots.length>100 && dot!==active)continue;
    const {row}=dot;
    const adaptive=!!size&&view.bubbleLabels==='adaptive';
    const unit=adaptive?ctx.field(size)?.unit??'':'';
    const value=size?numeric(row,size)!:0;
    const amount=unit==='B'&&value>=1000?number(value/1000)+'T':number(value)+unit;
    const inside=adaptive&&size&&size!==name&&size!==x&&size!==y&&view.palette!=='pets'&&
      (Math.hypot(labelWidth(amount)/2,7)+1.5)*labelScale<=dot.radius;
    if(inside){
      centered.add(row.id);
      // Pointer events go through to the draggable mark. A click edits the original numeric value.
      names.push(<g key={'amount-'+row.id} id={lookup(row,size)} data-point={row.id} data-field={size}
        data-point-part="size" className="pt-inside" pointerEvents="none"
        transform={'translate('+dot.x+' '+dot.y+') scale('+labelScale+')'}>
        <text textAnchor="middle" y={4} style={{fill:labelInk(dot.fill)}}>{amount}</text>
      </g>);
    }
    const sizeWidth=size&&!inside?clamp((adaptive?labelWidth(amount):textWidth(amount))+10,compact?28:32,98):0;
    const xUnit=ctx.field(x)?.unit??'';
    const xText=adaptive&&x&&x!==name&&x!==size?(xUnit==='元'?'¥':'')+number(numeric(row,x)!):'';
    const valueWidth=xText?labelWidth(xText)+8:0;
    const limit=Math.min(adaptive?(compact?120:210):108,right-left-sizeWidth-valueWidth-25);
    const raw=title(row,name);
    let text=adaptive&&labelWidth(raw)<=limit?raw:truncate(raw,limit);
    const measureName=()=>clamp((adaptive?labelWidth(text):textWidth(text))+(compact?5:10),compact?31:38,adaptive?222:122);
    let nameWidth=measureName();
    let width=nameWidth+sizeWidth+valueWidth;
    let at=placement.point(dot,width*labelScale,dot===active&&!adaptive,adaptive);
    // Preserve editable numbers before using the available space for a long name.
    if(!at&&adaptive){
      for(const cap of [90,65,44]){
        if(nameWidth<=cap)continue;
        text=truncate(raw,cap-6);
        nameWidth=measureName();
        width=nameWidth+sizeWidth+valueWidth;
        at=placement.point(dot,width*labelScale,false,true);
        if(at)break;
      }
    }
    if(!at && sizeWidth&&!adaptive) {
      width-=sizeWidth;
      at=placement.point(dot,width*labelScale);
    }
    if(!at&&adaptive)at=placement.point(dot,width*labelScale,true,true);
    if(!at) continue;
    const start=at.x-width/2;
    const dx=at.x-dot.x,dy=at.y-dot.y;
    const startRatio=(dot.radius+5*labelScale)/(Math.hypot(dx,dy)||1);
    const endRatio=1-labelScale*Math.min((width/2+1)/Math.abs(dx),10/Math.abs(dy));
    names.push(<g key={'label-'+row.id} className="pt-label" data-adaptive={adaptive||undefined}>
      {(adaptive || Math.abs(dx)>width*labelScale/2 && Math.abs(dy)>12*labelScale || Math.hypot(dx,dy)>dot.radius+(width/2+12)*labelScale) && startRatio<endRatio &&
        <line x1={dot.x+dx*startRatio} y1={dot.y+dy*startRatio}
          x2={dot.x+dx*endRatio} y2={dot.y+dy*endRatio} stroke="#91aaa8" strokeWidth={labelScale} pointerEvents="none"/>}
      <g transform={labelScale===1?undefined:'translate('+at.x+' '+at.y+') scale('+labelScale+') translate('+-at.x+' '+-at.y+')'}>
        {tag(dot,'name',{x:start+nameWidth/2,y:at.y},nameWidth,text)}
        {sizeWidth>0&&width>nameWidth&&tag(dot,'size',{x:start+nameWidth+sizeWidth/2,y:at.y},sizeWidth,amount)}
        {valueWidth>0&&tag(dot,'x',{x:start+nameWidth+sizeWidth+valueWidth/2,y:at.y},valueWidth,xText,true)}
      </g>
    </g>);
  }

  const axis=<g className="st-axis">
    {axisTitle(ctx,y,titleAt(10,21,fieldLabel(ctx,y),right-12,'start'))}
    {sy.ticks.map(n=><g key={'y'+n}>
      <line x1={left} x2={right} y1={sy.map(n)} y2={sy.map(n)} className={n===0?'st-base':''}/>
      {(!active||Math.abs(sy.map(n)-active.y)>16)&&<text textAnchor="end" y={sy.map(n)+4} x={left-9}>{number(n)}</text>}
    </g>)}
    {sx.ticks.map(n=><g key={'x'+n}>
      <line x1={sx.map(n)} y1={area.top} x2={sx.map(n)} y2={bottom}/>
      {(!active||Math.abs(sx.map(n)-active.x)>46)&&<text x={sx.map(n)} y={bottom+20} textAnchor="middle">{number(n)}</text>}
    </g>)}
    {axisTitle(ctx,x,titleAt((left+right)/2,ctx.height-6,fieldLabel(ctx,x),right-left))}
  </g>;
  let guides,readout;
  if(active){
    const {row,x:a,y:b,radius:r}=active;
    const xText=number(numeric(row,x)!), yText=number(numeric(row,y)!);
    const xWidth=clamp(textWidth(xText)+12,45,94);
    guides=<g className="pt-guides" pointerEvents="none">
      <path d={'M '+left+' '+b+' H '+a+' V '+bottom} fill="none" strokeDasharray="4 3"/>
      {!resizing&&<circle cx={a} cy={b} r={Math.max(6,r)+4} fill="none"/>}
    </g>;
    readout=<>
      {tag(active,'x',{x:clamp(a,xWidth/2+1,ctx.width-xWidth/2-1),y:bottom+16},xWidth,xText)}
      {tag(active,'y',{x:left/2,y:b},left-6,yText)}
    </>;
  }

  function relation(r:Relation,description:string,at:(t:number)=>Position,hue='#536984',ends?:string) {
    const on=focused!==false&&ctx.selectedRelation===r.id;
    const relevant=member?r.source===member.row.id||r.target===member.row.id:undefined;
    const preview=current?.r.id===r.id;
    const note=r.label||r.semantic;
    const label=truncate((ends?ends+(note?' · '+note:''):note||'说明').replace(/\s+/gu,' '),compact?170:224);
    const chars=Array.from(label),mid=chars.length>8?Math.floor(chars.length/2):Math.ceil(chars.length/2);
    const variants=[[label]];
    if(ends){
      if(note)variants.push([truncate(ends,135),truncate(note,128)]);
      variants.push([truncate(ends,116)]);
      if(note)variants.push([truncate(note,95)]);
    }else if(chars.length>=4)variants.push([chars.slice(0,mid).join(''),chars.slice(mid).join('')]);
    const font=compact?11:12,step=font+2;
    const sizes=variants.map(lines=>({
      width:Math.ceil(Math.max(...lines.map(textWidth))*font/14)+(compact?4:6),height:step*lines.length+(compact?2:4)
    }));
    const pos=placement.relation(r.id,at,sizes,on),variant=pos?.variant??0;
    const {width,height}=sizes[variant],lines=variants[variant];
    const id=ctx.prefix+'-link-'+r.id;
    const ids=r.source===r.target?[r.source]:[r.source,r.target];
    const activate=relationActivation(ctx,r.id,()=>ctx.onInline({relation:r.id,property:'label',label:'关系说明',ids,anchor:()=>document.getElementById(id)}));
    const p=pos??at(.5),anchor=pos?.anchor;
    const start=p.x-width/2,top=p.y-height/2;
    const mark=<g id={id} key={id} data-link-label={r.id} className="pt-link-label"
      data-related={relevant} data-preview={preview} data-selected={on?'true':undefined} visibility={pos?'visible':'hidden'} aria-label={description} style={{color:hue}} {...activate}>
      <title>{description}</title>
      <rect x={start} y={top} width={width} height={height} className="pt-hit"/>
      <text textAnchor="middle" style={{fontSize:font}}>{lines.map((line,i)=>
        <tspan key={i} x={p.x} y={p.y+4+(i-(lines.length-1)/2)*step}>{line}</tspan>)}</text>
    </g>;
    return {mark:<React.Fragment key={id}>
      {anchor&&<line x1={anchor.x} y1={anchor.y} x2={clamp(anchor.x,start,start+width)} y2={clamp(anchor.y,top,top+height)}
        stroke={hue} strokeWidth={1} pointerEvents="none"/>}
      {mark}
    </React.Fragment>,activate,related:relevant,preview};
  }
  return {edit,centered,names,axis,guides,readout,relation,groupTitle,expanded,folder,folderHint};
}
