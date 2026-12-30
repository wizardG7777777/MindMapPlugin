import React,{useId,useLayoutEffect,useRef,useState} from 'react';
import {bundledThemes,themeKey,type ThemePack} from './theme-pack.ts';
import './theme-menu.css';

interface Props {
  dataset:string; count:number; current:ThemePack; packs?:ThemePack[];
  busy:boolean; choose:(theme:ThemePack)=>void;
  resetColors?:{count:number; run:()=>void};
}

function PaletteIcon(){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
    <path d="M12 21a9 9 0 1 1 9-9c0 2.6-1.8 4-4 4h-2.1a1.6 1.6 0 0 0-1.4 2.4c.8 1.3.2 2.6-1.5 2.6Z"/>
    {[[7,12],[9,8],[14,7],[17,11]].map(([x,y])=><circle key={x} cx={x} cy={y} r="1.35" fill="currentColor" stroke="none"/>)}
  </svg>;
}

export function ThemeMenu({dataset,count,current,packs,busy,choose,resetColors}:Props){
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const id=useId();
  function close(){setOpen(false);trigger.current?.focus({preventScroll:true});}
  useLayoutEffect(()=>{
    const menu=panel.current,button=trigger.current;
    if(!open||!menu||!button)return;
    const position=()=>{
      const rect=button.getBoundingClientRect();
      menu.style.left=Math.max(8,Math.min(innerWidth-8,rect.right)-menu.offsetWidth)+'px';
      menu.style.top=rect.bottom+6+'px';
    };
    const dismiss=(e:Event)=>{
      if(!menu.contains(e.target as Node)&&!button.contains(e.target as Node))setOpen(false);
    };
    position();
    menu.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({preventScroll:true});
    window.addEventListener('resize',position);
    document.addEventListener('pointerdown',dismiss,true);
    document.addEventListener('focusin',dismiss);
    return ()=>{
      window.removeEventListener('resize',position);
      document.removeEventListener('pointerdown',dismiss,true);
      document.removeEventListener('focusin',dismiss);
    };
  },[open]);
  const key=themeKey(current);
  const hint=resetColors?.count?'仅清除当前视图 '+resetColors.count+' 个节点的固定色':'当前视图没有固定颜色的节点';
  const options=new Map(bundledThemes.map(t=>[themeKey(t),t]));
  for(const pack of packs??[])options.set(themeKey(pack),pack);
  return <>
    <button ref={trigger} type="button" className="mm-theme" aria-label="主题" title={'主题 · '+current.name+' · 应用于「'+dataset+'」的全部视图'}
      aria-controls={open?id:undefined} aria-expanded={open} aria-haspopup="menu" disabled={busy}
      onClick={()=>setOpen(!open)} onKeyDown={e=>{
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);}
        if(e.key==='Escape')close();
      }}>
      <PaletteIcon/>主题
    </button>
    {open&&<div id={id} ref={panel} role="menu" className="mm-theme-panel" aria-label="选择数据集主题"
      onKeyDown={e=>{
        if(e.key==='Escape'){e.stopPropagation();close();return;}
        const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
        const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next=({Home:0,End:buttons.length-1,ArrowDown:index+1,ArrowUp:index-1} as Record<string,number>)[e.key];
        if(next!==undefined){e.preventDefault();e.stopPropagation();buttons[(next+buttons.length)%buttons.length].focus();}
        if(e.key==='Tab')setOpen(false);
      }}>
      <div className="mm-theme-scope"><strong title={dataset}>{dataset}</strong>全部 {count} 个视图</div>
      {Array.from(options,([value,t])=>{
        const label=t.id===t.base&&t.version==='1.0.0'?t.name:t.name+' · '+t.version;
        return <button key={value} type="button" role="menuitemradio" aria-checked={key===value}
          tabIndex={key===value?0:-1} data-theme={value} title={label}
          onClick={()=>{close();if(key!==value)choose(t);}}>
          <b>{label}</b>
          {key===value&&<svg width="16" height="16" aria-hidden="true" viewBox="0 0 16 16"><path d="m2 8 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2"/></svg>}
        </button>;
      })}
      {resetColors&&<>
        <div role="separator" className="mm-theme-divider"/>
        <button type="button" role="menuitem" tabIndex={-1} className="mm-theme-reset"
          aria-label="恢复主题配色" aria-description={hint+(resetColors.count?'，保存前可撤销':'')}
          disabled={busy||!resetColors.count} onClick={()=>{close();resetColors.run();}}>
          <span>恢复主题配色</span>{!!resetColors.count&&<small>保存前可撤销</small>}
          <small className="mm-theme-hint">{hint}</small>
        </button>
      </>}
    </div>}
  </>;
}
