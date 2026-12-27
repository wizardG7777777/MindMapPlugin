import { clamp } from './statistics-geometry.ts';
import { edgeLabelFractions } from './edge-label.ts';

export type Position = { x:number; y:number };
export type TracePoint = Position & {id?:string};
interface Size {width:number;height:number}
interface LinkText extends Position {variant:number;anchor?:Position}
export type Bounds = { left:number; top:number; right:number; bottom:number };
export const textWidth = (text:string) => Array.from(text).reduce((n,ch)=>n+(ch.charCodeAt(0)>255 ? 14 : 8),0);
export const box = ({x,y}:Position, width:number, height:number):Bounds =>
  ({left:x-width/2,right:x+width/2,top:y-height/2,bottom:y+height/2});

/** Separating axes of the rectangle and segment. A line may cross a short
 * label between two samples even if neither endpoint lies inside. */
function crosses(a:Position,b:Position,r:Bounds) {
  if(Math.max(a.x,b.x)<r.left||Math.min(a.x,b.x)>r.right||
     Math.max(a.y,b.y)<r.top||Math.min(a.y,b.y)>r.bottom)return false;
  const dx=b.x-a.x,dy=b.y-a.y;
  return Math.abs((r.left+r.right-2*a.x)*dy-(r.top+r.bottom-2*a.y)*dx)<=
    Math.abs(dy)*(r.right-r.left)+Math.abs(dx)*(r.bottom-r.top);
}

