import React from 'react';
import { isMiami, isNature } from './chart-palettes.ts';
import { groupValues, numeric, pieBoundary, snap, title } from './statistics-data.ts';
import { clamp, extent, sectorPath, TAU } from './statistics-geometry.ts';
import { fieldLabel, labelInk, markColor, noData, number, titleAt, type Drag, type Plot, type PlotInput } from './statistics-plot.tsx';
import { categoryLabel, sourceEdit, valueEdit } from './statistics-inline.tsx';
import { pieLabels, shareGutter, shareStep } from './pie-labels.ts';
import { miamiPaint, skyGradientStops } from './miami-paint.tsx';
import { PetEars, PetFeatures, PetFeet, PetHead } from './pet-shapes.tsx';

// Each animal leans with its wedge. On the lower semicircle the inner rim
// becomes the top of the animal, so ears stay above eyes and feet below.
function PetSlice({cx,cy,inner,radius,from,to,color,index,padding}:{
  cx:number;cy:number;inner:number;radius:number;from:number;to:number;color:string;index:number;padding:number;
}) {
  const mid=(from+to)/2, degrees=mid*360/TAU;
  const lower=degrees>90&&degrees<=270;
  const angle=degrees-(lower?180:degrees>270?360:0);
  const space=Math.sin(Math.min(Math.PI,to-from)/2);
  const orbit=inner+(radius-inner)*.52;
  const size=Math.min(104,(radius-inner)*.81,orbit*space*1.48);
  if(size<10)return null;
  // Fit both arcs separately and leave room for handles at the outer ends.
  const ears=lower?Math.min(size,inner*space*1.54):Math.min(size*1.13,2*radius*space-18);
  const feet=lower?Math.min(size,2*radius*space-18):Math.min(size,inner*.92,inner*space*2.2);
  const top=lower?inner-orbit:orbit-radius;
  const earY=lower?top:orbit-Math.sqrt(radius**2-(ears*.35)**2)+1;
  const footArc=Math.sqrt((lower?radius:inner)**2-(Math.max(0,feet)*.24)**2);
  const footY=(lower?footArc-orbit:orbit-footArc)-1;
  const x=cx+Math.sin(mid)*orbit,y=cy-Math.cos(mid)*orbit;
  return <g transform={`translate(${x} ${y}) rotate(${angle})`} pointerEvents="none" aria-hidden="true">
    {ears>14&&<PetEars x={0} y={earY} index={index}
      color={color} width={ears} height={Math.min(ears*.26,padding,inner*.22)}/>}
    {size>=24&&<g transform={`translate(0 ${top+2}) scale(${size/100})`}>
      {index%2===0
        ?<path fill="#774232" opacity=".29" d="M-20 2Q-15 28-11 1ZM-5 0Q0 37 5 0ZM11 1Q15 28 20 2Z"/>
        :<path fill="#fff7de" opacity=".65" d="M-21 2Q-14 3-8 12Q0 24 8 12Q14 3 21 2Q0 0-21 2Z"/>}
    </g>}
    <g transform={`rotate(${-angle*.4})`}>
      <PetFeatures x={0} y={0} size={size} index={index}/>
    </g>
    {feet>=14&&inner>30&&<PetFeet x={0} y={footY} width={feet} index={index}/>}
  </g>;
}

