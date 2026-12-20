import React from 'react';
import type { ChartView } from './document.ts';
import { chartPalettes, isMiami, isNature, natureThemes, neonHeatStops, petHeatStops } from './chart-palettes.ts';

// The first three sets use sampled sky colors. The other five adapt those
// transitions to the remaining series so adjacent sectors stay distinct.
type Stop = readonly [offset:number, sample:string, seriesPercent:number];
const [pink,violet,orange,gold,red,indigo,orchid,lime]=chartPalettes['miami-night'].colors;
const nightSkies:Record<string,readonly Stop[]>={
  [pink]:[[0,'#463673',10],[.30,'#b98ab8',32],[.58,'#df90b8',52],[.86,'#fb9ac7',40],[1,'#ffb2c6',0]],
  [violet]:[[0,'#463673',12],[.43,'#7973bb',30],[.70,'#ab82ca',35],[.88,'#fb9ac7',52],[1,'#fea6bc',20]],
  [orange]:[[0,'#7477aa',16],[.30,'#b98ab8',38],[.58,'#fea587',53],[.86,'#fec088',23],[1,'#fff9cb',7]],
  [gold]:[[0,'#8b416f',10],[.30,'#dc6554',22],[.58,'#ffae44',50],[.86,'#ffe888',48],[1,'#fff9cb',8]],
  [red]:[[0,'#581344',15],[.30,'#b61762',34],[.58,'#f92a57',52],[.86,'#ff765a',40],[1,'#ffb383',10]],
  [indigo]:[[0,'#30205b',12],[.43,'#4c41ac',35],[.70,'#786bee',44],[.88,'#a4a1ff',28],[1,'#dbbaff',12]],
  [orchid]:[[0,'#4c207a',14],[.30,'#843db4',30],[.58,'#cd4ccc',46],[.86,'#f090e0',34],[1,'#ffbcdc',10]],
  [lime]:[[0,'#625268',12],[.30,'#b3934f',35],[.58,'#d1e956',46],[.86,'#ffe78b',32],[1,'#fff9cb',12]],
};
// Mint, sky and palm lead short categorical series. Keep the sunlit midtones
// broad and reserve deep shadows for the rim, where they define the silhouette.
const [lagoon,blue,palm,coral,lilac,sun,bay,hibiscus]=chartPalettes['miami-day'].colors;
const daySkies:Record<string,readonly Stop[]>={
  [lagoon]:[[0,'#d0faed',6],[.18,'#8cebd7',12],[.50,'#50d8c6',20],[.82,'#21bdba',15],[1,'#07879b',6]],
  [blue]:[[0,'#d8f5ff',6],[.18,'#a7e1ff',12],[.50,'#70bcfa',20],[.82,'#519ae7',15],[1,'#4264bc',6]],
  [palm]:[[0,'#f5fad0',6],[.18,'#d5f19e',12],[.50,'#a4d86b',20],[.82,'#76c15e',15],[1,'#36804e',6]],
  [coral]:[[0,'#ffedd2',6],[.18,'#ffcca7',12],[.50,'#ffa18a',20],[.82,'#ff8876',15],[1,'#d85e62',6]],
  [lilac]:[[0,'#f8ebff',6],[.18,'#ead5ff',12],[.50,'#ccb0f0',20],[.82,'#ad95e1',15],[1,'#7563b0',6]],
  [sun]:[[0,'#fff9ce',6],[.18,'#ffeb88',12],[.50,'#ffd05e',20],[.82,'#ffb642',15],[1,'#d88327',6]],
  [bay]:[[0,'#bef0ef',6],[.18,'#8bd5e1',12],[.50,'#4e9fbf',20],[.82,'#367ba1',15],[1,'#204c72',6]],
  [hibiscus]:[[0,'#ffe2ed',6],[.18,'#ffbdd8',12],[.50,'#f993b7',20],[.82,'#de749e',15],[1,'#a63d75',6]],
};
// Each landscape has its own reflected light. On the secondary series limit
// that tint to the ends of the ramp so similarly sized categories stay distinct.
const reflections:Record<keyof typeof natureThemes,readonly [string,string]>={
  sky:['#a8deff','#54b2f3'],
  ocean:['#8fe9cc','#3bbcb0'],
  forest:['#cce57f','#80b950'],
  warm:['#ffdc7b','#f4933b'],
};
function skyStops(view:ChartView,color:string):readonly Stop[]|undefined {
  if(view.kind==='heatmap')return;
  if(isNature(view.palette)){
    const {light,shade}=natureThemes[view.palette];
    // Network participants need a pale disc under the name, framed by the series hue.
    if(view.kind==='network')return [[0,'#fff',6],[.45,light,12],[.73,light,23],[.91,light,63],[1,color,100]];
    if(color===chartPalettes[view.palette].colors[0]){
      const [glint,middle]=reflections[view.palette];
      return [[0,glint,6],[.28,middle,10],[.60,middle,59],[.83,color,100],[1,shade,70]];
    }
    return [[0,light,44],[.26,light,68],[.58,color,100],[.85,shade,88],[1,shade,68]];
  }
  if(!isMiami(view.palette))return;
  return (view.palette==='miami-day'?daySkies:nightSkies)[color];
}
function skyColor([,sample,percent]:Stop,color:string) {
  return 'color-mix(in srgb, '+color+' '+percent+'%, '+sample+')';
}
function strokeInk(view:ChartView,stop:Stop,color:string,base:string) {
  if(isNature(view.palette)){
    // Darken thin lines over light paper while carrying the hue through each bend.
    const ink='color-mix(in srgb, '+color+' 70%, '+base+')';
    return 'color-mix(in srgb, '+ink+' '+(86-stop[0]*10)+'%, '+natureThemes[view.palette].shade+')';
  }
  if(view.palette==='miami-day'){
    // Use the darker end of each hue for thin strokes over the bright sky.
    const shadow=daySkies[color].at(-1)![1];
    const tinted='color-mix(in srgb, '+color+' 86%, '+base+')';
    const stroke='color-mix(in srgb, '+tinted+' '+(78-stop[0]*63)+'%, '+shadow+')';
    return 'color-mix(in srgb, '+stroke+' 86%, #103e4b)';
  }
  const tinted='color-mix(in srgb, '+base+' 60%, '+color+')';
  return stop[0]===0?'color-mix(in srgb, '+tinted+' 77%, #fff9cb)':tinted;
}
export function skyBackground(view:ChartView,color:string,angle=180) {
  const stops=skyStops(view,color);
  if(!stops)return;
  return 'linear-gradient('+angle+'deg,'+stops.map(stop=>{
    const base=skyColor(stop,color);
    return (view.kind==='line'?strokeInk(view,stop,color,base):base)+' '+stop[0]*100+'%';
  }).join(',')+')';
}
export function legendPaint(view:ChartView,color:string,ids?:string[]) {
  if(ids?.length&&ids.every(id=>view.colors?.[id]===color))return;
  return skyBackground(view,color,view.kind==='line'?90:180);
}

