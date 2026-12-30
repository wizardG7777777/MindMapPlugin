import type { ChartView } from './document.ts';
import type { Graph } from './model.ts';

// The canvas can hold new copies until it flushes edits to the document.
// Use source IDs for their appearance, without changing the saved mappings.
export function projectedStyles<T>(styles:Record<string,T>|undefined, copies:ReadonlyMap<string,string>) {
  if(!styles || !copies.size)return styles;
  const result={...styles};
  for(const [copy,original] of copies)
    if(Object.hasOwn(styles,original)&&!Object.hasOwn(styles,copy))result[copy]=styles[original];
  return result;
}

// Sample every other slot on the seven-color ring, starting at the branch
// color. Keep this small palette for the whole branch, even on deep trees.
function branchPalette(ring:number[], slot:number) {
  const start=Math.max(0,ring.indexOf(slot));
  return [0,2,4,6].map(offset=>ring[(start+offset)%ring.length]);
}

/** Infer branches only for an outward tree. Never infer roles from a literal
 * color, node positions or titles. Automatic choices stay out of the file. */
export function nodeThemeSlots(graph:Graph, view:ChartView):Readonly<Record<string,number>> {
  const assigned=view.themeSlots??{};
  const children=new Set<string>();
  for(const node of graph.nodes)for(const edge of node.edges) {
    if(edge.direction==='undirected'||children.has(edge.target))return assigned;
    children.add(edge.target);
  }
  if(children.size!==graph.nodes.length-1)return assigned;
  const root=graph.nodes.find(n=>!children.has(n.id));
  if(!root)return assigned;
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const slots:Record<string,number>={...assigned,[root.id]:assigned[root.id]??0};
  const ring=Array.from({length:7},(_,i)=>(slots[root.id]+i+1)%8);
  const queue=[{node:root,palette:ring}];
  for(let i=0;i<queue.length;i++) {
    const {node,palette}=queue[i];
    if(!node.edges.length)continue;
    // Start after the parent and omit its color. The root and explicitly
    // grouped parents outside the palette leave the entire order available.
    const parent=palette.indexOf(slots[node.id]);
    const choices=parent<0?palette:palette.slice(parent+1).concat(palette.slice(0,parent));
    const used=new Set(node.edges.map(edge=>assigned[edge.target]));
    let previous:number|undefined;
    for(const [index,edge] of node.edges.entries()) {
      const child=nodes.get(edge.target);
      if(!child)return assigned;
      let slot=assigned[child.id];
      if(slot===undefined) {
        slot=choices[index%choices.length];
        // Reserve explicit groups first. Once every choice is used, keep
        // adjacent siblings distinct, including a pinned next sibling.
        if(used.has(slot))slot=choices.find(n=>!used.has(n))??slot;
        const next=node.edges[index+1];
        const following=next && assigned[next.target];
        if(slot===previous || slot===following)
          slot=choices.find(n=>n!==previous && n!==following)??slot;
        used.add(slot);
      }
      slots[child.id]=slot;
      previous=slot;
      queue.push({node:child,palette:node===root?branchPalette(ring,slot):palette});
    }
  }
  // A disconnected cycle can also have exactly n-1 edges in total.
  return queue.length===nodes.size?slots:assigned;
}