export function pie(ctx:PlotInput):Plot {
  const {view, rows, width, mark}=ctx, {x,y}=view.encoding;
  const groups=groupValues(rows,x,undefined,y,view.aggregate);
  if (!groups.length) throw new Error(noData);
  if (groups.some(g=>g.value<0)) throw new Error('扇形图的分类值不能为负数。');
  const total=groups.reduce((n,g)=>n+g.value,0);
  if (!Number.isFinite(total)||total<=0) throw new Error('合计须为大于零的有限数值才能计算占比。');
  const pets=view.palette==='pets';
  const sideBySide=width>=510;
  const legendWidth=sideBySide?clamp(.40*width,225,375):width;
  const chartWidth=sideBySide?width-legendWidth:width;
  const rowStep=pets?(sideBySide?40:32):sideBySide?32:26;
  const legendHeight=groups.length*rowStep+14;
  // Reserve callout space independent of the values so the pie stays still during a drag.
  const chartHeight=sideBySide?ctx.height:Math.max(125,groups.length*shareStep+4,Math.min(310,chartWidth*.83,ctx.height-legendHeight));
  const height=sideBySide?Math.max(chartHeight,legendHeight):Math.max(ctx.height,chartHeight+legendHeight);
  const cx=chartWidth/2, cy=sideBySide?height/2:chartHeight/2;
  const available=Math.min(chartWidth*.42,chartWidth/2-shareGutter,chartHeight*.445,cy-12);
  const padding=pets?Math.min(19,available*.115):0;
  const radius=available-padding;
  const inner=pets?radius*.4:isMiami(view.palette)?radius*.47:0;
  const ring=inner>0;
  const nature=isNature(view.palette);
  const paint=miamiPaint(view,ctx.prefix,{cx,cy,inner,radius});
  const slices=pieLabels(groups.map(g=>g.value),total,cx,cy,radius,inner,pets,padding);
  const legendX=width-legendWidth+14;
  const legendText=legendX+(pets?34:20);
  const trackWidth=width-legendText-12;
  const legendTop=sideBySide?(height-legendHeight)/2+24:chartHeight+20;
  const field=ctx.field(y);
  const direct=!view.editPolicy||view.editPolicy==='direct';
  const canShare=field && ctx.editable(y) && view.aggregate!=='count'&&groups.length>1&&
    (direct||groups.every(g=>g.rows.length===1));
  const sectors:React.ReactNode[]=[], handles:React.ReactNode[]=[], labels:React.ReactNode[]=[];
  groups.forEach((g,i)=>{
    const slice=slices[i];
    const {from,to,share,leader}=slice;
    const px=(angle:number,r=radius)=>cx+Math.sin(angle)*r;
    const py=(angle:number,r=radius)=>cy-Math.cos(angle)*r;
    const color=markColor(view,g.rows,ctx.color(i));
    const manual=g.rows.every(r=>view.colors?.[r.id]===color);
    const legendStops=!manual&&skyGradientStops(view,color);
    const legendId=ctx.prefix+'-share-'+i;
    const legendFill=legendStops?'url(#'+legendId+')':color;
    const label=g.key+' · '+number(g.value)+' · '+share;
    const edit=valueEdit(ctx,y,g,label,groups);
    const path=sectorPath(cx,cy,radius,from,to,inner);
    sectors.push(mark('arc-'+g.key,g.rows,label,<>
      {path&&<path d={path} fill={paint.fill(color,manual)} stroke={ring||nature?'var(--mi-divider,#fff)':undefined}
        strokeWidth={ring?Math.min(3,(to-from)*inner*.24):nature?Math.min(2,(to-from)*radius*.1):undefined}/>}
      {pets&&path&&<g pointerEvents="none" aria-hidden="true">
        {!manual&&<path d={path} fill={'url(#'+ctx.prefix+'-pet-ring)'}/>}
        <PetSlice {...{cx,cy,inner,radius,from,to,color,padding}} index={i}/>
      </g>}
      {leader&&<g pointerEvents="none"><path d={leader} fill="none" stroke={color} strokeWidth={1.5}/></g>}
      {paint.enabled&&!paint.flat&&!leader&&<g pointerEvents="none" aria-hidden="true">
        <rect x={slice.x-share.length*4-4} y={slice.y-10} width={share.length*8+8} height={20} rx={10} fill="var(--mi-badge)" fillOpacity=".9"/>
      </g>}
      <text className="st-reverse st-pie-share" data-st-value="" data-inline-avoid=""
        style={{fill:leader||(paint.enabled&&!paint.flat)?'var(--mm-ink)':labelInk(color,paint.flat?'#000409':undefined)}} x={slice.x} y={slice.y+4} textAnchor={slice.anchor}>{share}</text>
    </>,undefined,undefined,'pie',edit));
    const rowY=legendTop+i*rowStep;
    labels.push(mark('legend-'+g.key,g.rows,label,<>
      {legendStops&&<defs><linearGradient id={legendId}>{legendStops}</linearGradient></defs>}
      <rect x={legendX-5} y={rowY-16} width={legendWidth-26} height={rowStep-2} rx={5} fill="transparent"/>
      {(ring||nature)&&<g pointerEvents="none" aria-hidden="true">
        <rect x={legendText} y={rowY+6} width={trackWidth} height={3} rx={1.5} fill={pets?'#774b381a':'var(--mi-track,#33647e1c)'}/>
        <rect x={legendText} y={rowY+6} width={trackWidth*g.value/total} height={4} rx={1.5} fill={legendFill}/>
      </g>}
      {pets?<PetHead x={legendX+12} y={rowY-2} size={27} index={i} color={color}/>:
        <rect x={legendX} y={rowY-9} width={11} height={11} rx={paint.enabled?6:3} fill={legendFill} stroke={paint.enabled?color:undefined}/>}
      <g data-st-value="">{titleAt(width-70,rowY+1,number(g.value),72,'end')}</g>
      <text x={width-10} y={rowY+1} textAnchor="end" className="st-percent" data-inline-avoid="">{share}</text>
    </>,undefined,undefined,'legend',edit));
    labels.push(<g key={'label-'+g.key}>
      {categoryLabel(ctx,g.rows,x,g.key,legendText,rowY+1,trackWidth-118,'start')}
    </g>);
    if (canShare && g.rows.length===1 && i+1<groups.length && (to<TAU || view.editPolicy==='adjacent')) {
      const drag:Drag=(p,s)=>{
        const endAngle=Math.atan2(p.x-cx,cy-p.y), startAngle=Math.atan2(s.x-cx,cy-s.y);
        const delta=Math.atan2(Math.sin(endAngle-startAngle),Math.cos(endAngle-startAngle));
        const fraction=clamp((to+delta)/TAU,0,1);
        const changes=pieBoundary(groups,i,field,fraction,view.editPolicy);
        if (!changes.length) return {changes,caption:'该边界无法唯一反推原始值。'};
        const next=changes[0].values[field.id] as number;
        return {changes,caption:g.key+' '+number(next)+' · 总量 '+number(direct?total-g.value+next:total)};
      };
      const sources=direct?g.rows:view.editPolicy==='adjacent'?[...g.rows,...groups[i+1].rows]:groups.flatMap(g=>g.rows);
      handles.push(mark('boundary-'+g.key,sources,g.key+' · 调整分界线',<>
        <line x1={px(to,inner||radius*.42)} y1={py(to,inner||radius*.42)} x2={px(to)} y2={py(to)}
          stroke="transparent" strokeWidth={12}/>
        <circle data-st-value="" className="st-handle" cx={px(to)} cy={py(to)} r={6} stroke={color}/>
      </>,drag,'move','boundary',edit));
    }
  });
  const totalText=number(total);
  const totalSize=pets&&inner<31?0:Math.min(32,Math.floor(inner*2.5/totalText.length),Math.floor(inner*.58));
  return {width,height,marks:<>
    {paint.definitions()}
    {pets&&<defs><radialGradient id={ctx.prefix+'-pet-ring'} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={radius} fr={inner}>
      <stop stopColor="#fff7da" stopOpacity=".61"/>
      <stop offset=".70" stopColor="#fff7da" stopOpacity=".14"/>
      <stop offset="1" stopColor="#8d452c" stopOpacity=".08"/>
    </radialGradient></defs>}
    {ring&&<g pointerEvents="none" aria-hidden="true" className={pets?'pet-pie-center':'mi-pie-center'}>
      <circle cx={cx} cy={cy} r={inner} fill={pets?'#fffaef':'var(--mi-center,#faffff)'} fillOpacity=".95"/>
      {totalSize>=12&&<>
        <text x={cx} y={cy-1} style={{fontSize:totalSize,fontWeight:700}} textAnchor="middle">{totalText}</text>
        <text x={cx} y={cy+16} textAnchor="middle">总计</text>
      </>}
    </g>}
    {sectors}
    {handles}{labels}</>,
    detail:(view.aggregate==='count'?'记录数':fieldLabel(ctx,y))+(totalSize>=12?'':' · 总计 '+totalText),
    hint:handles.length?(direct?'拖动分界点或单击扇区修改数值':'单击扇区或拖动分界点，保持总量并'+(view.editPolicy==='adjacent'?'调整相邻两项':'按比例调整其余各项')):'单击扇区查看数值'};
}

