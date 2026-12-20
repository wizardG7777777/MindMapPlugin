import type { ChartView, Relation } from './document.ts';
import { edgePath, nearestNodePort } from './edge-tools.ts';
import type { Position } from './node-position.ts';
import { EdgeCrossings } from './edge-crossings.ts';
import { bubbleRoutes } from './bubble-routing.ts';
import type { Bounds } from './point-layout.ts';

/** Sample the same path that will be painted, including bends and the arrow approach. */
export function measurePath(path:string){
  const measure=document.createElementNS('http://www.w3.org/2000/svg','path');
  measure.setAttribute('d',path);
  const length=measure.getTotalLength();
  const samples=new Map<number,Position>();
  const at=(fraction:number)=>{
    let p=samples.get(fraction);
    if(!p){p=measure.getPointAtLength(length*fraction);samples.set(fraction,p)}
    return p;
  };
  return {path,measure,length,at};
}

/** Per-pane cache. Editing an annotation or highlighting a target does not
 * change its geometry. Keep only the latest paths and arc-length samples. */
export class BubbleLayout {
  private key='';
  private crossings=new EdgeCrossings();
  private ports:number[][]=[];
  private routes=new Map<string,ReturnType<typeof measurePath>>();
  private colors=new Map<string,number>();

  update(dots:Parameters<typeof bubbleRoutes>[0],links:Relation[],styles:ChartView['lineKinds'],area:Bounds){
    const key=JSON.stringify([area,dots.map(p=>[p.row.id,p.x,p.y,p.radius]),
      links.map(r=>[r.id,r.source,r.target,r.direction,styles?.[r.id]])]);
    if(key===this.key){
      dots.forEach((p,i)=>p.ports=this.ports[i]);
    }else{
      const paths=bubbleRoutes(dots,links,styles,area);
      const measured=new Map<string,ReturnType<typeof measurePath>>();
      this.colors=this.crossings.update(links.flatMap(r=>{
        const path=paths.get(r.id);
        if(!path)return [];
        const old=this.routes.get(r.id);
        const route=old?.path===path?old:measurePath(path);
        measured.set(r.id,route);
        return [{id:r.id,bundle:JSON.stringify([r.source,r.target].sort()),...route}];
      }));
      this.routes=measured;
      this.ports=dots.map(p=>p.ports);
      this.key=key;
    }
    return {paths:this.routes,colors:this.colors};
  }
}

export function styledLink(view:ChartView,id:string,a:Position,b:Position,ar:number,br:number,lane:number){
  const kind=view.lineKinds?.[id];
  if(!kind)return;
  const bounds=(p:Position,r:number)=>({x:p.x-r,y:p.y-r,width:2*r,height:2*r});
  const source=bounds(a,ar),target=bounds(b,br);
  const dx=b.x-a.x,dy=b.y-a.y,self=Math.hypot(dx,dy)<1;
  const offset=Math.max(-.75,Math.min(.75,lane*.6));
  const port=(p:Position,q:Position,r:number)=>{
    const width=2*r, x=q.x-p.x,y=q.y-p.y;
    const [u,v]=nearestNodePort({width,height:width},'circle',{x:r+x-y*offset,y:r+y+x*offset});
    return {x:p.x+(u-.5)*width,y:p.y+(v-.5)*width};
  };
  const start=self?{x:a.x-ar,y:a.y}:port(a,b,ar);
  const end=self?{x:b.x+br,y:b.y}:port(b,a,br);
  const path=edgePath(kind,start,end,source,target,self,lane);
  return measurePath(path);
}
