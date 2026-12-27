import React, { useLayoutEffect, useRef, useState } from 'react';
import type { ChartProps, InlineRequest } from './document.ts';
import { sourceIDs, title } from './statistics-data.ts';
import { guardDrag } from './node-marquee.ts';
import { dimensions, noData, swatch, type Drag, type Plot, type PlotInput, type Position, type Preview } from './statistics-plot.tsx';
import { cartesian, heatmap } from './statistics-xy.tsx';
import { points } from './statistics-points.tsx';
import { BubbleLayout } from './chart-line.ts';
import { pie, radar } from './statistics-radial.tsx';
import { LinkLegend } from './link-presentation.tsx';
import './statistics.css';
import { heatStops, legendPaint } from './miami-paint.tsx';
import './line-plot.css';

function plot(ctx: PlotInput): Plot {
  if (!ctx.rows.length) throw new Error(noData);
  switch (ctx.view.kind) {
    case 'scatter': case 'bubble': return points(ctx);
    case 'pie': return pie(ctx);
    case 'radar': return radar(ctx);
    case 'heatmap': return heatmap(ctx);
    default: return cartesian(ctx);
  }
}
interface Gesture {
  pointer:number; start:Position; drag:Drag;
  dimensions:ReturnType<typeof dimensions>;
  point?:Position;
  bar?:{key:string;edge:string;select:()=>void};
}
function coordinates(svg:SVGSVGElement, event:React.PointerEvent):Position {
  const matrix=svg.getScreenCTM();
  if (!matrix) throw new Error('图表尺寸暂不可用。');
  return new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
}

