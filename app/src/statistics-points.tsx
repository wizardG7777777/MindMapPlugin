import React from 'react';
import { isMiami, isNature } from './chart-palettes.ts';
import { miamiPaint } from './miami-paint.tsx';
import type { ChartView, Dataset, DataRow, Values } from './document.ts';
import { category, movePoints, numeric, partition, read, snap, title } from './statistics-data.ts';
import { clamp, extent, type Scale } from './statistics-geometry.ts';
import { axisWidth, fieldLabel, markColor, noData, number, stepSize, type Drag, type Plot, type PlotInput } from './statistics-plot.tsx';
import { annotate, pointName, type Dot } from './point-annotations.tsx';
import { connectorPosition, resizeControl, resizeCorner } from './point-controls.tsx';
import { box, type Bounds } from './point-layout.ts';
import { ChartRelationControls } from './chart-relations.tsx';
import { groupPoints, scatterRadius, type PointGroup } from './point-groups.ts';
import { edgeColor, natureEdgeColor, nightEdgeColor, petEdgeColor } from './edge-crossings.ts';
import { PetHead } from './pet-shapes.tsx';

function pointLink(view:ChartView,index:number) {
  if(isNature(view.palette))return natureEdgeColor(view.palette,index);
  if(view.palette==='miami-night')return nightEdgeColor(index);
  if(view.palette==='pets')return petEdgeColor(index);
  return view.palette==='miami-day' && index===0 ? '#177f81' : edgeColor(index);
}

// Read the very scales used for drawing, scoped to one chart of a paired view.
const pointScales=new WeakMap<SVGSVGElement,{view:string;x:Scale;y:Scale}>();
export function pointValuesAt(anchor:Element,clientX:number,clientY:number,view:ChartView,dataset:Dataset):Values {
  const values:Values={};
  const svg=anchor.closest('.mm-chart')?.querySelector<SVGSVGElement>('svg.st-plot');
  const scales=svg&&pointScales.get(svg), matrix=svg?.getScreenCTM();
  if(!scales||scales.view!==view.id||!matrix)return values;
  const point=new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse());
  for(const axis of ['x','y'] as const){
    const field=dataset.fields.find(f=>f.id===view.encoding[axis]);
    if(!field||field.readonly||Object.hasOwn(values,field.id))continue;
    const scale=scales[axis];
    values[field.id]=snap(clamp(scale.invert(point[axis]),scale.min,scale.max),field,stepSize(scale));
  }
  return values;
}

function routes(ctx:PlotInput,dots:Dot[],area:Bounds,groups:PointGroup<Dot>[]) {
  const index=new Map(dots.map(d=>[d.row.id,d]));
  // Allocate lanes by the visible pair of positions. The two edges A→B and A→C
  // share an approach when B and C coincide, but keep both original endpoint IDs.
  const sites=new Map<string,string>();
  for(const group of groups)for(const site of group.exact){
    if(site.length<2)continue;
    const representative=site.map(d=>d.row.id).sort()[0];
    for(const d of site)sites.set(d.row.id,representative);
  }
  const visual=sites.size?ctx.relations.map(r=>({...r,
    source:sites.get(r.source)??r.source,target:sites.get(r.target)??r.target})):ctx.relations;
  const anchors=sites.size?dots.map(d=>sites.has(d.row.id)?
    {...d,radius:Math.max(d.radius,11/Math.max(1,ctx.zoom))}:d):dots;
  const {paths,colors}=ctx.bubbleLayout.update(anchors,visual,ctx.view.lineKinds,area);
  if(sites.size)dots.forEach((d,i)=>d.ports=anchors[i].ports);
  const name=pointName(ctx);
  return ctx.relations.flatMap(r=>{
    const route=paths.get(r.id);
    if(!route)return [];
    const a=index.get(r.source)!,b=index.get(r.target)!;
    const ends=title(a.row,name)+(r.direction==='directed'?' → ':' — ')+title(b.row,name);
    const description=ends+' · '+(r.label||r.semantic||'连线');
    const shared=sites.has(r.source)||sites.has(r.target);
    return [{r,id:r.id,description,ends,shared,rows:a===b?[a.row]:[a.row,b.row],...route,color:colors.get(r.id)??0}];
  });
}

