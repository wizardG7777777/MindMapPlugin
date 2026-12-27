import React from 'react';
import { isFlatPalette, isMiami, isNature } from './chart-palettes.ts';
import type { ChartProps, InlineRequest } from './document.ts';
import { layoutNetwork, type Position } from './planning-layout.ts';
import { network, sankey, type Flow } from './planning.ts';
import { inlineRow } from './planning-inline.ts';
import { labelInk, markIdsColor, number, swatch, truncate } from './statistics-plot.tsx';
import { ChartRelationControls, relationActivation } from './chart-relations.tsx';
import { styledLink } from './chart-line.ts';
import { connectorPosition } from './point-controls.tsx';
import { miamiPaint, skyGradientStops } from './miami-paint.tsx';
import { PetEars, PetFeatures, PetFeet, PetHead } from './pet-shapes.tsx';

type FlowProps = { props:ChartProps; width:number; height:number; prefix:string };
function selectable(props:ChartProps, kind:string, ids:string[], label:string,
  edit:(anchor:Element,part:string|null)=>void,flow?:Flow) {
  const relation=flow?.binding&&'relation' in flow.binding?flow.binding.relation:undefined;
  const active=ids.some(id=>props.selected.includes(id))&&(!flow||!props.batch);
  function open(group:Element,target:EventTarget) {
    if (!props.view.editable || props.view.editPolicy==='readonly') return props.onSelect(ids,label);
    const hit=target instanceof Element ? target.closest('[data-plan-part]') : null;
    const anchor=hit??group.querySelector('[data-plan-part="weight"], [data-plan-part="label"]')??group;
    edit(anchor,hit?.getAttribute('data-plan-part')??null);
  }
  const action=relation?relationActivation(props,relation,(group,event)=>open(group,event?.target??group)):{
    onClick:(e:React.MouseEvent)=>open(e.currentTarget,e.target),onKeyDown:(e:React.KeyboardEvent)=>{
      if (e.key==='Enter'||e.key===' ') {e.preventDefault();open(e.currentTarget,e.target)}
    }};
  return {role:'button',tabIndex:0,'data-mark':kind,'data-source':JSON.stringify(ids),
    'aria-label':label,'aria-pressed':active,className:'plan-mark','data-plan-link':relation,...action};
}

function editFlow(props:ChartProps,flow:Flow,anchor:Element,caption:string,property:'weight'|'label'='weight') {
  if (!flow.binding) return props.onSelect(flow.ids,caption);
  if ('relation' in flow.binding) {
    const relation=flow.binding.relation;
    const host=anchor.closest('.mm-planning');
    const request=(key:'weight'|'label',target:InlineRequest['anchor']):InlineRequest=>({
      anchor:target,relation,property:key,ids:flow.ids,
      tab:()=>{
        const next=key==='weight'?'label':'weight';
        return request(next,()=>{
          const group=host?.querySelector('[data-flow="'+CSS.escape(flow.id)+'"]');
          return group?.querySelector('[data-plan-part="'+next+'"]')??group?.querySelector('text')??group??null;
        });
      },
    });
    props.onInline(request(property,anchor));
  } else {
    const e=props.view.encoding;
    inlineRow(props,flow.binding.row,property==='weight'?e.value:e.series??e.label,anchor,caption);
  }
}
function unitOf(props:ChartProps) {
  const {source,value}=props.view.encoding;
  return source ? props.dataset.fields.find(f=>f.id===value)?.unit ?? '' : '';
}