/** Only labels may move. Neither collision handling nor selection moves measured observations. */
export function pointLabels(area:Bounds, dots:(Position & {radius:number})[], curves:TracePoint[] = [], controls:Bounds[] = [], unit=1) {
  const occupied = dots.map(dot=>{
    const side=Math.max(10*unit,dot.radius)*2+8*unit;
    return box(dot,side,side);
  });
  occupied.push(...controls);
  const routes=new Map<string,{points:Position[];length:number;bounds:Bounds}>();
  for(const p of curves){
    if(!p.id)continue;
    const route=routes.get(p.id)??{points:[],length:0,bounds:box(p,0,0)};
    const prev=route.points.at(-1);
    if(prev)route.length+=Math.hypot(prev.x-p.x,prev.y-p.y);
    const b=route.bounds;
    b.left=Math.min(b.left,p.x);b.right=Math.max(b.right,p.x);
    b.top=Math.min(b.top,p.y);b.bottom=Math.max(b.bottom,p.y);
    route.points.push(p);routes.set(p.id,route);
  }
  for(const {points} of routes.values())occupied.push(box(points.at(-1)!,14,14));
  function cuts(rect:Bounds,own?:string){
    let count=0;
    for(const [id,{points,bounds:b}] of routes){
      if(own===id||b.left>rect.right||b.right<rect.left||b.top>rect.bottom||b.bottom<rect.top)continue;
      for(let i=1;i<points.length;i++){
        if(crosses(points[i-1],points[i],rect)){count++;break}
      }
    }
    if(!routes.size)for(const p of curves)if(crosses(p,p,rect))count++;
    return count;
  }

  function overlap(rect:Bounds){
    let total=0;
    for(const other of occupied){
      const dx=Math.min(rect.right,other.right)-Math.max(rect.left,other.left);
      const dy=Math.min(rect.bottom,other.bottom)-Math.max(rect.top,other.top);
      if(dx>0&&dy>0)total+=dx*dy;
    }
    return total;
  }
  function reserve(candidates:Position[], width:number, height:number, required=false) {
    const w=width/2, h=height/2;
    let best:Position|undefined, bestOverlap=Infinity;
    for (const p of candidates) {
      const at={x:clamp(p.x,area.left+w,area.right-w),y:clamp(p.y,area.top+h,area.bottom-h)};
      const rect=box(at,width,height);
      const covered=overlap(rect);
      if (covered && !required) continue;
      // Prefer a little white space around the text over cutting a relationship in half.
      // Keep the full hit area free of other labels. For a non-interactive
      // stroke only the actual line of type and its white outline need space.
      const penalty=covered*100+cuts(box(at,width-7*unit,height-5*unit));
      if (!penalty) {occupied.push(rect);return at}
      if (penalty<bestOverlap){best=at;bestOverlap=penalty}
    }
    if (best) occupied.push(box(best,width,height));
    return best;
  }

  function point(dot:Position&{radius:number}, width:number, required=false, preferSide=false) {
    const gap=Math.max(dot.radius,10*unit)+(controls.length?11:6)*unit;
    // Keep labels stable when the bottom-right resize grip appears on selection.
    const w=gap+width/2, h=gap+12*unit, extra=controls.length?5*unit:0;
    const offsets=[[0,-h],[0,h+extra],[w+extra,0],[-w,0],[w,-h],[-w,-h],[w+extra,h],[-w,h]];
    if(preferSide)offsets.unshift([w+extra,0],[-w,0]);
    // In a short landscape pane, leave the middle lanes to the arrows and
    // keep edge observations and their numbers on the same baseline.
    if(routes.size&&area.right-area.left>2*(area.bottom-area.top)){
      const column=(dot.x-area.left)/(area.right-area.left);
      if(column<.33)offsets.unshift([-w,0]);
      else if(column>.67)offsets.unshift([w+extra,0]);
      else if(dot.y<(area.bottom+area.top)/2)offsets.unshift([0,-h],[-w/2,-h],[w/2,-h],[-w,-h],[w,-h]);
    }
    offsets.push([w/2,-h],[-w/2,-h],[w/2,h],[-w/2,h]);
    if(dots.length<=24)offsets.push([0,-h-25],[0,h+25],[w,-h-25],[-w,-h-25],[w,h+25],[-w,h+25]);
    const near=offsets.map(([dx,dy])=>({x:dot.x+dx,y:dot.y+dy}));
    if(curves.length&&dots.length<=24){
      // Slide along a side before settling for a relationship crossing.
      for(const d of [-4,4,-8,8,-12,12,-16,16,-20,20,-25,25,-30,30]){
        near.push({x:dot.x+w+extra,y:dot.y+d},{x:dot.x-w,y:dot.y+d},
          {x:dot.x+d,y:dot.y-h},{x:dot.x+d,y:dot.y+h+extra});
      }
    }
    const regular=reserve(near,width+3*unit,26*unit);
    if(regular||(!required && (dots.length>24||(!preferSide&&area.right-area.left>=440))))return regular;
    // Only search locally when the normal anchors do not fit. A large viewport or
    // a live drag must not generate an unbounded number of candidate positions.
    const fallback:Position[]=[];
    const reach=preferSide&&dots.length<=24?Math.min(200,Math.max(135,width)):required?130:98;
    for(let y=-reach;y<=reach;y+=8)for(let x=-reach;x<=reach;x+=12){
      if(Math.hypot(x,y)<=reach)fallback.push({x:dot.x+x,y:dot.y+y});
    }
    const distance=(p:Position)=>(p.x-dot.x)**2+(p.y-dot.y)**2;
    return reserve([...near,...fallback.sort((a,b)=>distance(a)-distance(b))],width+3*unit,26*unit,required);
  }

  function relation(id:string,at:(t:number)=>Position,sizes:Size[],required=false) {
    const route=routes.get(id);
    const steps=edgeLabelFractions(Math.min(route?.length??0,640));
    const samples:Position[]=[];
    let best:LinkText|undefined,score=Infinity;
    const candidate=(p:Position,index:number,anchor?:Position)=>{
      const {width,height}=sizes[index];
      const rect=box(p,width+4,height+3);
      if(rect.left<area.left||rect.right>area.right||rect.top<area.top||rect.bottom>area.bottom)return false;
      const blocked=overlap(rect);
      if(blocked&&!required)return false;
      let leaderCuts=0;
      if(anchor){
        const end={x:clamp(anchor.x,rect.left,rect.right),y:clamp(anchor.y,rect.top,rect.bottom)};
        if(occupied.some(obstacle=>crosses(anchor,end,obstacle)))return false;
        const leader=box({x:(anchor.x+end.x)/2,y:(anchor.y+end.y)/2},Math.abs(end.x-anchor.x)+1,Math.abs(end.y-anchor.y)+1);
        leaderCuts=cuts(leader,id);
      }
      const cost=blocked*1000+cuts(rect,anchor?undefined:id)*100+leaderCuts;
      if(cost<score){score=cost;best={x:p.x,y:p.y,variant:index,anchor}}
      return cost===0;
    };
    // Never clamp a path anchor onto an unrelated line at the plot boundary.
    for(const t of steps){
      if(t<.08||t>.92)break;
      const p=at(t);
      samples.push(p);
      if(candidate(p,0))break;
    }
    for(let i=1;i<sizes.length&&score;i++){
      for(const p of samples)if(candidate(p,i))break;
    }
    // Short and crowded links may have no usable arc. Keep the association
    // explicit with a short leader instead of drawing over another label.
    if(score&&(required||route&&routes.size<=32&&dots.length<=100)){
      search:for(const gap of [5,12,20,28,36]){
        for(let j=0;j<samples.length;j+=5){
          const p=samples[j];
          for(const [i,{width,height}] of sizes.entries()){
            const x=width/2+gap,y=height/2+gap;
            for(const [dx,dy] of [[0,-y],[0,y],[-x,0],[x,0],[-x,-y],[x,-y],[-x,y],[x,y]]){
              if(candidate({x:p.x+dx,y:p.y+dy},i,p))break search;
            }
          }
        }
      }
    }
    if(score>=100&&!required)return;
    if(!best&&required){
      // Even a fully clipped route needs an editable anchor when focused.
      const variant=sizes.length-1,{width,height}=sizes[variant],anchor=at(.5);
      best={variant,anchor,x:clamp(anchor.x,area.left+width/2,area.right-width/2),
        y:clamp(anchor.y,area.top+height/2,area.bottom-height/2)};
    }
    if(best){
      const {width,height}=sizes[best.variant];
      occupied.push(box(best,width+4,height+3));
    }
    return best;
  }
  return {point,reserve,relation};
}
