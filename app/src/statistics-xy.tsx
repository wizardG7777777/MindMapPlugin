import React from 'react';
import { isMiami, isNature } from './chart-palettes.ts';
import type { DataRow } from './document.ts';
import { adjustBalance, balances, category, distinct, distribute, finite, groupValues, histogram,
  numeric, ordered, partition, read, snap, stack, type Balance, type Group } from './statistics-data.ts';
import { axisTitle, axisWidth, fieldLabel, labelInk, markColor, noData, number, stepSize, titleAt, truncate, yAxis, type Drag,
  type Plot, type PlotInput } from './statistics-plot.tsx';
import { boxSummary, clamp, extent } from './statistics-geometry.ts';
import { categoryLabel, sourceEdit, valueEdit } from './statistics-inline.tsx';
import { barFrame } from './bar-geometry.ts';
import { BarControls, widthDrags } from './bar-controls.tsx';
import { LinePlot, type Sample } from './line-plot.tsx';
import { textWidth } from './point-layout.ts';
import { miamiPaint, heatStops, heatScale } from './miami-paint.tsx';
import { PetEars, PetFeatures, PetFeet } from './pet-shapes.tsx';

const reducers = { count:'计数', mean:'平均值', sum:'合计', min:'最小值', max:'最大值' };
const single = (id:string, field:string, n:number) => ({
  changes:[{id,values:{[field]:n}}],caption:number(n),
});

// The original rectangle remains the measured body and the drag target.
function Fur({prefix}:{prefix:string}) {
  return <defs><linearGradient id={prefix+'-fur'} x2=".16" y2="1">
    <stop stopColor="#fff7df" stopOpacity=".36"/>
    <stop offset=".6" stopColor="#fff7df" stopOpacity=".07"/>
    <stop offset="1" stopColor="#943e34" stopOpacity=".1"/>
  </linearGradient></defs>;
}

// A long bar has room for a bib, a bell collar and a curled tail. Keep the
// tail inside its own series strip even when neighbouring bars touch.
function PetTorso({cx,top,bottom,width,index}:{
  cx:number;top:number;bottom:number;width:number;index:number;
}) {
  const h=bottom-top,w=Math.min(width,h*1.45,130);
  if(w<12)return null;
  const collar=index%2?'#bb5946':'#317f7b';
  return <g>
    {h>w*1.45&&w>=21&&<g transform={`translate(${cx} ${top+h*.44}) scale(${w/100})`}
      fill="#854329" opacity=".21">
      {index%2?<><ellipse cx="-38" cy="-12" rx="8" ry="11"/>
        <ellipse cx="-35" cy="10" rx="5" ry="6"/><ellipse cx="41" cy="-38" rx="6" ry="8"/></>:
        <path d="M-48-33q23 4 0 10M-48-16q16 4 0 9M48-6Q23 0 48 4M48 11q-19 5 0 9"/>}
    </g>}
    <ellipse cx={cx} cy={top+h*.54} rx={w*.32} ry={h*.43} fill="#fff5d7" fillOpacity=".6"/>
    <path d={`M${cx-w*.42} ${top} q${w*.42} ${w*.11} ${w*.84} 0`}
      fill="none" stroke={collar} strokeWidth={Math.max(2,w*.064)} strokeLinecap="round"/>
    <circle cx={cx} cy={top+w*.09} r={w*.075} fill="#ffd96b" stroke="#995838" strokeWidth={w*.025}/>
    {h>w*.93&&<g transform={`translate(${cx} ${bottom}) scale(${w/100})`} fill="none" strokeLinecap="round">
      <path d="M36-9Q49-25 29-38T34-72" stroke="#8f472d" strokeOpacity=".48" strokeWidth="15"/>
      <path d="M36-9Q49-25 29-38T34-72" stroke="#ffefcf" strokeWidth="9" strokeDasharray={index%2?'0 48 32':'7 13'}/>
    </g>}
    <PetFeet x={cx} y={top+w*.23} width={w*.94} index={index}/>
    <PetFeet x={cx} y={bottom-w*.115} width={w} index={index}/>
  </g>;
}