// The cap joins the entire flow bundle. Its straight edge spans the exact
// quantitative height; rounding and ears sit on the outside only.
function AnimalEnd({index,x,y,width,height,color,end}:{
  index:number;x:number;y:number;width:number;height:number;color:string;end:boolean;
}) {
  const top=y-height/2, radius=Math.min(19,height/2,width*.4);
  const middle=x+(end?1:-1)*width/2;
  const size=Math.min(width*.84,height*1.48);
  const faceY=top+Math.min(height/2,size*.42+3);
  const span=Math.min(width*.98,height*2.2);
  return <>
    <path d={`M0 0H${width-radius}q${radius} 0 ${radius} ${radius}v${height-2*radius}q0 ${radius} -${radius} ${radius}H0Z`}
      transform={`translate(${x} ${top}) scale(${end?1:-1} 1)`} fill={color} fillOpacity=".83" className="pet-flow-end"/>
    {height>6&&<g pointerEvents="none" aria-hidden="true">
      <PetEars x={middle} y={top+1} index={index} width={span} height={Math.min(14,span*.23)} color={color}/>
      {height>size*.8+12&&<ellipse cx={middle} cy={y+size*.26} rx={size*.39}
        ry={(height-size*.57)*.44} fill="#fff6de" fillOpacity=".53"/>}
      <PetFeatures x={middle} y={faceY} size={size} index={index}/>
      {height>21&&<PetFeet x={middle} y={y+height/2-1} width={Math.min(width,height*1.3)} index={index}/>}
      <path d={`M${x} ${top}v${height}`} stroke={color} strokeWidth="5"/>
    </g>}
  </>;
}

// Keep both ends of a ribbon in their participant's hue. A light middle
// avoids a grey seam between complementary hues on reciprocal flows.
function flowStops(from:string,to:string) {
  return <>
    <stop stopColor={from}/>
    <stop offset=".34" stopColor={'color-mix(in srgb, '+from+' 76%, var(--nt-light))'}/>
    <stop offset=".56" stopColor={'color-mix(in srgb, '+from+' 42%, var(--nt-light))'}/>
    <stop offset=".78" stopColor={'color-mix(in srgb, '+to+' 64%, var(--nt-light))'}/>
    <stop offset="1" stopColor={to}/>
  </>;
}

