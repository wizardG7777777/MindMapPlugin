import { clamp, TAU } from './statistics-geometry.ts';

export const shareStep=20;
export const shareGutter=62; // Space for a handle, a short leader and up to five characters.

interface Slice {
  from:number;
  to:number;
  share:string;
  x:number;
  y:number;
  anchor:'middle'|'start'|'end';
  leader?:string;
}

/** Place the whole percentage, including the selected (bold) text, between the two rays.
 * A narrow wedge often has enough room a little farther from the center. */
export function pieLabels(values:number[],total:number,cx:number,cy:number,radius:number,inner=0,outsideOnly=false,rimPadding=0) {
  const outsideRadius=radius+10+rimPadding;
  let sum=0;
  const slices:Slice[]=values.map(value=>{
    const from=sum/total*TAU;
    sum+=value;
    const to=sum/total*TAU, mid=(from+to)/2;
    const percent=value/total*100;
    const share=value>0&&percent<.05?'<0.1%':Number(percent.toFixed(1))+'%';
    const dx=Math.sin(mid),dy=-Math.cos(mid);
    const halfWidth=share.length*4+2,halfHeight=10;
    const clearance=(angle:number)=>Math.abs(Math.cos(angle))*halfWidth+Math.abs(Math.sin(angle))*halfHeight;
    const half=Math.min(Math.PI/2,(to-from)/2);
    const required=half>0?Math.max(clearance(mid-half),clearance(mid+half))/Math.sin(half):Infinity;
    const distance=Math.max(inner?(radius+inner)/2:.63*radius,required,
      inner?inner+Math.abs(dx)*halfWidth+Math.abs(dy)*halfHeight+3:0);
    // Leave the rim clear for the round drag handles and their keyboard focus outline.
    if(!outsideOnly&&Number.isFinite(distance)&&Math.hypot(Math.abs(dx)*distance+halfWidth,Math.abs(dy)*distance+halfHeight)<=radius-11){
      return {from,to,share,x:cx+dx*distance,y:cy+dy*distance,anchor:'middle'};
    }
    return {from,to,share,x:cx+dx*outsideRadius,y:cy+dy*outsideRadius,anchor:mid<Math.PI?'start':'end'};
  });

  // Keep the angular order on each side, including consecutive zero values at the same angle.
  for(const side of [1,-1]){
    const outside=slices.filter(s=>s.anchor===(side===1?'start':'end'));
    if(side===-1)outside.reverse();
    // Align the labels into a column so another leader can never run through a number.
    let top=12,offset=0;
    const centers=outside.map((s,i)=>{
      const y=clamp(s.y,top,2*cy-12-(outside.length-1-i)*shareStep);
      top=y+shareStep;
      const inset=Math.max(0,Math.abs(y-cy)-10);
      offset=Math.max(offset,Math.abs(s.x-cx),Math.sqrt(Math.max(0,outsideRadius**2-inset**2)));
      return y;
    });
    const edge=cx+side*offset;
    outside.forEach((s,i)=>{
      const mid=(s.from+s.to)/2;
      const y=centers[i];
      const startX=cx+Math.sin(mid)*radius,startY=cy-Math.cos(mid)*radius;
      s.leader='M '+startX+' '+startY+' L '+s.x+' '+s.y+' L '+edge+' '+y+' h '+(side*5);
      s.x=edge+side*9;
      s.y=y;
    });
  }
  return slices;
}