function PetBar({index,prefix,x,y,width,height,radius,label,fill,inset}:{
  index:number;prefix:string;x:number;y:number;width:number;height:number;radius:number;
  label:boolean;fill:string;inset:boolean;
}) {
  if(height<5||width<6)return null;
  const cx=x+width/2,ear=Math.min(18,width*.23,height*(label ? .12 : .20));
  // On a shared stack boundary or negative baseline, fold the ears in.
  const earY=y+(inset?ear:0);
  const room=height-(label?24:0)-(earY-y);
  const size=Math.min(width*.94,(room-1)*2,label?114:Math.min(114,height*.8));
  const faceY=earY+Math.min(room*.48,size*.34+2);
  return <g aria-hidden="true" pointerEvents="none">
    <rect x={x} y={y} width={width} height={height} rx={radius} fill={'url(#'+prefix+'-fur)'}/>
    <PetEars x={cx} y={earY} width={width} height={ear} index={index} color={fill}/>
    <path d={`M${cx-width*.19} ${y}h${width*.38}`} stroke="#844732" strokeOpacity=".65" strokeWidth="1.5" strokeLinecap="round"/>
    {size>=8&&<>
      <PetFeatures x={cx} y={faceY} size={size} index={index}/>
      {!label&&<PetTorso cx={cx} top={faceY+size*.32+2} bottom={y+height-1} width={width} index={index}/>}
      {label&&room>29&&<PetFeet x={cx} y={y+height-24} width={Math.min(width,42)} index={index}/>}
    </>}
  </g>;
}

function seriesGroups(ctx:PlotInput) {
  const { rows,view }=ctx, { x, y, series }=view.encoding;
  const balanced=view.kind==='balance', boxed=view.kind==='box';
  let missing:string[]=[];
  let groups:Group[];
  if (balanced) ({result:groups, missing}=balances(rows,view));
  else if (boxed) {
    groups=Array.from(partition(rows.filter(r=>numeric(r,y)!==undefined),row=>x?category(read(row,x)):'全部'),
      ([key,rows])=>({key,rows,series:'',value:0}));
  } else groups=groupValues(rows,x,series,y,view.aggregate);
  return {groups,missing};
}

type Slot = {group:Group;start:number;end:number};
function slotDrag(ctx:PlotInput, slot:Slot, slots:Slot[], toNumber:(pixels:number)=>number, step:number):Drag|undefined {
  const { view }=ctx, { y }=view.encoding;
  const field=ctx.field(y);
  if (!field || !ctx.editable(y)) return;
  const {group,start,end}=slot, {rows}=group;
  const precision=field.step??step;
  const round=(n:number)=>Number((Math.round(n/precision)*precision).toPrecision(12));
  if (view.kind==='balance') {
    const policy=view.editPolicy;
    if (policy!=='positive' && policy!=='negative') return;
    const pair=group as Balance;
    const chosen=pair[policy];
    if (chosen.length!==1) return;
    return (p,s)=>{
      const changes=adjustBalance(pair,field,round(toNumber(p.y)-toNumber(s.y)+end),policy);
      const flow=policy==='positive'?view.positive:view.negative;
      return { changes,caption:flow+' '+number(changes[0].values[field.id] as number) };
    };
  }
  if (view.aggregate==='count' || rows.length!==1) return;
  if (view.kind==='stacked' && (view.editPolicy==='adjacent'||view.editPolicy==='proportional')) {
    const groups=slots.map(item=>item.group), index=slots.indexOf(slot);
    if (groups.length<2 || groups.some(g=>g.rows.length!==1 || g.value<0) ||
      (view.editPolicy==='adjacent' && index===groups.length-1)) return;
    return (p,s)=>{
      const changes=distribute(groups,index,field,round(toNumber(p.y)-toNumber(s.y)+end-start),view.editPolicy);
      return {changes,caption:'总量不变 · '+group.series+' '+number(changes[0].values[field.id] as number)};
    };
  }
  return (p,s)=>single(rows[0].id,field.id,snap(toNumber(p.y)-toNumber(s.y)+end-start,field,step));
}

