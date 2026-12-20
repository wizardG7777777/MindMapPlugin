type Point = {x:number; y:number; radius:number; row:{id:string}};

export interface PointGroup<T> {
  kind:'single'|'exact'|'near'|'mixed';
  key:string;
  dots:T[];
  /** One list per distinct source coordinate, including singletons. */
  exact:T[][];
}

// Zooming in separates scatter marks. Bubble radii continue to encode area.
export const scatterRadius=(zoom:number)=>6/Math.max(1,zoom);

/** Group only presentation. Raw values decide equality even if the screen
 * projection rounds distinct coordinates to the same pixel. */
export function groupPoints<T extends Point>(dots:T[],raw:(dot:T)=>[number,number],zoom:number,bubble:boolean):PointGroup<T>[] {
  type Site={x:number;y:number;r:number;id:string;items:T[];group:PointGroup<T>};
  const sites=new Map<string,Site>();
  const at=dots.map(dot=>{
    const key=JSON.stringify(raw(dot));
    let site=sites.get(key);
    if(!site){
      site={x:dot.x*zoom,y:dot.y*zoom,r:0,id:dot.row.id,items:[],group:{kind:'single',key:'',dots:[],exact:[]}};
      sites.set(key,site);
    }
    site.items.push(dot);
    site.r=Math.max(site.r,3,dot.radius*zoom);
    if(dot.row.id<site.id)site.id=dot.row.id;
    return site;
  });

  // Index only group centers. A dense trail of touching dots cannot pull
  // distant points into one group, and crowded cells have bounded occupancy.
  // Large bubbles can overlap yet still have independently accessible centers.
  const limit=bubble?16:12;
  const grid=new Map<string,Site[]>();
  const ordered=Array.from(sites.values()).sort((a,b)=>b.r-a.r||(a.id<b.id?-1:a.id>b.id?1:0));
  for(const site of ordered){
    const col=Math.floor(site.x/limit),row=Math.floor(site.y/limit);
    let nearest:Site|undefined,best=limit;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const cell=grid.get((col+dx)+','+(row+dy));
      if(!cell)continue;
      for(const other of cell){
        const distance=Math.hypot(site.x-other.x,site.y-other.y);
        if(distance<best&&distance<.85*(site.r+other.r)){
          nearest=other;
          best=distance;
        }
      }
    }
    if(nearest)site.group=nearest.group;
    else {
      const key=col+','+row;
      const cell=grid.get(key);
      if(cell)cell.push(site);
      else grid.set(key,[site]);
    }
  }

  // Preserve drawing order independently of the spatial search order.
  const result:PointGroup<T>[]=[];
  dots.forEach((dot,index)=>{
    const {group,items}=at[index];
    if(!group.dots.length)result.push(group);
    group.dots.push(dot);
    if(items[0]===dot)group.exact.push(items);
  });
  for(const group of result){
    group.key=JSON.stringify(group.dots.map(d=>d.row.id).sort());
    if(group.dots.length>1)group.kind=group.exact.length===1?'exact':
      group.exact.length===group.dots.length?'near':'mixed';
  }
  return result;
}
