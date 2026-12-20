import type { Cell, Dataset, DataRow, DocumentModel, Field, Values } from './document.ts';
export const numeric=(field:Field)=>field.type==='number'||field.type==='duration';
export function parseCell(field:Field,value:string):Cell {
  if (value==='' && !['text','resource'].includes(field.type)) return null;
  if (numeric(field)) {
    const n=Number(value);
    if (!value.trim()||!Number.isFinite(n)) throw Error(field.name+' 需要有效数字。');
    return n;
  }
  if (field.type==='boolean') return value==='true';
  return value;
}
export const newId=(prefix:string)=>prefix+'-'+crypto.randomUUID();
function initialNumber(f:Field) {
  const step=f.step??1, lower=f.min??-Infinity, upper=f.max??Infinity;
  const target=f.type==='duration'?1:0;
  if (!f.step) return Math.min(upper,Math.max(lower,target));
  const value= Math.min(Math.floor(upper/step+1e-10),Math.max(Math.ceil(lower/step-1e-10),Math.round(target/step)))*step;
  const rounded=Number(value.toPrecision(14));
  return rounded>=lower&&rounded<=upper?rounded:null;
}
export function newRow(doc:DocumentModel, dataset:Dataset, values:Values={}):DataRow {
  const fields=dataset.fields.filter(f=>!doc.calculations?.some(c=>c.dataset===dataset.id&&c.field===f.id));
  const defaults=fields.map(f=>[f.id,f.id==='title'?'新节点':f.options?.[0]??
    (numeric(f)?initialNumber(f):
    f.type==='date'?new Date().toISOString().slice(0,10):f.type==='boolean'?false:
    f.type==='reference'?doc.datasets.find(d=>d.id===f.ref)?.rows[0]?.id??null:f.required?'新记录':'')]);
  return {id:newId('row'),values:{...Object.fromEntries(defaults),...values}};
}
