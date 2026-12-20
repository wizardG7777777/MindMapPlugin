import type { Dependency } from './planning-schedule.ts';

export interface Position { x:number; y:number }

/** Deterministic force-directed network. Seed connected components in depth-first order,
 * cool gradually and then fit each axis. A large data set uses an ordered, bounded-cost
 * grid instead of a quadratic repulsion pass. Never overwrite the free layout. */
export function layoutNetwork(ids:string[], links:Dependency[], width:number, height:number) {
  const adjacency = new Map(ids.map(id=>[id,new Set<string>()]));
  for (const {from,to} of links) {
    if (from===to) continue;
    adjacency.get(from)?.add(to);
    adjacency.get(to)?.add(from);
  }
  const seen = new Set<string>();
  for (const id of ids) {
    const stack=[id];
    while (stack.length) {
      const key=stack.pop()!;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const next of [...adjacency.get(key)!].reverse()) if (!seen.has(next)) stack.push(next);
    }
  }
  const keys = [...seen], n=keys.length;
  const w=Math.max(width,Math.sqrt(n)*124), h=Math.max(height,Math.sqrt(n)*117);
  const points=new Map<string,Position>();
  if (!n) return {points,w,h};
  if (n>180) {
    const columns=Math.max(1, Math.min(n,Math.round(Math.sqrt(n*w/h))));
    const rows=Math.ceil(n/columns), spanX=Math.max(w/columns,102), spanY=Math.max(h/rows,102);
    keys.forEach((key,i)=>points.set(key,{x:(i%columns+.5)*spanX,y:(Math.floor(i/columns)+.5)*spanY}));
    return {points,w:columns*spanX,h:rows*spanY};
  }
  const radius=Math.max(100,Math.sqrt(n)*75);
  for (const [i,key] of keys.entries()) {
    const angle=n===2?Math.PI*(i+1):Math.PI*2*i/n-Math.PI/2;
    points.set(key,n===1?{x:0,y:0}:{x:radius*Math.cos(angle),y:radius*Math.sin(angle)});
  }
  const pos=[...points.values()];
  const steps = n<=32 ? 86 : 35;
  if (n>2) for (let k=0;k<steps;k++) {
    const forces=pos.map(p=>({x:-p.x*.06,y:-p.y*.06}));
    for (let i=0;i<n;i++) for (let j=i+1;j<n;j++) {
      const dx=pos[j].x-pos[i].x, dy=pos[j].y-pos[i].y;
      const d=Math.max(.001,Math.sqrt(dx*dx+dy*dy));
      const attraction=adjacency.get(keys[i])!.has(keys[j])?(d-130)*.22:0;
      const f=(attraction-150000/(d*d)-Math.max(0,120-d)*.8)/d;
      forces[i].x+=dx*f; forces[j].x-=dx*f;
      forces[i].y+=dy*f; forces[j].y-=dy*f;
    }
    for (let i=0;i<n;i++) {
      const {x,y}=forces[i], factor=Math.min(1,(14*(1-k/steps)+.1)/(Math.hypot(x,y)||1));
      pos[i].x+=x*factor; pos[i].y+=y*factor;
    }
  }
  const extent=(axis:'x'|'y')=> {
    const min=Math.min(...pos.map(p=>p[axis])), max=Math.max(...pos.map(p=>p[axis]));
    const span=Math.max(max-min,120);
    return (p:Position)=>(p[axis]-(min+max)/2)/span;
  };
  const normX=extent('x'),normY=extent('y');
  const dx=w-108,dy=h-120;
  for (const p of pos) {p.x=normX(p)*dx; p.y=normY(p)*dy;}
  let stretch=1;
  for (let i=0;i<n;i++) for (let j=i+1;j<n;j++) {
    stretch=Math.max(stretch,86/Math.max(1,Math.hypot(pos[i].x-pos[j].x,pos[i].y-pos[j].y)));
  }
  const fitW=dx*stretch+108,fitH=dy*stretch+120;
  for (const p of pos) {p.x=p.x*stretch+fitW/2; p.y=p.y*stretch+fitH/2;}
  return {points,w:fitW,h:fitH};
}
