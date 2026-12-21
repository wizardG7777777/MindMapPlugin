import React,{useLayoutEffect,useRef,useState} from 'react';
import {readerLimits} from './card-geometry.ts';
import {bindNodeDrag,type ScreenPoint} from './node-drag.ts';
import {HoldProgress,type HoldProgressState} from './hold-progress.tsx';
import type {ChartProps,DataRow,Field,InlineRequest} from './document.ts';
import {ExpandIcon,Preview} from './node-preview.tsx';
import {groupValues} from './statistics-data.ts';
import {allocation} from './statistics-inline.tsx';
import {clamp} from './statistics-geometry.ts';
import './chart-details.css';

export interface ChartDetail {view:string;ids:string[];anchor:Element}
interface Props {images?:Record<string,string>;chart:ChartProps;detail:ChartDetail|null;base:string|null;onClose:()=>void}

/** Names and bin membership can change while the card is open. Reacquire the
 * mark by stable source ID, never by text, index, or an incident relation. */
function locate(host:Element,anchor:Element,id:string) {
  const owns=(el:Element)=>{
    if(el.closest('[data-plan-link],[data-mark="link"],[data-mark="boundary"],[data-mark="bin-width"]'))return false;
    return el.getAttribute('data-point')===id||el.getAttribute('data-plan-row')===id||
      JSON.parse(el.getAttribute('data-source')??'[]').includes(id);
  };
  const selector='[data-source],[data-point],[data-plan-row]';
  const original=anchor.closest(selector);
  if(original&&host.contains(original)&&owns(original))return original;
  return Array.from(host.querySelectorAll(selector)).find(el=>!el.hasAttribute('data-series')&&owns(el));
}

function usePosition(detail:ChartDetail,rowId:string) {
  const ref=useRef<HTMLElement>(null);
  const [hold,setHold]=useState<HoldProgressState|null>(null);
  useLayoutEffect(()=>{
    const panel=ref.current!,host=panel.closest<HTMLElement>('.mm-chart')!;
    const plot=host.querySelector('.mm-statistics,.mm-planning');
    let offset={x:0,y:0},previous=offset,origin:ScreenPoint;
    const position=()=>{
      const target=locate(host,detail.anchor,rowId);
      const b=host.getBoundingClientRect(),v=host.closest('.mm-views')!.getBoundingClientRect();
      const left=Math.max(0,b.left,v.left),right=Math.min(innerWidth,b.right,v.right);
      const top=Math.max(0,b.top,v.top),bottom=Math.min(innerHeight,b.bottom,v.bottom);
      const a=(target??host).getBoundingClientRect();
      if(right-left<120||bottom-top<96||a.right<left||a.left>right||a.bottom<top||a.top>bottom){
        panel.style.visibility='hidden';return;
      }
      const limits=readerLimits({width:right-left,height:bottom-top},1);
      const width=Math.min(350,right-left-12,Math.max(260,limits.width));
      panel.style.width=width+'px';
      panel.style.setProperty('--reader-height',Math.min(360,bottom-top-12,Math.max(170,limits.maxHeight))+'px');
      const height=panel.offsetHeight;
      let x=(a.left+a.right-width)/2, y=(a.top+a.bottom-height)/2;
      if(right-a.right>=width+18)x=a.right+12;
      else if(a.left-left>=width+18)x=a.left-width-12;
      else if(bottom-a.bottom>=height+18)y=a.bottom+12;
      else if(a.top-top>=height+18)y=a.top-height-12;
      else x=a.left-left>right-a.right?left+6:right-width-6;
      const baseX=clamp(x,left+6,right-6-width),baseY=clamp(y,top+6,bottom-6-height);
      panel.style.left=clamp(baseX+offset.x,left+6,right-6-width)+'px';
      panel.style.top=clamp(baseY+offset.y,top+6,bottom-6-height)+'px';
      panel.style.visibility='visible';
    };
    let frame=0;
    const follow=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(position)};
    position();
    // As in the node canvas, dragging the expanded reader only moves a floating
    // copy. Releasing it never writes back a measurement or graph coordinate.
    const drag=bindNodeDrag(panel,{
      enabled:()=>!panel.closest('.is-reading,[aria-busy="true"]')&&!document.querySelector('.mm-context-root'),
      hold:point=>setHold(point?{point,startedAt:performance.now()}:null),
      begin:(_,point)=>{previous=offset;origin=point;return true},
      move:point=>{
        offset={x:previous.x+point.x-origin.x,y:previous.y+point.y-origin.y};
        position();
      },
      end:cancel=>{if(cancel)offset=previous;position()}
    });
    const sizes=new ResizeObserver(follow);
    sizes.observe(host);sizes.observe(panel);
    const marks=new MutationObserver(follow);
    marks.observe(host,{attributes:true,attributeFilter:['style']});
    if(plot)marks.observe(plot,{subtree:true,childList:true,attributes:true,
      attributeFilter:['x','y','cx','cy','d','r','style','transform','width','height','data-source']});
    document.addEventListener('scroll',follow,true);
    window.addEventListener('resize',follow);
    return ()=>{
      drag.destroy();sizes.disconnect();marks.disconnect();cancelAnimationFrame(frame);
      document.removeEventListener('scroll',follow,true);
      window.removeEventListener('resize',follow);
    };
  },[detail.anchor,rowId]);
  return {ref,hold};
}

