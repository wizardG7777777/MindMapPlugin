import React, {useId, useRef, useState} from 'react';
import type {DraftState} from './draft-journal.ts';
import './draft-status.css';

const messages={
  clean:['已同步','当前内容与原文件一致。'],
  temporary:['未关联','当前页面尚未取得原文件的写入权限。可先下载副本保留修改。'],
  dirty:['未保存','改动尚未写回原文件。'],
  backed:['仅存草稿','草稿已备份，尚未写回原文件。'],
  saving:['正在保存','正在写入文件，请稍候。'],
  saved:['已保存','改动已写入文件。'],
  error:['保存失败','未能确认改动已写入文件。请保留此页并下载副本。'],
  limited:['未备份','无法自动备份草稿。关闭页面前请手动保存或下载副本。'],
} satisfies Record<DraftState,[string,string]>;
export type {DraftState};
export interface DraftStatusProps {
  status:DraftState;
  conflict:boolean;
  recovery?:{updated:number;changed:boolean;count:number};
  onRestore:()=>void;
  onDownload:()=>void;
  onReload:()=>void;
  onDiscard:()=>void;
  onResolve?:()=>void;
}

export function DraftStatus(props:DraftStatusProps) {
  // A decision to delete applies only to the displayed draft. A new prompt
  // opens without moving focus out of the user's active text field.
  const {status,conflict,recovery}=props;
  return <div className="mm-draft" data-draft-status={status}
    data-draft-conflict={conflict?'':undefined} data-draft-recovery={recovery?'':undefined}>
    <DraftNotice key={conflict?'conflict':recovery?.updated??'status'} {...props}/>
  </div>;
}

function DraftNotice({status,conflict,recovery,onRestore,onDownload,onDiscard,onReload,onResolve}:DraftStatusProps) {
  const [open,setOpen]=useState(conflict||!!recovery);
  const [confirming,setConfirming]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const id=useId();
  const close=()=>{
    setConfirming(false);
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  };
  const [label,hint]=messages[status];
  const warning=conflict||status==='limited'||status==='error';
  const text=conflict?'保存冲突':recovery?'待恢复':label;
  const title=conflict?'原文件已更新':recovery?'发现未保存的草稿':hint;
  const stamp=recovery&&new Date(recovery.updated).toLocaleString('zh-CN',{
    month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'
  });
  const download=<button type="button" onClick={onDownload}>下载当前副本</button>;
  return <div className="mm-draft-control" onKeyDown={e=>{
    if(open&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
  }}>
    <button type="button" ref={trigger} className="mm-draft-toggle" title={title}
      aria-label={'保存状态 · '+text} aria-controls={open?id:undefined} aria-expanded={open}
      onClick={()=>open?close():setOpen(true)}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {warning?<path d="M10 2 19 18H1ZM10 8v4m0 3h.01"/>:<>
          <circle cx="10" cy="10" r="8"/>
          <path d={!recovery&&(status==='saved'||status==='clean')?'M6 10l3 3 5-6':'M10 5v5l3 2'}/>
        </>}
      </svg>
      <b aria-live="polite">{text}</b>
    </button>
    {open&&<aside className="mm-draft-panel" id={id} aria-label={text}>
      <button type="button" className="mm-draft-hide" aria-label="收起提示" title="收起提示" onClick={close}>×</button>
      {conflict?<><strong role="alert">原文件已更新</strong>
        <p>自动刷新已暂停。{status==='limited'?'草稿备份失败，请先下载当前副本。':
          status==='backed'?'已备份草稿，尚未写回。':'尚未覆盖原文件。'}</p>
        <div className="mm-draft-actions">
          {onResolve&&<button type="button" className="mm-draft-primary" onClick={onResolve}
            title="尝试合并双方的不同改动，合并后仍需手动保存">检查合并</button>}
          {download}
          <button type="button" onClick={onReload}>保留草稿并加载磁盘版</button>
        </div>
      </>:recovery?<><strong role="status">{confirming?'删除这份草稿？':'发现未保存的草稿'}</strong>
        <p>{recovery.count>1?'共 '+recovery.count+' 份，最新备份于 ':'备份于 '}{stamp}</p>
        {confirming?<><p>删除后无法恢复这份草稿。原文件不受影响。</p>
          <div className="mm-draft-actions">
            <button type="button" onClick={()=>setConfirming(false)}>取消</button>
            <button type="button" className="mm-draft-danger" onClick={()=>{setConfirming(false);onDiscard();}}>确认删除</button>
          </div></>:<>
          <p>{recovery.changed?'备份后原文件已更新。恢复草稿不会覆盖磁盘版。':'当前显示磁盘版。恢复后仍需手动保存。'}</p>
          <div className="mm-draft-actions">
            <button type="button" className="mm-draft-primary" onClick={onRestore}>恢复草稿</button>
            <button type="button" onClick={()=>setConfirming(true)}>删除草稿</button>
          </div>
        </>}
      </>:<><strong>{label}</strong><p>{hint}</p>
        {warning&&<div className="mm-draft-actions">{download}</div>}
      </>}
    </aside>}
  </div>;
}