export function cartesian(ctx: PlotInput): Plot {
  if (ctx.view.kind==='histogram') return binsPlot(ctx);
  const { view, mark, color }=ctx, {x,y}=view.encoding;
  const pets=view.palette==='pets';
  const boxed=view.kind==='box', stacked=view.kind==='stacked', line=view.kind==='line', balanced=view.kind==='balance';
  const {groups,missing}=seriesGroups(ctx);
  if (!groups.length) throw new Error(missing.length?'差额需要同一类别中的两项有效观测。':noData);
  const series=distinct(groups.map(g=>g.series)), keys=ordered(groups.map(g=>g.key));
  const height=line?Math.max(ctx.height,132+series.length*32):ctx.height;
  const bySeries=partition(groups,g=>g.series);
  const seriesColors=new Map(series.map((label,index)=>{
    const rows=bySeries.get(label)!.flatMap(g=>g.rows);
    return [label,{rows,color:markColor(view,rows,color(index))}];
  }));
  const slots:Slot[]=stacked?stack(groups):groups.map(group=>({group,start:0,end:group.value}));
  const byKey=partition(slots,s=>s.group.key);
  const samples=boxed?groups.flatMap(g=>g.rows.map(r=>numeric(r,y)!)):slots.flatMap(s=>line?[s.end]:[s.start,s.end]);
  const top=45,bottom=height-54;
  const below=!line&&!boxed&&!stacked&&samples.some(n=>n<0)?24:0;
  const scale=ctx.scale('y',samples,bottom-below,top,!boxed&&!line,Math.min(8,Math.floor((bottom-top)/38)));
  const left=axisWidth(scale);
  const span=stacked||line?1:series.length;
  const longest=line?groups.reduce((w,g)=>Math.max(w,textWidth(String(g.value))+8),0):0;
  const minimum=line?Math.max(62,longest+26):Math.max(54,span*29);
  const width=Math.max(ctx.width,left+22+keys.length*minimum);
  const right=width-16, stride=(right-left)/keys.length;
  const position=new Map(keys.map((key,i)=>[key,left+stride*(i+.5)]));
  const slotWidth=Math.min(stride*.74/span,64);
  const measure=balanced?view.positive+' − '+view.negative+' · '+fieldLabel(ctx,y)
    :!boxed&&view.aggregate==='count'?'记录数':fieldLabel(ctx,y);
  const marks:React.ReactNode[]=[];
  const points:Sample[]=[];
  const paint=miamiPaint(view,ctx.prefix);
  let dragCount=0;
  for (const [keyIndex,key] of keys.entries()) {
    const center=position.get(key)!;
    const column=byKey.get(key)!;
    const stackRows=stacked?column.flatMap(s=>s.group.rows):undefined;
    const stackFrame=stackRows&&barFrame(view,stackRows,center,stride,1,0);
    const topSlot=pets&&stacked?[...column].reverse().find(s=>s.end>s.start):undefined;
    for (const slot of column) {
      const {group,start,end}=slot, {rows,value,series:name}=group;
      const i=series.indexOf(name);
      const pet=series.length>1?i:keyIndex;
      // Keep a warm contrast for deficits even when the first series are all coastal hues.
      const negative=view.palette==='miami-day'?3:1;
      const fill=markColor(view,rows,color(balanced&&value<0?negative:i));
      const title=key+(name?' · '+name:'');
      const a=center+(line||stacked?0:(i-(span-1)/2)*slotWidth);
      const tag=JSON.stringify([key,name]);
      if (boxed) {
        const neutral=markColor(view,rows,color(paint.enabled||pets?keyIndex:0));
        const {q1,median,q3,lo,hi}=boxSummary(rows.map(row=>numeric(row,y)!));
        const bw=slotWidth*.36, midY=scale.map(median);
        const headY=scale.map(q3),footY=scale.map(q1);
        // Use the median as the collar. In a skewed box keep the expression
        // below that line if there isn't room above it.
        const above=midY-headY>=Math.min(17,bw*.8);
        const size=Math.min(bw*1.85,((above?midY-headY:footY-midY)-4)*2);
        const ear=Math.min(9,bw*.45,(footY-headY)*.3);
        const summary=title+' · 中位数 '+number(median)+' · 四分位数 '+number(q1)+' / '+number(q3)+' · 须端 '+number(lo)+' / '+number(hi);
        marks.push(mark(tag,rows,summary,<>
          <rect x={a-bw} width={bw*2} y={scale.map(hi)-7} height={scale.map(lo)-scale.map(hi)+14} fill="transparent"/>
          <path d={'M '+a+' '+scale.map(hi)+(pets?` V ${headY} M ${a} ${footY}`:'')+' V '+scale.map(lo)} stroke={neutral} strokeWidth={pets?2.5:1.6}/>
          {[hi,lo].map((v,j)=><line key={j} x1={a-bw*.55} x2={a+bw*.55} y1={scale.map(v)} y2={scale.map(v)} stroke={neutral} strokeWidth={2}/>)}
          <rect x={a-bw} width={bw*2} y={headY} height={footY-headY}
            fill={paint.fill(neutral,rows.every(r=>view.colors?.[r.id]===neutral))} fillOpacity={paint.enabled ? .72 : pets ? .84 : .28} stroke={neutral} rx={paint.enabled||pets?7:2}/>
          {pets&&ear>0&&<g pointerEvents="none" aria-hidden="true">
            <rect x={a-bw} width={bw*2} y={headY} height={footY-headY} rx={7} fill={'url(#'+ctx.prefix+'-fur)'}/>
            <PetEars x={a} y={headY} width={bw*2} height={ear} index={keyIndex} color={neutral}/>
            {size>=7&&<PetFeatures x={a} y={above?(midY+headY)/2:(footY+midY)/2} size={size} index={keyIndex}/>}
            {above&&<PetTorso cx={a} top={midY} bottom={footY} width={bw*2} index={keyIndex}/>}
          </g>}
          <line x1={a-bw} x2={a+bw} y1={midY} y2={midY} stroke={paint.enabled?'var(--mi-median,#13435a)':pets?'var(--mm-ink)':neutral} strokeWidth={3}/>
          {paint.enabled&&<circle cx={a} cy={midY} r={4} fill="white" stroke="var(--mi-median,#13435a)" strokeWidth={2} pointerEvents="none"/>}
        </>,undefined,undefined,'box',sourceEdit(ctx,rows,y,summary,true)));
        for (const outlier of rows.filter(r=>numeric(r,y)!<lo||numeric(r,y)!>hi)) {
          const n=numeric(outlier,y)!;
          marks.push(mark('out-'+outlier.id,[outlier],key+' · 离群值 '+number(n),
            <circle cx={a} cy={scale.map(n)} r={5} fill={view.colors?.[outlier.id]??color(1)}/>,undefined,undefined,'outlier',
            sourceEdit(ctx,[outlier],y,key)));
        }
        continue;
      }
      const b=scale.map(end);
      const drag=slotDrag(ctx,slot,column,scale.invert,stepSize(scale));
      if (drag) dragCount++;
      const description=title+' · '+number(value)+(balanced?' · 差额':rows.length>1?' · '+rows.length+' 项':'');
      const edit=valueEdit(ctx,y,group,description,stacked?column.map(s=>s.group):undefined);
      if (line) {
        points.push({x:a,y:b,group,series:name,fill,stroke:seriesColors.get(name)!.color,
          text:String(value),description,drag,edit,pet:pets?pet:undefined});
      } else {
        const origin=scale.map(start), h=Math.abs(b-origin);
        const frame=stackFrame??barFrame(view,rows,center,stride,span,i);
        const sides=widthDrags(view,stackRows??rows,frame);
        const barWidth=frame.right-frame.left,midpoint=(frame.left+frame.right)/2;
        const text=((paint.enabled||pets)&&balanced&&value>0?'+':'')+number(value), labelWidth=text.length*7+4;
        const stackLabel=stacked&&h>26&&text.length*8<barWidth-6;
        const stackY=pets?Math.max(b,origin)-Math.min(13,h/2):(origin+b)/2;
        const radius=paint.enabled||pets?Math.min(stacked?(pets?8:4):10,barWidth*.32,h*.25):stacked?0:3;
        const show=(!stacked || !name) && labelWidth<frame.step;
        const margin=Math.max(0,(frame.step-labelWidth)/2);
        const labelX=clamp(midpoint,frame.midpoint-margin,frame.midpoint+margin);
        marks.push(mark(tag,rows,description,<>
          <rect className="st-bar-body" x={frame.left} y={Math.min(origin,b)} width={barWidth} height={h}
            rx={radius} fill={paint.fill(fill,rows.every(r=>view.colors?.[r.id]===fill))}
            stroke={paint.enabled||pets?'var(--mi-divider,#fff)':undefined} strokeWidth={paint.enabled||pets?Math.min(h*.16,stacked?2.5:1):undefined}/>
          {pets&&<PetBar index={pet} prefix={ctx.prefix} x={frame.left} y={Math.min(origin,b)}
            width={barWidth} height={h} radius={radius} label={stackLabel} fill={fill} inset={value<0||stacked&&slot!==topSlot}/>}
          {paint.enabled&&!paint.flat&&!stacked&&h>16&&barWidth>12&&<path pointerEvents="none" aria-hidden="true"
            d={'M '+(frame.left+5)+' '+(b+(value<0?-6:6))+' h '+(barWidth-10)} stroke={view.palette==='miami-night'?fill:'#ffffffaa'} strokeWidth="2" strokeLinecap="round"/>}
          {!drag&&<rect x={frame.left} y={b-5} width={barWidth} height={10} fill="transparent"/>}
          {show&&<text data-st-value="" x={labelX} y={b+(value<0?24:pets?-19:-16)} textAnchor="middle">{text}</text>}
          {stackLabel&&<>
            {(paint.enabled||pets)&&<g pointerEvents="none"><rect x={midpoint-labelWidth/2-3} y={stackY-10}
              width={labelWidth+6} height={20} rx={10} fill="var(--mi-badge,#ffffffda)"/></g>}
            <text data-st-value="" className="st-reverse" style={{fill:paint.enabled||pets?'var(--mm-ink)':labelInk(fill)}} x={midpoint} y={stackY+4} textAnchor="middle">{text}</text>
          </>}
          {sides&&<BarControls frame={frame} origin={origin} end={b} vertical={!!drag} zoom={ctx.zoom}/>}
        </>,drag,undefined,view.kind,edit,sides));
      }
    }
  }
  return {width,height,marks:<>
    {paint.definitions()}
    {pets&&!line&&<Fur prefix={ctx.prefix}/>}
    {yAxis(scale,left,right,measure,balanced||view.aggregate==='count'?undefined:ctx)}
    <g className="st-axis">{keys.map(key=><g key={key}>{categoryLabel(ctx,byKey.get(key)!.flatMap(s=>s.group.rows),x,key,position.get(key)!,bottom+29,stride-4)}</g>)}
      {axisTitle(ctx,x,titleAt((left+right)/2,height-5,fieldLabel(ctx,x),right-left))}</g>
    {line&&<LinePlot ctx={ctx} samples={points} bottom={bottom} area={{x:left+2,y:8,width:right-left-4,height:bottom+12}}/>}
    {marks}
  </>,
    legend:series.filter(name=>name!=='').map(label=>{
      const item=seriesColors.get(label)!;
      return {label,color:item.color,seriesIds:item.rows.map(r=>r.id),
        edit:sourceEdit(ctx,item.rows,view.encoding.series,label)};
    }),
    detail:balanced?(missing.length?'缺少一方，已跳过 '+missing.join('、'):'差额 · '+groups.length+' 组')
      :boxed?'中线为中位数 · 须延伸至 1.5 倍四分位距范围内的最远观测':reducers[view.aggregate??'sum']+' · '+groups.length+' 组',
    hint:boxed?'单击箱体逐项修改观测值':line?(view.editable&&view.editPolicy!=='readonly'?
      [dragCount?'拖动点调整数值':'',[...byKey.values()].some(column=>column.length>1)?'右键数据点添加同列关系':'','双击线段或按 F2 写笔记'].filter(Boolean).join(' · '):'单击数据点查看数值'):
      view.editable&&view.editPolicy!=='readonly'?
        [stacked?'拖左右边调整整柱宽度':'拖左右边调整柱宽',dragCount&&(balanced?'上下拖动仅调整'+(view.editPolicy==='positive'?view.positive:view.negative):
          stacked?'上下拖动分界调整数值':below?'拖动柱端调整数值':'拖顶边调整数值'),dragCount&&'单击精确输入'].filter(Boolean).join(' · '):'单击图形查看数值',
  };
}

