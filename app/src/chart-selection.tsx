import { useLayoutEffect, useRef, type RefObject } from 'react';
import { chartTarget } from './context-target.ts';
import { bindMarquee, isSelectionToggle, toggleSelection } from './node-marquee.ts';
import type { Bounds } from './node-position.ts';
import type { ChartView } from './document.ts';
import './chart-selection.css';

interface Options {
  root:RefObject<HTMLDivElement|null>;
  views:ChartView[];
  disabled:boolean;
  selection:{view:string;ids:string[];relation?:string;batch?:boolean;group?:boolean}|null;
  onChange:(view:ChartView,ids:string[])=>void;
}

const ui='.mm-chart-details,.mm-context-root,.edge-endpoint,.chart-connector,.pt-connector,.pt-folder-icon,.pt-folder-action,[data-line-note],[data-line-edge],'+
  '[data-mark="connector"],[data-mark="area"],[data-mark="boundary"],[data-mark="bin-width"]';
const mark='[data-source],[data-point],[data-link-id],[data-link-label],[data-plan-link],[data-point-group]';

// The chart may depict more objects than there are independent records. In
// particular, a country in a derived network is not a trade to copy/delete.
function selectable(view:ChartView,element:Element) {
  if(view.aggregate==='count'||['balance','sankey','histogram'].includes(view.kind)||view.encoding.source&&view.encoding.target||
    element.closest(ui+',[data-mark="network"],[data-mark="box"],[data-mark="series"],[data-series]'))return;
  const target=chartTarget(element);
  if(target?.kind==='node')return target.id;
}
function intersect(a:Bounds,b:Bounds) {
  const x=Math.max(a.x,b.x), y=Math.max(a.y,b.y);
  const width=Math.min(a.x+a.width,b.x+b.width)-x,height=Math.min(a.y+a.height,b.y+b.height)-y;
  if(width>0&&height>0)return {x,y,width,height};
}
function viewport(el:HTMLElement) {
  const b=el.getBoundingClientRect();
  const sx=b.width/(el.offsetWidth||1),sy=b.height/(el.offsetHeight||1);
  return {x:b.left+el.clientLeft*sx,y:b.top+el.clientTop*sy,width:el.clientWidth*sx,height:el.clientHeight*sy};
}
function visibleRegion(canvas:HTMLElement) {
  const view=canvas.closest<HTMLElement>('.mm-views');
  return view?intersect(viewport(canvas),viewport(view)):viewport(canvas);
}

// Firefox has no SVGSVGElement.getIntersectionList. Clip in screen coordinates,
// then ask the individual shape about its fill/stroke in its own coordinate system.
function* paintedHits(svg:SVGSVGElement,plot:Bounds) {
  if (typeof svg.getIntersectionList==='function') {
    const matrix=svg.getScreenCTM();
    if(!matrix)return;
    const local=matrix.inverse(), rect=svg.createSVGRect();
    const a=new DOMPoint(plot.x,plot.y).matrixTransform(local);
    const b=new DOMPoint(plot.x+plot.width,plot.y+plot.height).matrixTransform(local);
    rect.x=a.x;rect.y=a.y;rect.width=b.x-a.x;rect.height=b.y-a.y;
    yield* svg.getIntersectionList(rect,null);
    return;
  }
  for (const el of svg.querySelectorAll<SVGGraphicsElement>('rect,circle,ellipse,path,polygon,polyline,line,text,image')) {
    if (!el.closest(mark) || el.closest('defs,clipPath,mask')) continue;
    const bounds=el.getBoundingClientRect(), overlap=intersect(plot,bounds);
    if (!overlap) continue;
    const style=getComputedStyle(el);
    if (style.pointerEvents==='none'||style.visibility!=='visible') continue;
    const fill=style.fill!=='none', stroke=style.stroke!=='none';
    if (!fill&&!stroke) continue;
    if (!(el instanceof SVGGeometryElement) ||
        (overlap.width>=bounds.width && overlap.height>=bounds.height)) {
      yield el;
      continue;
    }
    const inverse=el.getScreenCTM()?.inverse();
    if (!inverse) continue;
    const inside=(x:number,y:number)=>{
      const p=new DOMPoint(x,y).matrixTransform(inverse);
      return (fill&&el.isPointInFill(p)) || (stroke&&el.isPointInStroke(p));
    };
    const {x,y,width,height}=overlap;
    const right=x+width,bottom=y+height;
    // A selection inside a wedge hits its center. A partially covered wedge
    // can enter through any edge, even with all four corners outside it.
    let hit=inside(x+width/2,y+height/2);
    for(let i=0;!hit&&i<=Math.ceil(width);i++){
      const u=Math.min(x+i,right);
      hit=inside(u,y)||inside(u,bottom);
    }
    for(let i=1;!hit&&i<height;i++)hit=inside(x,y+i)||inside(right,y+i);
    if(hit)yield el;
  }
}

/** Test the painted SVG shape, not its bounding rectangle. A pie slice's
 * rectangle often overlaps another slice. Work in local coordinates so chart
 * zoom, scroll and the active compare pane do not change which IDs are hit. */