export function flowBands({props,width,height,prefix}:FlowProps) {
  const miami=isMiami(props.view.palette);
  const nature=isNature(props.view.palette);
  const pets=props.view.palette==='pets';
  const {vertices,flows}=network(props.rows,props.relations,props.view);
  const unit=unitOf(props);
  const count=Math.max(new Set(flows.map(f=>f.from)).size,new Set(flows.map(f=>f.to)).size);
  const w=Math.max(282,width), h=Math.max(Math.min(height-78,w*.63),204,count*78);
  // Give the two roles their own vertical origins. Even reciprocal flows now show
  // a visible curve without crossing, and retain the same thickness at both ends.
  const offset=Math.min(h*.23,w*.17,84);
  const {left,right,bands,total}=sankey(flows,h-offset);
  if (!bands.length) throw Error('需要至少一条有向且权重大于零的流量记录。');
  const identity=(key:string)=>vertices.get(key)!.name;
  const margin=pets?Math.min(174,Math.max(92,w*.29)):Math.min(134,Math.max(87,Math.floor(w*.27))), middle=w/2;
  const participants=new Set([...left.keys(),...right.keys()]);
  const colors=new Map([...participants].map((key,i)=>[key,swatch(props.view,i)]));
  const destination=miami?'var(--mi-destination,#227894)':pets?'#a58ccb':undefined;
  const explicit=!(props.view.encoding.source&&props.view.encoding.target);
  const valueOf=(v:number)=>number(v)+unit;
  // Keep small labels clear while retaining the exact quantitative span for each node.
  function column(nodes:typeof left, end:boolean) {
    return [...nodes].map(([key,node],i)=>{
      const x=end?w-margin:margin-11, top=node.y+18+(end?offset:0), y=top+node.height/2;
      const name=identity(key), label=(end?'流入 ':'流出 ')+name+' · '+valueOf(node.value);
      const cap=pets?Math.min(89,margin-64):11;
      const textX=pets?(end?w-margin+cap+5:margin-cap-5):end?x+18:x-7;
      const anchor=end?'start':'end';
      const links=bands.filter(b=>(end?b.to:b.from)===key);
      const ids=explicit?[key]:[...new Set(links.flatMap(b=>b.ids))];
      const single=links.length===1 ? links[0] : undefined;
      const color=markIdsColor(props.view,ids,end&&destination?destination:colors.get(key)!);
      return <g key={key} data-chart-node={explicit?key:undefined} {...selectable(props,'participant',ids,label,(anchor,part)=>{
        if (part==='label'||(explicit&&part===null)) {
          const origin=single?.binding;
          const binding=origin && 'row' in origin
            ? {row:origin.row,field:end?origin.to:origin.from} : vertices.get(key)?.binding;
          if (binding) return inlineRow(props,binding.row,binding.field,anchor,label);
        } else if (single) return editFlow(props,single,anchor,label);
        props.onSelect(ids,label);
      })}>
        <title>{label}</title>
        {pets?<AnimalEnd x={end?w-margin:margin} y={y} width={cap} height={node.height}
            index={i+(end?1:0)} color={color} end={end}/>:
          <rect x={x} y={top} width={11} height={node.height} rx={miami?5:nature?3:2} fill={color}/>}
        <text data-plan-part="label" x={textX} y={y-3} textAnchor={anchor}>{truncate(name,margin-cap-7)}</text>
        <text data-plan-part="weight" x={textX} y={y+13} textAnchor={anchor} className="plan-small">{truncate(valueOf(node.value),margin-cap-6)}</text>
      </g>;
    });
  }
  const fieldName=(key?:string)=>props.dataset.fields.find(field=>field.id===key)?.name;
  const directions=!explicit&&!props.view.negative?
    (fieldName(props.view.encoding.source)||'流出')+' → '+(fieldName(props.view.encoding.target)||'流入'):'流出 → 流入';
  return <>
    <div className="plan-line"><span>{directions}</span><span>合计 {valueOf(total)}</span></div>
    {flows.some(f=>!f.directed)&&<div className="plan-after">仅统计有方向的关系。</div>}
    <div className="plan-scroll plan-sankey"><svg width={w} height={h+36} aria-label="流向与金额">
      {bands.map((b,i)=>{
        const label=identity(b.from)+' → '+identity(b.to)+' · '+valueOf(b.weight);
        const a=b.y1+18, z=b.y2+18+offset;
        const path='M'+margin+' '+a+'C'+middle+' '+a+' '+middle+' '+z+' '+(w-margin)+' '+z+
          'v'+b.height+'C'+middle+' '+(z+b.height)+' '+middle+' '+(a+b.height)+' '+margin+' '+(a+b.height)+'Z';
        const ids=explicit?[b.from]:b.ids;
        const color=markIdsColor(props.view,ids,colors.get(b.from)!);
        const manual=ids.every(id=>props.view.colors?.[id]===color);
        const to=(explicit?props.view.colors?.[b.to]:undefined)??colors.get(b.to)!;
        const gradient=!manual&&!isFlatPalette(props.view.palette)&&(miami||pets||nature);
        const stops=gradient&&(nature?flowStops(color,to):skyGradientStops(props.view,color));
        return <g key={b.id} data-flow={b.id}
          {...selectable(props,'sankey',b.ids,label,anchor=>editFlow(props,b,anchor,label,explicit?'label':'weight'),b)}>
          <title>{label}{b.binding&&'relation' in b.binding&&props.view.editable?' · 双击编辑说明，Tab 切换权重':''}</title>
          {gradient&&<defs><linearGradient id={prefix+'-flow-'+i} data-sky={stops?color:undefined}>
            {pets?<><stop stopColor={color}/><stop offset=".6" stopColor={color} stopOpacity=".67"/>
              <stop offset="1" stopColor="#a58ccb"/></>:stops||<>
              <stop stopColor={color}/><stop offset=".54" stopColor={color} stopOpacity=".68"/>
              <stop offset="1" stopColor="var(--mi-destination,#227894)"/>
            </>}
          </linearGradient></defs>}
          <path d={path} data-band-height={b.height} className="plan-ribbon"
            fill={gradient?'url(#'+prefix+'-flow-'+i+')':color}
            stroke={b.height<8?'transparent':'none'} strokeWidth={8}/>
          {pets&&b.height>22&&<path pointerEvents="none" fill="none" stroke="#fffaf3" strokeWidth={1.5}
            strokeDasharray="4 6" strokeLinecap="round" d={[5,b.height-5].map(dy=>
              'M'+margin+' '+(a+dy)+'C'+middle+' '+(a+dy)+' '+middle+' '+(z+dy)+' '+(w-margin)+' '+(z+dy)).join(' ')}/>}
          {pets&&b.height>12&&w-2*margin>110&&<g pointerEvents="none" aria-hidden="true">
            {[.08,.13,.87,.92].map((t,j)=>{
              const bend=t*t*(3-2*t), pos=margin+(w-2*margin)*((3*t-3*t*t)*.5+t*t*t);
              const drop=Math.min(29,b.height*.4)*(j%2 ? .68:1);
              return <path key={t} transform={`translate(${pos} ${a+(z-a)*bend})`} fill={j<2?'#733931':'#513f6a'}
                fillOpacity=".16" d={`M-5 1Q0 ${2*drop} 5 1Z`}/>;
            })}
          </g>}
          {bands.length===left.size && bands.length===right.size && b.height>=34 &&
            <text style={{fill:'var(--mm-ink)'}} textAnchor="middle" x={middle} y={(a+z+b.height)/2+4}>{(b.weight/total*100).toFixed(1)}%</text>}
        </g>;
      })}
      <g>{column(left,false)}</g><g>{column(right,true)}</g>
      {explicit&&<ChartRelationControls chart={props} ports={[...left].map(([id,node])=>({
        id,name:identity(id),x:margin,y:node.y+18+node.height/2
      }))}/>}
    </svg></div>
  </>;
}

