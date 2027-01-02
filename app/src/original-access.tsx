import React,{useEffect,useRef} from 'react';
import type {FileHandle} from './file-session.ts';

// A normal file: navigation supplies a URL but no writable capability.
// Never invoke a destination picker or silently adopt a different document.
export function OriginalAccess({onGrant,onCancel}:{onGrant:(file?:Promise<FileHandle>)=>void;onCancel:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const path=decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:\/)/,'$1');
  const name=path.split('/').at(-1);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const drop=async (items:DataTransferItemList)=>{
    const item=items[0] as DataTransferItem & {
      getAsFileSystemHandle?():Promise<(FileHandle&{kind:string})|null>;
    };
    const file=items.length===1 && await item.getAsFileSystemHandle?.();
    if(!file||file.kind!=='file')throw Error('请拖入当前打开的一个 HTML 文件。草稿已保留。');
    return file;
  };
  return <dialog ref={dialog} className="mm-original" aria-labelledby="mm-original-title"
    onCancel={onCancel} onKeyDown={e=>{
      e.stopPropagation();
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s')e.preventDefault();
    }}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();onGrant(drop(e.dataTransfer.items))}}>
    <h2 id="mm-original-title">允许写回原文件</h2>
    <p>浏览器尚未授权。请将原文件拖到这里，或选择它并允许写入。授权后，本页可直接保存。</p>
    <div className="mm-original-drop"><strong>{name}</strong>
      <span>拖入原文件即可关联并保存</span>
    </div>
    <label>原文件路径<input readOnly value={path} onFocus={e=>e.currentTarget.select()}/></label>
    <footer>
      <button type="button" onClick={onCancel}>取消</button>
      <button type="button" onClick={()=>onGrant()}>选择原文件并保存</button>
    </footer>
  </dialog>;
}