export function radar(ctx:PlotInput):Plot {
  const {view, rows, width, height, mark}=ctx;
  const pets=view.palette==='pets';
  const ids=view.metrics??[];
  if (ids.length<3) throw new Error('雷达图至少需要三个数值指标。');
  const valid=rows.filter(row=>ids.every(id=>numeric(row,id)!==undefined));
  if (!valid.length) throw new Error(noData);
  const cx=width/2, cy=height/2;
  const radius=Math.max(47,Math.min((width-156)/2,(height-100)/2));
  const axes=ids.map((id,i)=>{
    const field=ctx.field(id)!;
    const [lo,hi]=extent(valid.map(row=>numeric(row,id)!));
    const min=field.min??Math.min(lo,0);
    const max=field.max??Math.max(hi,0);
    const scale=ctx.scale(id,[min,max],0,radius,false,4);
    const angle=i*TAU/ids.length, dx=Math.sin(angle),dy=-Math.cos(angle);
    const point=(distance:number)=>({x:cx+dx*distance,y:cy+dy*distance});
    // Limit each portrait to the space on its axis, leaving nearby points independently visible.
    const sizes=new Map<string,number>();
    if(pets){
      const sorted=valid.map(row=>({id:row.id,r:scale.map(numeric(row,id)!)})).sort((a,b)=>a.r-b.r);
      sorted.forEach(({id,r},i)=>{
        const gap=Math.min(r-(sorted[i-1]?.r??-Infinity),(sorted[i+1]?.r??Infinity)-r,2*r*Math.sin(Math.PI/ids.length));
        sizes.set(id,clamp(gap-1,11,30));
      });
    }
    return {field,scale,dx,dy,point,sizes};
  });
  const seriesName=(row:typeof valid[number])=>title(row,view.encoding.label);
  const path=(points:{x:number;y:number}[])=>'M '+points.map(p=>[p.x,p.y].join(' ')).join(' L ')+' Z';
  const polygons:React.ReactNode[]=[],vertices:React.ReactNode[]=[];
  const paint=miamiPaint(view,ctx.prefix);
  valid.forEach((row,i)=>{
    const fill=view.colors?.[row.id]??ctx.color(i);
    const face=paint.fill(fill,!!view.colors?.[row.id]);
    const coords=axes.map(({point,field,scale})=>point(scale.map(numeric(row,field.id)!)));
    const outline=path(coords);
    polygons.push(mark('shape-'+row.id,[row],seriesName(row),<>
      <path d={outline} fill={face} fillOpacity={.1} stroke={fill} strokeWidth={pets?3.8:2} strokeLinejoin={pets?'round':undefined}/>
      {pets&&<g pointerEvents="none" aria-hidden="true">
        <path d={outline} fill="none" stroke="#fff9e9" strokeWidth={1.3} strokeDasharray="2 6" strokeLinecap="round"/>
      </g>}
      </>,undefined,undefined,'polygon',
      sourceEdit(ctx,[row],view.encoding.label,seriesName(row))));
    axes.forEach(({field,scale,dx,dy,sizes},k)=>{
      const value=numeric(row,field.id)!;
      const size=sizes.get(row.id);
      const drag:Drag|undefined=ctx.editable(field.id)?(p,s)=>{
        const next=snap(scale.invert(scale.map(value)+(p.x-s.x)*dx+(p.y-s.y)*dy),field,10**(Math.floor(Math.log10(scale.step))-1));
        return {changes:[{id:row.id,values:{[field.id]:next}}],caption:field.name+' '+number(next)};
      }:undefined;
      vertices.push(mark(JSON.stringify([row.id,field.id]),[row],seriesName(row)+' · '+field.name+' '+number(value),
        <>
          <circle cx={coords[k].x} cy={coords[k].y} r={size?size/2:5} stroke={size?'none':'var(--mi-divider,#fff)'} strokeWidth={1.2} fill={size?'transparent':face}/>
          {size&&<PetHead {...coords[k]} size={size} index={i} color={fill}/>}
        </>,drag,'move','radar',
        sourceEdit(ctx,[row],field.id,field.name)));
    });
  });
  return {width,height,marks:<>
    {paint.definitions()}
    {paint.enabled&&[1,.75,.5,.25].map((f,i)=>
      <path key={'band'+i} pointerEvents="none" d={path(axes.map(a=>a.point(radius*f)))} fill={i%2?'var(--mi-ring-a,#ffffffaa)':'var(--mi-ring-b,#a8dfec66)'}/>)}
    {pets&&[1,.75,.5,.25].map((f,i)=>
      <path key={'quilt'+i} pointerEvents="none" d={path(axes.map(a=>a.point(radius*f)))} fill={i%2?'#fffdf2':'#ffe9d7'} fillOpacity=".7"/>)}
    {pets&&<g pointerEvents="none" aria-hidden="true" transform={`translate(${cx} ${cy}) scale(${radius/270})`} fill="#d78a65" opacity=".38">
      <path d="M-22 10Q-15-4 0-4T22 10Q32 26 15 26Q0 21-15 26Q-32 26-22 10Z"/>
      <ellipse cx="-27" cy="-7" rx="6.5" ry="9" transform="rotate(-28 -27 -7)"/>
      <ellipse cx="-10" cy="-19" rx="7" ry="10"/><ellipse cx="10" cy="-19" rx="7" ry="10"/>
      <ellipse cx="27" cy="-7" rx="6.5" ry="9" transform="rotate(28 27 -7)"/>
    </g>}
    {[.25,.5,.75,1].map(f=><path key={f} d={path(axes.map(a=>a.point(radius*f)))} fill="none" stroke="var(--mm-rule)"/>)}
    <g className="st-axis">{axes.map(({field,dx,point,scale})=>{
      const edge=point(radius), label=point(radius+(dx===0?37:pets?25:16));
      // SVG y is a baseline. Firefox can place CJK glyphs 15.5px above it.
      const baseline=Math.max(18,label.y);
      const value=width<420?field.name:fieldLabel(ctx,field.id);
      const anchor=dx>.23?'start':dx<-.23?'end':'middle';
      const budget=anchor==='start'?width-label.x-4:anchor==='end'?label.x-4:110;
      return <g key={field.id}>
        <line x1={cx} y1={cy} x2={edge.x} y2={edge.y}/>
        {titleAt(label.x,baseline,value,budget,anchor)}
        {titleAt(label.x,baseline+15,number(scale.min)+'–'+number(scale.max),budget,anchor)}
      </g>;
    })}</g>
    {polygons}{vertices}
  </>,legend:valid.map((r,i)=>({rowId:r.id,color:view.colors?.[r.id]??ctx.color(i),label:seriesName(r),edit:sourceEdit(ctx,[r],view.encoding.label,seriesName(r))})),
    hint:axes.some(a=>ctx.editable(a.field.id))?'单击或沿指标轴拖动顶点调整数值':'各指标分别按所示范围缩放'};
}