function curve(a:Position,b:Position,lane:number,loop:boolean) {
  if (loop) {
    const d=52+lane*25;
    return {path:'M'+(a.x-23)+' '+(a.y-23)+'c-42 -'+d+' 88 -'+d+' 46 0', x:a.x, y:a.y-23-d*.75};
  }
  const dx=b.x-a.x, dy=b.y-a.y, distance=Math.hypot(dx,dy);
  const x=(a.x+b.x)/2-dy/distance*lane*74, y=(a.y+b.y)/2+dx/distance*lane*74;
  function endpoint(p:Position) {
    const k=32/Math.hypot(x-p.x,y-p.y);
    return {x:p.x+k*(x-p.x),y:p.y+k*(y-p.y)};
  }
  const start=endpoint(a),end=endpoint(b);
  return {path:'M'+start.x+' '+start.y+'Q'+x+' '+y+' '+end.x+' '+end.y,
    x:(start.x+2*x+end.x)/4,y:(start.y+2*y+end.y)/4};
}
export function flowNetwork({props,width,height,prefix}:FlowProps) {
  const paint=miamiPaint(props.view,prefix);
  const nature=isNature(props.view.palette);
  const pets=props.view.palette==='pets';
  const {vertices,flows}=network(props.rows,props.relations,props.view);
  const unit=unitOf(props);
  const groups=new Map<string,Flow[]>();
  for (const flow of flows) {
    const pair=JSON.stringify([flow.from,flow.to].sort());
    if (!groups.has(pair)) groups.set(pair,[]);
    groups.get(pair)!.push(flow);
  }
  const n=vertices.size, keys=[...vertices.keys()];
  const explicit=!(props.view.encoding.source&&props.view.encoding.target);
  const parallel=[...groups.values()].reduce((m,group)=>Math.max(m,group.length),1);
  const {points,w,h}=layoutNetwork(keys,flows,Math.max(width,302),Math.max(height-54,265,parallel*48+118));
  // Label positions are editable hit areas. Keep them clear of nodes and earlier
  // labels on narrow split panes without changing the positions of participants.
  const obstacles=[...points.values()].map(p=>({...p,hw:30,hh:30}));
  function placeLabel(x:number,y:number,labelWidth:number) {
    const hw=labelWidth/2, hh=10;
    if (flows.length>220) return {x:Math.max(hw,Math.min(w-hw,x)),y:Math.max(hh,Math.min(h-hh,y))};
    const candidates=[[0,0],[0,-22],[0,22],[-22,0],[22,0],[-20,-20],[20,-20],[-20,20],[20,20]];
    let best={x,y,score:Infinity};
    for (const [dx,dy] of candidates) {
      const tx=Math.max(hw,Math.min(w-hw,x+dx)),ty=Math.max(hh,Math.min(h-hh,y+dy));
      let score=Math.hypot(dx,dy);
      for (const o of obstacles) {
        const u=hw+o.hw+2-Math.abs(o.x-tx), v=hh+o.hh+2-Math.abs(o.y-ty);
        if (u>0&&v>0) score+=u*v;
      }
      if (score<best.score) best={x:tx,y:ty,score};
      if (!score) break;
    }
    obstacles.push({x:best.x,y:best.y,hw,hh});
    return best;
  }
  const displayWidth=Math.min(w,Math.max(width,w*.85));
  const colorIndex=new Map(keys.map((k,i)=>[k,i]));
  const colorOf=(key:string)=>markIdsColor(props.view,vertices.get(key)!.ids,swatch(props.view,colorIndex.get(key)!));
  const dots=keys.map(k=>({...points.get(k)!,radius:29,ports:[] as number[]}));
  const max=flows.reduce((m,f)=>Math.max(m,f.weight),1);
  const weightShown=props.view.encoding.source&&props.view.encoding.value||props.relations.some(r=>r.values?.weight!=null);
  return <>
    <div className="plan-line">
      <span>{n} 个对象　·　{flows.length} 条关系</span>
      <span>{weightShown?'线宽表示权重　':''}实线有向 / 虚线无向</span>
    </div>
    <div className="plan-scroll"><svg width={displayWidth} height={h*displayWidth/w} viewBox={'0 0 '+w+' '+h} aria-label="关系网络">
      {[...groups.values()].flatMap(group=>
        [...group].sort((a,b)=>Number(a.directed)-Number(b.directed)).map((f,i)=>{
          const a=points.get(f.from)!, b=points.get(f.to)!, loop=f.from===f.to;
          const lane=loop?i:(i-(group.length-1)/2)*(f.from<f.to?1:-1)*(n===2?1.95:1);
          const styled=explicit?styledLink(props.view,f.id,a,b,32,32,lane):undefined;
          const route=styled??curve(a,b,lane,loop);
          const {path}=route,{x,y}='at' in route?route.at(.5):route;
          if(explicit){
            const nearStart=styled?.at(0)??{x,y}, nearEnd=styled?.at(1)??{x,y};
            dots[colorIndex.get(f.from)!].ports.push(Math.atan2(nearStart.y-a.y,nearStart.x-a.x));
            dots[colorIndex.get(f.to)!].ports.push(Math.atan2(nearEnd.y-b.y,nearEnd.x-b.x));
          }
          const text=[f.label,weightShown?number(f.weight)+unit:''].filter(Boolean).join(' · ');
          const caption=vertices.get(f.from)!.name+(f.directed?' → ':' — ')+vertices.get(f.to)!.name+' '+text;
          const color=f.binding&&'row' in f.binding?props.view.colors?.[f.binding.row]??colorOf(f.from):colorOf(f.from);
          const marker=prefix+colorIndex.get(f.from);
          const stroke=weightShown?Math.max(1,f.weight/max*5):2;
          const captionText=truncate(text,n===2?Math.max(w-196,130):100);
          const prefixLength=f.label ? f.label.length : 0;
          const visibleLabel=captionText.slice(0,prefixLength);
          const visibleWeight=captionText.slice(prefixLength);
          const labelWidth=[...captionText].reduce((s,c)=>s+(c.charCodeAt(0)>255?12:7),0)+8;
          const d=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));
          const shift=!loop && d < labelWidth+95 ? ((b.x-a.x)*(w/2-x)+(b.y-a.y)*(h/2-y)>0?1:-1)*25:0;
          const {x:tx,y:ty}=text?placeLabel(x-(b.y-a.y)/d*shift,y+(b.x-a.x)/d*shift,labelWidth):{x,y};
          return <g key={f.id} data-flow={f.id} data-edge-kind={explicit?props.view.lineKinds?.[f.id]??'bezier':undefined}
            {...selectable(props,'network',f.ids,caption,(anchor,part)=>{
            const key=part==='weight'||(part===null && weightShown&&!explicit)?'weight':'label';
            editFlow(props,f,part?anchor:anchor.closest('g')?.querySelector('[data-plan-part="'+key+'"]')??anchor,caption,key);
          },f)}>
            <title>{caption}{f.binding&&'relation' in f.binding&&props.view.editable?' · 双击或按 F2 编辑说明，Tab 切换权重':''}</title>
            <path d={path} fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={f.directed?undefined:'5 4'}
              markerEnd={f.directed?'url(#'+marker+')':undefined}/>
            <path d={path} fill="none" stroke="transparent" strokeWidth={14}/>
            {text&&<><rect x={tx-labelWidth/2} y={ty-10} width={labelWidth} height={20} rx={5} fill="var(--mi-badge,white)"/>
            <text className="plan-edge-text" x={tx} y={ty+4} textAnchor="middle">
              {visibleLabel&&<tspan data-plan-part="label">{visibleLabel}</tspan>}
              {visibleWeight&&<tspan data-plan-part="weight">{visibleWeight}</tspan>}
            </text></>}
          </g>;
        }))}
      <defs>{keys.map((k,i)=><marker key={k} id={prefix+i} markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" refX="12" refY="6" orient="auto">
        <path fill={colorOf(k)} d="M0 0L12 6L0 12Z"/>
      </marker>)}</defs>
      {keys.map(k=>{
        const {x,y}=points.get(k)!,node=vertices.get(k)!, color=colorOf(k);
        const manual=node.ids.every(id=>props.view.colors?.[id]===color);
        const ink=nature&&!manual?'var(--mm-ink)':labelInk(color);
        const fill=paint.flat&&!manual
          ? 'color-mix(in srgb, '+color+' 23%, white)' : paint.fill(color,manual);
        return <g key={k} data-participant={k} data-chart-node={explicit?k:undefined} {...selectable(props,'participant',node.ids,node.name,anchor=>{
          if (!node.binding) return props.onSelect(node.ids,node.name);
          inlineRow(props,node.binding.row,node.binding.field,anchor,node.name);
        })}>
          <title>{node.name}</title>
          {paint.enabled&&!nature&&<circle cx={x} cy={y} r={32} fill="var(--mi-badge,white)" stroke={color} strokeWidth="1.5" pointerEvents="none"/>}
          {pets?<><circle cx={x} cy={y} r={30} fill="transparent"/>
            <PetHead x={x} y={y-6} size={55} color={color} index={colorIndex.get(k)!}/>
            <rect x={x-28} y={y+12} width={56} height={18} rx={8} fill="#fff8e9" stroke={color}/>
            <text data-plan-part="label" x={x} y={y+26} textAnchor="middle" className="plan-token">{truncate(node.name,55)}</text>
            <PetFeet x={x} y={y+11} width={42} index={colorIndex.get(k)!}/>
          </>:<circle cx={x} cy={y} r={29} stroke={nature?color:undefined} fill={fill}/>}
          {!pets&&([...node.name].length>3 ?
            <text data-plan-part="label" style={{fill:ink}} x={x} y={y-3} textAnchor="middle" className="plan-token">
              <tspan x={x}>{[...node.name].slice(0,2).join('')}</tspan>
              <tspan x={x} dy={15}>{truncate([...node.name].slice(2).join(''),42)}</tspan>
            </text> :
            <text data-plan-part="label" style={{fill:ink}} x={x} y={y+4} textAnchor="middle" className="plan-token">{node.name}</text>)}
        </g>;
      })}
      {paint.definitions()}
      {explicit&&<ChartRelationControls chart={props} ports={keys.flatMap((id,i)=>
        keys.length>100&&!props.selected.includes(id)?[]:
          [{id,name:vertices.get(id)!.name,...connectorPosition(dots[i],dots)}])}/>}
    </svg></div>
  </>;
}
