import React, { useId, useRef, useState } from 'react';
import type { ChartProps, RowChange } from './document.ts';
import { taskPlan, labelOf, editable } from './planning.ts';
import { activateCard, inlineRow } from './planning-inline.ts';
import { RelationWire } from './planning-wire.tsx';
import { ChartRelationControls } from './chart-relations.tsx';
import {labelInk, swatch} from './statistics-plot.tsx';
import {isFlatPalette,isNature} from './chart-palettes.ts';
import {skyBackground} from './miami-paint.tsx';
import {PetEars, PetFeatures, PetFeet} from './pet-shapes.tsx';
import { isoDay, type ScheduledTask } from './planning-schedule.ts';

type Handle = 'start' | 'end' | 'progress' | 'move';
type Gesture = {id:string; pointer:number; x:number; handle:Handle; shift:number; dragged:boolean; part?:Element};
type Plan = ReturnType<typeof taskPlan>;
const header=40, rowHeight=60;
const shortDate=(n:number)=>isoDay(n).slice(5).replace('-','/');
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max));
const actions={start:'调整开始日',end:'调整工期',progress:'调整进度',move:'移动任务'};

// A stretching pet spans the exact task interval. The moving fill remains
// unobstructed between the face and tail and all handles stay on top.
function TaskPet({width,index}:{width:number;index:number}) {
  const label=width>53;
  const face=label?clamp(width-49,12,33):Math.min(36,width-5);
  const head=Math.min(width-3,face+5);
  const x=label?face/2+6:width/2;
  return <svg className="task-pet" width={width} height="28" aria-hidden="true">
    <PetEars x={Math.max(head/2+1,x)} y={3} width={head} height={Math.min(11,head*.35)}
      index={index} color="var(--bar)"/>
    {face>=12&&<PetFeatures x={x} y={14} size={face} index={index}/>}
    {width>=26&&<PetFeet x={Math.max(head/2,x)} y={27} width={head} index={index}/>}
    {width>=106&&<>
      <g transform={'translate('+(width-10)+' 13)'} fill="none" strokeLinecap="round">
        <path d="M0 6Q14-9-1-16Q-10-20-17-13" stroke="#965f4e" strokeWidth="9"/>
        <path d="M0 6Q14-9-1-16Q-10-20-17-13" stroke="var(--bar)" strokeWidth="6"/>
        <path d="M-12-16Q-15-15-17-13" stroke="#fff1d1" strokeWidth="6"/>
      </g>
      <PetFeet x={width-22} y={27} width={31} index={index}/>
    </>}
  </svg>;
}

function update(t:ScheduledTask, progress:number, handle:Handle, shift:number) {
  const task={...t,progress};
  if (handle==='move') task.start+=shift;
  if (handle==='end') task.days=Math.max(1,t.days+shift);
  if (handle==='start') {
    const dx=Math.min(shift,t.days-1);
    task.start+=dx; task.days-=dx;
  }
  if (handle==='progress') task.progress=clamp(progress+shift,0,100);
  return task;
}

