import React, {useLayoutEffect, useRef} from 'react';
import type { Cell, ChartView, Dataset, DocumentModel, Field, InlineRequest, Relation } from './document.ts';
import { applyRows, type Mutation } from './document-engine.ts';
import { parseCell } from './document-defaults.ts';
import { objectShortcut } from './object-commands.ts';

export type Apply = (action:Mutation, remember?:boolean)=>boolean;
export interface EditRun {
  key:number;
  viewId:string;
  request:InlineRequest;
  value:string;
  label:string;
  field:Field;
  write:(next:Cell,doc:DocumentModel)=>void;
}

export function resolveEdit(request:InlineRequest, view:ChartView, data:Dataset, links:Relation[],key:number):EditRun {
  if(!view.editable || view.editPolicy==='readonly')throw Error('这张图仅供查看。');
  const {row,field,relation,property='label',changes}=request;
  const target=data.rows.find(r=>r.id===row);
  const def=data.fields.find(f=>f.id===field);
  const link=links.find(r=>r.id===relation);
  if(request.axisTitle){
    const axis=data.fields.find(f=>f.id===request.axisTitle);
    if(!axis)throw Error('找不到坐标轴。');
    return {key,request,viewId:view.id,label:'坐标轴标题',value:axis.name,field:{id:'name',type:'text',name:'坐标轴标题'},
      write:(next,d)=>{
        if(!String(next).trim())throw Error('请输入坐标轴标题。');
        d.datasets.find(ds=>ds.id===data.id)!.fields.find(f=>f.id===axis.id)!.name=String(next).trim();
      }};
  }
  if(relation&&!link)throw Error('找不到该连线。');
  if(row&&!target)throw Error('这个对象已移除。');
  if(!changes && !link && (!def||!target||def.readonly)) throw Error('这是计算结果，请直接修改图中的原值。');
  const fallback:Field={id:property,name:property==='label'?'文字':'权重',type:request.type??(property==='weight'?'number':'text')};
  if (property==='weight')fallback.min=0;
  const effective=changes?fallback:link?fallback:def!;
  const value=request.value??(link?(property==='label'?link.label:link.values?.weight??1):target?.values[effective.id]);
  return {key,request,viewId:view.id,label:request.label??effective.name,value:String(value??''),field:effective,
    write:(next,d)=>{
      if (changes) applyRows(d,data.id,changes(next));
      else if (link) {
        const edge=d.relations.find(r=>r.id===link.id)!;
        if(property==='label')edge.label=String(next??'');
        else {
          if(typeof next!=='number'||next<0) throw Error('权重需为非负数字。');
          edge.values={...edge.values,weight:next};
        }
      } else applyRows(d,data.id,[{id:row!,values:{[effective.id]:next}}]);
    }};
}

type Control=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;

/** Keep pie shares and bar grips exposed while editing. Use screen coordinates
 * so this also works after scrolling or zooming. */
function clearLabels(target:Element,x:number,y:number,width:number,height:number,
  left:number,top:number,right:number,bottom:number) {
  const plot=target.closest('[data-chart="pie"],[data-mark="bar"],[data-mark="stacked"],[data-mark="balance"]');
  if(!plot)return {x,y};
  const labels=Array.from(plot.querySelectorAll('[data-inline-avoid],.st-bar-grip'),el=>el.getBoundingClientRect());
  const gap=plot.hasAttribute('data-mark')?2:4;
  const overlaps=(a:number,b:number,r:DOMRect)=>a<r.right+gap&&a+width>r.left-gap&&b<r.bottom+gap&&b+height>r.top-gap;
  if(!labels.some(r=>overlaps(x,y,r)))return {x,y};
  let best={x,y},distance=Infinity;
  function consider(a:number,b:number){
    if(a<left||a+width>right||b<top||b+height>bottom)return;
    const d=Math.hypot(a-x,b-y);
    if(d>=distance||labels.some(r=>overlaps(a,b,r)))return;
    best={x:a,y:b};
    distance=d;
  }
  for(const r of labels){
    consider(x,r.bottom+gap);
    consider(x,r.top-height-gap);
    consider(r.right+gap,y);
    consider(r.left-width-gap,y);
  }
  return best;
}

