import React from 'react';
import type { ChartView, DataRow, Field, InlineRequest } from './document.ts';
import { adjustBalance, distribute, sourceIDs, type Balance, type Group } from './statistics-data.ts';
import { titleAt, type PlotInput } from './statistics-plot.tsx';

export function sourceEdit(ctx:PlotInput, rows:DataRow[], id:string|undefined, description:string, inspect=false) {
  if (!id || !ctx.editable(id) || !rows.length) return;
  return (anchor:Element)=>{
    if (inspect || rows.length>1) ctx.inspect(anchor,rows,id,description);
    else ctx.onInline({anchor,row:rows[0].id,field:id});
  };
}

export function categoryLabel(ctx:PlotInput, rows:DataRow[], id:string|undefined, text:string,
  x:number,y:number,width:number,anchor:'middle'|'start'|'end'='middle') {
  const label=titleAt(x,y,text,width,anchor);
  if (!id || !ctx.editable(id)) return label;
  const edit=sourceEdit(ctx,rows,id,text);
  return ctx.mark('category-'+JSON.stringify([id,text]),rows,text,<g data-axis={id}>{label}</g>,undefined,undefined,'category',
    el=>edit?.(el.querySelector('text')!));
}

/** Both the mark and its expanded card must honor the same total. */
export function allocation(stack:Group[],group:Group,field:Field,policy:ChartView['editPolicy']):InlineRequest['changes'] {
  if (stack.length<2 || stack.some(g=>g.rows.length!==1 || g.value<0)) return;
  return value=>{
    if (typeof value!=='number') throw Error('请输入分配数值。');
    const changes=distribute(stack,stack.indexOf(group),field,value,policy);
    if (changes[0]?.values[field.id]!==value) throw Error('该数值超出可分配范围或不符合步长。');
    return changes;
  };
}

/** Only a defined inverse or a single source may write through a displayed number. */
export function valueEdit(ctx:PlotInput, id:string|undefined, group:Group, description:string, stack?:Group[]) {
  const { view }=ctx, field=ctx.field(id), policy=view.editPolicy;
  if (!field || !ctx.editable(id)) return;
  if (view.kind==='balance') {
    const pair=group as Balance;
    if ((policy!=='positive'&&policy!=='negative') || pair[policy].length!==1) return;
    return (el:SVGGElement)=>ctx.onInline({
      anchor:el.querySelector('[data-st-value]')??el,ids:sourceIDs(pair.rows),
      type:'number',value:pair.value,label:'差额 · 调整'+(policy==='positive'?view.positive:view.negative),
      changes:value=>{
        if (typeof value!=='number') throw Error('差额需要有效的数值。');
        const changes=adjustBalance(pair,field,value,policy);
        const origin=Number(pair[policy][0].values[field.id]);
        const adjusted=Number(changes[0].values[field.id]);
        const net=pair.value+(adjusted-origin)*(policy==='positive'?1:-1);
        if (Math.abs(net-value)>1e-9*Math.max(1,Math.abs(value))) throw Error('该差额超出可调整范围或不符合步长。');
        return changes;
      },
    });
  }
  if (stack && view.aggregate!=='count' && (policy==='adjacent'||policy==='proportional')) {
    const changes=allocation(stack,group,field,policy);
    if (!changes) return;
    return (el:SVGGElement)=>ctx.onInline({
      anchor:el.querySelector('[data-st-value]')??el,ids:sourceIDs(group.rows),
      type:'number',value:group.value,label:description+' · 总量固定',
      changes,
    });
  }
  const edit=sourceEdit(ctx,group.rows,id,description,view.aggregate==='count');
  if (edit) return (el:SVGGElement)=>edit(el.querySelector('[data-st-value]')??el);
}
