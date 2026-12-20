import type { Relation, ChartView } from './document.ts';
import type { Point, Edge } from './model.ts';
import type { Position } from './node-position.ts';
import type { Bounds } from './point-layout.ts';
import { connectionLanes } from './bezier-routing.ts';
import { spreadAttachments, type NodeGeometry, type OutlineAttachment, type PortPair } from './automatic-ports.ts';
import { edgePath, joinedBezier, polyline } from './edge-tools.ts';
import { clamp } from './statistics-geometry.ts';

type SymbolPoint = Position & {row:{id:string};radius:number;ports:number[]};
type Anchor = Position & {
  radius:number;box:NodeGeometry;points:SymbolPoint[];ends:OutlineAttachment[];
};
interface Route {
  id:string;a:Anchor;b:Anchor;kind:Edge['kind'];length:number;lane:number;
  pair:PortPair;normal:Position;middle:Position;
}
const distance=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.y-b.y);
const add=(a:Position,v:Position,n:number)=>({x:a.x+v.x*n,y:a.y+v.y*n});
const unit=(a:Position,b:Position)=>{
  const d=distance(a,b)||1;
  return {x:(b.x-a.x)/d,y:(b.y-a.y)/d};
};
const angle=(rad:number)=>({x:Math.cos(rad),y:Math.sin(rad)});
const port=(v:Position):Point=>[.5+.49*v.x,.5+.49*v.y];
const vector=([x,y]:Point)=>({x:(x-.5)/.49,y:(y-.5)/.49});
const inset=(area:Bounds,p:Position)=>({
  x:clamp(p.x,area.left+2,area.right-2),y:clamp(p.y,area.top+2,area.bottom-2)
});

// Positions and radii are measurements. Exact coincidences share an outer
// contour for routing but still retain separate observation IDs and values.
function anchors(dots:SymbolPoint[]){
  const byPosition=new Map<string,Anchor>(),byId=new Map<string,Anchor>();
  for(const dot of dots){
    const key=dot.x+','+dot.y;
    let node=byPosition.get(key);
    if(!node){
      node={x:dot.x,y:dot.y,radius:0,points:[],ends:[],box:{x:0,y:0,width:0,height:0,shape:'circle'}};
      byPosition.set(key,node);
    }
    node.points.push(dot);
    node.radius=Math.max(node.radius,dot.radius+2,5);
    byId.set(dot.row.id,node);
  }
  for(const a of byPosition.values()){
    // The card router's circular outline has a one-percent inset on each side.
    const r=a.radius/.98;
    a.box={shape:'circle',x:a.x-r,y:a.y-r,width:2*r,height:2*r};
  }
  return {nodes:[...byPosition.values()],byId};
}

function segmentDistance(p:Position,a:Position,b:Position){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}