function overlay(ctx:PlotInput, links:ReturnType<typeof routes>, tags:ReturnType<typeof annotate>) {
  const arrow=(color:number)=>ctx.prefix+'-arrow-'+color;
  const labels:React.ReactNode[]=[];
  const colors=new Set(links.filter(l=>l.r.direction==='directed').map(l=>l.color));
  return <>
    <defs>{Array.from(colors,color=><marker key={color} id={arrow(color)} markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0 0 L9 4.5 L0 9 Z" fill={pointLink(ctx.view,color)}/>
    </marker>)}</defs>
    {links.map(({r,description,rows,path,at,color,ends,shared})=>{
      const hue=pointLink(ctx.view,color);
      const {mark,activate,related,preview}=tags.relation(r,description,at,hue,shared?ends:undefined);
      labels.push(mark);
      return <g key={r.id} data-mark="link" className="st-mark" data-key={'link-'+r.id}
        data-source={JSON.stringify(rows.map(row=>row.id))} {...activate} aria-label={description}>
          <title>{description}</title>
          <g data-link-id={r.id} data-direction={r.direction} data-selected={ctx.selectedRelation===r.id?'true':undefined}
            data-related={related} data-preview={preview}
            data-edge-kind={ctx.view.lineKinds?.[r.id]??'bezier'}>
          <path d={path} fill="none" stroke="transparent" strokeWidth={12}/>
          <path d={path} fill="none" stroke="var(--mm-paper,#fff)" strokeWidth={4.5} pointerEvents="none"/>
          <path d={path} fill="none" stroke={hue} strokeWidth={1.65}
            markerEnd={r.direction==='directed'?'url(#'+arrow(color)+')':undefined}
            strokeDasharray={r.direction==='undirected'?'5 4':undefined}/>
          </g>
        </g>;
    })}
    {labels}
  </>;
}

