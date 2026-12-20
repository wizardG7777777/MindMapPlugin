import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ChartProps, DataRow } from './document.ts';
import { editable, hierarchy, labelOf, taskPlan, treemap } from './planning.ts';
import { Gantt } from './planning-gantt.tsx';
import { activateCard, inlineRow } from './planning-inline.ts';
import { RelationWire } from './planning-wire.tsx';
import { ChartRelationControls } from './chart-relations.tsx';
import { flowBands, flowNetwork } from './planning-flows.tsx';
import { number, swatch } from './statistics-plot.tsx';
import { skyBackground } from './miami-paint.tsx';
import { PetEars, PetFeatures, PetFeet } from './pet-shapes.tsx';
import './planning.css';
import './pets-planning.css';

interface Size {width:number; height:number}

// The card itself is the body. Ears track its two corners, while facial
// features keep their aspect ratio even as columns and tiles change width.
function AnimalCard({index,face,feet=true,tile=false}:{index:number;face:number;feet?:boolean;tile?:boolean}) {
  return <>
    {/* On wide cards use a fixed-width viewport for each corner, so that
        longer names and wider columns never stretch the ears. */}
    {(tile?['0 -12 100 24']:['0 -12 50 24','50 -12 50 24']).map((box,i)=>
      <svg key={box} className="pet-ears" data-right={i===1} aria-hidden="true" viewBox={box} preserveAspectRatio="none">
        <PetEars x={50} y={0} width={96} height={11} index={index} color="var(--fur)"/>
      </svg>)}
    {face>0&&<svg className="pet-expression" aria-hidden="true" viewBox="-50 -22 100 44" width={face} height={face*.44}>
      <PetFeatures x={0} y={0} size={100} index={index}/>
    </svg>}
    {feet&&<svg className="pet-feet" aria-hidden="true" viewBox="-50 -11 100 22">
      <PetFeet x={0} y={0} width={98} index={index}/>
    </svg>}
  </>;
}

function fieldValue(props:ChartProps, row:DataRow, key?:string) {
  const field=props.dataset.fields.find(f=>f.id===key);
  if (!field || row.values[field.id]==null) return '';
  return field.name+' '+row.values[field.id]+(field.unit??'');
}