// Choose the space for both shoulders before distributing the attachment
// points. Score the whole span, including gaps between sample points.
function chooseBend(route:Route,nodes:Anchor[],area:Bounds,previous:Position[][],detailed:boolean){
  const {a,b,lane,length,normal}=route;
  const close=length<a.radius+b.radius+20;
  const wanted=lane*clamp(length*.115,26,52);
  const centre={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const stepCount=clamp(Math.ceil(length/22),10,34);
  // Dense overlays still consider nearby obstructions, but omit quadratic
  // comparisons between candidate lanes and cap per-segment obstacle work.
  const other=nodes.filter(n=>n!==a&&n!==b&&(detailed||segmentDistance(n,a,b)<n.radius+55));
  if(!detailed&&other.length>16)other.length=16;
  function candidate(offset:number){
    const mid=add(centre,normal,offset);
    const guide=add(centre,normal,2*offset);
    const start=unit(a,guide),end=unit(b,guide);
    const track:Position[]=[];
    let score=Math.abs(offset-wanted)*.6;
    if(close)score+=Math.max(0,Math.max(a.radius,b.radius)+24-Math.abs(offset))*25;
    if(lane)score+=Math.max(0,Math.min(23,Math.abs(wanted))-Math.abs(offset))*2;
    for(let i=0;i<=stepCount;i++){
      const t=i/stepCount;
      const p=add({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},normal,4*t*(1-t)*offset);
      const last=track.at(-1);
      track.push(p);
      if(!last)continue;
      score+=distance(p,inset(area,p))*100;
      for(const n of other){
        const gap=segmentDistance(n,last,p)-n.radius;
        score+=Math.max(0,9-gap)*2+Math.max(0,4-gap)*70;
      }
      if(!detailed||Math.min(t,1-t)*length<42)continue;
      // A brief crossing is cheaper than running along another line.
      for(const line of previous){
        for(let j=1;j<line.length;j++){
          const s=line[j-1],q=line[j];
          if(p.x<Math.min(s.x,q.x)-12||p.x>Math.max(s.x,q.x)+12||
            p.y<Math.min(s.y,q.y)-12||p.y>Math.max(s.y,q.y)+12)continue;
          const gap=segmentDistance(p,s,q);
          if(gap<12){
            const u=unit(last,p),v=unit(s,q);
            score+=(12-gap)*(.04+.5*Math.abs(u.x*v.x+u.y*v.y)**6);
          }
        }
      }
    }
    return {score,mid,track,start,end};
  }
  let best=candidate(wanted);
  if(route.kind!=='straight'&&(best.score>2||close)){
    const limit=clamp(length*.47,60,155);
    for(const offset of [0,13,-13,22,-22,32,-32,43,-43,56,-56,72,-72,91,-91,118,-118,150,-150]){
      if(offset===wanted||lane&&offset*lane<=0||Math.abs(offset)>limit)continue;
      const option=candidate(offset);
      if(option.score<best.score)best=option;
    }
  }
  route.middle=inset(area,best.mid);
  route.pair.start=port(best.start);
  route.pair.end=port(best.end);
  if(detailed)previous.push(best.track);
}

function loop(route:Route,area:Bounds,nodes:Anchor[],index:number){
  const {a}=route;
  const radius=a.radius+27+Math.floor(index/4)*10;
  const nearby=nodes.filter(n=>n!==a&&distance(n,a)<radius+n.radius+56);
  // An edge inside a folder leaves and returns to its shared outline. A free
  // midpoint is insufficient: either shoulder could cut across a neighboring bubble.
  const choices=Array.from({length:16},(_,i)=>{
    const theta=(i-4)*Math.PI/8;
    const normal=angle(theta),mid=add(a,normal,radius);
    let score=distance(mid,inset(area,mid))*5;
    for(const other of nearby)score+=Math.max(0,other.radius+19-distance(mid,other))*2;
    for(const end of a.ends){
      const v=vector(end.pair[end.end]);
      score+=Math.max(0,1.4-distance(v,normal))*15;
    }
    const middle=inset(area,mid);
    return [.82,.55].map(spread=>{
      const u=angle(theta-spread),v=angle(theta+spread);
      const start=add(a,u,a.radius),end=add(a,v,a.radius);
      const curve=shoulders({...route,normal,middle},area,start,end,u,v);
      const cost=score+(spread===.82?0:12)+(hits(curve,nearby)?1000:0);
      return {u,v,middle,normal,score:cost};
    });
  }).flat();
  const best=choices.sort((a,b)=>a.score-b.score)[0];
  route.normal=best.normal;
  route.middle=best.middle;
  route.pair.start=port(best.u);
  route.pair.end=port(best.v);
}

// Once the ports have spread, check the actual two cubic shoulders, not just
// the original centre-to-centre guide. Include a small allowance for stroke width.
function blocked(a:Position,b:Position,c:Position,d:Position,obstacles:Anchor[]){
  const count=clamp(Math.ceil((distance(a,b)+distance(b,c)+distance(c,d))/10),10,64);
  let prev=a;
  for(let i=1;i<=count;i++){
    const t=i/count,q=1-t;
    const p={x:q**3*a.x+3*q*q*t*b.x+3*q*t*t*c.x+t**3*d.x,
      y:q**3*a.y+3*q*q*t*b.y+3*q*t*t*c.y+t**3*d.y};
    if(obstacles.some(o=>segmentDistance(o,prev,p)<o.radius+1))return true;
    prev=p;
  }
  return false;
}

/** A locally blocked shoulder may need several bends. Walk a small visibility
 * graph around the nearest obstructions. Every segment must clear all the
 * marks, not just those contributing waypoints. No solution keeps the original
 * curve, e.g. when the source is completely inside a different observation. */
function detour(route:Route,area:Bounds,nodes:Anchor[],from:Position,to:Position){
  const {a,b,middle}=route;
  const disks=nodes.map(node=>({...node,r:node.radius+(node===a||node===b?0:4)}));
  const margin=(p:typeof disks[number])=>segmentDistance(p,from,to)-p.r;
  const candidates=[from,to,middle];
  for(const disk of disks.filter(o=>margin(o)<85).sort((p,q)=>margin(p)-margin(q)).slice(0,10)){
    const outer=(disk.r+1)/Math.cos(Math.PI/12);
    for(let i=0;i<12;i++){
      const p=add(disk,angle(i*Math.PI/6),outer);
      if(distance(p,inset(area,p))===0&&!disks.some(o=>distance(o,p)<o.r))candidates.push(p);
    }
  }
  const best=candidates.map(()=>Infinity),prev=candidates.map(()=>-1),done=new Set<number>();
  best[0]=0;
  while(done.size<candidates.length){
    let i=-1,cost=Infinity;
    for(let j=0;j<candidates.length;j++)if(!done.has(j)){
      const estimate=best[j]+distance(candidates[j],to);
      if(estimate<cost){cost=estimate;i=j}
    }
    if(i<0)return;
    if(i===1){
      const points:Position[]=[];
      for(let k=1;k!==-1;k=prev[k])points.push(candidates[k]);
      return points.reverse();
    }
    done.add(i);
    const p=candidates[i];
    for(let j=1;j<candidates.length;j++){
      if(done.has(j))continue;
      const q=candidates[j];
      // Prefer the original lane and fewer corners when two detours are similar.
      const drift=Math.min(segmentDistance(q,from,middle),segmentDistance(q,middle,to));
      const next=best[i]+distance(p,q)+4+drift*.22;
      if(next>=best[j]||disks.some(o=>segmentDistance(o,p,q)<o.r))continue;
      best[j]=next;prev[j]=i;
    }
  }
}

function shoulders(route:Route,area:Bounds,start:Position,end:Position,u:Position,v:Position){
  const {a,b,middle,normal,length}=route;
  // The card graph's two-shoulder curve needs a radial approach at each
  // end here. Keep the control hull in the plot, even next to an axis.
  const stub=a===b?8:Math.min(10,Math.max(3,distance(start,end)/5));
  const from=inset(area,add(start,u,stub)),to=inset(area,add(end,v,stub));
  const reach=a===b?Math.min(44,distance(a,middle)*.9):clamp(length/6,stub,85);
  const tangent=a===b?{x:-normal.y,y:normal.x}:unit(a,b);
  const shoulder=a===b?Math.min(30,distance(a,middle)*.65):length/6;
  const room=(x:number,lo:number,hi:number,d:number)=>d?Math.min(x-lo,hi-x)/Math.abs(d):Infinity;
  const free=Math.max(0,Math.min(shoulder,room(middle.x,area.left,area.right,tangent.x),room(middle.y,area.top,area.bottom,tangent.y)));
  const first=inset(area,add(start,u,reach)),last=inset(area,add(end,v,reach));
  const left=add(middle,tangent,-free),right=add(middle,tangent,free);
  return {start,from,first,left,middle,right,last,to,end};
}

function hits(curve:ReturnType<typeof shoulders>,other:Anchor[]){
  const {start,from,first,left,middle,right,last,to,end}=curve;
  return other.some(o=>Math.min(segmentDistance(o,start,from),segmentDistance(o,to,end))<o.radius+1)
    ||blocked(from,first,left,middle,other)||blocked(middle,right,last,to,other);
}

function draw(route:Route,area:Bounds,nodes:Anchor[],detailed:boolean){
  const {a,b,pair,kind,middle}=route;
  const u=vector(pair.start),v=vector(pair.end);
  const start=add(a,u,a.radius),end=add(b,v,b.radius);
  if(kind!=='bezier'&&a!==b){
    const obstacles=kind==='orthogonal'?nodes.filter(n=>n!==a&&n!==b)
      .map(n=>({x:n.box.x-5,y:n.box.y-5,width:n.box.width+10,height:n.box.height+10})):[];
    return edgePath(kind,start,end,a.box,b.box,false,0,0,false,obstacles);
  }
  const curve=shoulders(route,area,start,end,u,v);
  const {from,first,left,last,to}=curve;
  if(a!==b&&(detailed||nodes.length<=64)){
    const other=nodes.filter(n=>n!==a&&n!==b);
    if(hits(curve,other)){
      const bypass=detour(route,area,nodes,from,to);
      if(bypass)return polyline([start,...bypass,end],true,7);
    }
  }
  return joinedBezier(start,from,first,left,middle,last,to,end);
}

export function bubbleRoutes(dots:SymbolPoint[],relations:Relation[],styles:ChartView['lineKinds'],area:Bounds){
  const {nodes,byId}=anchors(dots);
  const edges=relations.filter(r=>byId.has(r.source)&&byId.has(r.target));
  const {lanes}=connectionLanes(edges);
  const routes:Route[]=edges.map(r=>{
    const a=byId.get(r.source)!,b=byId.get(r.target)!,dir=unit(a,b);
    return {id:r.id,a,b,kind:styles?.[r.id]??'bezier',length:distance(a,b),lane:lanes.get(r.id)??0,
      pair:{start:[0,0],end:[0,0]},middle:a,normal:{x:-dir.y,y:dir.x}};
  });
  const tracks:Position[][]=[];
  const detailed=routes.length<=100&&nodes.length<=200;
  // Sort only the routing pass. Preserve the document's SVG and keyboard order.
  const order=[...routes].sort((a,b)=>Number(a.a!==a.b)-Number(b.a!==b.b)||
    Number(a.kind!=='straight')-Number(b.kind!=='straight')||
    Number(!a.lane)-Number(!b.lane)||Math.abs(a.lane)-Math.abs(b.lane)||a.length-b.length||(a.id<b.id?-1:1));
  for(const route of order){
    const {a,b,pair}=route;
    if(a===b)loop(route,area,nodes,a.ends.length/2);
    else chooseBend(route,nodes,area,tracks,detailed);
    a.ends.push({edge:route,pair,end:'start'});
    b.ends.push({edge:route,pair,end:'end'});
  }
  for(const node of nodes){
    const count=node.ends.length;
    if(!count)continue;
    const gap=Math.min(10,node.radius*.81,1.65*node.radius*Math.sin(Math.PI/Math.max(2,count)));
    spreadAttachments(node.box,node.ends,gap,true);
    const angles=node.ends.map(end=>{const v=vector(end.pair[end.end]);return Math.atan2(v.y,v.x)});
    for(const dot of node.points)dot.ports=angles;
  }
  return new Map(routes.map(route=>[route.id,draw(route,area,nodes,detailed)]));
}
