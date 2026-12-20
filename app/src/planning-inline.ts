import type { ChartProps, InlineRequest } from './document.ts';
import { editable } from './planning.ts';

/** Make every displayed part an edit target. Tab stays on the same visual object,
 * with a fresh anchor after recalculation of layout or a changed row order. */
export function inlineRow(props:ChartProps,id:string,field:string|undefined,anchor:Element,label:string) {
  if (!field || !editable(props.view,props.dataset,field)) return props.onSelect([id],label);
  const host=anchor.closest('.mm-planning');
  const request=(key:string, target:InlineRequest['anchor']):InlineRequest=>({
    row:id,field:key,anchor:target,
    tab(backwards) {
      const object=host?.querySelector('[data-plan-row="'+CSS.escape(id)+'"]');
      if (!object) return;
      const group=[...object.querySelectorAll<HTMLElement>('[data-plan-field]')]
        .filter(el=>editable(props.view,props.dataset,el.dataset.planField) && el.getClientRects().length);
      const index=group.findIndex(el=>el.dataset.planField===key);
      if (index<0 || group.length<2) return;
      const next=group[(index+(backwards?-1:1)+group.length)%group.length].dataset.planField!;
      return request(next,()=>host?.querySelector('[data-plan-row="'+CSS.escape(id)+'"] [data-plan-field="'+CSS.escape(next)+'"]')??null);
    }
  });
  props.onInline(request(field,anchor));
}

/** Clicking empty space within the card, or Enter on a focused card, edits its label. */
export function activateCard(props:ChartProps, id:string, button:Element, target:EventTarget, label:string) {
  const part=(target instanceof Element?target.closest('[data-plan-field]'):null)??button.querySelector('[data-plan-field]');
  const key=part?.getAttribute('data-plan-field');
  inlineRow(props,id,key??undefined,part??button,label);
}