function chartRows(canvas:HTMLElement,view:ChartView,box:Bounds) {
  const ids=new Set<string>();
  const visible=visibleRegion(canvas);
  if(!visible)return ids;
  const region=intersect(visible,{...box,width:Math.max(1,box.width),height:Math.max(1,box.height)});
  if(!region)return ids;
  const scroll=canvas.querySelector<HTMLElement>('.st-chart,.plan-scroll');
  const plot=scroll?intersect(region,viewport(scroll)):region;
  const rail=canvas.querySelector('.plan-rail')?.getBoundingClientRect();
  for(const item of canvas.querySelectorAll('[data-source]')){
    if(!(item instanceof HTMLElement)) continue;
    const area=scroll?.contains(item)?plot:region;
    const hit=area&&intersect(area,item.getBoundingClientRect());
    if(!hit || rail&&item.hasAttribute('data-task')&&hit.x+hit.width<=rail.right)continue;
    const id=selectable(view,item);
    if(id)ids.add(id);
  }
  if(!plot)return ids;
  for(const svg of canvas.querySelectorAll<SVGSVGElement>('.st-plot,.plan-scroll > svg')){
    const coincident=new Map<string,string>();
    for(const geometry of paintedHits(svg,plot)){
      if(geometry.getAttribute('fill')==='transparent'||geometry.closest('[data-point-part="x"],[data-point-part="y"]'))continue;
      const id=selectable(view,geometry);
      if(!id)continue;
      if(geometry.matches('.st-dot')&&geometry.closest('[data-coincident]')){
        // Equal circles fully conceal the earlier observation. The last one
        // painted is the frontmost observation. Expanded names are individually selectable.
        const c=geometry as SVGCircleElement;
        coincident.set([c.cx.baseVal.value,c.cy.baseVal.value,c.r.baseVal.value].join(','),id);
      }else ids.add(id);
    }
    for(const id of coincident.values())ids.add(id);
  }
  return ids;
}

function blurControl() {
  const active=document.activeElement;
  if(active instanceof HTMLElement||active instanceof SVGElement)active.blur();
}
function blank(e:PointerEvent) {
  const el=e.target;
  if(!(el instanceof Element)||el.closest(ui+','+mark+',.pt-folder,button,input,select,a,textarea,[role="button"],[contenteditable]'))return false;
  // Let the browser take scrollbar drags, even when the track is inside a chart.
  if(el instanceof HTMLElement&&el.offsetWidth&&el.offsetHeight){
    const box=viewport(el);
    if(e.clientX>=box.x+box.width||e.clientY>=box.y+box.height)return false;
  }
  return true;
}

function bindChart(canvas:HTMLElement,viewId:string,options:()=>Options) {
  const chart=()=>options().views.find(v=>v.id===viewId);
  const overlay=document.createElement('div');
  overlay.className='node-marquee';
  overlay.setAttribute('aria-hidden','true');
  const marquee=bindMarquee(canvas,{
    enabled:()=>!!chart()&&!options().disabled&&!canvas.hasAttribute('data-reconnecting'),
    accepts:blank,
    begin:blurControl,
    preview(box){
      const visible=box&&visibleRegion(canvas);
      const region=visible&&intersect(visible,box!);
      if(!region){overlay.remove();return}
      const {x,y,width,height}=region;
      overlay.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px';
      if(!overlay.isConnected)document.body.append(overlay);
    },
    hitTest:box=>chartRows(canvas,chart()!,box),
    commit(ids){
      const {selection,onChange}=options();
      if(selection?.view===viewId&&selection.batch&&ids.size===selection.ids.length&&selection.ids.every(id=>ids.has(id)))return;
      onChange(chart()!,[...ids]);
    },
  });
  let toggling=false;
  const down=(e:PointerEvent)=>{
    toggling=false;
    if(e.button!==0||e.defaultPrevented||!isSelectionToggle(e)||canvas.matches('[data-panning],[data-pan-ready]'))return;
    if(!(e.target instanceof Element)||!e.target.closest(mark)||e.target.closest(ui))return;
    // Stop SVG drag/edit before it captures the pointer. Commit on click only.
    e.preventDefault();e.stopPropagation();toggling=true;
  };
  const click=(e:MouseEvent)=>{
    if(!toggling||!e.detail||e.button!==0)return;
    toggling=false;
    e.preventDefault();e.stopPropagation();
    const v=chart();
    if(!v||!(e.target instanceof Element))return;
    const id=selectable(v,e.target);
    if(!id)return;
    blurControl();
    const {selection,onChange}=options();
    const previous=selection?.view===v.id&&!selection.relation&&!selection.group&&(selection.batch||selection.ids.length===1)?selection.ids:[];
    onChange(v,[...toggleSelection(previous,id)]);
  };
  canvas.addEventListener('pointerdown',down,true);
  canvas.addEventListener('click',click,true);
  return ()=>{
    canvas.removeEventListener('pointerdown',down,true);
    canvas.removeEventListener('click',click,true);
    marquee.destroy();
    overlay.remove();
  };
}

export function useChartSelection(options:Options) {
  const {root,views,disabled,selection}=options;
  const latest=useRef(options);
  useLayoutEffect(()=>{latest.current=options});
  const key=JSON.stringify(views.map(v=>v.id));
  useLayoutEffect(()=>{
    if(disabled||!root.current)return;
    const unbind=Array.from(root.current.querySelectorAll<HTMLElement>('.mm-stage[data-figure] .mm-chart'),
      el=>bindChart(el,el.closest<HTMLElement>('[data-figure]')!.dataset.figure!,()=>latest.current));
    return ()=>unbind.forEach(fn=>fn());
  },[root,key,disabled]);
  useLayoutEffect(()=>{
    const el=root.current;
    el?.toggleAttribute('data-batch',!!selection?.batch);
    return ()=>el?.removeAttribute('data-batch');
  },[root,selection?.batch]);
}