export function skyGradientStops(view:ChartView,color:string,mode:'surface'|'stroke'|'wash'='surface'){
  const opacity=isNature(view.palette) ? .24 : view.palette==='miami-day' ? .32 : .38;
  return skyStops(view,color)?.map(stop=>{
    const base=skyColor(stop,color);
    const ink=mode==='stroke'?strokeInk(view,stop,color,base):base;
    return <stop key={stop[0]} offset={stop[0]} stopColor={ink}
      stopOpacity={mode==='wash'?opacity*(1-stop[0]):undefined}/>;
  });
}

/** One paint server per distinct color, scoped to a single SVG (including comparisons). */
export function miamiPaint(view:ChartView,prefix:string,ring?:{cx:number;cy:number;inner:number;radius:number}) {
  const ids=new Map<string,string>();
  const nature=isNature(view.palette), enabled=isMiami(view.palette)||nature,night=view.palette==='miami-night';
  function fill(color:string,manual:boolean) {
    if(!enabled||manual)return color;
    let id=ids.get(color);
    if(!id){
      id=prefix+'-paint-'+ids.size;
      ids.set(color,id);
    }
    return 'url(#'+id+')';
  }
  function definitions(){
    if(!ids.size)return null;
    return <defs>{Array.from(ids,([color,id])=>{
      const stops=skyGradientStops(view,color);
      if(stops&&ring)return <radialGradient key={id} id={id} data-sky={color} gradientUnits="userSpaceOnUse"
        cx={ring.cx} cy={ring.cy} fr={ring.inner} r={ring.radius}>{stops}</radialGradient>;
      if(stops&&nature&&(view.kind==='bubble'||view.kind==='network')){
        const bubble=view.kind==='bubble';
        return <radialGradient key={id} id={id} data-sky={color} fx={bubble ? .32 : .5} fy={bubble ? .24 : .5}>
          {stops}
        </radialGradient>;
      }
      if(stops)return <linearGradient key={id} id={id} data-sky={color} x1="0" y1="0" x2={view.kind==='bubble'||view.kind==='network' ? .12 : 0} y2="1">
        {stops}
      </linearGradient>;
      return <linearGradient key={id} id={id} x1="0" y1="0" x2=".24" y2="1">
        <stop stopColor={'color-mix(in srgb, '+color+(night?' 82%, white)':' 65%, white)')}/>
        {night&&<stop offset=".09" stopColor={color}/>}
        <stop offset=".48" stopColor={color}/>
        <stop offset="1" stopColor={'color-mix(in srgb, '+color+(night?' 68%, #420068)':' 90%, #074966)')}/>
      </linearGradient>;
    })}</defs>;
  }
  return {enabled,fill,definitions};
}

// Low values merge with the paper. High values are dark by day and luminous at night.
const dayHeatStops=['#e6fbf7','#93e7d6','#35c1b7','#0d869c','#0e486f'];
export function heatStops({palette='ocean'}:ChartView){
  return isNature(palette)?natureThemes[palette].heat:
    palette==='pets'?petHeatStops:palette==='miami-night'?neonHeatStops:dayHeatStops;
}
export function heatScale(stops:readonly string[]){
  const ramp=stops.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
  return (fraction:number)=>{
    const n=Math.max(0,Math.min(1,fraction))*(ramp.length-1);
    const i=Math.min(ramp.length-2,Math.floor(n));
    return '#'+ramp[i].map((c,k)=>Math.round(c+(ramp[i+1][k]-c)*(n-i)).toString(16).padStart(2,'0')).join('');
  };
}