function tree(props:ChartProps, size:Size) {
  const {view,relations,rows,selected}=props;
  const {depth,slots,children,count,roots}=hierarchy(rows,relations,view);
  const pets=view.palette==='pets';
  const levels=[...depth.values()].reduce((m,d)=>Math.max(m,d),0)+1;
  const cell=Math.min(230,Math.max(pets?117:101,Math.floor(size.width/levels)));
  const pitch=pets?104:84;
  const w=cell*levels, h=count*pitch, gap=cell<140?20:pets?30:44;
  const x=(id:string)=>depth.get(id)!*cell+gap/4, y=(id:string)=>(slots.get(id)!+.5)*pitch;
  const card=cell-gap;
  return <>
    <div className="plan-line"><span>{levels} 层　·　{roots.length} 个根对象</span><span>直属关系</span></div>
    <div className="plan-scroll"><div className="plan-tree" style={{width:w,height:h}} data-compact={cell<140}>
      <svg width={w} height={h} className="plan-wires">
        {rows.map(({id})=>[...children.get(id)!].map(kid=>
          <RelationWire key={kid} chart={props} stroke="var(--plan-wire,#97b5c3)"
            relationId={view.encoding.parent?undefined:relations.find(r=>r.source===id&&r.target===kid&&
              r.direction==='directed'&&r.semantic===(view.semantic||'parent'))?.id}
            d={'M'+(x(id)+card)+' '+y(id)+'h'+gap/2+'V'+y(kid)+'h'+gap/2}/>))}
      </svg>
      {rows.map((r,i)=>{
        const title=labelOf(r,view), level=depth.get(r.id)!;
        const coat=view.colors?.[r.id]??swatch(view,level);
        const sub=fieldValue(props,r,view.encoding.value)||'直属下级 '+children.get(r.id)!.size;
        return <button type="button" data-mark="hierarchy" data-chart-node={r.id} data-source={JSON.stringify([r.id])} key={r.id}
          data-root={level===0} data-custom-color={view.colors?.[r.id]}
          style={{left:x(r.id),top:y(r.id)-(pets?38:29),width:card,borderLeftColor:coat,
            '--coat':coat} as React.CSSProperties}
          aria-pressed={selected.includes(r.id)} title={title+' · '+sub} data-plan-row={r.id}
          onClick={e=>activateCard(props,r.id,e.currentTarget,e.target,title)}>
          {pets&&<AnimalCard index={i} face={cell<140?44:54}/>}
          <strong data-plan-field={view.encoding.label}>{title}</strong>
          <small data-plan-field={view.encoding.value}>{sub}</small>
        </button>;
      })}
      {!view.encoding.parent&&<svg className="chart-wire-overlay" width="100%" height="100%">
        <ChartRelationControls chart={props} ports={rows.map(r=>({
          id:r.id,name:labelOf(r,view),x:x(r.id)+card,y:y(r.id)-16
        }))}/>
      </svg>}
    </div></div>
  </>;
}
function tileMap(props:ChartProps, size:Size) {
  const {rows,view,relations,onSelect,selected}=props;
  const {width,height}=size;
  const h=Math.max(260,height-50), w=Math.max(300,width);
  const tiles=treemap(rows,relations,view,{x:0,y:0,width:w,height:h});
  if (!tiles.length) throw Error('所有面积都为零，请调整数据。');
  const labels=new Map(rows.map(row=>[row.id,labelOf(row,view)]));
  const companions=view.palette==='pets'?new Map(rows.map((row,i)=>[row.id,i])):undefined;
  const field=props.dataset.fields.find(f=>f.id===(view.encoding.value??view.encoding.size));
  const total=tiles.reduce((sum,t)=>t.group?sum:sum+t.value,0);
  return <>
    <div className="plan-line"><span>{field?.name}合计 {number(total)}{field?.unit}</span><span>按末级记录计算面积</span></div>
    <div className="plan-scroll"><div className="plan-tiles" style={{width:w,height:h}}>
      {tiles.map((tile,i)=>{
        const {x,y,width,height,group,id,sourceIds,value}=tile;
        const tileColor=view.colors?.[id]??swatch(view,i);
        // Keep the full quantitative rectangle, fitting ears and feet *inside*
        // the tile. Labels take precedence over decoration on small leaves.
        const pet=companions?.get(id);
        const animal=pet!==undefined&&!group&&width>=32&&height>=36;
        const room=animal&&height>120;
        const ears=room?Math.min(38,height*.105,width*.16):Math.min(9,height*.12);
        const paws=room&&height>=160?Math.min(146,width*.9,height*.6):0;
        const face=room?Math.min(164,width*.76,(height-ears-paws*.25-90)*2):0;
        const caption=labels.get(id)!, quantity=number(value)+(field?.unit??''), share=(100*value/total).toFixed(1)+'%';
        const label=caption+' · '+quantity+' · '+share;
        return <button type="button" key={id} data-mark="treemap" data-source={JSON.stringify(sourceIds)}
          aria-label={label} title={label} aria-pressed={sourceIds.some(key=>selected.includes(key))}
          data-plan-row={id} data-group={group} data-animal={animal||undefined} onClick={event=>{
            const button=event.currentTarget;
            const target=event.target instanceof Element?event.target:button;
            if (group) {
              if (target.closest('[data-plan-field]')) return activateCard(props,id,button,target,caption);
              return onSelect(sourceIds,label);
            }
            if (target.closest('[data-plan-field]')) return activateCard(props,id,button,target,caption);
            inlineRow(props,id,field?.id,button.querySelector('span')??button,label);
          }}
          style={{left:x,top:y,width,height:group?25:height,'--tile':tileColor,
            '--ear-h':animal?ears+'px':undefined,'--paw-w':paws?paws+'px':undefined,
            '--tile-sky':group||view.colors?.[id]?undefined:skyBackground(view,tileColor,137)} as React.CSSProperties}>
          {width>45&&height>23&&<strong><span data-plan-field={view.encoding.label}>{caption}</span>
            {group&&<span data-plan-total> · {quantity}</span>}</strong>}
          {!group&&width>60&&height>53&&<span data-plan-field={field?.id}>{quantity}</span>}
          {!group&&width>65&&height>84&&<small>{share}</small>}
          {animal&&<AnimalCard index={pet} face={face} feet={!!paws} tile/>}
        </button>;
      })}
    </div></div>
  </>;
}

