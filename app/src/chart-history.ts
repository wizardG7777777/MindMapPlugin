import {useLayoutEffect,useRef,useReducer} from 'react';
import type {DocumentModel} from './document.ts';

export type ChartSelection={view:string;ids:string[];relation?:string;detail?:string;batch?:boolean;group?:boolean};

/** Transient viewport and box selection actions sit above the document snapshot
 * where they happened. Undoing an edit uncovers that snapshot and its selection.
 * Neither UI state nor callbacks enter a saved document. */
export function useChartHistory(doc:DocumentModel,selection:ChartSelection|null,
  setSelection:(s:ChartSelection|null)=>void,undoDocument:()=>void){
  type Actions={active:string;undo:(()=>void)[];selection:ChartSelection|null};
  const history=useRef(new WeakMap<DocumentModel,Actions>());
  const [,update]=useReducer(n=>n+1,0);
  const state=()=>{
    const found=history.current.get(doc);
    return found?.active===doc.active?found:undefined;
  };
  useLayoutEffect(()=>{
    const entry=state();
    if(entry)setSelection(entry.selection);
    else history.current.set(doc,{active:doc.active,undo:[],selection:null});
  },[doc]);
  useLayoutEffect(()=>{
    const entry=state();
    // A line-chart note has an edge selection without any selected rows.
    // Retain that focus so undoing a keystroke leaves its textarea in place.
    if(entry)entry.selection=selection?.batch||selection?.relation&&!selection.ids.length?selection:null;
  },[doc,selection]);
  function remember(reverse:()=>void){
    const entry=state();
    if(!entry)return;
    entry.undo.push(reverse);
    if(entry.undo.length>100)entry.undo.shift();
    update();
  }
  function undo(){
    const reverse=state()?.undo.pop();
    if(reverse){reverse();update()}
    else undoDocument();
  }
  return {remember,undo,local:!!state()?.undo.length};
}
