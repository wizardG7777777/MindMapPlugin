import type { Bounds, Position, TracePoint } from './point-layout.ts';
import { clamp } from './statistics-geometry.ts';

type Spot = Position & {radius:number};

// Dimensions inside the folder are CSS pixels. Its origin and the exclusion
// rectangle used by the plot are in SVG coordinates.
function grid(maxWidth:number,maxHeight:number,count:number,withLinks:boolean) {
  let best={width:0,height:0,cols:1,pageSize:1,linkHeight:0,usable:-Infinity,loss:Infinity};
  for(let cols=1;cols<=Math.min(3,count);cols++)for(let rows=1;rows<=2;rows++){
    if(cols*(rows-1)>=count)continue;
    const pageSize=Math.min(count,cols*rows);
    const main=42+(pageSize<count?26:0);
    const linkHeight=withLinks&&maxHeight>=main+64*rows+32?32:0;
    const chrome=main+linkHeight;
    const width=Math.min(maxWidth,16+90*cols),height=Math.min(maxHeight,chrome+84*rows);
    const w=(width-16)/cols,h=(height-chrome)/rows;
    // Favor full-sized targets. On a short plot page the icons rather than
    // packing extra rows into the heading or the pager.
    const usable=Math.min(w,h,54);
    const loss=(Math.min(count,6)-pageSize)*(count===2?110:34)+(90-w)+(84-h)
      +Math.max(0,68-w,64-h)*12+(cols*rows-pageSize)*4+(rows-1)+(withLinks&&!linkHeight?85:0);
    if(usable>best.usable||usable===best.usable&&loss<best.loss)
      best={width,height,cols,pageSize,linkHeight,usable,loss};
  }
  return best;
}

// Clip the actual segment, including when both sampled endpoints lie outside.
// Penalize the hidden length rather than the number of SVG path samples.
function concealed(a:Position,b:Position,r:Bounds) {
  if(Math.max(a.x,b.x)<r.left||Math.min(a.x,b.x)>r.right||
     Math.max(a.y,b.y)<r.top||Math.min(a.y,b.y)>r.bottom)return 0;
  const dx=b.x-a.x,dy=b.y-a.y;
  const x0=dx?(r.left-a.x)/dx:0,x1=dx?(r.right-a.x)/dx:1;
  const y0=dy?(r.top-a.y)/dy:0,y1=dy?(r.bottom-a.y)/dy:1;
  const start=Math.max(0,Math.min(x0,x1),Math.min(y0,y1));
  const end=Math.min(1,Math.max(x0,x1),Math.max(y0,y1));
  return Math.max(0,end-start)*Math.hypot(dx,dy);
}

/** Dock the folder close to its source on the clearest side. Neither opening
 * the folder nor switching pages moves the plotted points or their links. */
export function folderLayout(area:Bounds,anchor:Spot,count:number,spots:Spot[],curves:TracePoint[],controls:Bounds[],zoom:number,withLinks=false) {
  const scale=1/Math.max(1,zoom);
  const width=Math.max(0,area.right-area.left),height=Math.max(0,area.bottom-area.top);
  const routes=new Map<string,TracePoint[]>();
  for(const p of curves){
    if(!p.id)continue;
    const line=routes.get(p.id);
    if(line)line.push(p);else routes.set(p.id,[p]);
  }
  function obstruction(r:Bounds) {
    let cost=0;
    for(const rect of controls){
      const dx=Math.min(rect.right,r.right)-Math.max(rect.left,r.left);
      const dy=Math.min(rect.bottom,r.bottom)-Math.max(rect.top,r.top);
      if(dx>0&&dy>0)cost+=400+dx*dy/(scale*scale);
    }
    for(const d of spots){
      const dx=Math.max(r.left-d.x,d.x-r.right,0),dy=Math.max(r.top-d.y,d.y-r.bottom,0);
      const radius=d.radius+3*scale;
      if(dx<radius&&dy<radius)cost+=110*Math.max(0,1-Math.hypot(dx,dy)/radius);
    }
    for(const line of routes.values()){
      let length=0;
      for(let i=1;i<line.length;i++)length+=concealed(line[i-1],line[i],r);
      if(length>0)cost+=18+length/scale*.3;
    }
    return cost;
  }

  let best={x:area.left,y:area.top,width:0,height:0,cols:1,pageSize:1,scale,linkHeight:0};
  let usable=-Infinity,score=Infinity;
  // The anchor is excluded by construction. Slide along each side and try
  // slightly more distant tracks to clear a nearby handle or line.
  for(const [dx,dy] of [[0,1],[0,-1],[-1,0],[1,0]]){
    const space=dx>0?area.right-anchor.x:dx<0?anchor.x-area.left:dy>0?area.bottom-anchor.y:anchor.y-area.top;
    const gap=anchor.radius+((space-anchor.radius)/scale<120?4:12)*scale;
    const roomX=dx===0?width:space-gap,roomY=dy===0?height:space-gap;
    if(roomX<=0||roomY<=0)continue;
    const size=grid(Math.min(width,roomX)/scale,Math.min(height,roomY)/scale,Math.max(count,1),withLinks);
    // A crowded plot must not push the controls into an unusable edge sliver.
    if(size.usable<usable)continue;
    if(size.usable>usable){usable=size.usable;score=Infinity}
    const w=size.width*scale,h=size.height*scale;
    for(const drift of [0,.25,-.25,.5,-.5,.65,-.65])for(const extra of [0,24,48]){
      const offset=gap+extra*scale;
      const x=clamp(anchor.x-w/2+dx*(offset+w/2)+(dy?drift*w:0),area.left,area.right-w);
      const y=clamp(anchor.y-h/2+dy*(offset+h/2)+(dx?drift*h:0),area.top,area.bottom-h);
      const distance=Math.hypot(anchor.x-x-w/2,anchor.y-y-h/2);
      const loss=size.loss+distance/scale*.08;
      if(loss>=score)continue;
      const penalty=loss+obstruction({left:x,top:y,right:x+w,bottom:y+h});
      if(penalty<score){
        score=penalty;
        best={x,y,scale,width:size.width,height:size.height,cols:size.cols,pageSize:size.pageSize,linkHeight:size.linkHeight};
      }
    }
  }
  return best;
}