function fixedTotal(chart:ChartProps,row:DataRow) {
  const {view,rows,dataset}=chart,{x,y,series}=view.encoding;
  if(!['pie','stacked'].includes(view.kind)||view.aggregate==='count'||
      !['proportional','adjacent'].includes(view.editPolicy??''))return;
  const field=dataset.fields.find(f=>f.id===y);
  if(!field)return;
  const groups=groupValues(rows,x,view.kind==='pie'?undefined:series,y,view.aggregate);
  const group=groups.find(g=>g.rows.includes(row));
  const stack=view.kind==='pie'?groups:groups.filter(g=>g.key===group?.key);
  return {field,changes:group&&allocation(stack,group,field,view.editPolicy)};
}

function Card({chart,detail,base,images,onClose,rows}:Props&{detail:ChartDetail;rows:DataRow[]}) {
  const [page,setPage]=useState(0);
  const index=Math.min(page,rows.length-1),row=rows[index];
  const {ref:panel,hold}=usePosition(detail,row.id);
  const {view,dataset}=chart, {fields}=dataset;
  const heading=fields.find(f=>f.id==='title')??fields.find(f=>f.id==='label')??
    fields.find(f=>f.id===view.encoding.label);
  const card=fields.find(f=>f.id==='card'),notes=fields.find(f=>f.id==='notes');
  const facts=fields.filter(f=>f!==heading&&f!==card&&f!==notes);
  const total=fixedTotal(chart,row);
  const writable=(f:Field)=>view.editable&&view.editPolicy!=='readonly'&&!f.readonly&&
    f.type!=='reference'&&(!total||f!==total.field||!!total.changes);
  const order=[heading,...facts,card,notes].filter((f):f is Field=>!!f&&!!writable(f));
  const text=(f:Field)=>String(row.values[f.id]??'');
  const display=(f:Field)=>{
    const value=row.values[f.id];
    if(typeof value==='number'&&f.readonly)return value.toLocaleString('zh-CN',{maximumSignificantDigits:7});
    return typeof value==='boolean'?(value?'是':'否'):text(f)||'—';
  };
  // Tab reopens a new anchor after the previous write. In particular, the
  // displayed value and allocation siblings must come from the latest render.
  const next=useRef<(id:string,back:boolean)=>InlineRequest|undefined>(()=>undefined);
  const request=(f:Field):InlineRequest=>({
    row:row.id,ids:detail.ids,field:f.id,
    anchor:()=>panel.current?.querySelector('[data-detail-field="'+CSS.escape(f.id)+'"]')??null,
    ...(f===total?.field?{type:'number' as const,value:row.values[f.id],label:f.name+' · 总量固定',changes:total.changes}:{}),
    tab:order.length>1?back=>next.current(f.id,back):undefined,
  });
  useLayoutEffect(()=>{
    next.current=(id,back)=>{
      const i=order.findIndex(f=>f.id===id);
      if(i>=0&&order.length>1)return request(order[(i+(back?-1:1)+order.length)%order.length]);
    };
  });
  const action=(f:Field)=>{
    const props={'data-detail-field':f.id,'aria-label':f.name,title:f.name+(writable(f)?' · 单击编辑':' · 只读')};
    if(!writable(f))return props;
    return {...props,role:'button',tabIndex:0,
      onClick:(e:React.MouseEvent)=>{
        if(e.target instanceof Element&&!e.target.closest('a'))chart.onInline(request(f));
      },
      onKeyDown:(e:React.KeyboardEvent)=>{
        if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){
          e.preventDefault();e.stopPropagation();chart.onInline(request(f));
        }
      }
    };
  };
  const prose=(f:Field,kind:string)=>!text(f)&&!writable(f)?null:
    <div className={'field '+kind} {...action(f)}>
      {text(f)?<Preview images={images} source={text(f)} base={base} hideImages={false}/>:<span className="mm-detail-empty">添加{f.name}</span>}
    </div>;
  return <article className="mm-chart-details node expanded" ref={panel}
      aria-label="展开详情" data-detail-row={row.id} data-detail-count={rows.length}>
    {hold&&<HoldProgress key={hold.startedAt} {...hold}/>}
    <div className="node-content" data-node-id={row.id}>
      <button className="expand" type="button" title="收起详情" aria-label="收起详情" onClick={onClose}><ExpandIcon/></button>
      <div className="node-heading">
        {heading?prose(heading,'title'):<div className="field title">{view.name}</div>}
      </div>
      {rows.length>1&&<div className="mm-detail-sources">
        <button type="button" aria-label="上一条来源" onClick={()=>setPage((index+rows.length-1)%rows.length)}>‹</button>
        <span aria-live="polite">来源 {index+1} / {rows.length}</span>
        <button type="button" aria-label="下一条来源" onClick={()=>setPage((index+1)%rows.length)}>›</button>
      </div>}
      <div className="node-body" key={row.id}>
        {!!facts.length&&<div className="mm-detail-facts">
          {facts.map(f=><span key={f.id}>{f.name} <b {...action(f)}>{display(f)}</b>{f.unit}</span>)}
        </div>}
        {card&&prose(card,'card')}
        {notes&&prose(notes,'notes')}
      </div>
    </div>
  </article>;
}

export function ChartDetails(props:Props) {
  const {detail,chart}=props;
  if(!detail||detail.view!==chart.view.id)return null;
  const byId=new Map(chart.rows.map(r=>[r.id,r]));
  const rows=detail.ids.flatMap(id=>byId.has(id)?[byId.get(id)!]:[]);
  return rows.length?<Card key={JSON.stringify(detail.ids)} {...props} detail={detail} rows={rows}/>:null;
}
