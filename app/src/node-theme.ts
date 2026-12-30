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
  const choices=Array.from({length:7},(_,i)=>(slots[root.id]+i+1)%8);
  // Avoid assigning an automatic sibling an occupied color while others
  // are available. Explicit groups may intentionally share a slot.
  const used=new Set(root.edges.map(edge=>assigned[edge.target]));
  function branch(index:number) {
    const preferred=choices[index%choices.length];
    const slot=used.has(preferred)?choices.find(n=>!used.has(n))??preferred:preferred;
    used.add(slot);
    return slot;
  }
  const queue=[root];
  for(let i=0;i<queue.length;i++) {
    const node=queue[i],slot=slots[node.id];
    for(const [index,edge] of node.edges.entries()) {
      const child=nodes.get(edge.target);
      if(!child)return assigned;
      slots[child.id]=assigned[child.id]??(i===0?branch(index):slot);
      queue.push(child);
    }
  }
  // A disconnected cycle can also have exactly n-1 edges in total.
  return queue.length===nodes.size?slots:assigned;
}