function Board({props,field}: {props:ChartProps; field:string}) {
  const {view,dataset,rows,selected,onEdit}=props;
  const status=dataset.fields.find(f=>f.id===field)!;
  const columns=[...new Set([...(status.options??[]),...rows.map(row=>String(row.values[field]??''))])];
  const writable=editable(view,dataset,field);
  // Keep the same companion when moving a task between lanes and the timeline.
  const companions=view.palette==='pets'?new Map(rows.map((row,i)=>[row.id,i])):undefined;
  const [drag,setDrag]=useState<{id:string; over?:string}>();
  function shift(id:string,to:string) {
    const row=rows.find(r=>r.id===id);
    if (row && writable && String(row.values[field]??'')!==to) onEdit([{id,values:{[field]:to===''?null:to}}]);
  }
  return <>
    <div className="plan-line"><span>按{status.name}分列</span>{writable&&<span>拖动卡片或使用左右箭头切换列</span>}</div>
    <div className="plan-scroll"><div className="plan-board"
      style={{gridTemplateColumns:'repeat('+columns.length+',minmax(100px,1fr))'}}>
      {columns.map((key,i)=>{
        const cards=rows.filter(r=>String(r.values[field]??'')===key);
        return <section key={key} data-status={key} data-over={drag?.over===key}
          style={{'--lane':swatch(view,i),'--lane-sky':skyBackground(view,swatch(view,i),90)} as React.CSSProperties}
          onDragOver={e=>{if (drag) {e.preventDefault(); e.dataTransfer.dropEffect='move'; if (drag.over!==key) setDrag({...drag,over:key});}}}
          onDrop={e=>{if(drag){e.preventDefault();shift(drag.id,key);setDrag(undefined);}}}>
          <h4><i style={{backgroundColor:swatch(view,i)}}/>{key||'未分配'}<span>{cards.length}</span></h4>
          {cards.map(r=>{
            const name=labelOf(r,view), details=[...new Set([view.encoding.resource,view.encoding.duration,view.encoding.value])]
              .filter((k):k is string=>!!k);
            const progress=r.values[view.encoding.progress??''];
            return <button type="button" key={r.id} data-mark="kanban" data-source={JSON.stringify([r.id])} data-custom-color={view.colors?.[r.id]}
              style={view.colors?.[r.id]?{borderLeft:'4px solid '+view.colors[r.id],'--plan-main':view.colors[r.id],
                '--coat':companions?view.colors[r.id]:undefined} as React.CSSProperties:undefined}
              aria-pressed={selected.includes(r.id)} draggable={writable} data-plan-row={r.id}
              onClick={event=>activateCard(props,r.id,event.currentTarget,event.target,name)}
              onDragStart={e=>{setDrag({id:r.id}); e.dataTransfer.setData('text/plain',name);e.dataTransfer.effectAllowed='move';}}
              onDragEnd={()=>setDrag(undefined)}
              onKeyDown={e=>{
                if (writable && ['ArrowLeft','ArrowRight'].includes(e.key)) {
                  e.preventDefault();
                  const next=columns[i+(e.key==='ArrowLeft'?-1:1)];
                  if (next!==undefined) shift(r.id,next);
                }
              }}>
              {companions&&<AnimalCard index={companions.get(r.id)!} face={64}/>}
              <strong data-plan-field={view.encoding.label}>{name}</strong>
              {!!details.length&&<small>{details.map((key,i)=><React.Fragment key={key}>
                {i>0?' · ':''}<span data-plan-field={key}>{fieldValue(props,r,key)||'—'}</span>
              </React.Fragment>)}</small>}
              {typeof progress==='number'&&<span className="plan-completion" data-plan-field={view.encoding.progress}>
                <progress max="100" value={progress} aria-label="完成进度"/><span>{progress}%</span>
              </span>}
            </button>;
          })}
        </section>;
      })}
    </div></div>
  </>;
}

function chart(props:ChartProps, size:Size, prefix:string) {
  const {rows,relations,view}=props;
  if (!rows.length) throw Error('当前没有可展示的数据。');
  switch (view.kind) {
    case 'gantt': return <Gantt key={view.id} props={props} width={size.width} plan={taskPlan(rows,relations,view)}/>;
    case 'kanban': {
      const f=view.encoding.status;
      if (!f || !props.dataset.fields.some(field=>f===field.id && ['category','text'].includes(field.type)))
        throw Error('请选择分类或文本字段作为看板列。');
      return <Board key={view.id} props={props} field={f}/>;
    }
    case 'hierarchy':return tree(props,size);
    case 'treemap':return tileMap(props,size);
    case 'network':return flowNetwork({props,...size,prefix});
    case 'sankey':return flowBands({props,...size,prefix});
    default:throw Error('请选择规划图或关系图。');
  }
}

export function PlanningChart(props: ChartProps) {
  const host=useRef<HTMLDivElement>(null);
  const prefix='plan-'+useId().replace(/[^a-zA-Z0-9-]/g,'')+'-';
  const [size,setSize]=useState<Size>({width:640,height:400});
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      setSize({width:Math.max(275,Math.floor(entry.contentRect.width)),height:Math.max(300,Math.floor(entry.contentRect.height))});
    });
    observer.observe(host.current!);
    return ()=>observer.disconnect();
  },[]);
  let content;
  try {content=chart(props,size,prefix);}
  catch(error) {content=<div className="plan-placeholder" role="status">{(error as Error).message}</div>;}
  const edge=props.focused&&props.selectedRelation&&['hierarchy','gantt','sankey'].includes(props.view.kind)
    ? props.relations.find(r=>r.id===props.selectedRelation):undefined;
  return <div ref={host} className="mm-planning" data-chart={props.view.kind}
    style={{'--plan-main':swatch(props.view,0),'--plan-second':swatch(props.view,1)} as React.CSSProperties}>
    {content}
    {edge&&<div className="plan-selected-relation" role="status">
      <strong>{edge.label||'连线'}</strong>
      {props.onReconnect&&<span>双击编辑说明 · 拖蓝点改接</span>}
    </div>}
  </div>;
}