function binsPlot(ctx: PlotInput): Plot {
  const {view,rows,height,mark}=ctx, { x }=view.encoding;
  const pets=view.palette==='pets';
  if (!x) throw new Error('请选择分箱字段。');
  const bins=histogram(rows,x,view.bins??8);
  if (!bins.length) throw new Error(noData);
  const bottom=height-54;
  // Rebinning can double the observed frequency in one move, so use a fresh scale for each preview.
  const scale=ctx.scale('frequency-'+bins.length,bins.map(bin=>bin.rows.length),bottom,44,true,
    Math.min(6,Math.max(...bins.map(b=>b.rows.length))));
  const left=axisWidth(scale),width=Math.max(ctx.width,left+38+bins.length*12),right=width-20;
  const stride=(right-left)/bins.length;
  const interval=(i:number)=>{
    const b=bins[i];
    if (b.start===b.end) return number(b.start);
    return '['+number(b.start)+', '+number(b.end)+(i===bins.length-1?']':')');
  };
  const ticks=bins.map(b=>b.start).concat(bins.at(-1)!.end).map(n=>number(Number(n.toPrecision(5))));
  const paint=miamiPaint(view,ctx.prefix);
  const fills=bins.map(bin=>{
    const color=markColor(view,bin.rows,ctx.color(0));
    return paint.fill(color,bin.rows.every(r=>view.colors?.[r.id]===color));
  });
  const skip=Math.max(1,Math.ceil((Math.max(...ticks.map(t=>t.length))*8+10)/stride));
  const canDrag=view.editable && view.editPolicy!=='readonly' && bins.length>1;
  const changeBins:Drag=(p,start)=>{
    const amount=Math.round((right-left)/Math.max(1,stride+p.x-start.x));
    const n=clamp(amount,1,512);
    return {changes:[],patch:{bins:n},caption:'等宽分箱 · '+n+' 组'};
  };
  return {width,height,marks:<>
    {paint.definitions()}
    {pets&&<Fur prefix={ctx.prefix}/>}
    {yAxis(scale,left,right,'频数')}
    {bins.map((bin,i)=>{
      const n=bin.rows.length, y=scale.map(n), a=left+i*stride;
      return <g key={i}>
        {n>0&&mark(String(i),bin.rows,interval(i)+' · 频数 '+n,<>
          <rect x={a+1} width={stride-2} y={y} height={bottom-y} fill={fills[i]} rx={pets?12:0}/>
          {pets&&<PetBar index={i} prefix={ctx.prefix} x={a+1} y={y} width={stride-2} height={bottom-y}
            radius={12} label={false} fill={fills[i]} inset={false}/>}
          {paint.enabled&&<line x1={a+1} y1={y} x2={a+stride-1} y2={y} stroke="var(--mi-coral,#e56451)" strokeWidth="3" pointerEvents="none"/>}
          {stride>number(n).length*8+4&&<text x={a+stride/2} y={y-(pets?19:8)} textAnchor="middle">{n}</text>}
        </>,undefined,undefined,'histogram',sourceEdit(ctx,bin.rows,x,interval(i)+' · 频数 '+n,true))}
      </g>;
    })}
    <g className="st-axis">
      {ticks.map((tick,i)=>{
        const last=i===bins.length;
        if (ticks[0]===ticks.at(-1)) return !last&&<text key={i} x={(left+right)/2} y={bottom+23} textAnchor="middle">{tick}</text>;
        if (!last && (i%skip!==0 || bins.length-i<skip)) return null;
        const px=clamp(left+i*stride,tick.length*4+4,width-tick.length*4-4);
        return <text key={i} x={px} y={bottom+23} textAnchor="middle">{tick}</text>;
      })}
      {axisTitle(ctx,x,titleAt((left+right)/2,height-6,fieldLabel(ctx,x),right-left))}
    </g>
    {canDrag && mark('bin-width',rows,'调整分箱宽度',<>
      <line x1={left+stride} y1={bottom-20} x2={left+stride} y2={bottom+3} stroke="#405e74" strokeWidth={2}/>
      <circle className="st-handle" cx={left+stride} cy={bottom-10} r={6} stroke={ctx.color(0)}/>
    </>,changeBins,'ew-resize','bin-width',el=>{
      const editor=el.closest('figure')?.querySelector('figcaption input');
      if (editor instanceof HTMLInputElement) { editor.focus(); editor.select(); }
    })}
  </>,detail:bins.reduce((n,b)=>n+b.rows.length,0)+' 个样本',
    hint:canDrag?'拖动白点改变分箱宽度 · 单击柱形修改样本':'单击柱形查看样本'};
}