/** Source edits are provisional until release. Each drag generates at most one parent transaction. */
export function StatisticsChart(props: ChartProps) {
  const { view, rows, dataset, onEdit, onError, onSelect }=props;
  const bubbleLayout=React.useMemo(()=>new BubbleLayout(),[view.id]);
  const frame=useRef<HTMLDivElement>(null), gesture=useRef<Gesture | null>(null);
  const [size,setSize]=useState({width:640,height:400});
  const [zoom,setZoom]=useState(1);
  const [openPoints,setOpenPoints]=useState<PlotInput['openPoints']>();
  const [folderLink,previewLink]=useState<string>();
  const [folderViewport,setFolderViewport]=useState<PlotInput['folderViewport']>();
  const [preview,setPreview]=useState<Preview>();
  const [connection,connectionCaption]=useState('');
  const [focused,setFocused]=useState<string>();
  const [detail,setDetail]=useState<{label:string; sample?:string; kind?:string|null; next?:(back:boolean)=>void}>();
  const latest=useRef(props);
  useLayoutEffect(()=>{latest.current=props});
  const prefix='mm-stat-'+React.useId().replace(/[^a-zA-Z0-9-]/g,'');
  const cancel=()=>{gesture.current=null;setPreview(undefined)};
  useLayoutEffect(()=>guardDrag(()=>!!gesture.current,cancel),[]);
  // A group is local to one pane. Expanding it never edits or selects the underlying rows.
  useLayoutEffect(()=>{
    if(view.kind!=='scatter'&&view.kind!=='bubble')return;
    const canvas=frame.current!.closest('.mm-chart')!;
    const scale=(e:Event)=>setZoom((e as CustomEvent<number>).detail);
    canvas.addEventListener('chartzoom',scale);
    return ()=>canvas.removeEventListener('chartzoom',scale);
  },[view.id,view.kind]);
  // Chart navigation transforms the plot independently of the clipping pane.
  useLayoutEffect(()=>{
    if(!openPoints){setFolderViewport(undefined);return}
    const frameEl=frame.current!,canvas=frameEl.closest('.mm-chart')!;
    const measure=()=>{
      const plot=frameEl.querySelector<SVGSVGElement>('svg.st-plot');
      const inverse=plot?.getScreenCTM()?.inverse();
      if(!inverse||!canvas.hasAttribute('data-transformed')){setFolderViewport(undefined);return}
      const b=canvas.getBoundingClientRect();
      const low=new DOMPoint(b.left+6,b.top+6).matrixTransform(inverse);
      const high=new DOMPoint(b.right-6,b.bottom-6).matrixTransform(inverse);
      const rect={left:Math.max(4,low.x),top:Math.max(4,low.y),
        right:Math.min(size.width-4,high.x),bottom:Math.min(size.height-4,high.y)};
      setFolderViewport(rect.right>rect.left&&rect.bottom>rect.top?rect:undefined);
    };
    measure();
    canvas.addEventListener('chartzoom',measure);
    return ()=>canvas.removeEventListener('chartzoom',measure);
  },[openPoints,size,zoom]);
  useLayoutEffect(()=>{
    if(!openPoints)return;
    const outside=(e:PointerEvent)=>{
      if(e.button!==0||!(e.target instanceof Element)||e.target.closest('.mm-inline,.mm-context-root,.mm-chart-details'))return;
      if(frame.current?.contains(e.target)&&e.target.closest('.pt-folder,.pt-folder-icon,[data-folder-links],[data-point-group],[data-point],[data-grouped],.chart-relation-controls'))return;
      setOpenPoints(undefined);
    };
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing)setOpenPoints(undefined)};
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('keydown',close);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      window.removeEventListener('keydown',close);
    };
  },[openPoints]);
  useLayoutEffect(()=>{
    const el=frame.current!;
    const observer=new ResizeObserver(([{contentRect:{width,height}}])=>{
      const figure=el.querySelector('figure');
      const chrome=(figure?.querySelector('figcaption')?.offsetHeight??26)+(figure?.querySelector('footer')?.offsetHeight??26);
      setSize({width:Math.max(280,Math.floor(width)),height:Math.max(210,Math.floor(height)-chrome-1)});
    });
    observer.observe(el); return ()=>observer.disconnect();
  },[view.id]);
  useLayoutEffect(()=>{cancel();setDetail(current=>current?.sample?current:undefined);setFocused(undefined)},[view,dataset]);
  useLayoutEffect(()=>{setOpenPoints(undefined)},[props.selectedRelation,view.id]);
  useLayoutEffect(()=>{previewLink(undefined)},[openPoints,props.selected[0],view.id]);
  useLayoutEffect(()=>{
    if (props.batch || props.focused===false || !props.selected.length) {setDetail(undefined);setFocused(undefined)}
  },[props.batch,props.focused,props.selected.length]);
  const dims=gesture.current?.dimensions ?? dimensions(view.xScale==='log');
  const fields=new Map(dataset.fields.map(f=>[f.id,f]));
  const field=(id?:string)=>id?fields.get(id):undefined;
  const writable=!!view.editable && view.editPolicy!=='readonly';
  const selected=new Set(props.selected);
  const inspect:PlotInput['inspect']=(anchor,source,fieldId,summary)=>{
    const fieldInfo=field(fieldId);
    if (!fieldInfo || fieldInfo.readonly || !writable || !source.length) {
      onSelect(sourceIDs(source),summary); return;
    }
    // Inspect observations in place. Bin frequencies, medians and group totals remain derived.
    const mark=anchor.closest('[data-mark]');
    const kind=mark?.getAttribute('data-mark');
    const make=(index:number):InlineRequest=>{
      const row=source[index];
      const name=title(row,view.encoding.label??(field('label')?'label':'title'));
      const label=name+' · '+fieldInfo.name+' · '+(index+1)+' / '+source.length;
      const step=(back:boolean)=>make((index+(back?-1:1)+source.length)%source.length);
      // An edit may move the sample to a different bin. Resolve by stable ID on every Tab.
      const locate=()=>{
        if(!kind) return anchor;
        if(mark?.isConnected&&JSON.parse(mark.getAttribute('data-source')!).includes(row.id))return anchor;
        const glyphs=frame.current?.querySelectorAll<SVGGElement>('[data-mark="'+kind+'"]')??[];
        const hit=Array.from(glyphs).find(g=>JSON.parse(g.dataset.source!).includes(row.id)&&
          (kind!=='category'||g.querySelector('[data-axis]')?.getAttribute('data-axis')===fieldId));
        return hit?.querySelector('[data-st-value]')??hit??null;
      };
      setDetail({label,sample:row.id,kind,next:source.length>1?back=>latest.current.onInline(step(back)):undefined});
      // Browsing the first sample of a group does not select it for deletion.
      return {row:row.id,ids:sourceIDs(source),field:fieldId,label,anchor:locate,tab:source.length>1?step:undefined};
    };
    props.onInline(make(0));
  };
  let summary='';
  const mark:PlotInput['mark'] = (key,source,description,children,drag,cursor='ns-resize',role=view.kind,customActivate,sides)=>{
    const ids=sourceIDs(source), active=role==='link'
      ?key==='link-'+props.selectedRelation:(!focused||focused===key)&&ids.some(id=>selected.has(id))&&
      (!props.batch||ids.length===1)&&
      (!['category','bin-width','boundary','area','connector'].includes(role)||focused===key);
    if(detail?.sample&&detail.kind===role&&ids.includes(detail.sample))summary=description;
    const activate=(el:SVGGElement)=>{
      setFocused(key);setDetail({label:description});
      if (customActivate) customActivate(el);
      else onSelect(ids,description);
    };
    const manipulating=gesture.current?.bar;
    return <g key={key} tabIndex={0} role="button" aria-label={description} aria-pressed={active}
      className="st-mark" data-mark={role} data-source={JSON.stringify(ids)} data-key={key}
      style={{cursor:drag?cursor:customActivate?'text':'pointer',touchAction:drag||sides?'none':'auto'}}
      data-editable={drag||sides?'true':undefined}
      data-resizing={manipulating?.key===key?manipulating.edge:undefined}
      onClick={e=>{ if (!drag || e.detail===0) activate(e.currentTarget) }}
      onKeyDown={e=>{
        if (e.key==='Enter'||e.key===' ') { e.preventDefault(); e.stopPropagation(); activate(e.currentTarget) }
      }}
      onPointerDown={drag||sides?e=>{
        if (!e.isPrimary || e.button!==0 || gesture.current) return;
        // Choose the axis once. Leaving the hit strip during a diagonal drag
        // must never turn a width adjustment into a data edit.
        const edge=sides&&(e.target as Element).closest('[data-bar-edge]')?.getAttribute('data-bar-edge');
        const side=edge==='left'||edge==='right'?edge:undefined;
        const operation=side?sides?.[side]:drag;
        if(!operation)return;
        const svg=e.currentTarget.ownerSVGElement!;
        e.preventDefault(); e.currentTarget.focus({preventScroll:true});
        svg.setPointerCapture(e.pointerId);
        const select=()=>{setFocused(key);setDetail({label:description});onSelect(ids,description)};
        gesture.current={pointer:e.pointerId,start:coordinates(svg,e),drag:operation,dimensions:dims,
          bar:sides?{key,edge:side??'value',select}:undefined};
        const el=e.currentTarget;
        gestureSelect.current=side?select:()=>activate(el);
      }:undefined}>
      <title>{description}</title>{children}
    </g>;
  };
  const gestureSelect=useRef<()=>void>(()=>{});
  function move(e:React.PointerEvent<SVGSVGElement>, end=false) {
    const g=gesture.current;
    if (!g || e.pointerId!==g.pointer) return;
    try {
      const point=coordinates(e.currentTarget,e);
      // Returning to the original handle after a drag must never count as a click.
      if (Math.hypot(point.x-g.start.x,point.y-g.start.y)<3) {
        if (end) {cancel();if (!g.point) gestureSelect.current()}
        else if (g.point) setPreview(undefined);
        return;
      }
      g.point=point;
      if(g.bar?.edge==='value'&&Math.abs(point.y-g.start.y)<1){
        if(end)cancel();else setPreview(undefined);
        return;
      }
      const draft=g.drag(point,g.start);
      if (end) {
        cancel();
        if (draft.changes.length || draft.patch) {
          onEdit(draft.changes,draft.patch);
          if(draft.patch?.barBounds)g.bar?.select();
        }
      } else setPreview(draft);
    } catch (err) { cancel(); onError((err as Error).message) }
  }

  let graph:Plot | undefined, error:string|undefined;
  const changes=new Map(preview?.changes.map(c=>[c.id,c.values]));
  const input:PlotInput={
    ...props, ...size, ...dims, field, mark, prefix, inspect, connectionCaption,bubbleLayout,zoom,openPoints,folderLink,previewLink,folderViewport,
    showPoints:(key,offset=0,keepSelection=false)=>{
      setOpenPoints(key?{key,offset}:undefined);
      if(keepSelection)return;
      setFocused(undefined);setDetail(undefined);
      if(props.selected.length)onSelect([],'');
    },
    rows:changes.size?rows.map(r=>changes.has(r.id)?{...r,values:{...r.values,...changes.get(r.id)}}:r):rows,
    view:preview?.patch?{...view,...preview.patch}:view,
    color:n=>swatch(view,n),
    editable:id=>writable && !!field(id) && !field(id)!.readonly,
  };
  try { graph=plot(input) }
  catch (err) {
    error=(err as Error).message;
    if (preview) {
      // Keep the capture target mounted if the provisional value temporarily leaves the valid domain.
      try { graph=plot({...input,view,rows}) } catch { /* Show the original domain error. */ }
    }
  }
  const current=detail && selected.size && props.focused!==false &&
    (!detail.sample || selected.has(detail.sample)) ? detail : undefined;
  const status=(current?.label??'')+(summary?'　'+summary:'');
  const legendStyle=view.kind==='heatmap'
    ? {'--mi-heat':'linear-gradient(90deg,'+heatStops(view).join(',')+')'} as React.CSSProperties:undefined;
  return <div className="mm-statistics" ref={frame} data-chart={view.kind} style={legendStyle}>
    {graph?<figure>
      <figcaption>
        {graph.legend?.map((d,i)=>{
          const source={'data-source':JSON.stringify(d.seriesIds??(d.rowId?[d.rowId]:undefined)),
            'data-series':d.seriesIds?d.label:undefined};
          const content=<><i style={{backgroundColor:d.color,backgroundImage:legendPaint(view,d.color,d.seriesIds??(d.rowId?[d.rowId]:undefined)),color:d.color}}/>{d.label}</>;
          return d.edit?<button type="button" key={i} className="st-key" {...source}
            aria-pressed={d.rowId?selected.has(d.rowId):undefined} onClick={e=>d.edit!(e.currentTarget)}>{content}</button>:
            <span key={i} className="st-key" {...source}>{content}</span>;
        })}
        {graph.detail && <span>{graph.detail}</span>}
        {graph.linkLegend&&<LinkLegend color={graph.linkLegend}/>}
        {view.kind==='histogram' && writable && <label>分为 <input type="number" aria-label="分箱数" min={1} max={512} key={view.bins}
          defaultValue={view.bins??8} onFocus={e=>e.currentTarget.select()}
          onKeyDown={e=>{
            if (e.key==='Enter') e.currentTarget.blur();
            if (e.key==='Escape') {e.currentTarget.value=String(view.bins??8);e.currentTarget.blur()}
          }}
          onBlur={e=>{
            const bins=e.currentTarget.valueAsNumber;
            if (!Number.isInteger(bins)||bins<1||bins>512) {
              onError('请输入 1 至 512 之间的整数。'); e.currentTarget.value=String(view.bins??8);
            } else if (bins!==view.bins) onEdit([],{bins});
          }}/> 组</label>}
      </figcaption>
      <div className="st-chart">
        <svg className="st-plot" width={graph.width} height={graph.height} viewBox={'0 0 '+graph.width+' '+graph.height}
          style={gesture.current?.bar?{cursor:gesture.current.bar.edge==='value'?'ns-resize':'ew-resize'}:undefined}
          aria-label={view.name} role="group" onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)}
          onPointerCancel={e=>{if(e.pointerId===gesture.current?.pointer)cancel()}}
          onLostPointerCapture={e=>{if(e.pointerId===gesture.current?.pointer)cancel()}}
          data-connecting={connection?'true':undefined}>
          {graph.marks}
        </svg>
      </div>
      <footer aria-live="polite">{error || (props.lineStart&&'点击同列高亮点完成连线 · 点击空白处或按 Esc 取消') || connection || preview?.caption || (current?<>
        {current.next&&<button type="button" data-inline-step="previous" aria-label="上一项"
          onPointerDown={e=>{e.preventDefault();current.next!(true)}} onClick={e=>{ if (!e.detail) current.next!(true) }}>‹</button>}
        <span title={status}>{status}</span>
        {current.next&&<button type="button" data-inline-step="next" aria-label="下一项"
          onPointerDown={e=>{e.preventDefault();current.next!(false)}} onClick={e=>{ if (!e.detail) current.next!(false) }}>›</button>}
      </>:graph.hint||'点击图形或标签即可编辑')}</footer>
    </figure>:<div className="st-empty" role="status">{error}</div>}
  </div>;
}
