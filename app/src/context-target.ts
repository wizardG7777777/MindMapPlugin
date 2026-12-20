import type { ObjectTarget } from './object-commands.ts';

export type ContextTarget = ObjectTarget | { kind: 'canvas' };
/** A mark may represent several rows. Only an explicit edge or a single
 * unambiguous owner may receive an object command. Never guess an endpoint. */
export function chartObject(ids:readonly string[],relation?:string):ObjectTarget|null {
  if (relation) return {kind:'edge',id:relation};
  return ids.length===1?{kind:'node',id:ids[0]}:null;
}

export function chartTarget(element:Element):ObjectTarget|null {
  const owner=element.closest('[data-link-id],[data-link-label],[data-plan-link],[data-chart-node],[data-point],[data-source]');
  if (!owner) return null;
  if(owner.getAttribute('data-series')!==null)return null;
  const relation=owner.getAttribute('data-link-id')??owner.getAttribute('data-link-label')??owner.getAttribute('data-plan-link');
  if (relation) return chartObject([],relation);
  if (['link','boundary','bin-width'].includes(owner.getAttribute('data-mark')??'')||owner.getAttribute('data-group')==='true')return null;
  const point=owner.getAttribute('data-point')??owner.getAttribute('data-chart-node');
  if (point) return chartObject([point]);
  const ids:unknown=JSON.parse(owner.getAttribute('data-source')??'[]');
  return Array.isArray(ids)&&ids.every(id=>typeof id==='string')?chartObject(ids):null;
}

export function contextTarget(element: Element | null): ContextTarget | null {
  if (!element?.closest('.canvas')) return null;
  // An editor belongs to its graph object even after a short click replaces the preview.
  // Resolve that owner before excluding unrelated inputs such as search controls.
  const object = element.closest('[data-node-id], [data-edge-id]');
  if (object) {
    const nodeId = object.getAttribute('data-node-id');
    return nodeId ? { kind: 'node', id: nodeId } : { kind: 'edge', id: object.getAttribute('data-edge-id')! };
  }
  if (element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return null;
  return { kind: 'canvas' };
}