interface Props {
  onPreview?:(action:Mutation|null|false)=>void;
  run:EditRun;
  apply:Apply;
  close:(next?:InlineRequest)=>void;
  onError:(message:string)=>void;
  onSave:()=>void;
  onUndo:()=>void;
  onDelete?:()=>void;
  onCopy?:()=>void;
  commit?:React.RefObject<(()=>boolean)|null>;
}

/** A single native caret over the label, tracking the actual graphic during zoom/scroll.
 * The input is never a second representation of the record. Only its one property is in draft. */
export function InlineEditor({run,apply,close,onError,onSave,onUndo,onDelete,onCopy,commit,onPreview}:Props) {
  const el=useRef<Control|null>(null);
  const done=useRef(false), composing=useRef(false);
  const {request,field,value,label}=run;
  useLayoutEffect(()=>()=>onPreview?.(null),[run.key]);
  const choices=field.type==='boolean'?['true','false']:field.options;
  const type=field.type==='duration'?'number':field.type;
  const multiline=type==='text'&&(['card','notes'].includes(field.id)||value.includes('\n'));
  function finish(mode:'apply'|'cancel', tab?:boolean) {
    const input=el.current;
    if (!input || done.current) return true;
    done.current=true;
    if(mode==='apply'&&(input.value!==value||input.validity.badInput)) {
      try {
        if(input.validity.badInput||((type==='number'||type==='date')&&!input.value.trim()))throw Error('请填写有效的'+label+'。');
        const result=parseCell(field,input.value);
        if(!apply(d=>run.write(result,d))) {done.current=false;return false;}
      }catch(e){onError((e as Error).message);done.current=false;return false;}
    }
    close(mode==='apply' && tab!==undefined ? request.tab?.(tab):undefined);
    return true;
  }
  React.useImperativeHandle(commit,()=>()=>finish('apply'));
  useLayoutEffect(()=>{
    const input=el.current!,box=input.parentElement!;
    const anchor=()=>typeof request.anchor==='function'?request.anchor():request.anchor;
    let started=false;
    const position=()=>{
      const target=anchor();
      if(!target?.isConnected)return false;
      if(!started&&target.closest('.mm-chart-details'))target.scrollIntoView({block:'nearest',inline:'nearest'});
      const r=target.getBoundingClientRect();
      const stage=target.closest('.mm-chart-details,.mm-chart,.mm-caption,.mm-tabs,.mm-head')?.getBoundingClientRect();
      const left=Math.max(4,stage?.left??4), right=Math.min(innerWidth-4,stage?.right??innerWidth-4);
      const top=Math.max(3,stage?.top??3),bottom=Math.min(innerHeight-3,stage?.bottom??innerHeight-3);
      if(started && (r.right<left||r.left>right||r.bottom<top||r.top>bottom))return false;
      const cx=r.left+r.width/2,cy=r.top+r.height/2;
      const font=getComputedStyle(target);
      const fontSize=Math.max(12,Math.min(22,parseFloat(font.fontSize)||14));
      const text=Array.from(input.value).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.62),0);
      const isText=target.matches('text,tspan,h1,span,strong,small,button,[data-point-part]');
      const limit=multiline?Math.max(180,r.width):target.closest('.pt-member')?Math.max(36,r.width+2):
        target.matches('[data-point-part="name"],[data-point-part="size"]')?Math.max(56,r.width+12):264;
      const width=Math.min(right-left,limit,Math.max(type==='date'?157:type==='number'?46:58,
        multiline?limit:Math.min(264,Math.max(isText?Math.min(r.width+12,190):0,Math.ceil(fontSize*text)+(choices?.length?34:16)))));
      const height=multiline?Math.min(bottom-top,Math.max(72,Math.min(220,r.height))):Math.max(25,Math.ceil(fontSize+11));
      const {x,y}=clearLabels(target,Math.max(left,Math.min(right-width,cx-width/2)),
        Math.max(top,Math.min(bottom-height,cy-height/2)),width,height,left,top,right,bottom);
      box.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px;font-size:'+fontSize+'px';
      if(!started){
        started=true;
        input.focus({preventScroll:true});
        if(input instanceof HTMLTextAreaElement||input instanceof HTMLInputElement && type!=='date')input.select();
      }
      return true;
    };
    let frame=0;
    if(!position()) frame=requestAnimationFrame(()=>{if(!position())close()});
    const follow=()=>{if(!done.current&&!position())finish('apply')};
    const outside=(event:PointerEvent)=>{
      if(done.current||box.contains(event.target as Node))return;
      if(event.button===2||event.target instanceof Element&&event.target.closest('.mm-context-root'))return;
      const step=event.target instanceof Element && event.target.closest<HTMLElement>('[data-inline-step]');
      if(step && request.tab){
        event.preventDefault();event.stopPropagation();finish('apply',step.dataset.inlineStep==='previous');return;
      }
      if(!finish('apply')){
        event.preventDefault();event.stopPropagation();input.focus({preventScroll:true});
      }
    };
    input.addEventListener('input',follow);
    const bounds=anchor()?.closest('.mm-chart');
    const resize=new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(follow)});
    if(bounds)resize.observe(bounds);
    const panel=anchor()?.closest('.mm-chart-details');
    const followPanel=panel&&new MutationObserver(follow);
    if(panel)resize.observe(panel);
    if(panel)followPanel?.observe(panel,{attributes:true,attributeFilter:['style']});
    window.addEventListener('resize',follow);
    document.addEventListener('scroll',follow,true);
    document.addEventListener('pointerdown',outside,true);
    return ()=>{
      cancelAnimationFrame(frame);
      resize.disconnect();
      followPanel?.disconnect();
      input.removeEventListener('input',follow);
      window.removeEventListener('resize',follow);
      document.removeEventListener('scroll',follow,true);
      document.removeEventListener('pointerdown',outside,true);
    };
  },[run.key]);
  function keyDown(e:React.KeyboardEvent<Control>) {
    e.stopPropagation();
    if (e.nativeEvent.isComposing||composing.current) return;
    // Match the free canvas: Delete owns the object, Backspace edits its text.
    // An invalid draft must not be committed before an explicit deletion.
    const command=objectShortcut(e);
    if(command==='copy'){
      e.preventDefault();
      if(onCopy&&!e.repeat&&finish('apply'))onCopy();
      return;
    }
    if(command==='delete'&&onDelete){
      e.preventDefault();
      if(!e.repeat)onDelete();
      return;
    }
    const mod=e.metaKey||e.ctrlKey;
    if(mod&&e.key.toLowerCase()==='s'){
      e.preventDefault();if(finish('apply'))onSave();return;
    }
    if(mod&&e.key.toLowerCase()==='z'&&e.currentTarget.value===value&&!e.shiftKey){
      e.preventDefault();finish('cancel');onUndo();return;
    }
    if (e.key==='Escape') {e.preventDefault();finish('cancel');onError('');}
    if(multiline&&e.shiftKey&&e.key==='Enter')return;
    if (e.key==='Enter'||e.key==='Tab') {
      e.preventDefault();finish('apply',e.key==='Tab'?e.shiftKey:undefined);
    }
  }
  const common={
    onInput:(e:React.FormEvent<Control>)=>{
      if(!onPreview)return;
      const input=e.currentTarget;
      if(input.value===value&&!input.validity.badInput){onPreview(null);return}
      try{
        if(input.validity.badInput){onPreview(false);return}
        const result=parseCell(field,input.value);
        onPreview(d=>run.write(result,d));
      }catch{onPreview(false)}
    },
    'aria-label':label,title:label,defaultValue:value,'data-row':request.row,'data-field':request.field??request.property,
    'data-relation':request.relation,onKeyDown:keyDown,
    onCompositionStart:()=>{composing.current=true},onCompositionEnd:()=>{composing.current=false},
    onBlur:(e:React.FocusEvent<Control>)=>{
      if(e.relatedTarget instanceof Element&&e.relatedTarget.closest('.mm-context-root'))return;
      if (!done.current && !finish('apply'))el.current?.focus({preventScroll:true});
    },
  };
  return <span className="mm-inline">
    {choices?.length?<select ref={node=>{el.current=node}} {...common} onChange={()=>finish('apply')}>
      {choices.map(v=><option value={v} key={v}>{v}</option>)}
    </select>:multiline?<textarea ref={node=>{el.current=node}} {...common} title={label+' · Shift+Enter 换行'}/>
    :<input ref={node=>{el.current=node}} {...common} autoComplete="off" spellCheck={false}
      type={type==='date'?'date':type==='number'?'number':'text'} step="any"/>}
  </span>;
}