export function Gantt({props,plan,width}: {props:ChartProps;plan:Plan;width:number}) {
  const {onEdit,onSelect,onError,dataset,rows,view,selected}=props;
  const {tasks,links,conflicts} = plan;
  const pets=view.palette==='pets';
  const nature=isNature(view.palette);
  const e=view.encoding, mode=view.schedule??'check';
  const [gesture,setGesture]=useState<Gesture>();
  const gestureRef=useRef<Gesture | null>(null);
  const marker=useId();
  const index=new Map(tasks.map((t,i)=>[t.id,i]));
  const name=(id:string)=>labelOf(rows[index.get(id)!],view);
  const progressOf=(i:number)=>clamp(Number(e.progress ? rows[i].values[e.progress] : 0)||0,0,100);
  const first=tasks.reduce((min,t)=>Math.min(min,t.start),Infinity);
  const last=tasks.reduce((max,t)=>Math.max(max,t.end),-Infinity);
  const span=last-first;
  const left=width < 415 ? 98 : width < 550 ? 120 : 164;
  // Keep individual days draggable for short plans while bounding very long timelines.
  const weekly=view.timeUnit==='week';
  const plot=Math.max(width-left-26,Math.min(span*(weekly?6.5:16),1600),156);
  const step=plot/span;
  const tick=weekly?7*Math.max(1,Math.ceil(44/(7*step))):Math.max(1,Math.ceil(53/step));
  const begin=left+10;
  const px=(d:number)=>begin+(d-first)*step;
  const cy=(i:number)=>header+(i+.5)*rowHeight;
  const move=editable(view,dataset,e.start), resize=editable(view,dataset,e.duration);
  const canProgress=editable(view,dataset,e.progress);
  const can={move,start:move&&resize,end:resize,progress:canProgress};
  const blocked=new Set(conflicts.flatMap(c=>[c.from,c.to]));
  const manual=mode==='manual';
  const critical=tasks.filter(t=>!t.slack);
  const shown=tasks.map((t,i)=>update(t, progressOf(i), gesture?.handle??'move', gesture?.id===t.id?gesture.shift:0));
  // Vertical legs stay in empty day columns, so a long dependency never appears
  // to originate from one of the intervening tasks. Separate shared arrowheads.
  const sources=new Map<number,number>(), targets=new Map<number,number>();
  function route(a:number,b:number) {
    const from=shown[a], to=shown[b], dir=Math.sign(b-a);
    const ports=(map:Map<number,number>, row:number, length:number)=>{
      const rank=map.get(row)??0;
      map.set(row,rank+1);
      return Math.min(7+rank*13,length*.7);
    };
    const x=px(from.start+from.days)-ports(sources,a,from.days*step);
    const end=px(to.start)+ports(targets,b,to.days*step);
    const bend=cy(a)+dir*(rowHeight/2), back=cy(b)-dir*(rowHeight/2);
    const obstacles=shown.slice(Math.min(a,b)+1,Math.max(a,b)).map(t=>[px(t.start)-7,px(t.start+t.days)+7]);
    const candidates=[x,end,...obstacles.flat()];
    const lane=candidates.filter(c=>obstacles.every(([l,r])=>c<=l||c>=r))
      .sort((a,b)=>Math.abs(a-x)+Math.abs(a-end)-Math.abs(b-x)-Math.abs(b-end))[0]??x;
    const mid=obstacles.length?'H'+lane+'V'+back:'';
    return 'M'+x+' '+(cy(a)+dir*14)+'V'+bend+mid+'H'+end+'V'+(cy(b)-dir*14);
  }
  function commit(i:number,handle:Handle,shift:number) {
    try {
      const t=tasks[i], prev=progressOf(i), draft=update(t,prev,handle,shift);
      const change:RowChange={id:t.id,values:{}};
      if (draft.start!==t.start) change.values[e.start!]=isoDay(draft.start);
      if (draft.days!==t.days) change.values[e.duration!]=draft.days;
      if (draft.progress!==prev) change.values[e.progress!]=draft.progress;
      if (Object.keys(change.values).length) onEdit([change]);
    } catch(error) {onError((error as Error).message)}
  }
  function cancel() {
    gestureRef.current=null;
    setGesture(undefined);
  }
  function control(i:number,handle:Handle) {
    const t=tasks[i], enabled=can[handle], title=name(t.id);
    const open=(button:HTMLButtonElement,part?:Element)=>{
      const field=part?.getAttribute('data-plan-field')??(handle==='progress'?e.progress:handle==='end'?e.duration:e.start);
      inlineRow(props,t.id,field,part??button,title);
    };
    return {
      'data-handle':handle,
      'aria-label':(enabled?actions[handle]:'查看任务')+' '+title,
      'data-enabled':enabled,
      onPointerDown(event:React.PointerEvent<HTMLButtonElement>) {
        if (!enabled || !event.isPrimary || event.button!==0 || gestureRef.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const part=event.target instanceof Element ? event.target.closest('[data-plan-field]')??undefined : undefined;
        gestureRef.current={id:t.id,pointer:event.pointerId,x:event.clientX,handle,shift:0,dragged:false,part};
        setGesture(gestureRef.current);
      },
      onPointerMove(event:React.PointerEvent<HTMLButtonElement>) {
        const g=gestureRef.current;
        if (!g || g.pointer!==event.pointerId) return;
        const plan=event.currentTarget.closest<HTMLElement>('.plan-calendar')!;
        const dx=(event.clientX-g.x)*plan.offsetWidth/plan.getBoundingClientRect().width;
        const dragged=g.dragged || Math.abs(event.clientX-g.x)>=3;
        const shift=dragged? Math.round(handle==='progress'?100*dx/(t.days*step):dx/step) : 0;
        if (shift!==g.shift || dragged!==g.dragged) {
          gestureRef.current={...g,shift,dragged}; setGesture(gestureRef.current);
        }
      },
      onPointerUp(event:React.PointerEvent<HTMLButtonElement>) {
        const g=gestureRef.current;
        if (!g || g.pointer!==event.pointerId) return;
        cancel();
        if (g.dragged) commit(i,handle,g.shift);
        else open(event.currentTarget,g.part);
      },
      onPointerCancel:cancel,
      onLostPointerCapture:cancel,
      onKeyDown(event:React.KeyboardEvent<HTMLButtonElement>) {
        if (event.key==='Escape') cancel();
        if (enabled && !gestureRef.current && ['ArrowLeft','ArrowRight'].includes(event.key)) {
          event.preventDefault(); commit(i,handle,(event.key==='ArrowLeft'?-1:1)*(handle==='progress'?5:1));
        }
      },
      onClick(event:React.MouseEvent<HTMLButtonElement>) {
        if (!enabled || event.detail===0) open(event.currentTarget);
      }
    };
  }

  return <>
    <div className="plan-line">
      <span>{isoDay(first)} 至 {isoDay(last-1)}　·　{weekly?Math.ceil(span/7)+' 周':span+' 天'}</span>
      <div className="plan-toggle" role="group" aria-label="排程方式">
        {(['manual','check','auto'] as const).map((key,i)=><button type="button" key={key}
          aria-pressed={mode===key} data-schedule={key} disabled={!view.editable || view.editPolicy==='readonly'}
          onClick={()=>onEdit([],{schedule:key})}>{['手动','检查冲突','自动排程'][i]}</button>)}
      </div>
    </div>
    {!manual && conflicts.length>0 && <div className="plan-warning" role="status">
      {conflicts.map((c,i)=><button type="button" key={i} onClick={()=>onSelect([c.from,c.to], '冲突任务')}>
        {c.kind==='dependency'?'前置未完成':'资源时段冲突'} · {name(c.from)} {c.kind==='dependency'?'→':'与'} {name(c.to)}
      </button>)}
    </div>}
    <div className="plan-scroll">
      <div className="plan-calendar" style={{width:begin+plot+14,height:header+rowHeight*tasks.length}}>
        <div className="plan-rail" style={{width:left}}>
          <div style={{height:header}}>任务 / 排期</div>
          {tasks.map((t,i)=><button type="button" key={t.id} data-active={selected.includes(t.id)} data-chart-node={t.id}
            style={{height:rowHeight,borderLeft:view.colors?.[t.id]?'4px solid '+view.colors[t.id]:undefined}}
            title={name(t.id)} data-plan-row={t.id} data-source={JSON.stringify([t.id])}
            onClick={event=>activateCard(props,t.id,event.currentTarget,event.target,name(t.id))}>
            <strong data-plan-field={e.label}>{name(t.id)}</strong>
            <span><span data-plan-field={e.start}>{shortDate(t.start)}</span>
              <span data-plan-field={e.duration}>{t.days}天</span>
              {e.progress&&<span data-plan-field={e.progress}>{progressOf(i)}%</span>}</span>
            {e.resource&&<span data-plan-field={e.resource}>{t.resource||'未分配'}</span>}
          </button>)}
        </div>
        {Array.from({length:Math.ceil(span/tick)},(_,i)=>first+i*tick).map(day=>
          <div key={day} className="plan-tick" style={{left:px(day)}} title={isoDay(day)}>
            {weekly?'第'+((day-first)/7+1)+'周':px(last)-px(day)<30?'':shortDate(day)}
          </div>)}
        <svg className="plan-wires" width="100%" height="100%">
          <defs><marker id={marker} markerHeight="6" markerWidth="6" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="context-stroke"/></marker></defs>
          {isFlatPalette(view.palette)&&<path aria-hidden="true" stroke="var(--p-rule)"
            d={tasks.map((_,i)=>'M0 '+(header+i*rowHeight-.5)+'H'+(begin+plot+14)).join('')}/>}
          {links.map(({id,from,to})=>{
            const a=index.get(from)!, b=index.get(to)!;
            const conflict=!manual&&shown[a].start+shown[a].days>shown[b].start;
            return <RelationWire key={id} chart={props} relationId={id} d={route(a,b)}
              markerEnd={'url(#'+marker+')'} stroke={conflict?'#bb551b':'var(--plan-wire,#98aabd)'} warning={conflict}/>;
          })}
        </svg>
        {shown.map((t,i)=>{
          const active=gesture?.id===t.id&&gesture.dragged, warning=!manual&&blocked.has(t.id);
          const isCritical=!manual&&!t.slack&&!conflicts.length;
          // A manual schedule has no critical path. Use the main series throughout.
          const base=swatch(view,isCritical||(nature&&manual)?0:1);
          const sky=warning||view.colors?.[t.id]?undefined:skyBackground(view,base,90);
          const barWidth=Math.max(t.days*step,4), compact=barWidth<42;
          const command=active?gesture.handle:'move';
          const title=name(t.id)+' · '+isoDay(tasks[i].start)+' · '+tasks[i].days+' 天'+(e.progress?' · '+progressOf(i)+'%':'');
          return <div key={t.id} data-task={t.id} data-mark="gantt" data-chart-node={t.id} data-source={JSON.stringify([t.id])} data-active={selected.includes(t.id)||active} data-warning={warning}
            data-critical={isCritical} className="plan-task" data-sky-task={sky?'':undefined}
            style={{left:px(t.start),width:barWidth,top:cy(i)-14,
              '--bar':warning?undefined:view.colors?.[t.id]??(nature?base:undefined),
              '--task-sky':sky} as React.CSSProperties} title={title}>
            <button type="button" {...control(i,'move')} style={{color:!warning&&view.colors?.[t.id]?labelInk(view.colors[t.id]):undefined}}>
              {!!e.progress&&<span className="plan-done" style={{width:t.progress+'%'}}/>}
              {barWidth>53&&<span data-plan-field={e.progress||e.duration}
                style={pets&&barWidth<126?{marginLeft:Math.min(36,Math.max(17,barWidth-47),126-barWidth)}:undefined}>
                {e.progress?t.progress+'%':t.days+' 天'}</span>}
            </button>
            {pets&&barWidth>=12&&<TaskPet width={barWidth} index={i}/>}
            {can.start&&!compact&&<button type="button" {...control(i,'start')}/>}
            {can.end&&barWidth>=17&&<button type="button" {...control(i,'end')}/>}
            {can.progress&&barWidth>=62&&<button type="button" {...control(i,'progress')}
              style={{left:'clamp(12px,'+t.progress+'%,100% - 12px)'}}/>}
            {active&&<strong className="plan-drag-tag" style={{right:px(t.start)>begin+plot-130?0:undefined}}>
              {command==='progress'?t.progress+'%':command==='end'?t.days+' 天':t.start>=dayNumberMin&&t.start<=dayNumberMax?isoDay(t.start):'日期超限'}
            </strong>}
          </div>;
        })}
        <svg className="chart-wire-overlay" width="100%" height="100%">
          <ChartRelationControls chart={props} ports={shown.map((t,i)=>({
            id:t.id,name:name(t.id),x:px(t.start+t.days)+7,y:cy(i)
          }))}/>
        </svg>
      </div>
    </div>
    <div className="plan-after">
      {!manual&&!conflicts.length&&<button type="button" className="plan-key" onClick={()=>onSelect(critical.map(t=>t.id),'关键任务')}>关键任务 · {critical.length}</button>}
      <span>{mode==='auto'?'自动顺延前置依赖与同一资源的冲突任务。':manual?'保留手动日期。':'检查依赖和资源冲突，保留手动日期。'}</span>
      {move&&<span>点按文字或数值直接修改，拖动任务条调整排期。</span>}
    </div>
  </>;
}

const dayNumberMin = Date.parse('0000-01-01T00:00:00Z')/86_400_000;
const dayNumberMax = Date.parse('9999-12-31T00:00:00Z')/86_400_000;
