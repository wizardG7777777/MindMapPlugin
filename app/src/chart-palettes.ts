/** Keys are persisted in mindmap/3. Keep the series order stable across views. */
export const chartPalettes = {
  sky: {name:'晴空', colors:['#367bc7','#ee9052','#249989','#8467c2','#c45777','#cb9a2e','#328dad','#7c9844']},
  ocean: {name:'碧湖', colors:['#177a76','#d47536','#426bb1','#8a5aa0','#b49a2b','#a94c64','#3898b3','#577b3e']},
  forest: {name:'林间', colors:['#377954','#db9034','#3b89ab','#8465a5','#a95747','#839c48','#218381','#ab612f']},
  warm: {name:'暖阳', colors:['#bc5d31','#2b739a','#a85473','#568463','#a2872f','#6756a9','#207875','#986448']},
  'miami-day': {name:'迈阿密 · 白天', colors:['#13a99e','#428cd6','#74af4a','#ed8067','#9a81c7','#e5a038','#246982','#cd648e']},
  'miami-night': {name:'迈阿密 · 黑夜', colors:['#ff168b','#a34dff','#ff7915','#ffe428','#ff3549','#6859ff','#eb36fa','#baff24']},
  pets: {name:'猫狗小窝', colors:['#ef9369','#54b6aa','#e77c9f','#8c89ce','#ecb84e','#6699c4','#9fbb60','#bc7462']},
} as const;

export type ChartPalette = keyof typeof chartPalettes;
export const isMiami = (value?:ChartPalette):value is 'miami-day'|'miami-night' =>
  value==='miami-day'||value==='miami-night';
export const isChartPalette = (value:unknown):value is ChartPalette =>
  typeof value==='string' && Object.hasOwn(chartPalettes,value);

// Highlights and shadows tint the series gradients. Heat scales have a separate
// light-to-dark order so their cells and legends encode the same quantities.
export const natureThemes = {
  sky:    {light:'#d8f4ff',shade:'#1b4289',heat:['#eff8ff','#bddfff','#6eacf4','#326dc3','#193b7d']},
  ocean:  {light:'#c9f7e8',shade:'#0d4856',heat:['#e9faf5','#a6e6d5','#58bbaa','#187e7b','#0b4052']},
  forest: {light:'#f1f8c9',shade:'#20493b',heat:['#f3f8df','#cfebac','#88bf77','#428458','#173f33']},
  warm:   {light:'#ffe5a4',shade:'#863539',heat:['#fff6db','#ffd284','#f7974b','#c4522d','#762838']},
} as const satisfies Partial<Record<ChartPalette,{light:string;shade:string;heat:readonly string[]}>>;
export type NaturePalette = keyof typeof natureThemes;
export const isNature = (value?:ChartPalette):value is NaturePalette =>
  value!==undefined && Object.hasOwn(natureThemes,value);
// One rendering choice for SVG marks, HTML cards, legends and workspace chrome.
export const isFlatPalette = (value?:ChartPalette) =>
  value==='sky'||value==='ocean'||value==='warm';

export const defaultPalette:ChartPalette='ocean';

// The legend and the cells must share the same stops.
export const neonHeatStops=['#200e40','#52129e','#8a20dc','#d314bd','#ff2874','#ff7a15','#ffeb29'] as const;
export const petHeatStops=['#fff1cd','#ffc484','#ed866a','#cc5064','#852f51'] as const;
