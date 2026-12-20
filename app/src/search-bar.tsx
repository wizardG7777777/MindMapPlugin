import React from 'react';
import type { SearchQuery } from './graph-search.ts';

export function SearchBar({ query, count, index, inputRef, onChange, onLocate, onClose, onActivate,chart }: {
  chart?:boolean;
  query: SearchQuery; count: number; index: number; inputRef: React.RefObject<HTMLInputElement | null>;
  onChange(query: SearchQuery): void; onLocate(step: -1 | 1): void; onClose(): void; onActivate(): void;
}) {
  return <div role="search" aria-label="图内查找" className="graph-search"
    onFocus={onActivate} onKeyDown={event => {
      if(event.key==='Enter'&&event.target===inputRef.current&&!event.nativeEvent.isComposing){
        event.preventDefault();event.stopPropagation();if(count)onLocate(event.shiftKey?-1:1);
      }
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); onClose(); }
      if (event.key === 'Delete' && event.target === inputRef.current) event.stopPropagation();
    }}>
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>
    </svg>
    <input ref={inputRef} type="text" aria-label="查找词" placeholder="查找图中文字" value={query.text}
      onChange={e => onChange({ ...query, text: e.target.value })} />
    <label><input type="checkbox" checked={query.nodes} onChange={e => onChange({ ...query, nodes: e.target.checked })} />{chart?'对象':'节点'}</label>
    <label><input type="checkbox" checked={query.edges} onChange={e => onChange({ ...query, edges: e.target.checked })} />{chart?'关系':'边'}</label>
    <output aria-live="polite">{index < 0 ? `${count} 项` : `${index + 1} / ${count}`}</output>
    <button type="button" aria-label="上一个" title="上一个" disabled={!count} onClick={() => onLocate(-1)}>↑</button>
    <button type="button" aria-label="下一个" title="下一个" disabled={!count} onClick={() => onLocate(1)}>↓</button>
    <button type="button" aria-label="关闭查找" title="关闭查找" onClick={onClose}>×</button>
  </div>;
}