export function points(ctx:PlotInput):Plot {
  const { view, width, height }=ctx;
  const { x,y,size,color }=view.encoding;
  const label=pointName(ctx);
  const bubble=view.kind==='bubble';
  const pets=view.palette==='pets';
  const adaptive=bubble&&view.bubbleLabels==='adaptive';
  const valid=ctx.rows.filter(row=>numeric(row,x)!==undefined&&numeric(row,y)!==undefined&&
    (!bubble||(numeric(row,size)??-1)>=0));
  if (!valid.length) throw new Error(bubble?'气泡图需要有效的横纵坐标和非负的面积数值。':noData);
  // Adding a relationship must not change the axes or area scale. A manual resize
  // retains its starting reference, so even the largest bubble can visibly shrink.
  const largest=bubble?extent(valid.map(r=>numeric(r,size)!))[1]||1:1;
  const reference=Math.max(ctx.radius(view.sizeReference??largest),largest/2);
  // Magnification separates centers. Keep one screen scale for every bubble's area.
  const zoom=Math.max(1,ctx.zoom);
  const baseRadius=clamp(Math.min(width,height)*(pets&&bubble ? .087 : adaptive ? .088 : .071),14,pets&&bubble?50:44);
  const referenceRadius=baseRadius/zoom;
  // Only scatter marks have a non-quantitative radius. Keep the original area scale for bubbles.
  const scatterSize=pets&&valid.length<=100?13/zoom:scatterRadius(ctx.zoom);
  const gap=(bubble?baseRadius:pets?scatterSize*zoom:7)+5;
  const bottom=height-49,top=32;
  const reserveBelow=bubble&&width<460?Math.min(32,(bottom-top-2*gap)*.29):0;
  const sy=ctx.scale('y',valid.map(row=>numeric(row,y)!),bottom-gap-reserveBelow,top+gap,false,Math.max(3,Math.floor((bottom-top-2*gap)/40)));
  const left=Math.max(60,axisWidth(sy)),right=width-20;
  const sx=ctx.scale('x',valid.map(row=>numeric(row,x)!),left+gap,right-gap,false,Math.max(1,Math.floor((right-left-2*gap)/80)));
  const series=(r:DataRow)=>color?category(read(r,color)):'';
  const bySeries=partition(valid,series);
  const colors=Array.from(bySeries.keys());
  const indices=new Map(colors.map((name,i)=>[name,i]));
  const dots:Dot[]=valid.map((row,i)=>{
    const name=series(row), index=indices.get(name)!;
    return {row,x:sx.map(numeric(row,x)!),y:sy.map(numeric(row,y)!),
      fill:view.colors?.[row.id]??ctx.color(adaptive&&!color?i:index),series:name,pet:pets?(colors.length>1?index:i):undefined,
      ports:[],radius:bubble?Math.sqrt(numeric(row,size)!/reference)*referenceRadius:scatterSize};
  })
    .sort((a,b)=>b.radius-a.radius);
  const groups=groupPoints(dots,d=>[numeric(d.row,x)!,numeric(d.row,y)!],ctx.zoom,bubble);
  const groupOf=new Map<Dot,PointGroup<Dot>>();
  for(const group of groups)for(const dot of group.dots)groupOf.set(dot,group);
  const writableX=x&&ctx.editable(x)?ctx.field(x):undefined;
  const writableY=y&&ctx.editable(y)&&y!==x?ctx.field(y):undefined;
  const writableSize=bubble&&size!==x&&size!==y&&ctx.editable(size)?ctx.field(size):undefined;
  const canDrag=!!(writableX||writableY);
  const caption=(r:DataRow)=>[label?title(r,label):r.id,...[x,y,bubble&&size].flatMap(k=>k?
    [(ctx.field(k)?.name??'')+' '+number(numeric(r,k)!)+(ctx.field(k)?.unit??'')]:[])].join(' · ');
  const area={left,right,top,bottom};
  const links=view.overlay?routes(ctx,dots,area,groups):[];
  const curves=links.length>150?[]:links.flatMap(link=>{
    const steps=clamp(Math.ceil(link.length/7),8,120);
    return Array.from({length:steps+1},(_,i)=>{
      const {x,y}=link.at(i/steps);
      return {x,y,id:link.id};
    });
  });
  const active=ctx.focused!==false&&!ctx.batch&&!ctx.selectedRelation&&ctx.selected.length===1?dots.find(d=>d.row.id===ctx.selected[0]):undefined;
  const picked=new Set(ctx.batch&&ctx.focused!==false?ctx.selected:[]);
  const members=valid.filter(row=>picked.has(row.id));
  const translate:Drag=(p,s)=>{
    const axes=[];
    if(writableX&&(!bubble||x!==size)&&Math.abs(p.x-s.x)>1)
      axes.push({field:writableX,delta:sx.invert(p.x)-sx.invert(s.x),step:stepSize(sx)});
    if(writableY&&(!bubble||y!==size)&&Math.abs(p.y-s.y)>1)
      axes.push({field:writableY,delta:sy.invert(p.y)-sy.invert(s.y),step:stepSize(sy)});
    const changes=movePoints(members,axes);
    return {changes,caption:'移动 '+members.length+' 个点 · Esc 取消'};
  };
  // Keep the selected participant on top for drag and link hit testing.
  const ordered:Dot[]=[], rings:React.ReactNode[]=[];
  const coincident=new Map<Dot,number>();
  for(const group of groups)for(const site of group.exact){
    const front=site.find(d=>d===active)??(bubble?site[site.length-1]:site[0]);
    for(const dot of site){
      if(site.length>1)coincident.set(dot,site.length);
      if(dot!==front)ordered.push(dot);
    }
    if(front!==active)ordered.push(front);
    if(site.length<2)continue;
    // Never inflate a bubble's data-encoded area. White seams separate unequal disks;
    // concentric outlines distinguish coincident markers of similar size.
    const others=site.filter(d=>d!==front&&(!bubble||front.radius-d.radius>-4/zoom));
    others.slice(0,3).forEach((d,i)=>{
      const r=bubble?Math.max(4/zoom,Math.min(front.radius,d.radius))-(i*4+2)/zoom:front.radius+(i*3.5+3)/zoom;
      if(r<=1/zoom)return;
      rings.push(<g key={d.row.id} className="pt-ring" pointerEvents="none" fill="none" aria-hidden="true">
        <circle cx={d.x} cy={d.y} r={r} stroke="var(--mm-paper)" strokeWidth={4/zoom}/>
        <circle cx={d.x} cy={d.y} r={r} stroke={d.fill} strokeWidth={2.4/zoom}/>
      </g>);
    });
  }
  if(active)ordered.push(active);
  const ports=new Map<Dot,{x:number;y:number}>();
  if(ctx.onConnect&&!ctx.batch)for(const dot of ordered) {
    if(dot===active || (bubble&&dots.length<=100&&groupOf.get(dot)!.kind==='single'))
      ports.set(dot,connectorPosition(dot,dots,zoom));
  }
  const controls=Array.from(ports.values(),p=>box(p,16/zoom,16/zoom));
  if(active&&writableSize)controls.push(box(resizeCorner(active,zoom),20/zoom,20/zoom));
  const tags=annotate(ctx,dots,groups,area,sx,sy,curves,controls,!!writableSize,
    links.map(({r,ends,description,color})=>({r,ends,description,hue:pointLink(view,color)})));
  const connections=view.overlay&&overlay(ctx,links,tags);
  const resize=active&&writableSize&&resizeControl(ctx,active,writableSize,reference,referenceRadius,()=>tags.edit(active.row,size));
  const sheen=isMiami(view.palette)?ctx.prefix+'-sheen':undefined;
  const night=view.palette==='miami-night';
  const sky=sheen||isNature(view.palette)?miamiPaint(view,ctx.prefix):undefined;
  const marks=ordered.map(dot=>{
    const {row,x:a,y:b,radius:r}=dot;
    const group=groupOf.get(dot)!;
    const grouped=group.kind!=='single';
    const isolated=!grouped||dot===active;
    const description=grouped?tags.groupTitle(group)+' · '+caption(row):caption(row);
    const drag:Drag|undefined=canDrag&&picked.has(row.id)?translate:canDrag&&isolated?(p,s)=>{
      const values:Values={};
      if (writableX&&Math.abs(p.x-s.x)>1) values[writableX.id]=snap(sx.invert(a+p.x-s.x),writableX,stepSize(sx));
      if (writableY&&Math.abs(p.y-s.y)>1) values[writableY.id]=snap(sy.invert(b+p.y-s.y),writableY,stepSize(sy));
      return {changes:Object.keys(values).length?[{id:row.id,values}]:[],caption:caption({...row,values:{...row.values,...values}})};
    }:undefined;
    const reveal=()=>ctx.showPoints(tags.expanded(group)?undefined:group.key);
    return <g key={row.id} data-coincident={coincident.get(dot)} data-grouped={grouped?group.kind:undefined}
      data-ambiguous={!isolated?'true':undefined}
      onContextMenu={!isolated?e=>{e.preventDefault();e.stopPropagation();ctx.showPoints(group.key)}:undefined}>
      {ctx.mark(row.id,[row],description,<>
        <circle cx={a} cy={b} r={Math.max(10/zoom,r)} fill="transparent" data-chart-node={row.id}/>
        {sky&&!bubble&&!grouped&&<g pointerEvents="none">
          <circle cx={a} cy={b} r={r+2/zoom} fill="var(--mi-divider,white)" stroke={dot.fill} strokeWidth={1/zoom}/>
        </g>}
        <circle className="st-dot" cx={a} cy={b} r={r} fill={sky?sky.fill(dot.fill,!!view.colors?.[row.id]):dot.fill}
          style={sky&&!sky.flat&&bubble&&!grouped&&dots.length<=100?{color:dot.fill,filter:night?'drop-shadow(0 0 4px currentColor)':'drop-shadow(0 2px 2px var(--nt-shadow,#22556b2b))'}:undefined}
          stroke={pets?undefined:grouped||zoom>1?'var(--mm-paper)':bubble&&sky&&!sky.flat?'color-mix(in srgb, '+dot.fill+' 55%, white)':undefined}
          strokeWidth={grouped||zoom>1?1.6/zoom:sky&&bubble?1.6:undefined}
          fillOpacity={pets ? 0 : sky?.flat ? 1 : bubble ? (night ? .96 : sky&&!view.colors?.[row.id] ? .91 : .71) : .91} data-chart-node={row.id}/>
        {dot.pet!==undefined&&r>0&&<PetHead x={a} y={b} size={r*2} index={dot.pet} color={dot.fill}/>}
        {sheen&&r>0&&!view.colors?.[row.id]&&<g pointerEvents="none" aria-hidden="true">
          <circle cx={a} cy={b} r={r} fill={'url(#'+sheen+')'}/>
        </g>}
        {r===0&&<path d={'M'+(a-3)+' '+b+'h6m-3 -3v6'} stroke={dot.fill} strokeWidth={2}/>}
      </>,drag,writableX&&writableY?'move':writableX?'ew-resize':'ns-resize',view.kind,
        isolated?()=>tags.edit(row,writableSize&&tags.centered.has(row.id)?size:undefined):reveal)}
    </g>;
  });
  const overlaps=groups.some(g=>g.kind!=='single');
  const hint=members.length&&canDrag?'拖动选中的点一起移动 · Ctrl 或 Shift 单击增减选择':
    ctx.selectedRelation&&view.overlay?'双击或按 F2 编辑说明 · 拖动蓝色端点改接':[overlaps?'点击重合或相邻标记选择点':'',
    ctx.onConnect?(ports.size?'拖白点连线':'选中后拖白点连线'):'',
    writableSize?'选中后拖右下角方块缩放':'',canDrag?(pets?'拖动移位':'拖动圆心移位'):''
  ].filter(Boolean).join(' · ')||'选择数据点查看坐标';
  return {width,height,marks:<>
    {sky?.definitions()}
    {sheen&&<defs>{night?<radialGradient id={sheen} cx=".42" cy=".46" r=".58">
      <stop offset=".62" stopColor="#241633" stopOpacity="0"/>
      <stop offset=".86" stopColor="#241633" stopOpacity=".12"/>
      <stop offset="1" stopColor="#fff9cb" stopOpacity=".55"/>
    </radialGradient>:<radialGradient id={sheen} cx=".32" cy=".21" r=".86">
      <stop stopColor="#fff" stopOpacity=".53"/>
      <stop offset=".33" stopColor="#fff" stopOpacity=".06"/>
      <stop offset=".64" stopColor="#fff" stopOpacity="0"/>
      <stop offset="1" stopColor="#fff7de" stopOpacity=".37"/>
    </radialGradient>}</defs>}
    <g ref={g=>{if(g?.ownerSVGElement)pointScales.set(g.ownerSVGElement,{view:view.id,x:sx,y:sy})}}>{tags.axis}</g>
    {connections}{tags.guides}{marks}{rings}{tags.names}{tags.readout}{resize}{tags.folder}
    <ChartRelationControls chart={ctx} onCaption={ctx.connectionCaption} onGroupTarget={id=>{
      const dot=dots.find(d=>d.row.id===id);
      const group=dot&&groupOf.get(dot);
      if(group&&!tags.expanded(group))ctx.showPoints(group.key,0,true);
    }} ports={Array.from(ports,([dot,port])=>({
      ...port,id:dot.row.id,name:title(dot.row,label),center:dot.radius<9/zoom?dot:undefined,zoom
    }))}/>
  </>,
    legend:color?colors.map((label,index)=>{
      const members=bySeries.get(label)!;
      return {label,color:markColor(view,members,ctx.color(index)),seriesIds:members.map(row=>row.id)};
    }):undefined,
    linkLegend:view.overlay?pointLink(view,0):undefined,
    detail:[bubble?'面积 · '+fieldLabel(ctx,size):'',
      view.xScale==='log'?(sx.min>0&&sx.min!==sx.max&&new Set(valid.map(row=>numeric(row,x))).size>1?'横轴 · 对数刻度':'横轴 · 线性刻度'):'',
      ctx.rows.length>valid.length?'跳过 '+(ctx.rows.length-valid.length)+' 条无效记录':''].filter(Boolean).join('　'),hint:tags.folderHint??hint};
}
