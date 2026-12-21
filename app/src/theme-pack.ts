import {chartPalettes,isChartPalette,type ChartPalette,defaultPalette} from './chart-palettes.ts';
import type {ChartView,DocumentModel} from './document.ts';

// A theme supplies data to a built-in renderer. No CSS selectors, URLs or scripts
// from a third-party manifest are ever executed.
export const tokenNames = ['mm-accent','mm-ink','mm-muted','mm-rule','mm-paper','mm-soft',
  'nt-main','nt-alt','nt-light','nt-shade','nt-tint','nt-cap','nt-haze'] as const;
export type ThemePack = {
  id:string; version:string; base:ChartPalette; name:string; colors:readonly string[];
  tokens?:Partial<Record<typeof tokenNames[number],string>>;
};
export const themeKey=(theme:ThemePack)=>theme.id+'@'+theme.version;
export const bundledThemes:ThemePack[]=Object.entries(chartPalettes).map(([id,p])=>
  ({id,version:'1.0.0',base:id as ChartPalette,name:p.name,colors:p.colors}));
export const themeId=(id:string)=>typeof id==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(id) &&
  !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(id) && !Object.hasOwn(Object.prototype,id);
export const themeVersion=(v:string)=>typeof v==='string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
const color=(c:unknown)=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c);
export function checkTheme(t:ThemePack):ThemePack {
  if (!t || !themeId(t.id) || !themeVersion(t.version) || !isChartPalette(t.base) ||
      typeof t.name!=='string' || !t.name.trim() || t.name.length>64 ||
      !Array.isArray(t.colors) || t.colors.length!==8 || !t.colors.every(color) ||
      Object.keys(t).some(k=>!['id','version','base','name','colors','tokens'].includes(k)) ||
      (t.tokens!==undefined && (!t.tokens||typeof t.tokens!=='object'||Array.isArray(t.tokens)||
        Object.entries(t.tokens).some(([k,v])=>!tokenNames.some(n=>n===k)||!color(v))))) {
    throw Error('主题包无效。请提供标识、版本、基础主题、名称及八个六位十六进制颜色。');
  }
  return t;
}
export function themeByKey(doc:DocumentModel,key:string) {
  return doc.themes?.find(t=>themeKey(t)===key)??bundledThemes.find(t=>themeKey(t)===key);
}
function legacyKey(doc:DocumentModel,dataset:string) {
  // Stable document order, never the active pane or the current selection.
  const first=doc.views.find(v=>v.dataset===dataset&&(v.theme||v.palette));
  return first?.theme??(first?.palette&&first.palette+'@1.0.0');
}
export function selectedTheme(doc:DocumentModel,view:Pick<ChartView,'dataset'>):ThemePack {
  const id=view.dataset;
  const key=doc.datasetThemes?.[id]??legacyKey(doc,id)??defaultPalette+'@1.0.0';
  const pack=themeByKey(doc,key);
  if(!pack)throw Error('文档缺少主题 '+key);
  return pack;
}
/** Only an explicit upgrade or change collapses legacy per-view settings.
 * Normal reads and round trips of old files preserve their stored fields. */
function pin(doc:DocumentModel,id:string,key:string){
  (doc.datasetThemes??={})[id]=key;
  for(const v of doc.views)if(v.dataset===id){delete v.theme;delete v.palette;}
}
export function upgradeThemes(doc:DocumentModel) {
  for(const set of doc.datasets){
    const key=legacyKey(doc,set.id);
    if(key)pin(doc,set.id,doc.datasetThemes?.[set.id]??key);
  }
}
export function themeStyle(t?:ThemePack) {
  if(!t)return;
  const defaults=t.id===t.base&&t.version==='1.0.0'?{}:{
    '--nt-main':t.colors[0],'--nt-alt':t.colors[1],'--nt-cap':t.colors[0],'--mm-accent':t.colors[0]
  };
  return {...defaults,...Object.fromEntries(Object.entries(t.tokens??{}).map(([k,v])=>['--'+k,v]))} as import('react').CSSProperties;
}
export function includeThemes(doc:DocumentModel,packs:ThemePack[]) {
  const list=doc.themes??=[];
  for(const pack of packs)if(!list.some(t=>themeKey(t)===themeKey(pack)))list.push(checkTheme(pack));
}
// Do not include unrelated custom themes when a document is shared.
export function retainUsedThemes(doc:DocumentModel) {
  const used=new Map<string,ThemePack>();
  for(const view of doc.views){
    const theme=selectedTheme(doc,view);
    used.set(themeKey(theme),theme);
  }
  doc.themes=[...used.values()];
}
export function setDatasetTheme(doc:DocumentModel,dataset:string,t:ThemePack) {
  if(!doc.datasets.some(d=>d.id===dataset))throw Error('找不到主题对应的数据集。');
  checkTheme(t);
  const key=themeKey(t),installed=themeByKey(doc,key);
  if(installed&&JSON.stringify(installed)!==JSON.stringify(t))throw Error('已存在同名同版本主题，请调整版本号。');
  if(!installed)includeThemes(doc,[t]);
  pin(doc,dataset,key);
}