export function heatmap(ctx:PlotInput): Plot {
  const {view,rows,mark}=ctx, {x,y,value}=view.encoding;
  const pets=view.palette==='pets';
  const groups=groupValues(rows,x,y,value,view.aggregate);
  if (!groups.length) throw new Error(noData);
  const keys=ordered(groups.map(g=>g.key)), series=ordered(groups.map(g=>g.series));
  const labelPadding=19;
  const left=clamp(Math.max(...series.map(s=>Array.from(s).length*13+labelPadding)),50,110),top=46;
  const minCell=Math.max(48,groups.reduce((max,g)=>Math.max(max,number(g.value).length*8+12),0))+(pets?22:0);
  const width=Math.max(ctx.width,left+14+keys.length*minCell);
  const height=Math.max(ctx.height,top+58+series.length*42);
  const stride=(width-left-14)/keys.length, band=(height-top-58)/series.length;
  const [lo,hi]=extent(groups.map(g=>g.value));
  const range=finite(hi-lo);
  const xs=new Map(keys.map((k,i)=>[k,left+i*stride])), ys=new Map(series.map((k,i)=>[k,top+i*band]));
  const miami=isMiami(view.palette),nature=isNature(view.palette);
  const tint=heatScale(heatStops(view));
  return {width,height,marks:<>
    <g className="st-axis">
      {axisTitle(ctx,y,titleAt(10,24,fieldLabel(ctx,y),width-20,'start'))}
      {series.map(key=><g key={key}>{categoryLabel(ctx,groups.filter(g=>g.series===key).flatMap(g=>g.rows),y,key,left-10,ys.get(key)!+band/2+4,left-labelPadding,'end')}</g>)}
      {keys.map(key=><g key={key}>{categoryLabel(ctx,groups.filter(g=>g.key===key).flatMap(g=>g.rows),x,key,xs.get(key)!+stride/2,top+series.length*band+22,stride-5)}</g>)}
      {axisTitle(ctx,x,titleAt(left+keys.length*stride/2,top+series.length*band+48,fieldLabel(ctx,x),width-left-15))}
    </g>
    {groups.map(group=>{
      const a=xs.get(group.key)!, b=ys.get(group.series)!, n=group.value;
      const intensity=hi===lo ? .55 : (n-lo)/range;
      const hue=markColor(view,group.rows,'');
      const amount=.1+intensity*.9;
      const fill=hue?'color-mix(in srgb, '+hue+' '+(amount*100)+'%, white)':tint(intensity);
      // Resolve manual tints in the same color space before choosing the label ink.
      const reverse=labelInk(hue?heatScale(['#ffffff',hue])(amount):fill)==='#fff';
      const gap=nature?2:3;
      const text=number(n);
      const cx=a+stride/2,w=stride-gap*2;
      const ear=Math.min(10,band*.16,w*.15), topY=b+gap+ear;
      const size=Math.min(51,w*.78,(band-gap*2-ear-17)*1.9);
      const numberY=b+band-gap-9;
      const petIndex=Math.round(series.length>1?(b-top)/band:(a-left)/stride);
      const description=group.series+' · '+group.key+' · '+text;
      return mark(JSON.stringify([group.key,group.series]),group.rows,description,<>
        <rect x={a+gap} y={pets?topY:b+gap} width={w} height={band-2*gap-(pets?ear:0)} rx={pets?Math.min(16,band*.3):miami?11:7} fill={fill}
          stroke={miami?'var(--mi-divider,#ffffffcd)':undefined}/>
        {pets&&<g pointerEvents="none" aria-hidden="true">
          <PetEars x={cx} y={topY} width={w} height={ear} index={petIndex} color={fill}/>
          <PetFeatures x={cx} y={(topY+numberY-7)/2} size={size} index={petIndex}/>
        </g>}
        <text data-st-value="" className={reverse?'st-reverse':''} style={{fill:reverse?'#fff':view.palette==='miami-night'?'#06000c':'#000409'}}
          x={cx} y={(pets?numberY:b+band/2)+4} textAnchor="middle">{truncate(text,stride-8)}</text>
      </>,undefined,undefined,'heatmap',valueEdit(ctx,value,group,description));
    })}
  </>,detail:reducers[view.aggregate??'sum']+' · '+(view.aggregate==='count'?'记录数':fieldLabel(ctx,value)),
    legend:[{color:tint(0),label:'低 '+number(lo)},{color:tint(1),label:'高 '+number(hi)}]};
}
