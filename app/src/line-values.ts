import { textWidth, type Bounds, type Position } from './point-layout.ts';
import { clamp } from './statistics-geometry.ts';

type Sample=Position & {text:string;series:string};
type ValueBox=Position & {width:number;height:number};
type Segment={a:Sample;b:Sample};

// Restrict the segment to the width of the label before checking its vertical span.
// A steep segment can cut the text without either endpoint being inside the label.
function intersects({a,b}:Segment,left:number,right:number,top:number,bottom:number){
  if(a.x>right||b.x<left)return false;
  const slope=(b.y-a.y)/(b.x-a.x);
  const y0=a.y+(Math.max(a.x,left)-a.x)*slope;
  const y1=b.y-(b.x-Math.min(b.x,right))*slope;
  return Math.max(y0,y1)>=top&&Math.min(y0,y1)<=bottom;
}

/** Label every observation in its own category. The caller reserves the widest
 * number in each column and at least one label row per series vertically.
 * Only labels move; coincident samples keep independent, ordered hit areas. */
export function lineValues(points:readonly Sample[],bounds:Bounds):ValueBox[]{
  const byX=new Map<number,number[]>();
  points.forEach((p,i)=>{
    const column=byX.get(p.x);
    if(column)column.push(i);else byX.set(p.x,[i]);
  });
  const columns=[...byX.keys()].sort((a,b)=>a-b);
  const segments:Segment[][]=columns.map(()=>[]);
  const last=new Map<string,{point:Sample;column:number}>();
  columns.forEach((x,column)=>{
    for(const i of byX.get(x)!){
      const point=points[i],prev=last.get(point.series);
      if(prev&&prev.column!==column){
        const line={a:prev.point,b:point};
        // A series can skip a category and cross other values in that column.
        for(let j=prev.column;j<=column;j++)segments[j].push(line);
      }
      last.set(point.series,{point,column});
    }
  });

  const boxes:ValueBox[]=new Array(points.length);
  const height=20,gap=height+2,offset=23;
  columns.forEach((cx,column)=>{
    const indices=byX.get(cx)!.sort((a,b)=>points[a].y-points[b].y);
    const left=column?(columns[column-1]+cx)/2+1:bounds.left;
    const right=column+1<columns.length?(cx+columns[column+1])/2-1:bounds.right;
    const min=points[indices[0]].y,max=points[indices[indices.length-1]].y;
    // Pack from the bottom once to reserve space on both sides of a tight
    // cluster. A forward-only choice can trap a later label over the shared dot.
    const latest:number[]=[];
    let ceiling=bounds.bottom-height/2,j=indices.length-1;
    for(let i=indices.length-1;i>=0;i--){
      while(j>=0&&points[indices[j]].y>ceiling-gap){
        const y=points[indices[j--]].y;
        if(y<ceiling+gap)ceiling=y-gap;
      }
      latest[i]=ceiling;
      ceiling-=gap;
    }
    const fits=latest[0]>=bounds.top+height/2;
    let next=bounds.top+height/2;
    indices.forEach((index,rank)=>{
      const p=points[index],width=Math.max(26,textWidth(p.text)+8);
      // Leave enough room below this value even if every remaining point is
      // at the same height. Ties retain the original series order.
      const limit=fits?latest[rank]:bounds.bottom-height/2-gap*(indices.length-1-rank);
      let best=Infinity;
      const test=(dx:number,dy:number)=>{
        const x=clamp(cx+dx,left+width/2,right-width/2);
        const y=clamp(p.y+dy,next,limit);
        const rx=Math.max(0,Math.abs(x-cx)-width/2);
        const top=y-height/2,bottom=y+height/2;
        let cost=Math.hypot(x-cx,y-p.y)+(x===cx?0:5)+(y<p.y?0:3);
        if(cost>=best)return;
        if(rx<12){
          // All dots in a category share x. Only the vertically nearest dot
          // determines clearance, including in a large stack of equal values.
          let lo=0,hi=indices.length;
          while(lo<hi){
            const k=(lo+hi)>>>1;
            if(points[indices[k]].y<y)lo=k+1;else hi=k;
          }
          const above=lo?y-points[indices[lo-1]].y:Infinity;
          const below=lo<indices.length?points[indices[lo]].y-y:Infinity;
          const ry=Math.max(0,Math.min(above,below)-height/2);
          cost+=Math.max(0,12-Math.hypot(rx,ry))*100;
        }
        // Keep the vertical comparison line between series available.
        if(min<max&&rx<3&&bottom>min&&top<max)cost+=45;
        for(const line of segments[column]){
          if(intersects(line,x-width/2-2,x+width/2+2,top-2,bottom+2))cost+=72;
        }
        if(cost<best){
          boxes[index]={x,y,width,height};
          best=cost;
        }
      };
      test(0,-offset);
      if(best>offset){
        test(0,offset);
        for(const side of [1,-1]){
          test(side*(width/2+13),0);
          for(const dy of [-offset,offset]){
            test(side*(width/2+3),dy);
            test(side*(width/2+13),dy);
          }
        }
        for(const dy of [-gap,gap,-36,36,-52,52])test(0,dy);
        test(0,next-p.y);test(0,limit-p.y);
      }
      next=boxes[index].y+gap;
    });
  });
  return boxes;
}
